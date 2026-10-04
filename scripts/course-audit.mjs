// 课程完整性 + 高度体检报表
//
// 用法：node scripts/course-audit.mjs
// 产物：node_modules/.cache/course-audit.txt（完整报表）
//       stdout 只打印摘要与异常候选，方便快速定位
//
// 关心两件事：
//   ① 每门课的知识点是否构成一门完整课程（有没有重大遗漏、有没有断层）
//   ② 高度（depth = 最长前置链）是否合理。depth 决定 y，所以
//      "depth 异常" == "树梢高度不合适"。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const read = p => JSON.parse(readFileSync(join(root, 'data', p), 'utf8'))

const nodes = read('nodes.json')
const courses = read('courses.json').courses
const edgeDoc = read('edges.json')
const edges = Array.isArray(edgeDoc) ? edgeDoc : edgeDoc.edges
const discDoc = read('disciplines.json')

const N = nodes.length
const idx = new Map()
nodes.forEach((n, i) => idx.set(n.id, i))

const courseIdx = new Map(courses.map((c, i) => [c.id, i]))
const courseOf = new Int32Array(N).fill(-1)
for (let i = 0; i < N; i++) {
  const cid = nodes[i].courses?.[0]
  const ci = cid ? courseIdx.get(cid) : undefined
  courseOf[i] = ci === undefined ? -1 : ci
}

// ── 前置边 ──
const ch = Array.from({ length: N }, () => [])
const pa = Array.from({ length: N }, () => [])
let mainCount = 0
let intraCount = 0
let crossCount = 0
for (const e of edges) {
  if (e.type !== 'prereq') continue
  const a = idx.get(e.from)
  const b = idx.get(e.to)
  if (a === undefined || b === undefined) continue
  ch[a].push(b)
  pa[b].push(a)
  if (e.main) mainCount++
  if (courseOf[a] >= 0 && courseOf[a] === courseOf[b]) intraCount++
  else crossCount++
}

// ── 拓扑序（Kahn）──
const indeg = pa.map(p => p.length)
const queue = []
for (let i = 0; i < N; i++) if (indeg[i] === 0) queue.push(i)
const order = []
while (queue.length) {
  const v = queue.pop()
  order.push(v)
  for (const c of ch[v]) if (--indeg[c] === 0) queue.push(c)
}

// ── depth = 最长前置链 ──
const critParent = new Int32Array(N).fill(-1)
const depth = new Int32Array(N)
for (const v of order) {
  let d = 0
  let cp = -1
  for (const p of pa[v]) {
    const dp = depth[p] + 1
    if (dp > d) {
      d = dp
      cp = p
    }
  }
  depth[v] = d
  critParent[v] = cp
}
let maxDepth = 0
for (let i = 0; i < N; i++) if (depth[i] > maxDepth) maxDepth = depth[i]

const roots = []
for (let i = 0; i < N; i++) if (pa[i].length === 0) roots.push(i)

// ── 门类 / 专业类分组 ──
const subjById = new Map(discDoc.subjects.map(s => [s.id, s]))
const groupById = new Map(discDoc.groups.map(g => [g.code, g]))
function courseGroup(c) {
  const sid = c.disciplines?.[0]
  const s = sid ? subjById.get(sid) : undefined
  const g = s ? groupById.get(s.group) : undefined
  return { group: g?.name ?? '未归类', subject: s?.name ?? c.disciplines?.join('/') ?? '—' }
}

// ── 按课程聚合 ──
const byCourse = courses.map(() => [])
for (let i = 0; i < N; i++) if (courseOf[i] >= 0) byCourse[courseOf[i]].push(i)

const lines = []
const out = s => lines.push(s)

out('═'.repeat(96))
out('  课程完整性 + 高度体检')
out('═'.repeat(96))
out(`节点 ${N} · 课程 ${courses.length} · 前置边 ${edges.filter(e => e.type === 'prereq').length}` +
  `（课内 ${intraCount} / 跨课 ${crossCount}）· 标记 main 的边 ${mainCount}`)
out(`根 ${roots.length} · 最大深度 ${maxDepth}`)
out('')
out('深度直方图（depth: 节点数）')
const hist = new Array(maxDepth + 1).fill(0)
for (let i = 0; i < N; i++) hist[depth[i]]++
for (let d = 0; d <= maxDepth; d++) {
  out(`  d${String(d).padStart(2)}  ${String(hist[d]).padStart(4)}  ${'█'.repeat(Math.round(hist[d] / 3))}`)
}

