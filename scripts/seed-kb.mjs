/**
 * 把 data/*.json 烘成一份"给 AI 读的知识库镜像"，输出到 public/kb/。
 *
 *   public/kb/index.json         知识库总索引（学科 / 课程 / 节点→分片号 / 用法说明）
 *   public/kb/site.json          站点说明（这是什么、怎么用、FAQ）—— 给 AI 的“最短上下文”
 *   public/kb/disc/<id>.json     学科：包含哪些课程、多少个知识点
 *   public/kb/course/<id>.json   课程：知识点清单 + **依赖顺序排好的教学路线（outline）**
 *   public/kb/node/<n>.json      知识点分片（每片 250 个，含前置/延伸/关联）
 *
 * 为什么是这些粒度：AI 提问通常是"这门课怎么讲 / 这个点在哪 / 有哪些课"，
 *   course 粒度一次就能拿到讲一堂课需要的全部上下文；node 分片兜住"精确命中一个点"。
 *
 * ★ 对外只有**静态文件**：没有 /api 路由、没有函数、没有鉴权、**也不进 KV**。
 *   把站点地址交给任意 AI，它读 /kb/index.json 就能顺着 links 把整棵树拿走；
 *   站内助手（agents/chat）也是直接 fetch 这些文件（清单见 docs/kb.md）。
 *
 * 用法：npm run kb        （build 里不会自动跑，需要时手动跑一次）
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public', 'kb')
const SHARD_SIZE = 250

const readJson = (p) => JSON.parse(readFileSync(join(ROOT, 'data', p), 'utf8'))

const discDoc = readJson('disciplines.json')
const coursesRaw = readJson('courses.json').courses
const nodesRaw = readJson('nodes.json')
const edgesRaw = readJson('edges.json').edges ?? readJson('edges.json')

const SUBJECTS = discDoc.subjects
const GROUPS = discDoc.groups
const subjById = new Map(SUBJECTS.map((s) => [s.id, s]))
const courseById = new Map(coursesRaw.map((c) => [c.id, c]))
const nodeById = new Map(nodesRaw.map((n) => [n.id, n]))

// ── 关系表：直接前置 / 直接延伸 / 关联 ────────────────────────────────
const pre = new Map() // id -> 直接前置
const next = new Map() // id -> 直接延伸
const rel = new Map() // id -> 关联
for (const e of edgesRaw) {
  const push = (m, k, v) => {
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(v)
  }
  if (e.type === 'prereq') {
    push(next, e.from, e.to)
    push(pre, e.to, e.from)
  } else {
    push(rel, e.from, e.to)
    push(rel, e.to, e.from)
  }
}

/** 课程 → 节点 id 列表（按 nodes.json 里声明顺序，稳定） */
const courseNodes = new Map(coursesRaw.map((c) => [c.id, []]))
for (const n of nodesRaw) for (const cid of n.courses ?? []) courseNodes.get(cid)?.push(n.id)

/** 某门课内部按"依赖深度"分层（只算课内的前置边），用来生成教学路线 */
function outlineOf(courseId) {
  const ids = courseNodes.get(courseId) ?? []
  const set = new Set(ids)
  const depth = new Map(ids.map((id) => [id, 0]))
  // 课内 DAG 上做最长路径分层（数据是 accepted 的前置边，无环；防御性跑 |V| 轮）
  for (let round = 0; round < ids.length; round++) {
    let changed = false
    for (const id of ids) {
      for (const p of pre.get(id) ?? []) {
        if (!set.has(p)) continue
        if (depth.get(id) < depth.get(p) + 1) {
          depth.set(id, depth.get(p) + 1)
          changed = true
        }
      }
    }
    if (!changed) break
  }
  const byDepth = new Map()
  for (const id of ids) {
    const d = depth.get(id) ?? 0
    if (!byDepth.has(d)) byDepth.set(d, [])
    byDepth.get(d).push(id)
  }
  const stages = [...byDepth.keys()].sort((a, b) => a - b).map((d) => ({
    stage: d === 0 ? '起点 · 无课内先修' : `第 ${d + 1} 段 · 先修 ${d} 层`,
    nodes: byDepth.get(d).map((id) => ({ id, name: nodeById.get(id)?.name ?? id })),
  }))
  return stages
}

