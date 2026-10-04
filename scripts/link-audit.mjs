#!/usr/bin/env node
// 跨课程/跨学科连接审计（只读）：node scripts/link-audit.mjs → node_modules/.cache/link-audit.txt
// 目的：找出「应该有却没有」的先修连接 —— 用「孤岛」而不是靠人想起来。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const R = p => JSON.parse(readFileSync(join(root, p), 'utf8'))
const nodes = R('data/nodes.json'), courses = R('data/courses.json').courses, edges = R('data/edges.json').edges, disc = R('data/disciplines.json')

const idx = new Map(nodes.map((n, i) => [n.id, i]))
const N = nodes.length
const adj = Array.from({ length: N }, () => []), preds = Array.from({ length: N }, () => []), ind = new Int32Array(N)
for (const e of edges) {
  if (e.type !== 'prereq' || e.status !== 'accepted') continue
  const a = idx.get(e.from), b = idx.get(e.to); if (a == null || b == null) continue
  adj[a].push(b); preds[b].push(a); ind[b]++
}
const ord = [], dep = new Int32Array(N)
for (let i = 0; i < N; i++) if (!ind[i]) ord.push(i)
for (let h = 0; h < ord.length; h++) { const u = ord[h]; for (const v of adj[u]) { if (dep[u] + 1 > dep[v]) dep[v] = dep[u] + 1; if (--ind[v] === 0) ord.push(v) } }

const groupName = new Map(disc.groups.map(g => [g.code, g.name]))
const subjGroup = new Map(disc.subjects.map(s => [s.id, s.group]))
const groupOf = ds => subjGroup.get((ds ?? [])[0]) ?? (ds ?? ['??'])[0].slice(0, 2)
const cname = new Map(courses.map(c => [c.id, c.name]))
const members = new Map(courses.map(c => [c.id, []]))
for (const n of nodes) for (const c of n.courses ?? []) members.get(c)?.push(n.id)

const courseSet = new Map(courses.map(c => [c.id, new Set(members.get(c.id))]))

// ── ① 每门课的跨课连接（入/出）──
const rows = courses.map(c => {
  const S = courseSet.get(c.id)
  let out = 0, inn = 0, outSet = new Set(), inSet = new Set()
  for (const id of S) {
    const i = idx.get(id)
    for (const v of adj[i]) if (!S.has(nodes[v].id)) { out++; outSet.add(cname.get(nodes[v].courses?.[0])) }
    for (const p of preds[i]) if (!S.has(nodes[p].id)) { inn++; inSet.add(cname.get(nodes[p].courses?.[0])) }
  }
  return { c, n: S.size, out, inn, outSet, inSet }
})

let out = ''
const L = s => { out += s + '\n' }
L(`# 跨课程连接审计（${new Date().toISOString().slice(0, 10)}）`)
L(`课程 ${courses.length} · 节点 ${N} · prereq 边 ${edges.filter(e => e.type === 'prereq' && e.status === 'accepted').length}`)

// ── ② 孤岛课程（无任何跨课前置连接；primary 除外）──
// 学术上「基础课」可以天然无入边，但**出边**无论如何都该有（否则它对别人没用）。
const islandsOut = rows.filter(r => r.out === 0)
const islandsBoth = rows.filter(r => r.out === 0 && r.inn === 0)
L(`\n## ① 出度孤岛：没有任何跨课**出边**（它对别的课毫无贡献 → 可疑）`)
L(`共 ${islandsOut.length} / ${courses.length} 门`)
for (const r of islandsOut.sort((a, b) => a.c.stage.localeCompare(b.c.stage) || a.n - b.n))
  L(`  ${r.c.stage.padEnd(11)} ${String(r.n).padStart(3)} 点  ${r.c.name}  (${r.c.id})`)

L(`\n## ② 完全孤岛：入边与出边都为 0`)
L(`共 ${islandsBoth.length} 门`)
for (const r of islandsBoth.sort((a, b) => b.n - a.n))
  L(`  ${r.c.stage.padEnd(11)} ${String(r.n).padStart(3)} 点  ${r.c.name}`)

// ── ③ 门类 × 门类 连接矩阵 ──
const groups = disc.groups.map(g => g.code)
const mat = new Map()
for (const g of groups) for (const h of groups) mat.set(`${g}|${h}`, 0)
let cross = 0
for (const e of edges) {
  if (e.type !== 'prereq' || e.status !== 'accepted') continue
  const a = idx.get(e.from), b = idx.get(e.to); if (a == null || b == null) continue
  const ga = groupOf(nodes[a].disciplines), gb = groupOf(nodes[b].disciplines)
  if (ga === gb) continue
  mat.set(`${ga}|${gb}`, (mat.get(`${ga}|${gb}`) ?? 0) + 1)
  cross++
}
L(`\n## ③ 门类连接矩阵（行=前序门类 → 列=后继门类；对角线不算）`)
L(`跨门类边合计 ${cross} 条`)
L(`        ${groups.map(g => groupName.get(g).padEnd(4)).join('')}`)
for (const g of groups) {
  const cells = groups.map(h => (g === h ? ' -  ' : String(mat.get(`${g}|${h}`)).padStart(4) + ' '))
  L(`${groupName.get(g).padEnd(4)}  ${cells.join('')}`)
}
L(`\n### 完全无连接的门类配对（双向皆 0）—— 逐个问「真该独立吗」`)
const pairs = []
for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
  const a = groups[i], b = groups[j]
  if ((mat.get(`${a}|${b}`) ?? 0) + (mat.get(`${b}|${a}`) ?? 0) === 0) pairs.push(`${groupName.get(a)} ✕ ${groupName.get(b)}`)
}
L(`${pairs.length} 对：${pairs.join(' · ')}`)

// ── ④ 弱连接门类（对外连接 < 3 条）──
L(`\n## ④ 弱连接门类（对外总连接 < 5 条）`)
for (const g of groups) {
  let t = 0
  for (const h of groups) if (g !== h) t += (mat.get(`${g}|${h}`) ?? 0) + (mat.get(`${h}|${g}`) ?? 0)
  const cs = courses.filter(c => groupOf(c.disciplines) === g)
  if (t < 5) L(`  ${groupName.get(g)}：对外 ${t} 条 · ${cs.length} 门课`)
}

// ── ⑤ 出边最多的「跨课贡献者」（说明它们已是其他学科的地基）──
L(`\n## ⑤ 跨课出边最多的课程（top 20，已有地基地位）`)
for (const r of [...rows].sort((a, b) => b.out - a.out).slice(0, 20))
  L(`  出 ${String(r.out).padStart(4)} · 入 ${String(r.inn).padStart(4)} · ${r.c.name} → ${[...r.outSet].filter(Boolean).slice(0, 5).join('/')}`)

mkdirSync(join(root, 'node_modules/.cache'), { recursive: true })
writeFileSync(join(root, 'node_modules/.cache/link-audit.txt'), out, 'utf8')
console.log(`ok -> node_modules/.cache/link-audit.txt  出度孤岛 ${islandsOut.length} · 完全孤岛 ${islandsBoth.length} · 跨门类边 ${cross} · 无连接配对 ${pairs.length}`)
