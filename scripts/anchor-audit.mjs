#!/usr/bin/env node
// 锚点体检（只读）：node scripts/anchor-audit.mjs
// 回答两个问题：
//   ① 每门课「挂在哪个节点上」——锚点是不是已经存在的真前置？跨不跨门类？
//   ② 同一门类内部，各课起点高度是否一致（同一学科的课不该一个在天上一个在地下）
// 报告写 node_modules/.cache/anchor-audit.txt
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => JSON.parse(readFileSync(join(root, p), 'utf8'))

const nodes = read('data/nodes.json')
const courses = read('data/courses.json').courses
const discs = read('data/disciplines.json')
const edges = read('data/edges.json').edges

const idx = new Map(nodes.map((n, i) => [n.id, i]))
const N = nodes.length
const adj = Array.from({ length: N }, () => [])
const preds = Array.from({ length: N }, () => [])
const indeg = new Int32Array(N)
for (const e of edges) {
  if (e.type !== 'prereq' || e.status !== 'accepted') continue
  const a = idx.get(e.from), b = idx.get(e.to)
  if (a === undefined || b === undefined) continue
  adj[a].push(b); preds[b].push(a); indeg[b]++
}
const order = []
const depth = new Int32Array(N)
for (let i = 0; i < N; i++) if (!indeg[i]) order.push(i)
for (let h = 0; h < order.length; h++) {
  const u = order[h]
  for (const v of adj[u]) { if (depth[u] + 1 > depth[v]) depth[v] = depth[u] + 1; if (--indeg[v] === 0) order.push(v) }
}
const desc = new Array(N)
const closure = new Int32Array(N)
for (let i = order.length - 1; i >= 0; i--) {
  const u = order[i]
  const s = new Set()
  for (const v of adj[u]) { s.add(v); for (const w of desc[v]) s.add(w) }
  desc[u] = s; closure[u] = s.size
}

// 门类/专业类映射
const groupName = new Map(discs.groups.map(g => [g.code, g.name]))
const subjGroup = new Map(discs.subjects.map(s => [s.id, s.group]))
const discById = new Map(discs.subjects.map(s => [s.id, s]))
const courseById = new Map(courses.map(c => [c.id, c]))
const groupOfNode = i => {
  const set = new Set()
  for (const d of nodes[i].disciplines ?? []) {
    const g = subjGroup.get(d) ?? discById.get(d)?.group ?? d.slice(0, 2)
    set.add(g)
  }
  return [...set]
}
const groupOfCourse = c => (c.disciplines ?? []).map(d => subjGroup.get(d) ?? d.slice(0, 2))[0] ?? '?'
const gname = g => groupName.get(g) ?? g

const members = new Map(courses.map(c => [c.id, []]))
for (const nd of nodes) for (const c of nd.courses ?? []) members.get(c)?.push(nd)

const rows = courses.map(c => {
  const ms = members.get(c.id) ?? []
  const ds = ms.map(m => depth[idx.get(m.id)])
  const lo = ds.length ? Math.min(...ds) : 0
  const anchors = ms.filter(m => depth[idx.get(m.id)] === lo)
  return { c, n: ms.length, lo, hi: ds.length ? Math.max(...ds) : 0, anchors }
})

let out = ''
out += `# 锚点体检（${new Date().toISOString().slice(0, 10)}）\n`
let rootCount = 0
for (let i = 0; i < N; i++) if (!preds[i].length) rootCount++
out += `课程 ${courses.length} · 节点 ${N} · 根 ${rootCount}\n`

// ── ① 逐课锚点 ──
out += `\n## ① 每门课的锚点（起点深度最小的成员）与其前置来源\n`
out += `深度\t课程\t门类\t锚点 node\t← 来源节点（所属课 / 门类）\n`
for (const r of [...rows].sort((a, b) => a.lo - b.lo)) {
  const grp = groupOfCourse(r.c)
  for (const a of r.anchors) {
    const i = idx.get(a.id)
    const srcs = preds[i]
    const srcTxt = srcs.length
      ? srcs.map(j => {
          const sc = (nodes[j].courses ?? []).map(x => courseById.get(x)?.name ?? x)
          const sg = groupOfNode(j)[0] ?? '?'
          const cross = sg !== grp ? ` ⚠跨门类(${gname(sg)})` : ''
          return `${nodes[j].name}${sc.length ? `[${sc[0]}]` : ''}${cross}`
        }).join(' + ')
      : '★ 无前置（根）'
    out += `${r.lo}\t${r.c.name}\t${gname(grp)}\t${a.name}\t← ${srcTxt}\n`
  }
}