// ── 根节点 ──
out('')
out('根节点（无前置）')
for (const r of roots) {
  const c = courseOf[r] >= 0 ? courses[courseOf[r]] : null
  out(`  [${String(r).padStart(4)}] d${String(depth[r]).padStart(2)} ${nodes[r].name}` +
    `  ← ${c ? c.name : '?'} · 出边 ${ch[r].length}`)
}

// ── 每门课 ──
out('')
out('═'.repeat(96))
out('  逐门课程知识点清单（按 门类 / 专业类 排序）')
out('═'.repeat(96))
const courseOrder = courses
  .map((c, i) => ({ c, i, ...courseGroup(c) }))
  .sort((a, b) => a.group.localeCompare(b.group, 'zh') || a.subject.localeCompare(b.subject, 'zh') || a.c.name.localeCompare(b.c.name, 'zh'))

const courseStats = []
for (const { c, i, group, subject } of courseOrder) {
  const list = byCourse[i].slice().sort((a, b) => depth[a] - depth[b] || a - b)
  if (!list.length) {
    out('')
    out(`⚠ ${group} / ${subject} / ${c.name}（${c.id}）—— 没有任何知识点`)
    continue
  }
  const ds = list.map(v => depth[v])
  const lo = ds[0], hi = ds[ds.length - 1]
  const med = ds[ds.length >> 1]
  const degs = list.map(v => ch[v].length)
  const leaves = degs.filter(d => d === 0).length
  courseStats.push({ c, i, group, subject, lo, hi, med, n: list.length, leaves })
  out('')
  out(`${group} / ${subject} / ${c.name}（${c.id}）· ${list.length} 点 · depth ${lo}~${hi}（中位 ${med}）· 末端 ${leaves}`)
  // 按 depth 分行，带前置/后继数量，便于看断层
  let cur = -1
  let buf = []
  const flush = () => {
    if (buf.length) out(`    d${String(cur).padStart(2)}  ${buf.join(' · ')}`)
    buf = []
  }
  for (const v of list) {
    if (depth[v] !== cur) {
      flush()
      cur = depth[v]
    }
    const nd = nodes[v]
    buf.push(`${nd.name}${ch[v].length === 0 ? '⟂' : ''}`)
  }
  flush()
}

// ── 异常候选 ──
out('')
out('═'.repeat(96))
out('  高度异常候选')
out('═'.repeat(96))

out('')
out('① 全局最深的 30 个节点（若语义上并不"高阶"，就是被最长链硬拖上去的）')
const deepest = [...Array(N).keys()].sort((a, b) => depth[b] - depth[a] || a - b).slice(0, 30)
for (const v of deepest) {
  const c = courseOf[v] >= 0 ? courses[courseOf[v]] : null
  out(`  d${String(depth[v]).padStart(2)}  ${nodes[v].name.padEnd(22, '　')} ⟂前置${String(pa[v].length).padStart(2)} 出${String(ch[v].length).padStart(2)}  ← ${c ? c.name : '?'}`)
}

out('')
out('② 课程内 depth 跨度最大的 15 门（跨度大 = 课内断层，或跨课程边把个别点拖飞）')
const span = courseStats.map(s => ({ ...s, span: s.hi - s.lo })).sort((a, b) => b.span - a.span)
for (const s of span.slice(0, 15)) {
  out(`  span ${String(s.span).padStart(2)}  ${s.c.name}（${s.n} 点, d${s.lo}~${s.hi}, 中位 ${s.med}）`)
}

out('')
out('③ 课程整体起点最低（d0~d3 起步）与最高（lo ≥ 10）的课程')
for (const s of [...courseStats].sort((a, b) => a.lo - b.lo).slice(0, 8)) out(`  起 ${String(s.lo).padStart(2)}  ${s.c.name}（d${s.lo}~${s.hi}）`)
out('  —')
for (const s of [...courseStats].sort((a, b) => b.lo - a.lo).slice(0, 8)) out(`  起 ${String(s.lo).padStart(2)}  ${s.c.name}（d${s.lo}~${s.hi}）`)

out('')
out('④ 只有 1 个末端的课程（整门课没有向下的出口 → 可能是"死胡同"分支）')
const dead = courseStats.filter(s => s.leaves === s.n)
if (!dead.length) out('  （无）')
for (const s of dead) out(`  ${s.c.name}（${s.n} 点全部无后继）`)

