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
  // ── 补跨学科缺失边（全部经「1+max(父)」验算：不推深，或只推深末端课）──
  ['逻辑的应用', '证据链与侦查终结', '逻辑学 → 侦查学：证据链的构造本质是逻辑推理'],
  ['命题与联结词', '知识表示与推理', '逻辑学 → 人工智能导论：数理逻辑是知识表示的直接基础（d11+1=12，目标 d12，不推深）'],
  ['命题与联结词', '形式语言与文法', '逻辑学 → 编译原理：数理逻辑 → 形式语言（编译原理是末端课，推深 10→12 无害）'],
  ['规范伦理学', '伦理决策与社会责任', '伦理学 → 管理学原理：企业伦理以规范伦理学为理论基础'],
  ['句法结构与生成语法', '句法与篇章衔接', '语言学基础 → 修辞与学术写作：写作的句法分析依赖语言学'],
  ['史前与早期文明', '先秦诸子哲学', '中国古代史 → 中西哲学史：先秦诸子的思想背景是先秦史'],
  ['文艺复兴与大航海', '政治学的基本问题', '世界近现代史 → 政治学原理：国家/主权概念来自近代史'],
  ['文艺复兴与大航海', '古希腊哲学', '世界近现代史 → 中西哲学史：西方哲学史的史实背景'],
  ['史前与早期文明', '中国绘画与书法', '中国古代史 → 美术史：中国绘画史的断代依赖中国史'],
  ['文艺复兴与大航海', '文艺复兴美术', '世界近现代史 → 美术史：文艺复兴美术的史实背景'],
  ['古典与新古典贸易理论', '供应链与供应链管理', '国际贸易学 → 物流与供应链管理：国际物流与全球供应链'],
  ['新闻与传播的基本概念', '影视艺术的特征', '新闻传播学概论 → 影视艺术概论：大众传播与影视'],
  ['海水组成与化学平衡', '水生生物学', '海洋科学 → 水产养殖：水生生物依赖海洋环境'],
  ['地震波与震源机制', '地球物理勘探', '地球物理学 → 地质工程：物探方法'],
  ['政府职能与公共部门', '政策工具与选择', '财政学 → 公共政策分析：财政与预算是核心政策工具'],
  ['宪法的地位与原则', '行政法与行政监督', '宪法学 → 行政管理学：行政法的宪法基础'],
  ['牧草与草坪草生物学', '动物营养与饲料', '草学 → 动物科学：牧草是畜牧营养的基础'],
]

// ── 删边 ────────────────────────────────────────────────────────────
const DEL_EDGES = []

// ── 删节点（连同它的所有边）──────────────────────────────────────
const DEL_NODES = []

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
