// 高度方案模拟：对比不同"边子集"参与深度累加时的全局形态。
//
// 用法：node scripts/height-sim.mjs
// 产物：node_modules/.cache/height-sim.txt
//
// 背景：depth = 1 + max(前置 depth)，所以**任何**一条前置边都会把后继抬到它上面。
//       87 个"尖刺"全部由跨课程的"支撑边"造成（如 家庭电路 ← 代数式）。
//       本脚本量化：把这些边降级后，全局高度会变成什么样。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = p => JSON.parse(readFileSync(join(root, 'data', p), 'utf8'))
const nodes = read('nodes.json')
const courses = read('courses.json').courses
const edgeDoc = read('edges.json')
const edges = (Array.isArray(edgeDoc) ? edgeDoc : edgeDoc.edges).filter(e => e.type === 'prereq')

const N = nodes.length
const idx = new Map(nodes.map((n, i) => [n.id, i]))
const courseIdx = new Map(courses.map((c, i) => [c.id, i]))
const courseOf = new Int32Array(N).fill(-1)
for (let i = 0; i < N; i++) {
  const ci = courseIdx.get(nodes[i].courses?.[0])
  if (ci !== undefined) courseOf[i] = ci
}

const allEdges = []
for (const e of edges) {
  const a = idx.get(e.from)
  const b = idx.get(e.to)
  if (a === undefined || b === undefined) continue
  allEdges.push({ a, b, cross: courseOf[a] !== courseOf[b] })
}

/** 用给定边集做最长路径分层 */
function layered(useEdges) {
  const ch = Array.from({ length: N }, () => [])
  const pa = Array.from({ length: N }, () => [])
  for (const e of useEdges) {
    ch[e.a].push(e.b)
    pa[e.b].push(e.a)
  }
  const indeg = pa.map(p => p.length)
  const q = []
  for (let i = 0; i < N; i++) if (indeg[i] === 0) q.push(i)
  const order = []
  while (q.length) {
    const v = q.pop()
    order.push(v)
    for (const c of ch[v]) if (--indeg[c] === 0) q.push(c)
  }
  const depth = new Int32Array(N)
  const crit = new Int32Array(N).fill(-1)
  for (const v of order) {
    let d = 0
    let cp = -1
    for (const p of pa[v]) {
      if (depth[p] + 1 > d) {
        d = depth[p] + 1
        cp = p
      }
    }
    depth[v] = d
    crit[v] = cp
  }
  let maxDepth = 0
  for (let i = 0; i < N; i++) if (depth[i] > maxDepth) maxDepth = depth[i]
  return { depth, crit, maxDepth, topo: order.length }
}

/** 统计形态指标（viol 只统计“保留的边”）*/ 
function metrics(depth, useEdges = allEdges) {
  const byCourse = courses.map(() => [])
  for (let i = 0; i < N; i++) if (courseOf[i] >= 0) byCourse[courseOf[i]].push(depth[i])
  const stats = []
  for (let c = 0; c < courses.length; c++) {
    const ds = byCourse[c].slice().sort((x, y) => x - y)
    if (!ds.length) continue
    stats.push({ c, lo: ds[0], hi: ds[ds.length - 1], med: ds[ds.length >> 1], n: ds.length })
  }
  const medOf = new Int32Array(courses.length).fill(-1)
  for (const s of stats) medOf[s.c] = s.med
  let spikes = 0
  for (let i = 0; i < N; i++) {
    const ci = courseOf[i]
    if (ci >= 0 && medOf[ci] >= 0 && depth[i] - medOf[ci] >= 5) spikes++
  }
  const los = stats.map(s => s.lo).sort((a, b) => a - b)
  const p = q => los[Math.min(los.length - 1, Math.floor(los.length * q))]
  const spanGt8 = stats.filter(s => s.hi - s.lo > 8).length
  const viol = useEdges.filter(e => depth[e.b] <= depth[e.a]).length
  return {
    maxDepth: Math.max(...Array.from(depth)),
    spikes,
    loP10: p(0.1),
    loP50: p(0.5),
    loP90: p(0.9),
    spanGt8,
    viol,
    stats,
    medOf,
  }
}

const scenarios = []
const rounds = []

// S0 现状
{
  const L = layered(allEdges)
  scenarios.push({ name: 'S0 现状（全部前置边参与）', L, m: metrics(L.depth) })
}

// S1 迭代剥离：反复找出“尖刺肇事边”并降级，直到不再产生新肇事边
{
  const demoted = new Set()
  const history = rounds
  for (let round = 1; round <= 15; round++) {
    const work = allEdges.filter(e => !demoted.has(e.a + '>' + e.b))
    const L = layered(work)
    const m = metrics(L.depth, work)
    const found = new Set()
    for (let v = 0; v < N; v++) {
      const ci = courseOf[v]
      if (ci < 0 || m.medOf[ci] < 0) continue
      if (L.depth[v] - m.medOf[ci] < 5) continue
      let cur = v
      while (L.crit[cur] >= 0 && courseOf[L.crit[cur]] === ci) cur = L.crit[cur]
      const p = L.crit[cur]
      if (p >= 0 && courseOf[p] !== ci) found.add(p + '>' + cur)
    }
    history.push({ round, demoted: demoted.size, maxDepth: m.maxDepth, spikes: m.spikes, spanGt8: m.spanGt8, viol: m.viol, newFound: found.size })
    if (!found.size) break
    for (const k of found) demoted.add(k)
    // 若降级开始把整体压塔（层数大幅下降），说明已经过度，回退本批
    if (m.maxDepth > 0 && L.maxDepth < 20) break
  }
  const work = allEdges.filter(e => !demoted.has(e.a + '>' + e.b))
  const L = layered(work)
  scenarios.push({ name: `S1 迭代剥离 ${demoted.size} 条跨课支撑边`, L, m: metrics(L.depth, work), culprits: demoted })
}

