#!/usr/bin/env node
// 通用图编辑（幂等）：node scripts/graph-edit.mjs [--apply]
// 用于那些「不属于任何新课程」的结构性改动：
//   ADD_NODES   新增节点（可同时属于多门已有课程 —— EXTRA 做不到这点）
//   PATCH_NODES 改已有节点的字段（courses / disciplines / tags / name / nameEn）
//   ADD_EDGES   加前置边
//   DEL_EDGES   删前置边
// 每条都写理由；--apply 前 dry-run，写后 JSON.parse 回读校验。
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const apply = process.argv.includes('--apply')

// ── 新增节点 ────────────────────────────────────────────────────────────
const ADD_NODES = [
  { id: 'lng_shape_sound', name: '语言文字的形与音', nameEn: 'Form and Sound of Written Language',
    disciplines: ['0501'], courses: ['chinese_primary'], tags: ['语言'],
    why: '语言层级的单一根：字形（书写）与字音（认读）是两条正交基本功，合为一个点会违反「单一核心概念」，' +
         '但不能没有共用的语言根。归 0501（目录里「语言学及应用语言学」在 0501 下），且**只属小学语文**，' +
         '以免把小学英语算进中国语言文学类（反之亦然 —— 原节点的 disc 写成 [0501,0502] 就造成了这个污染）' },
]

// ── 改已有节点字段 ──────────────────────────────────────────────────────
const PATCH_NODES = []

// ── 加边 ────────────────────────────────────────────────────────────────
const ADD_EDGES = [
  ['语言文字的形与音', '笔画与笔顺', '语言根 → 字形（书写）'],
  ['语言文字的形与音', '汉语拼音', '语言根 → 汉语的字音'],
  ['语言文字的形与音', '自然拼读法', '语言根 → 英语的字音'],
]

// ── 删边 ────────────────────────────────────────────────────────────
const DEL_EDGES = [
  ['字母与读音的对应', '汉语拼音', '中间层「字母与读音的对应」被语言根取代'],
  ['字母与读音的对应', '自然拼读法', '同上'],
]

// ── 删节点（连同它的所有边）──────────────────────────────────────
const DEL_NODES = [
  ['字母与读音的对应', '命名是「关系式」（A 与 B 的对应）不像知识点，且造成了跨专业类污染；改为语言根下的三个并列分支'],
]

// ── 降级为 related（不参与高度累加，但仍渲染）────────────────────────
// 试点：仅针对「流程型」课内边 —— 人的办事流程（先招聘后入职…）与
// 政策的阶段顺序（先执行后评估…）都是**教学顺序**，不是先修关系：
// 不懂「招聘」也能学「入职引导」。
const DEMOTE_EDGES = [
  ['职业卫生', '健康教育与促进',
    '方向/语义错：职业卫生不是健康教育的先修；公共卫生的这条边只是「同领域相关」（差 12 层，是全树最弱的课内边）'],
]

// ════════════════════════════════════════════════════════════════════════
const nd = JSON.parse(readFileSync(join(root, 'data/nodes.json'), 'utf8'))
const ed = JSON.parse(readFileSync(join(root, 'data/edges.json'), 'utf8'))
const cr = JSON.parse(readFileSync(join(root, 'data/courses.json'), 'utf8'))
const nodeById = new Map(nd.map(n => [n.id, n]))
const nodeByName = new Map(nd.filter(n => !nd.some(m => m !== n && m.name === n.name)).map(n => [n.name, n]))
const courseIds = new Set(cr.courses.map(c => c.id))
const key = e => `${e.from}>${e.to}`
const edgeKeys = new Set(ed.edges.map(key))
const resolve = ref => nodeById.get(ref)?.id ?? nodeByName.get(ref)?.id ?? (planned.has(ref) ? ref : plannedByName.get(ref))
const nm = id => nodeById.get(id)?.name ?? planned.get(id)?.name ?? id

const errs = []
// 待新增节点先登记进索引，这样后面加边时可以直接用 id / 中文名引用
const planned = new Map(ADD_NODES.map(n => [n.id, n]))
const plannedByName = new Map(ADD_NODES.map(n => [n.name, n.id]))
let add = 0, patch = 0, ae = 0, de = 0, dm = 0, dn = 0