// ── ② 同门类内起点高度一致性 ──
out += `\n## ② 同门类内「起点深度」分布（同一学科的课不该一个天上一个地下）\n`
const byGroup = new Map()
for (const r of rows) {
  const g = groupOfCourse(r.c)
  if (!byGroup.has(g)) byGroup.set(g, [])
  byGroup.get(g).push(r)
}
out += `门类\t课数\t起点最小~最大\t极差\t起点最低的课 → 最高的课\n`
for (const [g, list] of [...byGroup].sort()) {
  const los = list.map(r => r.lo).sort((a, b) => a - b)
  const lo = los[0], hi = los[los.length - 1]
  const lows = list.filter(r => r.lo === lo).map(r => r.c.name)
  const highs = list.filter(r => r.lo === hi).map(r => r.c.name)
  out += `${gname(g)}\t${list.length}\t${lo}~${hi}\t${hi - lo}\t${lows.join('/')} → ${highs.join('/')}\n`
}

// ── ③ 瓶颈：被 ≥3 门课当锚点的节点 ──
out += `\n## ③ 被多门课当锚点的节点（潜在单点瓶颈）\n`
const anchorUse = new Map()
for (const r of rows) for (const a of r.anchors) {
  const k = a.id
  if (!anchorUse.has(k)) anchorUse.set(k, [])
  anchorUse.get(k).push(r.c.name)
}
const hot = [...anchorUse].filter(([, v]) => v.length >= 3).sort((a, b) => b[1].length - a[1].length)
out += hot.length ? '' : '（无）\n'
for (const [id, v] of hot) {
  const i = idx.get(id)
  out += `${nodes[i].name}（深度 ${depth[i]} · 下游 ${closure[i]}）← ${v.length} 门课：${v.join(' · ')}\n`
}

// ── ④ 跨门类前置（可能语义可疑）──
out += `\n## ④ 跨门类前置（锚点的来源节点属于别的门类 → 逐个复核）\n`
for (const r of rows) {
  const grp = groupOfCourse(r.c)
  for (const a of r.anchors) {
    for (const j of preds[idx.get(a.id)]) {
      const sg = groupOfNode(j)[0] ?? '?'
      if (sg === grp) continue
      const sc = (nodes[j].courses ?? []).map(x => courseById.get(x)?.name ?? x)
      out += `${r.c.name}(${gname(grp)}) ← ${nodes[j].name}(${gname(sg)}${sc.length ? ' / ' + sc[0] : ''})\n`
    }
  }
}

// ── ⑤ 异常检测（可直接拿来当 CI 守则）──
out += `\n## ⑤ 异常检测\n`
// 5a. 本科课程起点 < 8 → 沉到 K12 层
const LOW_OK = new Map([
  ['单片机原理与嵌入式系统', '刻意设计：初中物理电路 → 电压/电阻 → 单片机（POC 主干）'],
  ['语言学基础', '刻意设计：K12 语文/英语语言链的**自然延续**（汉语拼音→音标→语音学），不是悬空'],
  ['修辞与学术写作', '刻意设计：接 初中语文「常见修辞手法」+ 高中数学「常用逻辑用语」，是写作能力的上层'],
])
out += `\n### 5a. 本科课程起点深度 < 8（会与 K12 课并排）\n`
let low = 0
for (const r of rows) {
  if (r.c.stage !== 'undergrad' || r.lo >= 8) continue
  low++
  const why = LOW_OK.get(r.c.name)
  const mark = why ? `（白名单：${why}）` : ' ⚠ 建议补一条主干前置边'
  out += `${r.lo}\t${r.c.name}\t门类 ${gname(groupOfCourse(r.c))}\t范围 ${r.lo}~${r.hi}${mark}\n`
}
if (!low) out += `（无）\n`

// 5b. 同门类离群：起点 < 该门类本科课程起点中位数 - 5
// ⚠ 这是**提示**不是错误：大门类（如工学 54 门）本身异质，
//   「传统工科要物理 d12+」而「计算机/轻工从数学 d10+ 起」都合理。
out += `\n### 5b. 同门类内起点离群（< 本科中位数 − 5）— 提示，大门类可忽略\n`
let out2 = 0
for (const [g, list] of [...byGroup].sort()) {
  const up = list.filter(r => r.c.stage === 'undergrad')
  if (up.length < 3) continue
  const los = up.map(r => r.lo).sort((a, b) => a - b)
  const med = los[Math.floor(los.length / 2)]
  for (const r of up) {
    if (r.lo >= med - 5) continue
    out2++
    out += `${gname(g)}\t${r.c.name}\t起点 ${r.lo}（中位 ${med}）\t范围 ${r.lo}~${r.hi}\t← 锚点 ${r.anchors.map(a => a.name).join('/')}\n`
  }
}
if (!out2) out += `（无）\n`

mkdirSync(join(root, 'node_modules/.cache'), { recursive: true })
writeFileSync(join(root, 'node_modules/.cache/anchor-audit.txt'), out, 'utf8')
console.log(`ok -> node_modules/.cache/anchor-audit.txt（5a 低起点 ${low} 门 · 5b 离群 ${out2} 门）`)
