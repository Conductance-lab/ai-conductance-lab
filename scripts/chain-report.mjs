#!/usr/bin/env node
// 课程内结构报表（只读）：node scripts/chain-report.mjs [课程名 或 --list]
// 用途：线性链治理前先看清一门课的课内边 —— 哪些是「真依赖」，哪些只是「章节顺序」。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const R = p => JSON.parse(readFileSync(join(root, p), 'utf8'))
const nodes = R('data/nodes.json'), edges = R('data/edges.json').edges, courses = R('data/courses.json').courses
const cs = new Map(courses.map(c => [c.id, c]))
const idx = new Map(nodes.map((n, i) => [n.id, i]))
const N = nodes.length
const adj = Array.from({ length: N }, () => []), preds = Array.from({ length: N }, () => []), ind = new Int32Array(N)
for (const e of edges) { if (e.type !== 'prereq' || e.status !== 'accepted') continue
  const a = idx.get(e.from), b = idx.get(e.to); if (a == null || b == null) continue; adj[a].push(b); preds[b].push(a); ind[b]++ }
const ord = [], dep = new Int32Array(N)
for (let i = 0; i < N; i++) if (!ind[i]) ord.push(i)
for (let h = 0; h < ord.length; h++) { const u = ord[h]; for (const v of adj[u]) { if (dep[u] + 1 > dep[v]) dep[v] = dep[u] + 1; if (--ind[v] === 0) ord.push(v) } }
const nm = i => nodes[i].name
const members = new Map(courses.map(c => [c.id, []]))
for (const n of nodes) for (const c of n.courses ?? []) members.get(c)?.push(n.id)

const rows = courses.map(c => {
  const ms = members.get(c.id) ?? []
  const S = new Set(ms.map(id => idx.get(id)))
  const ds = ms.map(m => dep[idx.get(m)])
  // 课内最长链（hops）：只在课程自身的诱导子图上 DP。
  // ★ 用「平均出度」判线性链是错的：放射状课程（1 个枢纽挂 N 个并列分支）
  //   因叶子多会把均值拉低，被误判成线性链（例：轻工技术）。
  const inDeg = new Map([...S].map(i => [i, 0]))
  for (const u of S) for (const v of adj[u]) if (S.has(v)) inDeg.set(v, inDeg.get(v) + 1)
  const q = [...S].filter(i => inDeg.get(i) === 0).sort((a, b) => dep[a] - dep[b])
  const h = new Map([...S].map(i => [i, 0]))
  for (let k = 0; k < q.length; k++) {
    const u = q[k]
    for (const v of adj[u]) if (S.has(v)) { if (h.get(u) + 1 > h.get(v)) h.set(v, h.get(u) + 1); inDeg.set(v, inDeg.get(v) - 1); if (inDeg.get(v) === 0) q.push(v) }
  }
  const chain = Math.max(0, ...h.values())
  let inEdges = 0
  for (const u of S) for (const v of adj[u]) if (S.has(v)) inEdges++
  return { c, n: ms.length, chain, inEdges, lo: Math.min(...ds), hi: Math.max(...ds) }
})
const arg = process.argv[2]
if (!arg || arg === '--list') {
  console.log('课内最长链 ≥6 跳的课程（这类才可能是「章节顺序被当成依赖」；按链长降序）：')
  for (const r of rows.filter(r => r.chain >= 6).sort((a, b) => b.chain - a.chain))
    console.log(`  链 ${String(r.chain).padStart(2)} 跳 · ${String(r.n).padStart(3)} 点 · 课内边 ${String(r.inEdges).padStart(3)} · d${r.lo}~${r.hi}  ${r.c.name}  (${r.c.id})`)
  console.log(`\n（对照）总课程 ${rows.length} · 链≥6 的 ${rows.filter(r => r.chain >= 6).length} 门 · 链≥10 的 ${rows.filter(r => r.chain >= 10).length} 门`)
  process.exit(0)
}
const row = rows.find(r => r.c.name === arg || r.c.id === arg)
if (!row) { console.error(`找不到课程：${arg}`); process.exit(1) }
const ms = members.get(row.c.id).slice().sort((a, b) => dep[idx.get(a)] - dep[idx.get(b)] || nm(idx.get(a)).localeCompare(nm(idx.get(b))))
const inSet = new Set(ms.map(m => idx.get(m)))
console.log(`\n【${row.c.name}】${row.n} 点 · 课内最长链 ${row.chain} 跳（${row.inEdges} 条课内边）· d${row.lo}~${row.hi} · ${row.c.stage}`)
for (const m of ms) {
  const i = idx.get(m)
  const kids = adj[i].filter(k => inSet.has(k))
  const ext = adj[i].filter(k => !inSet.has(k))
  console.log(`  d${String(dep[i]).padStart(2)}  ${nm(i)}`)
  if (kids.length) console.log(`         └─课内→ ${kids.map(k => nm(k)).join(' / ')}`)
  if (ext.length) console.log(`         └─课外→ ${ext.map(k => `${nm(k)}[${(nodes[k].courses ?? []).map(c => cs.get(c)?.name).join(',')}]`).join(' / ')}`)
}
