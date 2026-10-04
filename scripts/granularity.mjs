#!/usr/bin/env node
// 颗粒度与密度诊断：node scripts/granularity.mjs [--full]
//
// 回答两个问题：
//   ① 粒度过粗 —— 某个节点其实是一章/一门课，而不是一个「可独立讲授、可单独命题」的知识点
//   ② 密度不足 —— 一门课的知识点数远低于它的重要性（下游闭包）
//
// 判据与分层策略见 docs/00-数据契约与架构设计.md 第 9 节。
// 完整报告写入 node_modules/.cache/granularity.txt，终端只打印摘要（--full 打印全部）。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SUBJECT_NAME, NAME_MAX_CN, cnLen, THIN_COURSE, TIER_GOAL, tierOf as tierOfByClosure, isCourseLike, tierOfCourse, K12_CORE } from './granularity-rules.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => JSON.parse(readFileSync(join(root, p), 'utf8'))

const nodes = read('data/nodes.json')
const courses = read('data/courses.json').courses
const edges = read('data/edges.json').edges

// ── 图：深度（最长路径）+ 下游传递闭包 ──
const idx = new Map(nodes.map((n, i) => [n.id, i]))
const N = nodes.length
const adj = Array.from({ length: N }, () => [])
const indeg = new Int32Array(N)
for (const e of edges) {
  if (e.type !== 'prereq' || e.status !== 'accepted') continue
  const a = idx.get(e.from)
  const b = idx.get(e.to)
  if (a === undefined || b === undefined) continue
  adj[a].push(b)
  indeg[b]++
}
const order = []
const depth = new Int32Array(N)
for (let i = 0; i < N; i++) if (!indeg[i]) order.push(i)
for (let h = 0; h < order.length; h++) {
  const u = order[h]
  for (const v of adj[u]) {
    if (depth[u] + 1 > depth[v]) depth[v] = depth[u] + 1
    if (--indeg[v] === 0) order.push(v)
  }
}
const desc = new Array(N)
const closure = new Int32Array(N)
for (let i = order.length - 1; i >= 0; i--) {
  const u = order[i]
  const s = new Set()
  for (const v of adj[u]) {
    s.add(v)
    for (const w of desc[v]) s.add(w)
  }
  desc[u] = s
  closure[u] = s.size
}

// ── 课程维度 ──
const members = new Map(courses.map(c => [c.id, []]))
for (const nd of nodes) for (const c of nd.courses ?? []) members.get(c)?.push(nd)

const stat = (list, fn) => (list.length ? fn(...list) : 0)
const rows = courses.map(c => {
  const ms = members.get(c.id) ?? []
  const dep = ms.map(m => depth[idx.get(m.id)])
  const clo = ms.map(m => closure[idx.get(m.id)])
  return {
    id: c.id,
    name: c.name,
    stage: c.stage,
    n: ms.length,
    lo: stat(dep, Math.min),
    hi: stat(dep, Math.max),
    closure: stat(clo, Math.max),
  }
})
// 分层：按课程内节点的最大下游闭包判定；K12 语文/数学/英语有「至少 T2」的保底
const tierOf = r => tierOfCourse(r.closure, r.stage, r.name)
const isFloored = r => tierOf(r) !== tierOfByClosure(r.closure)

// ── 颗粒度信号 ──
const courseNameById = new Map(courses.map(c => [c.id, c.name]))
const memberCount = new Map()
for (const nd of nodes) for (const c of nd.courses ?? []) memberCount.set(c, (memberCount.get(c) ?? 0) + 1)

const signals = { A: [], B: [], C: [], D: [], E: [] }
for (const nd of nodes) {
  const cs = nd.courses ?? []
  const solo = cs.filter(c => memberCount.get(c) === 1)
  if (solo.length) {
    signals.A.push({ id: nd.id, name: nd.name, detail: `课程「${courseNameById.get(solo[0])}」只有它 1 个知识点` })
  }
  if (SUBJECT_NAME.test(nd.name)) {
    signals.B.push({ id: nd.id, name: nd.name, detail: '名字是学科名（XX学）' })
  }
  if (isCourseLike(nd.name)) {
    signals.E.push({ id: nd.id, name: nd.name, detail: '名字带「基础/概论」等课名式后缀' })
  }
  if (cnLen(nd.name) > NAME_MAX_CN) {
    signals.C.push({ id: nd.id, name: nd.name, detail: `${cnLen(nd.name)} 汉字` })
  }
  for (const c of cs) {
    const cn = courseNameById.get(c) ?? ''
    // 只有「点名严格等于课名」才算信号。「心理学导论与研究方法」vs 课程「心理学」是合格的
    // 总论节点（比课名更具体），不算——判据要避免这种前缀式假阳性。
    if (cn && cn === nd.name) {
      signals.D.push({ id: nd.id, name: nd.name, detail: `与课程名「${cn}」完全相同` })
    }
  }
}
const uniqById = arr => [...new Map(arr.map(x => [x.id, x])).values()]
const suspects = uniqById([...signals.A, ...signals.B, ...signals.C, ...signals.D, ...signals.E])

