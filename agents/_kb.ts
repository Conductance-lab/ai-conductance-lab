/**
 * 知识库（KB）的**服务端读取层** —— 读的就是 scripts/seed-kb.mjs 烘出来的那包静态 JSON：
 *   · 存储：EdgeOne KV 绑定 `kb`（键 kb:index / kb:disc:<id> / kb:course:<id> / kb:node-shard:<n> / kb:search）
 *     没绑 KV 时自动回落到静态文件 `/kb/*.json`（构建时由 scripts/seed-kb.mjs 生成）。
 *   · 计数：KV 绑定 `page_analytics` 的 `ai_fetch_count`（与 docs-conductance-lab 同一个计数器）。
 *
 * ★ 对外**没有 /api 路由**：整包 JSON 就放在站点根下的 /kb/，任何 AI 直接读就行（见 docs/kb.md）。
 *   站内聊天读它，只是为了把「紧凑目录」塞进 system prompt，让模型能说出真实存在的课程名。
 */
 
/** 取 KV 绑定：EdgeOne 里既可能是 env.xxx，也可能是全局注入（与 docs 项目同一套兼容写法）
 *  ⚠ 不用 `eval(name)`：esbuild 打包时会报 direct-eval 警告，打包后作用域也不可靠。 */
function bind(env: any, name: string): any {
  try {
    if (env && env[name]) return env[name]
  } catch {
    /* env 可能是只读代理 */
  }
  try {
    return (globalThis as any)[name] ?? undefined
  } catch {
    return undefined
  }
}

/** 读一个 KB 对象：先 KV，再静态文件 */
export async function loadKb(env: any, origin: string, kvKey: string, staticPath: string): Promise<any | null> {
  const store = bind(env, 'kb')
  if (store?.get) {
    try {
      const raw = await store.get(kvKey)
      if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw
    } catch {
      /* KV 挂了就回落静态 */
    }
  }
  try {
    const res = await fetch(new URL(staticPath, origin).toString())
    if (res.ok) return await res.json()
  } catch {
    /* ignore */
  }
  return null
}

/**
 * 「AI 访问次数」+1。
 *   · 每次真正读了一次知识库就 +1（本站已无 /api 路由，计数只在聊天这条路上发生）；
 *   · 读-改-写不是原子的，但这是个展示用的计数，几毫秒内的并发丢失可以接受。
 */
export async function bumpAiFetch(env: any): Promise<number | null> {
  const store = bind(env, 'page_analytics')
  if (!store?.get || !store?.put) return null
  try {
    const cur = Number(await store.get('ai_fetch_count')) || 0
    const next = cur + 1
    await store.put('ai_fetch_count', String(next))
    return next
  } catch {
    return null
  }
}

/** 紧凑目录的缓存（同一实例上只拼一次；索引本身在构建期就不会变了） */
let _catalogCache = ''

/**
 * 把「站点说明」（public/kb/site.json，源头是 data/site-kb.json）拼成 system prompt 的一节。
 * 这一段回答的是“本网站是什么、怎么用、都有什么”，也就是用户最常问的那两个问题。
 */
export function buildSiteBrief(site: any): string {
  if (!site) return ''
  const out: string[] = []
  out.push(`**名称：** ${site.name}——${site.tagline}`)
  if (site.summary) out.push(`**它是什么：** ${site.summary}`)
  for (const p of site.purpose ?? []) out.push(`- ${p}`)

  if (site.layers?.length) {
    out.push('\n**三层结构：**')
    for (const l of site.layers) out.push(`- ${l.name}：${l.desc}`)
  }
  const rel = site.relations ?? {}
  const relKeys = Object.keys(rel)
  if (relKeys.length) {
    out.push('\n**三种关系：**' + relKeys.map((k) => `${k}=${rel[k]}`).join('；'))
  }

  if (site.howToUse?.length) {
    out.push('\n**怎么用：**')
    for (const h of site.howToUse) out.push(`- ${h}`)
  }

  if (site.faq?.length) {
    out.push('\n**常见问答：**')
    for (const f of site.faq) out.push(`- 问：${f.q}\n  答：${f.a}`)
  }

  if (site.notes?.length) {
    out.push('\n**回答规矩：**')
    for (const n of site.notes) out.push(`- ${n}`)
  }

  return out.join('\n')
}

/**
 * 「站内助手的职责边界」一节（site.json 的 `assistant` 字段，源头 data/site-kb.json）。
 *
 * ★ 这是**唯一**定义"站内 AI 该管什么、不该管什么、越界时把人往哪儿引"的地方：
 *   站内助手只讲解知识库概况与用法；概念讲解 / 学习路线这类复杂逻辑一律交给外部 AI
 *   调 /kb/** 去算。要改口径就改 JSON（或这里的渲染），不要往 buildSystemPrompt 里塞散句。
 * 字段缺失时返回空串 —— 调用方会退回代码里的兜底说明。
 */
export function buildScopeBrief(site: any): string {
  const a = site?.assistant
  if (!a) return ''
  const out: string[] = []
  if (a.identity) out.push(`**身份：** ${a.identity}`)

  const scope: string[] = a.scope ?? []
  if (scope.length) {
    out.push('\n**你的职责（只有这些）：**')
    for (const s of scope) out.push(`- ${s}`)
  }

  const ext = a.external
  if (ext) {
    out.push('\n**越界时怎么办 —— 交给外部 AI：**')
    if (ext.summary) out.push(ext.summary)
    for (const h of ext.howto ?? []) out.push(`- ${h}`)
    const files: { path?: string; desc?: string }[] = ext.files ?? []
    if (files.length) {
      out.push('\n可以直接写给用户的路径（原样引用，都是同域静态文件）：')
      for (const x of files) out.push(`- \`${x.path}\` —— ${x.desc}`)
    }
  }
  return out.join('\n')
}

/**
 * 把 index.json 压成一段「AI 看得懂又不至于太长」的目录文本：
 *   12 门类 → 92 学科（带代码）→ 178 门课程（带 id 与节点数）
 * 全部课程名约 6KB / 2k tokens，对 128k 上下文的 flash 模型完全够用。
 */
export function buildCatalog(index: any): string {
  if (_catalogCache) return _catalogCache
  if (!index || !Array.isArray(index.groups)) return ''

  const lines: string[] = []
  for (const g of index.groups) {
    const discs: string[] = []
    for (const d of g.disciplines ?? []) {
      // 该学科下的课程（courses[].disciplines 里带 id）
      const names = (index.courses ?? [])
        .filter((c: any) => (c.disciplines ?? []).some((x: any) => x.id === d.id))
        .map((c: any) => `${c.name}(${c.id}${c.nodes ? `·${c.nodes}点` : ''})`)
      discs.push(names.length ? `${d.name}[${d.id}]: ${names.join('、')}` : `${d.name}[${d.id}]`)
    }
    lines.push(`### ${g.code} ${g.name}\n${discs.join('\n')}`)
  }

  const counts = index.counts ?? {}
  const head =
    `本知识库共 ${counts.groups ?? '?'} 个门类、${counts.disciplines ?? '?'} 个学科、` +
    `${counts.courses ?? '?'} 门课程、${counts.nodes ?? '?'} 个知识点。\n` +
    '格式说明：学科名[学科代码]；课程名(课程id·知识点数)。回答里提到课程时请用这里的**原名**。'
  _catalogCache = `${head}\n\n${lines.join('\n\n')}`
  return _catalogCache
}
