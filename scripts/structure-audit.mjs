#!/usr/bin/env node
// 结构审计（只读）：node scripts/structure-audit.mjs → node_modules/.cache/structure-audit.txt
// 目的：从「整棵树」的角度找硬伤与优化空间（区别于 anchor-audit 看单课锚点、granularity 看颗粒度/密度）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const R = p => JSON.parse(readFileSync(join(root, p), 'utf8'))
const nodes = R('data/nodes.json'), courses = R('data/courses.json').courses, edges = R('data/edges.json').edges
const disc = R('data/disciplines.json')

const idx = new Map(nodes.map((n, i) => [n.id, i]))
const N = nodes.length
const adj = Array.from({ length: N }, () => []), preds = Array.from({ length: N }, () => []), ind = new Int32Array(N)
let relCount = 0
for (const e of edges) {
  if (e.type !== 'prereq' || e.status !== 'accepted') continue
  const a = idx.get(e.from), b = idx.get(e.to); if (a == null || b == null) continue
  adj[a].push(b); preds[b].push(a); ind[b]++
}
const ord = [], depth = new Int32Array(N)
for (let i = 0; i < N; i++) if (!ind[i]) ord.push(i)
for (let h = 0; h < ord.length; h++) { const u = ord[h]; for (const v of adj[u]) { if (depth[u] + 1 > depth[v]) depth[v] = depth[u] + 1; if (--ind[v] === 0) ord.push(v) } }
if (ord.length < N) { console.log(`!! 有环 done=${ord.length}/${N}`); process.exit(1) }
const desc = new Array(N), clo = new Int32Array(N)
for (let i = ord.length - 1; i >= 0; i--) {
  const u = ord[i]; const s = new Set()
  for (const v of adj[u]) { s.add(v); for (const w of desc[v]) s.add(w) }
  desc[u] = s; clo[u] = s.size
}

const groupName = new Map(disc.groups.map(g => [g.code, g.name]))
const subjGroup = new Map(disc.subjects.map(s => [s.id, s.group]))
const subjName = new Map(disc.subjects.map(s => [s.id, s.name]))
const groupOf = ds => subjGroup.get((ds ?? [])[0]) ?? (ds ?? ['??'])[0].slice(0, 2)
const courseById = new Map(courses.map(c => [c.id, c]))
const membersOf = new Map(courses.map(c => [c.id, []]))
const courseOf = new Map()   // node idx → course ids
for (const nd of nodes) for (const c of nd.courses ?? []) membersOf.get(c)?.push(nd.id)
for (const nd of nodes) courseOf.set(idx.get(nd.id), nd.courses ?? [])
const nmod = (i, k) => nodes[i][k]
const maxDepth = Math.max(...depth)

let out = ''
const L = s => { out += s + '\n' }
L(`# 结构审计（${new Date().toISOString().slice(0, 10)}）`)
L(`节点 ${N} · prereq 边 ${edges.filter(e => e.type === 'prereq' && e.status === 'accepted').length} · related ${edges.filter(e => e.type === 'related').length} · 课程 ${courses.length} · maxDepth ${maxDepth}`)

// ── ① 全局形态 ──
const roots = [], leaves = []
for (let i = 0; i < N; i++) { if (!preds[i].length) roots.push(i); if (!adj[i].length) leaves.push(i) }
const perDepth = new Array(maxDepth + 1).fill(0)
for (let i = 0; i < N; i++) perDepth[depth[i]]++
const multiParent = [...Array(N).keys()].filter(i => preds[i].length >= 2).length
const parentless = roots.length
L(`\n## ① 全局形态`)
L(`根 ${roots.length} · 叶 ${leaves.length}（${((leaves.length / N) * 100).toFixed(0)}%） · 多父节点 ${multiParent}（${((multiParent / N) * 100).toFixed(0)}%） · 平均父数 ${(edges.filter(e => e.type === 'prereq' && e.status === 'accepted').length / N).toFixed(2)}`)
L(`每层节点数（0→${maxDepth}）:`)
L(`  ${perDepth.map((c, d) => `${d}:${c}`).join(' ')}`)
const peak = perDepth.indexOf(Math.max(...perDepth))
L(`最宽层 d${peak}（${perDepth[peak]} 点）· 最窄非空层 ${Math.min(...perDepth.filter(c => c > 0))} 点 · 底部 d0~2 占比 ${((perDepth.slice(0, 3).reduce((a, b) => a + b, 0) / N) * 100).toFixed(1)}%`)
// 半径（沿链的"体量"）
const widthAt = d => perDepth[d]
let cum = 0, half = N / 2, massD = 0
for (let d = 0; d <= maxDepth; d++) { cum += perDepth[d]; if (cum >= half) { massD = d; break } }
L(`质量中位深度 d${massD}（一半节点在 d≤${massD}）· 上层 d${massD + 1}~${maxDepth} 仅 ${N - cum} 点`)