out('')
out('⑤ 高度尖刺：节点比本课中位高出 5 层以上')
out('   “肇事边” = 沿关键链往上走，第一一条跨出本课程的边')
const medOf = new Int32Array(courses.length).fill(-1)
for (const s of courseStats) medOf[s.i] = s.med
const spikes = []
for (let v = 0; v < N; v++) {
  const ci = courseOf[v]
  if (ci < 0 || medOf[ci] < 0) continue
  if (depth[v] - medOf[ci] >= 5) spikes.push(v)
}
spikes.sort((a, b) => (depth[b] - medOf[courseOf[b]]) - (depth[a] - medOf[courseOf[a]]))
for (const v of spikes) {
  const cv = courses[courseOf[v]]
  let cur = v
  let culprit = -1
  while (critParent[cur] >= 0 && courseOf[critParent[cur]] === courseOf[v]) cur = critParent[cur]
  culprit = critParent[cur]
  const c = courses[courseOf[v]]
  let tail = ''
  if (culprit >= 0) {
    const cp = courses[courseOf[culprit]]
    tail = ` ← ${nodes[culprit].name}（d${depth[culprit]} · ${cp ? cp.name : '?'}）`
  }
  out(`  +${String(depth[v] - medOf[courseOf[v]]).padStart(2)}  ${nodes[v].name.padEnd(20, '　')} d${String(depth[v]).padStart(2)}  [${cv.name} 中位 ${medOf[courseOf[v]]}]${tail}`)
}
if (!spikes.length) out('  （无）')

out('')
out('⑥ 各课程起点（lo）分布')
const loHist = new Map()
for (const s of courseStats) loHist.set(s.lo, (loHist.get(s.lo) ?? 0) + 1)
for (const k of [...loHist.keys()].sort((a, b) => a - b)) {
  out(`  lo=${String(k).padStart(2)}  ${String(loHist.get(k)).padStart(2)} 门  ${'█'.repeat(loHist.get(k))}`)
}

out('')
out('⑦ 各门类「树梢」高度对比（树梢 = 该课内节点的最大 depth）')
const gmap = new Map()
for (const s of courseStats) {
  const a = gmap.get(s.group) ?? []
  a.push(s)
  gmap.set(s.group, a)
}
const grows = [...gmap.entries()]
  .map(([g, arr]) => {
    const his = arr.map(s => s.hi).sort((a, b) => a - b)
    return { g, n: arr.length, max: his[his.length - 1], med: his[his.length >> 1], min: his[0] }
  })
  .sort((a, b) => b.med - a.med)
for (const r of grows) {
  out(`  ${r.g.padEnd(4, '　')} 课程 ${String(r.n).padStart(3)} · 树梢中位 ${String(r.med).padStart(2)} · 最高 ${String(r.max).padStart(2)} · 最低 ${String(r.min).padStart(2)}`)
}
out('')
out('  各门类树梢最高的 3 门课')
for (const r of grows) {
  const top = gmap.get(r.g).slice().sort((a, b) => b.hi - a.hi).slice(0, 3)
  out(`  ${r.g}: ` + top.map(s => `${s.c.name}(${s.hi})`).join(' · '))
}
out('')
out('  全局树梢最高的 12 门 / 最低的 12 门')
for (const s of [...courseStats].sort((a, b) => b.hi - a.hi).slice(0, 12)) out(`  高 ${String(s.hi).padStart(2)}  ${s.group} / ${s.c.name}`)
out('  —')
for (const s of [...courseStats].sort((a, b) => a.hi - b.hi).slice(0, 12)) out(`  低 ${String(s.hi).padStart(2)}  ${s.group} / ${s.c.name}`)

const text = lines.join('\n')
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true })
writeFileSync(join(root, 'node_modules/.cache/course-audit.txt'), text)

// stdout：只打 ASCII 摘要，中文一律进文件（终端码页会把中文打乱）
console.log(
  `[course-audit] nodes=${N} courses=${courses.length} prereq=${intraCount + crossCount}` +
  ` (intra=${intraCount} cross=${crossCount} main=${mainCount}) roots=${roots.length}` +
  ` maxDepth=${maxDepth} spikes=${spikes.length} deadEndCourses=${dead.length}` +
  ` → node_modules/.cache/course-audit.txt (${(text.length / 1024).toFixed(0)} KB)`,
)