// ── 报告 ──
const pct = (a, b) => `${((a / b) * 100).toFixed(1)}%`
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
let leafCount = 0
for (let i = 0; i < N; i++) if (!adj[i].length) leafCount++
let out = ''
out += `# 颗粒度与密度诊断（${new Date().toISOString().slice(0, 10)}）\n`
out += `节点 ${N} · 课程 ${courses.length} · maxDepth ${Math.max(...depth)} · 叶 ${leafCount}\n`
out += `\n## 颗粒度信号\n`
out += `A 课程唯一成员 ${uniqById(signals.A).length} · B 学科名 ${uniqById(signals.B).length} · C 超长名(>${NAME_MAX_CN} 汉字) ${uniqById(signals.C).length} · D 与课名重合 ${uniqById(signals.D).length} · E 课名式后缀 ${uniqById(signals.E).length}\n`
out += `合并去重需复查：${suspects.length} 个（${pct(suspects.length, N)}）\n`
for (const [key, title, list] of [
  ['A', '课程唯一成员（整门课压成 1 个点）', signals.A],
  ['B', '名字是学科名（应改成真知识点）', signals.B],
  ['C', `超长名（>${NAME_MAX_CN} 汉字）`, signals.C],
  ['D', '点名与课程名重合', signals.D],
  ['E', '课名式后缀（基础/概论/导论…）', signals.E],
]) {
  const u = uniqById(list).sort(byName)
  out += `\n### ${key}. ${title} — ${u.length} 个\n`
  for (const x of u) out += `${x.name}\t(${x.id})\t${x.detail}\n`
}

out += `\n## 密度分层（按课程内节点的最大下游闭包）\n`
out += `层  目标           课程数  点数中位  点数范围\n`
for (const t of ['T1', 'T2', 'T3', 'T4']) {
  const g = rows.filter(r => tierOf(r) === t)
  const ns = g.map(r => r.n).sort((a, b) => a - b)
  out += `${t}  ${TIER_GOAL[t].desc.padEnd(22)} ${String(g.length).padStart(4)}  ${String(ns[Math.floor(ns.length / 2)] ?? 0).padStart(6)}  ${ns[0] ?? 0}~${ns[ns.length - 1] ?? 0}\n`
}
out += `\n### 各层明细（点数升序）\n`
out += `层\t点数\t深度\t下游\t学段\t课程\n`
for (const r of [...rows].sort((a, b) => a.n - b.n)) {
  const mark = isFloored(r) ? '\t← K12 主科保底' : ''
  out += `${tierOf(r)}\t${r.n}\t${r.lo}~${r.hi}\t${r.closure}\t${r.stage}\t${r.name}${mark}\n`
}

out += `\n## 优先拆分队列（未达目标下限的课程，按下游闭包降序）\n`
const queue = rows
  .filter(r => r.n < TIER_GOAL[tierOf(r)].min)
  .sort((a, b) => b.closure - a.closure)
for (const r of queue) {
  const need = TIER_GOAL[tierOf(r)].min - r.n
  out += `${r.name}\t${r.n} 点（缺 ${need}）/ 下游 ${r.closure}\t目标 ${TIER_GOAL[tierOf(r)].desc}\n`
}

mkdirSync(join(root, 'node_modules/.cache'), { recursive: true })
writeFileSync(join(root, 'node_modules/.cache/granularity.txt'), out, 'utf8')

// ── 终端摘要 ──
console.log(`颗粒度：A ${uniqById(signals.A).length} · B ${uniqById(signals.B).length} · C ${uniqById(signals.C).length} · D ${uniqById(signals.D).length} · E ${uniqById(signals.E).length} → 合并 ${suspects.length} 个（${pct(suspects.length, N)}）`)
console.log(`密度：` + ['T1', 'T2', 'T3', 'T4'].map(t => {
  const g = rows.filter(r => tierOf(r) === t)
  return `${t} ${g.length} 门（中位 ${(g.map(r => r.n).sort((a, b) => a - b)[Math.floor(g.length / 2)] ?? 0)} 点）`
}).join(' · '))
if (queue.length) {
  console.log(`\n优先拆分队列（${queue.length} 门）:`)
  for (const r of queue.slice(0, process.argv.includes('--full') ? queue.length : 12)) {
    console.log(`  ${tierOf(r)}  ${r.name}  ${r.n} 点 / 下游 ${r.closure}  → ${TIER_GOAL[tierOf(r)].desc}`)
  }
}
const showAll = process.argv.includes('--full')
const floored = rows.filter(isFloored)
if (floored.length) {
  console.log(`\nK12 主科保底（${K12_CORE.source}，非本科 → 至少 T2）命中 ${floored.length} 门:`)
  for (const r of floored.sort((a, b) => b.closure - a.closure))
    console.log(`  ${r.stage.padEnd(11)} ${r.name}  ${r.n} 点 / 下游 ${r.closure}（闭包判定为 ${tierOfByClosure(r.closure)}）`)
}
const head = uniqById(signals.B).sort(byName)
if (head.length) {
  console.log(`\n待改名的「学科名」节点 ${head.length} 个:`)
  for (const x of head.slice(0, showAll ? head.length : 10)) console.log(`  · ${x.name}  (${x.id})`)
  if (!showAll && head.length > 10) console.log(`  …其余 ${head.length - 10} 个见 node_modules/.cache/granularity.txt`)
}
console.log(`\n完整报告：node_modules/.cache/granularity.txt`)
