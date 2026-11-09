/**
 * 知识库读取 API —— 面向 AI 的"取数口"。
 *
 *   GET /api/kb                          总索引（学科 / 课程 / 节点分片表 / 用法）
 *   GET /api/kb?about=1                  站点说明：这是什么、怎么用、FAQ（AI 的“最短上下文”）
 *   GET /api/kb?kind=disc&id=0807        学科：课程清单 + 数量
 *   GET /api/kb?kind=course&id=mcu       课程：知识点清单 + 依赖排序后的教学路线 outline
 *   GET /api/kb?kind=node&id=limit       知识点：前置 / 延伸 / 关联 / 所属课程
 *   GET /api/kb?q=单片机                  子串检索（课程 + 知识点）
 *   GET /api/kb?stats=1                  只读：AI 访问次数（**不**自增）
 *
 * 数据来源（两种，优先 KV）：
 *   1. KV 绑定 `kb`：kb:index / kb:disc:<id> / kb:course:<id> / kb:node-shard:<n> / kb:search
 *   2. 静态回退：同域 /kb/**（scripts/seed-kb.mjs 烘出来的镜像，部署时随站点一起上传）
 *   两种内容完全一致，所以没配 KV 也能用；配了 KV 只是读得更快。
 *
 * ★ 计数器：**每次真正取到知识库内容**都会把 `page_analytics` 里的 `ai_fetch_count` +1
 *   （`?stats=1` 只读不写，否则首页自己刷新一次就虚增）。计数器与 docs 项目同一个 KV 命名空间，
 *   键名不同（那边是 docs_view_count）。
 */
const CORS = {
  'content-type': 'application/json; charset=UTF-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'cache-control': 'no-store',
}

/**
 * 取 KV 绑定：EdgeOne 里既可能挂在 env 上，也可能作为**全局变量**注入（与 docs 项目同一套兼容写法）。
 * ⚠ 不要用 `eval(name)` 去探测全局：esbuild 会给 `[WARNING] Using direct eval with a bundler…`，
 *   而且打包后作用域变了，能不能读到并不确定。`globalThis[name]` 等价且安全。
 */
function bind(env, name) {
  if (env && env[name]) return env[name]
  try {
    const g = typeof globalThis !== 'undefined' ? globalThis[name] : undefined
    return g ?? null
  } catch {
    return null
  }
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: CORS })

/** 先 KV 再静态文件；都没有就 null */
async function load(env, origin, kvKey, staticPath) {
  const store = bind(env, 'kb')
  if (store) {
    try {
      const raw = await store.get(kvKey)
      if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw
    } catch {
      /* 落到静态回退 */
    }
  }
  try {
    const res = await fetch(new URL(staticPath, origin).toString())
    if (res.ok) return await res.json()
  } catch {
    /* 忽略 */
  }
  return null
}

/** AI 访问次数 +1（失败不影响取数） */
async function bumpAiFetch(env) {
  const store = bind(env, 'page_analytics')
  if (!store) return null
  try {
    const cur = Number(await store.get('ai_fetch_count')) || 0
    const next = cur + 1
    await store.put('ai_fetch_count', String(next))
    return next
  } catch {
    return null
  }
}

async function readAiFetch(env) {
  const store = bind(env, 'page_analytics')
  if (!store) return 0
  try {
    return Number(await store.get('ai_fetch_count')) || 0
  } catch {
    return 0
  }
}

export async function onRequestGet(context) {
  const { env, request } = context
  const url = new URL(request.url)
  const origin = url.origin
  const q = url.searchParams

  // 只读统计（首页展示用，绝不自增）
  if (q.get('stats') === '1') {
    return json({ ok: true, data: { ai_fetch_count: await readAiFetch(env) } })
  }

  // 站点说明（“这是什么地方”）—— 与知识数据一样算一次取数
  if (q.get('about') === '1') {
    const site = await load(env, origin, 'kb:site', '/kb/site.json')
    if (!site) return json({ ok: false, error: 'kb site doc missing' }, 503)
    await bumpAiFetch(env)
    return json({ ok: true, data: site })
  }

  const kind = (q.get('kind') || '').trim()
  const id = (q.get('id') || '').trim()
  const keyword = (q.get('q') || '').trim()

  // ── 检索 ──────────────────────────────────────────────────────────────
  if (keyword) {
    const table = await load(env, origin, 'kb:search', '/kb/search.json')
    if (!Array.isArray(table)) return json({ ok: false, error: 'kb search index missing' }, 503)
    const k = keyword.toLowerCase()
    const hits = table
      .filter(([nid, name, nameEn, type]) =>
        String(name).toLowerCase().includes(k) || String(nameEn).toLowerCase().includes(k) || String(nid).toLowerCase().includes(k),
      )
      .slice(0, 40)
      .map(([nid, name, nameEn, type]) => ({
        kind: type,
        id: nid,
        name,
        nameEn,
        link: `/api/kb?kind=${type}&id=${encodeURIComponent(nid)}`,
      }))
    await bumpAiFetch(env)
    return json({ ok: true, query: keyword, count: hits.length, hits })
  }

  // ── 索引 ──────────────────────────────────────────────────────────────
  if (!kind) {
    const index = await load(env, origin, 'kb:index', '/kb/index.json')
    if (!index) return json({ ok: false, error: 'kb index missing (KV or /kb/index.json)' }, 503)
    await bumpAiFetch(env)
    return json({ ok: true, data: index })
  }

  if (!id) return json({ ok: false, error: "'id' is required" }, 400)

  // ── 学科 / 课程 ───────────────────────────────────────────────────────
  if (kind === 'disc' || kind === 'course') {
    const data = await load(env, origin, `kb:${kind}:${id}`, `/kb/${kind}/${encodeURIComponent(id)}.json`)
    if (!data) return json({ ok: false, error: `unknown ${kind}: ${id}` }, 404)
    await bumpAiFetch(env)
    return json({ ok: true, data })
  }

  // ── 知识点：先查索引拿分片号，再在分片里找 ────────────────────────────
  if (kind === 'node') {
    const index = await load(env, origin, 'kb:index', '/kb/index.json')
    if (!index) return json({ ok: false, error: 'kb index missing' }, 503)
    const shardNo = index.nodeShard?.[id]
    if (shardNo === undefined) return json({ ok: false, error: `unknown node: ${id}` }, 404)

    const shard = await load(env, origin, `kb:node-shard:${shardNo}`, `/kb/node/${shardNo}.json`)
    const node = Array.isArray(shard) ? shard.find((n) => n.id === id) : null
    if (!node) return json({ ok: false, error: `node not in shard: ${id}` }, 500)

    await bumpAiFetch(env)
    return json({ ok: true, data: { kind: 'node', ...node, links: { self: `/api/kb?kind=node&id=${encodeURIComponent(id)}` } } })
  }

  return json({ ok: false, error: `unknown kind: ${kind}` }, 400)
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS })
}