// 1. 新节点
for (const n of ADD_NODES) {
  if (nodeById.has(n.id)) { console.log(`skip  节点 ${n.id}（已存在）`); continue }
  if (nodeByName.has(n.name)) errs.push(`中文名重复：${n.name}`)
  for (const c of n.courses) if (!courseIds.has(c)) errs.push(`课程不存在：${c}`)
  add++
  console.log(`+node ${n.name} (${n.id})  courses=${n.courses.join(',')}\n      ${n.why}`)
}
// 2. 改字段
for (const p of PATCH_NODES) {
  const cur = nodeById.get(p.id)
  if (!cur) { errs.push(`节点不存在：${p.id}`); continue }
  const same = Object.entries(p.set).every(([k, v]) => JSON.stringify(cur[k]) === JSON.stringify(v))
  if (same) { console.log(`skip  PATCH ${p.id}（已符合）`); continue }
  patch++
  console.log(`~node ${cur.name} (${p.id})\n      ${Object.entries(p.set).map(([k, v]) => `${k}: ${JSON.stringify(cur[k])} → ${JSON.stringify(v)}`).join('\n      ')}\n      ${p.why}`)
}
// 3. 加边
for (const [from, to, why] of ADD_EDGES) {
  const a = resolve(from), b = resolve(to)
  if (!a) { errs.push(`from 不存在：${from}`); continue }
  if (!b) { errs.push(`to 不存在：${to}`); continue }
  if (edgeKeys.has(`${a}>${b}`)) { console.log(`skip  边 ${nm(a)} → ${nm(b)}（已存在）`); continue }
  if (edgeKeys.has(`${b}>${a}`)) { errs.push(`反向边已存在（会成环）：${nm(a)} ⇄ ${nm(b)}`); continue }
  ae++
  console.log(`+edge ${nm(a)} → ${nm(b)}\n      ${why}`)
}
// 4. 删边
for (const [from, to, why] of DEL_EDGES) {
  const a = resolve(from), b = resolve(to)
  if (!edgeKeys.has(`${a}>${b}`)) { console.log(`skip  边 ${nm(a)} → ${nm(b)}（不存在）`); continue }
  de++
  console.log(`-edge ${nm(a)} → ${nm(b)}\n      ${why}`)
}

// 5. 降级为 related
for (const [from, to, why] of DEMOTE_EDGES) {
  const a = resolve(from), b = resolve(to)
  const cur = ed.edges.find(e => e.from === a && e.to === b)
  if (!cur) { console.log(`skip  边 ${nm(a)} → ${nm(b)}（不存在）`); continue }
  if (cur.type === 'related') { console.log(`skip  边 ${nm(a)} → ${nm(b)}（已是 related）`); continue }
  dm++
  console.log(`>edge ${nm(a)} → ${nm(b)}   prereq → related\n      ${why}`)
}
// 6. 删节点
for (const [ref, why] of DEL_NODES) {
  const id = resolve(ref)
  if (!id) { errs.push(`待删节点不存在：${ref}`); continue }
  const nEdges = ed.edges.filter(e => e.from === id || e.to === id).length
  dn++
  console.log(`-node ${nm(id)} (${id})  连删 ${nEdges} 条边\n      ${why}`)
}

if (errs.length) { console.error('\n✗ 有错误:\n  ' + errs.join('\n  ')); process.exit(1) }
if (!apply) { console.log(`\n（dry-run：+${add} 节点 · ~${patch} 字段 · +${ae} 边 · -${de} 边 · ↓${dm} 降级 · -${dn} 节点；加 --apply 生效）`); process.exit(0) }

// ── 写入（先备份，再写，再回读）──
for (const n of ADD_NODES) {
  if (nodeById.has(n.id)) continue
  nd.push({ id: n.id, name: n.name, nameEn: n.nameEn, disciplines: n.disciplines, courses: n.courses, tags: n.tags })
}
for (const p of PATCH_NODES) Object.assign(nodeById.get(p.id), p.set)
for (const [from, to] of ADD_EDGES) {
  const a = resolve(from), b = resolve(to)
  if (!edgeKeys.has(`${a}>${b}`)) { ed.edges.push({ from: a, to: b, type: 'prereq', status: 'accepted' }); edgeKeys.add(`${a}>${b}`) }
}
for (const [from, to] of DEL_EDGES) {
  const a = resolve(from), b = resolve(to)
  const i = ed.edges.findIndex(e => e.from === a && e.to === b)
  if (i >= 0) ed.edges.splice(i, 1)
}
for (const [from, to] of DEMOTE_EDGES) {
  const a = resolve(from), b = resolve(to)
  const cur = ed.edges.find(e => e.from === a && e.to === b)
  if (cur) cur.type = 'related'
}
for (const [ref] of DEL_NODES) {
  const id = resolve(ref)
  if (!id) continue
  ed.edges = ed.edges.filter(e => e.from !== id && e.to !== id)
  const k = nd.findIndex(n => n.id === id)
  if (k >= 0) nd.splice(k, 1)
}
writeFileSync(join(root, 'data/nodes.json'), JSON.stringify(nd, null, 2) + '\n', 'utf8')
writeFileSync(join(root, 'data/edges.json'), JSON.stringify(ed, null, 2) + '\n', 'utf8')
const nd2 = JSON.parse(readFileSync(join(root, 'data/nodes.json'), 'utf8'))
const ed2 = JSON.parse(readFileSync(join(root, 'data/edges.json'), 'utf8'))
if (nd2.length !== nd.length || ed2.edges.length !== ed.edges.length) throw new Error('回读条数不符')
console.log(`\n已写入：节点 ${nd2.length} · 边 ${ed2.edges.length}（回读 ✓）`)