const nodeBrief = (id) => ({ id, name: nodeById.get(id)?.name ?? id })
const subjBrief = (id) => ({ id, name: subjById.get(id)?.name ?? id })

// ── 输出 ──────────────────────────────────────────────────────────────
await rm(OUT, { recursive: true, force: true })
for (const d of ['disc', 'course', 'node']) await mkdir(join(OUT, d), { recursive: true })

const write = async (rel, data) => {
  await writeFile(join(OUT, rel), JSON.stringify(data), 'utf8')
  return JSON.stringify(data).length
}

let bytes = 0
const nodeShard = {}
const shards = []

nodesRaw.forEach((n, i) => {
  const idx = Math.floor(i / SHARD_SIZE)
  nodeShard[n.id] = idx
  if (!shards[idx]) shards[idx] = []
  shards[idx].push({
    id: n.id,
    name: n.name,
    nameEn: n.nameEn,
    desc: n.desc ?? '',
    disciplines: (n.disciplines ?? []).map(subjBrief),
    courses: (n.courses ?? []).map((cid) => ({ id: cid, name: courseById.get(cid)?.name ?? cid })),
    tags: n.tags ?? [],
    pre: (pre.get(n.id) ?? []).map(nodeBrief),
    next: (next.get(n.id) ?? []).map(nodeBrief),
    rel: (rel.get(n.id) ?? []).map(nodeBrief),
  })
})
for (let i = 0; i < shards.length; i++) bytes += await write(`node/${i}.json`, shards[i])

// 学科
for (const s of SUBJECTS) {
  const cs = coursesRaw.filter((c) => (c.disciplines ?? []).includes(s.id))
  const nodeCount = nodesRaw.filter((n) => (n.disciplines ?? []).includes(s.id)).length
  bytes += await write(`disc/${s.id}.json`, {
    kind: 'disc',
    id: s.id,
    name: s.name,
    nameEn: s.nameEn ?? '',
    group: GROUPS.find((g) => g.code === s.group)?.name ?? s.group,
    desc: s.desc ?? '',
    counts: { courses: cs.length, nodes: nodeCount },
    courses: cs.map((c) => ({ id: c.id, name: c.name, stage: c.stage, nodes: (courseNodes.get(c.id) ?? []).length })),
    links: { self: `/kb/disc/${s.id}.json`, index: '/kb/index.json' },
  })
}

// 课程
for (const c of coursesRaw) {
  const ids = courseNodes.get(c.id) ?? []
  bytes += await write(`course/${c.id}.json`, {
    kind: 'course',
    id: c.id,
    name: c.name,
    nameEn: c.nameEn,
    stage: c.stage,
    desc: c.desc ?? '',
    disciplines: (c.disciplines ?? []).map(subjBrief),
    prereqCourses: (c.prereqCourses ?? []).map((cid) => ({ id: cid, name: courseById.get(cid)?.name ?? cid })),
    counts: { nodes: ids.length },
    /** 教学路线：按课内依赖深度分段，段内保持原始顺序 */
    outline: outlineOf(c.id),
    /** 知识点清单（含一句话介绍与直前/直后，够 AI 拼讲义） */
    nodes: ids.map((id) => {
      const n = nodeById.get(id)
      return {
        id,
        name: n?.name ?? id,
        nameEn: n?.nameEn ?? '',
        desc: n?.desc ?? '',
        pre: (pre.get(id) ?? []).filter((p) => ids.includes(p)).map(nodeBrief),
        next: (next.get(id) ?? []).filter((p) => ids.includes(p)).map(nodeBrief),
      }
    }),
    links: {
      self: `/kb/course/${c.id}.json`,
      disc: (c.disciplines ?? []).map((d) => `/kb/disc/${d}.json`),
      /** 知识点所在的**分片文件**（一个文件里是一个数组，按 id 找；分片号见 index.json 的 nodeShard） */
      node: [...new Set(ids.slice(0, 3).map((id) => `/kb/node/${nodeShard[id]}.json`))],
    },
  })
}