// ── ② 根子树规模（平衡性）──
L(`\n## ② 根子树规模（根之间是否悬殊）`)
const rootRows = roots.map(i => ({ i, name: nmod(i, 'name'), size: clo[i] + 1, disc: groupOf(nmod(i, 'disciplines')) }))
  .sort((a, b) => b.size - a.size)
const tot = rootRows.reduce((a, r) => a + r.size, 0)
for (const r of rootRows) L(`  ${String(r.size).padStart(5)}  ${((r.size / tot) * 100).toFixed(1)}%  ${r.name}  [${groupName.get(r.disc) ?? r.disc}]`)
L(`  最大 / 最小 = ${(rootRows[0].size / rootRows[rootRows.length - 1].size).toFixed(1)}×`)

// ── ③ 门类平衡 ──
L(`\n## ③ 门类平衡`)
L(`门类\t节点\t占比\t课程\tK12课\t本科课\t点数/课\t覆盖专业类`)
const byGroup = new Map()
for (const nd of nodes) { const g = groupOf(nd.disciplines); byGroup.set(g, (byGroup.get(g) ?? 0) + 1) }
for (const [g, cnt] of [...byGroup].sort((a, b) => b[1] - a[1])) {
  const cs = courses.filter(c => groupOf(c.disciplines) === g)
  const k12 = cs.filter(c => c.stage !== 'undergrad').length
  const covered = new Set()
  for (const nd of nodes) { if (groupOf(nd.disciplines) !== g) continue; for (const d of nd.disciplines ?? []) if (subjGroup.get(d) === g) covered.add(d) }
  for (const c of cs) for (const d of c.disciplines ?? []) if (subjGroup.get(d) === g) covered.add(d)
  const total = disc.subjects.filter(s => s.group === g).length
  L(`${groupName.get(g) ?? g}\t${cnt}\t${((cnt / N) * 100).toFixed(1)}%\t${cs.length}\t${k12}\t${cs.length - k12}\t${(cnt / Math.max(1, cs.length)).toFixed(1)}\t${covered.size}/${total}`)
}

// ── ④ 薄专业类（广度覆盖了，但每类只有 1 门薄课）──
L(`\n## ④ 薄专业类（节点数 < 15 的专业类 → 「有名无实」风险）`)
const subjCount = new Map()
for (const nd of nodes) for (const d of nd.disciplines ?? []) subjCount.set(d, (subjCount.get(d) ?? 0) + 1)
const thin = disc.subjects.filter(s => (subjCount.get(s.id) ?? 0) < 15).map(s => ({ s, n: subjCount.get(s.id) ?? 0 })).sort((a, b) => a.n - b.n)
L(`共 ${thin.length} / ${disc.subjects.length} 个专业类 < 15 点；其中 < 8 点 ${thin.filter(t => t.n < 8).length} 个`)
for (const t of thin) L(`  ${String(t.n).padStart(3)}  ${t.s.id} ${t.s.name}`)

// ── ⑤ 课程深度跨度（跨层长链课程）──
L(`\n## ⑤ 课程深度跨度（跨度 = hi-lo；>12 说明一门课横跨了整棵树的一段）`)
const rows = courses.map(c => {
  const ms = membersOf.get(c.id) ?? []
  const ds = ms.map(m => depth[idx.get(m)])
  return { c, n: ms.length, lo: ds.length ? Math.min(...ds) : 0, hi: ds.length ? Math.max(...ds) : 0 }
})
for (const r of [...rows].sort((a, b) => (b.hi - b.lo) - (a.hi - a.lo)).slice(0, 15))
  L(`  ${String(r.hi - r.lo).padStart(3)}  ${r.c.name}（${r.n} 点，d${r.lo}~${r.hi}，${r.c.stage}）`)

// ── ⑥ 深度尖刺（课内某点远高于本课中位深度）──
L(`\n## ⑥ 深度尖刺（点深 − 本课中位深 ≥ 5，且该点有跨课入边 → 大概率是「支持边被当先修」）`)
const spikes = []
for (const r of rows) {
  const ms = membersOf.get(r.c.id) ?? []
  const ds = ms.map(m => depth[idx.get(m)]).sort((a, b) => a - b)
  const med = ds[Math.floor(ds.length / 2)]
  for (const m of ms) {
    const i = idx.get(m)
    if (depth[i] - med < 5) continue
    const cross = preds[i].filter(p => (courseOf.get(p) ?? []).some(c => !(nodes[i].courses ?? []).includes(c)))
    spikes.push({ c: r.c.name, med, name: nodes[i].name, d: depth[i], cross: cross.map(p => nodes[p].name), ncross: cross.length })
  }
}
L(`共 ${spikes.length} 个`)
for (const s of spikes.sort((a, b) => (b.d - b.med) - (a.d - a.med)).slice(0, 20))
  L(`  +${s.d - s.med}  ${s.name}(d${s.d}, 课中位 ${s.med}) @ ${s.c}  ← 跨课入边 ${s.ncross} 条${s.cross.length ? '：' + s.cross.slice(0, 3).join('/') : ''}`)