// S2 全部跨课边不参与累加（理论上界）
{
  const use = allEdges.filter(e => !e.cross)
  const L = layered(use)
  scenarios.push({ name: 'S2 全部跨课边不参与累加（上界）', L, m: metrics(L.depth) })
}

// S3 跨课边降级，但保证不变环：只保留"课程层级差 ≥1"的课程图边
{
  // 课程图拓扑层：用 SCC 缩点后最长路径；同 SCC 内的跨课边不参与累加
  const use = allEdges.filter(e => !e.cross)
  // 在 S2 基础上，逐条把跨课边加回，仅当它不降低 depth
  const L0 = layered(use)
  const depth = Int32Array.from(L0.depth)
  for (const e of allEdges) {
    if (!e.cross) continue
    if (depth[e.b] <= depth[e.a]) depth[e.b] = depth[e.a] + 1
  }
  const m = metrics(depth)
  scenarios.push({ name: 'S3 S2 + 跨课边按需微调（保证全部向上）', L: { depth, maxDepth: m.maxDepth }, m })
}

// S4 课程层级共识：课程层级 = 该课节点首轮深度的中位数；
//    跨课边只有在"目标课层级 > 源课层级"时才算真先修，否则降级为 related。
{
  const base = scenarios[0]
  const cLv = new Float64Array(courses.length).fill(NaN)
  for (let c = 0; c < courses.length; c++) {
    const ds = []
    for (let i = 0; i < N; i++) if (courseOf[i] === c) ds.push(base.L.depth[i])
    if (ds.length) {
      ds.sort((a, b) => a - b)
      cLv[c] = ds[ds.length >> 1]
    }
  }
  const keep = allEdges.filter(e => {
    if (!e.cross) return true
    const a = courseOf[e.a]
    const b = courseOf[e.b]
    if (a < 0 || b < 0 || Number.isNaN(cLv[a]) || Number.isNaN(cLv[b])) return true
    return cLv[b] > cLv[a]
  })
  const dropped = allEdges.filter(e => !keep.includes(e))
  const L = layered(keep)
  scenarios.push({
    name: `S4 课程层级共识，只留跨课下行边（剥 ${dropped.length}）`,
    L,
    m: metrics(L.depth, keep),
    culprits: new Set(dropped.map(e => e.a + '>' + e.b)),
  })
}

const lines = []
const out = s => lines.push(s)
out('高度方案模拟')
out('='.repeat(90))
const head = '场景'.padEnd(40) + 'maxD  尖刺  loP10 loP50 loP90  跨8层  逆序边'
out(head)
out('-'.repeat(90))
for (const s of scenarios) {
  out(
    s.name.padEnd(36) +
    String(s.m.maxDepth).padStart(6) +
    String(s.m.spikes).padStart(6) +
    String(s.m.loP10).padStart(7) +
    String(s.m.loP50).padStart(7) +
    String(s.m.loP90).padStart(7) +
    String(s.m.spanGt8).padStart(7) +
    String(s.m.viol).padStart(8),
  )
}
out('')
out('说明：尖刺 = 节点比本课中位高 ≥5 层；“跨8层” = 课内 depth 跨度 >8 的课程数；')
out('      逆序边 = 使用边集内满足 depth(后继) <= depth(前置) 的边数（必须为 0 才算可用）。')
out('')
out('S1 迭代收敛过程（每轮剥离新发现的尖刺肇事边）')
out(' 轮  已剥离  maxD  尖刺  跨8层  本批新增  本批后保留边逆序')
for (const h of rounds) {
  out(
    String(h.round).padStart(3) +
    String(h.demoted).padStart(8) +
    String(h.maxDepth).padStart(6) +
    String(h.spikes).padStart(6) +
    String(h.spanGt8).padStart(7) +
    String(h.newFound).padStart(10) +
    String(h.viol).padStart(16),
  )
}

if (scenarios[1].culprits) {
  out('')
  out('S1 被判为“支撑边”的清单（即 87 个尖刺的肇事边，去重）')
  for (const k of [...scenarios[1].culprits].sort()) {
    const [a, b] = k.split('>').map(Number)
    out(`  ${nodes[a].name}（${courses[courseOf[a]]?.name}） →  ${nodes[b].name}（${courses[courseOf[b]]?.name}）`)
  }
}

const text = lines.join('\n')
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true })
writeFileSync(join(root, 'node_modules/.cache/height-sim.txt'), text)
console.log(
  scenarios.map(s => `${s.name}: maxD=${s.m.maxDepth} spikes=${s.m.spikes} span>8=${s.m.spanGt8} viol=${s.m.viol}`).join('\n'),
)