// 总索引
const indexBytes = await write('index.json', {
  kind: 'index',
  schema: 'aiclass-kb/1',
  site: 'AICLASS.CENTER',
  about:
    '电导实验室（Conductance Lab）旗下、面向 AI 教学的人类知识树：学科 → 课程 → 知识点三层，' +
    '用前置/延伸/关联连成关系网，内容重心在嵌入式系统与电子设计竞赛（电赛）。' +
    '把 AICLASS.CENTER 交给你的 AI 即可加载全部能力：先读 /kb/index.json，再按 files 里的路径逐层取数；每个对象都带 links 指向下一层。',
  counts: { groups: GROUPS.length, disciplines: SUBJECTS.length, courses: coursesRaw.length, nodes: nodesRaw.length },
  /**
   * 取数路径 —— 全是**同域静态 JSON**，没有 /api、没有鉴权、没有函数。
   * 任何能联网读文件的 AI 拿这些路径就能把整棵树拿走。
   */
  files: {
    index: '/kb/index.json',
    about: '/kb/site.json',
    search: '/kb/search.json',
    disc: '/kb/disc/<学科代码>.json',
    course: '/kb/course/<课程id>.json',
    node: '/kb/node/<分片号>.json',
  },
  groups: GROUPS.map((g) => ({
    code: g.code,
    name: g.name,
    disciplines: SUBJECTS.filter((s) => s.group === g.code).map((s) => ({ id: s.id, name: s.name })),
  })),
  courses: coursesRaw.map((c) => ({
    id: c.id,
    name: c.name,
    stage: c.stage,
    disciplines: (c.disciplines ?? []).map(subjBrief),
    nodes: (courseNodes.get(c.id) ?? []).length,
  })),
  /** 知识点 id → 分片号：取某个知识点时读 `/kb/node/<号>.json`，在该数组里按 id 找 */
  nodeShard,
})
bytes += indexBytes

// 检索表：一条记录 = [id, 名称, 英文名, 类型]，够 AI 做子串匹配（不需要分词）
const searchBytes = await write('search.json', [
  ...coursesRaw.map((c) => [c.id, c.name, c.nameEn ?? '', 'course']),
  ...nodesRaw.map((n) => [n.id, n.name, n.nameEn ?? '', 'node']),
])
bytes += searchBytes

// 站点说明（“简单知识库”本体）：给 AI 讲清这是什么地方、怎么用、常见问答。
// 源文件 data/site-kb.json（手写），这里只把动态统计数填进去，保证和实际数据一致。
const siteSrc = readJson('site-kb.json')
const counts = { groups: GROUPS.length, disciplines: SUBJECTS.length, courses: coursesRaw.length, nodes: nodesRaw.length }
const siteBytes = await write('site.json', { ...siteSrc, counts, updated: new Date().toISOString().slice(0, 10) })
bytes += siteBytes

console.log(`[kb] 已生成：`)
console.log(`  index.json           ${(indexBytes / 1024).toFixed(1)} KB`)
console.log(`  site.json            ${(siteBytes / 1024).toFixed(1)} KB`)
console.log(`  search.json          ${(searchBytes / 1024).toFixed(1)} KB`)
console.log(`  disc/                 ${SUBJECTS.length} 个文件`)
console.log(`  course/               ${coursesRaw.length} 个文件`)
console.log(`  node/                 ${shards.length} 个分片（每片 ≤${SHARD_SIZE}）`)
console.log(`  合计                  ${(bytes / 1024 / 1024).toFixed(2)} MB`)