// ── ⑦ 瓶颈节点（高下游 + 被多少门「别的课」依赖）──
L(`\n## ⑦ 瓶颈节点（下游闭包 ≥ 150，看被多少门**其它**课程依赖）`)
const hot = [...Array(N).keys()].filter(i => clo[i] >= 150).sort((a, b) => clo[b] - clo[a])
for (const i of hot) {
  const own = new Set(nodes[i].courses ?? [])
  const users = new Set()
  for (const v of desc[i]) for (const c of nodes[v].courses ?? []) if (!own.has(c)) users.add(c)
  L(`  下游 ${String(clo[i]).padStart(4)} · d${depth[i]}  ${nodes[i].name}  → 被 ${users.size} 门其它课依赖${users.size >= 8 ? '  ⚠超级枢纽' : ''}`)
}

// ── ⑧ 跨门类耦合（哪些门类对之间纠缠最深）──
L(`\n## ⑧ 跨门类前置边（数量 top 15；高值 = 两门类强耦合，通常是正常的数理基础 → 专业）`)
const pair = new Map()
for (const e of edges) {
  if (e.type !== 'prereq' || e.status !== 'accepted') continue
  const a = idx.get(e.from), b = idx.get(e.to); if (a == null || b == null) continue
  const ga = groupOf(nodes[a].disciplines), gb = groupOf(nodes[b].disciplines)
  if (ga === gb) continue
  const k = `${ga}→${gb}`
  pair.set(k, (pair.get(k) ?? 0) + 1)
}
for (const [k, v] of [...pair].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
  const [a, b] = k.split('→')
  L(`  ${String(v).padStart(4)}  ${groupName.get(a) ?? a} → ${groupName.get(b) ?? b}`)
}
L(`  跨门类边合计 ${[...pair.values()].reduce((a, b) => a + b, 0)} / 总 prereq ${edges.filter(e => e.type === 'prereq' && e.status === 'accepted').length}`)

// ── ⑨ 每门课程的"分叉度"（出度分布 / 叶比例）──
L(`\n## ⑨ 分叉与末端（课程内：平均出度、叶占比）`)
const fork = rows.map(r => {
  const ms = membersOf.get(r.c.id) ?? []
  const outs = ms.map(m => adj[idx.get(m)].length)
  const lv = ms.filter(m => !adj[idx.get(m)].length).length
  return { name: r.c.name, n: r.n, avgOut: outs.reduce((a, b) => a + b, 0) / Math.max(1, ms.length), leafPct: (lv / Math.max(1, ms.length)) * 100 }
})
L(`  全局平均出度 ${(edges.filter(e => e.type === 'prereq' && e.status === 'accepted').length / N).toFixed(2)}`)
L(`  「一条线」课程（平均出度 ≤ 1.05，基本是线性链）: ${fork.filter(f => f.avgOut <= 1.05).length} 门`)
for (const f of fork.filter(f => f.avgOut <= 1.05).slice(0, 12)) L(`      ${f.n} 点 平均出度 ${f.avgOut.toFixed(2)}  ${f.name}`)
L(`  全叶课程（100% 末端）: ${fork.filter(f => f.leafPct === 100).length} 门`)

// ── ⑩ K12 学段覆盖（哪些门类还没有 K12 入口）──
L(`\n## ⑩ K12 学段覆盖矩阵（每门类：有哪几个学段的课）`)
for (const g of disc.groups.map(x => x.code)) {
  const cs = courses.filter(c => groupOf(c.disciplines) === g)
  const bys = { primary: 0, middle: 0, high_school: 0, undergrad: 0 }
  for (const c of cs) bys[c.stage] = (bys[c.stage] ?? 0) + 1
  L(`  ${(groupName.get(g) ?? g).padEnd(4)} 小学 ${bys.primary} · 初中 ${bys.middle} · 高中 ${bys.high_school} · 本科 ${bys.undergrad}${bys.primary + bys.middle + bys.high_school === 0 ? '   ⚠ 无 K12 入口（本科课挂在别的门类下）' : ''}`)
}

mkdirSync(join(root, 'node_modules/.cache'), { recursive: true })
writeFileSync(join(root, 'node_modules/.cache/structure-audit.txt'), out, 'utf8')
console.log(`ok -> node_modules/.cache/structure-audit.txt  根 ${roots.length} · 叶 ${leaves.length} · 尖刺 ${spikes.length} · 瓶颈 ${hot.length} · 薄专业类 ${thin.length}`)
