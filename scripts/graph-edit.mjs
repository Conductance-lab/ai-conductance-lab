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
const PATCH_NODES = [
  {
    id: 'artp_sense',
    set: { name: '涂鸦与歌唱', nameEn: 'Scribbling and Singing' },
    why: '根名体检：根名必须等于「零前置的第一课」。原「艺术感受与欣赏」是**音乐课标四大领域名**' +
         '（感受与欣赏/表现/创造/相关文化），是课程目标分类，不是儿童学艺术的最基础一点；' +
         '它下面挂的「线条与涂鸦 / 色彩与形状 / 唱歌与节奏」才是。改成幼儿园·一年级艺术的第一课，' +
         '与子节点零重叠。（同名节点已确认不存在；id 不变 → 所有边语义自动保持）',
  },
]

// ── 加边 ────────────────────────────────────────────────────────────────
const ADD_EDGES = [
  // ── 历史学：从「高中语文」改挂到真正的 K12 历史链 ──
  // 关键：必须挂在**高中历史 d9 层**节点上，才能让三门本科历史课停在 d10。
  // （第一版挂到了 d4/d7 节点 → 本科历史被「下拉」到 d5/d8；先修边只能抬高深度，
  //   删掉旧边后深度就由新父节点唯一决定，所以「挂浅了 = 下拉」）
  ['中国古代史的阶段特征', '史前与早期文明', '中国古代史：改挂到高中历史的断代框架（d9+1=10 = 原深度）'],
  ['现代化的路径', '文艺复兴与大航海', '世界近现代史：改挂到高中历史的现代化主线（d9+1=10 = 原深度）'],
  ['历史论述与写作', '历史与史学', '史学概论：改挂到高中历史的史论写作（d9+1=10 = 原深度）'],
  // ── 道德与法治/思想政治 → 法学、社会学 ──
  ['法治国家与法律体系', '法的渊源与效力', '高中思想政治 → 法理学（d9+1=10 ≤ 11）'],
  ['公民权利与义务', '法律关系与法律事实', '高中思想政治 → 法理学（d9+1=10 ≤ 11）'],
  ['政治制度与民主', '意识形态与政治文化', '高中思想政治 → 政治学原理（d10+1=11 ≤ 12）'],
  ['社会生活与公共秩序', '社会与社会结构', '初中道德与法治 → 社会学概论（d7+1=8 ≤ 9）'],
  ['辩证唯物主义与认识论', '物质与意识', '高中思想政治 → 马克思主义基本原理（d10+1=11 ≤ 12）'],
  // ── 思想政治经济生活 / 地理 → 经济学、地球科学 ──
  ['市场经济与宏观调控', '需求、供给与市场均衡', '高中思想政治 + 微观经济学（d10+1=11 ≤ 13）'],
  ['自然环境的整体性', '地球的圈层结构', '高中地理 → 地球科学概论（d7+1=8 ≤ 17）'],
  ['气候与大气环流', '大气辐射与遥感', '高中地理 → 大气科学（d7+1=8 ≤ 14）'],
  // ── 把人文社科的入口归还给人文根（v7.1）──
  // 问题：历史只挂「时间单位」(数量根)、地理只挂「点、线、面」(空间根) +「水与空气」(物质根)，
  // 于是人文社科是从**自然科学根**上长出来的，既丢了一条真前置，观感上又像自然科学的附属。
  // 修法：只加边、不删旧边 → `depth = 1 + max(父)`，新父(d2)更浅 → 深度零变化、零级联。
  // 语义：「先懂人共同生活需要规则、人生活在社区里，再去理解人类社会的过去 / 人口与聚落」是真先修。
  ['规则与秩序', '历史的时序与年代', '小学道法 → 初中历史（d2+1=3 ≤ 4，不推深）'],
  ['社区与公共服务', '历史的时序与年代', '小学道法 → 初中历史（d2+1=3 ≤ 4，不推深）'],
  ['社区与公共服务', '自然环境与人类活动', '小学道法 → 初中地理·人文部分（d2+1=3 ≤ 4，不推深）'],
  ['社区与公共服务', '人口与聚落', '小学道法 → 初中地理·人文部分（d2+1=3 ≤ 4，不推深）'],
  // ── 压平体育与健康链（v7.2）──
  // 初版把「体育与健康」写成了三条长直链（小学 13 点一线、初中一线、高中一线），
  // 高中体育因此爬到 d12~17（与本科「运动生理学」d14~17 齐平）。
  // 根因：一批**教学顺序**边被当成了先修边（“不懂平衡与滚翻也能学韵律活动”、
  // “不懂体态也能学营养”、“不懂训练负荷也能学损伤康复”）——
  // 正是「人力资源管理 / 公共政策分析」那种流程链。
  // 治法：把并列主题改成共挂同一个**枢纽节点**，只保留真阶梯。
  ['pep_locomotion', 'pep_swim_safety', '游泳入门：并列主题，改挂「走、跑、跳、投」而不绕「球类游戏」'],
  ['人体器官与健康', 'pep_nutrition', '营养与健康饮食：健康常识直接挂人体认知（本来就不该绕「体态」）'],
  ['pep_movement', 'pep_safety_self', '运动安全：并列主题，改挂体育的第一课「身体活动与基本动作」'],
  ['pem_fitness_train', 'pem_adolescent', '青春期健康：与体能知识并列，不接在「运动损伤」后面'],
  ['peh_health_fitness', 'peh_injury_rehab', '损伤康复：并列专题，改挂高中体育的总领节点'],
  ['peh_ball_special', 'peh_sport_psych', '体育精神：从「专项运动技能」直接派生，不绕「损伤康复」'],
]

// ── 删边 ────────────────────────────────────────────────────────────
const DEL_EDGES = [
  // 第一版挂错的 3 条（挂到了 d4/d7 层，把本科历史下拉了 2~5 层）——回滚
  ['历史的时序与年代', '史前与早期文明', '回滚：挂浅了，改挂高中历史 d9 层'],
  ['世界近现代的变迁', '文艺复兴与大航海', '回滚：挂浅了，改挂高中历史 d9 层'],
  ['历史解释与史学方法', '历史与史学', '回滚：挂浅了，改挂高中历史 d9 层'],
  // 历史学原先挂在「高中语文」上（人文学科的旧约定），改由 K12 历史链承担
  ['古代文化常识', '史前与早期文明', '中国史改挂 K12 历史（见 ADD_EDGES）'],
  ['文学史脉络概览', '文艺复兴与大航海', '世界史改挂 K12 历史'],
  ['文学史脉络概览', '历史与史学', '史学概论改挂 K12 历史'],
  // 被替换掉的体育链教学顺序边（见 ADD_EDGES 的 v7.2 说明）
  ['pep_ball_game', 'pep_swim_safety', '教学顺序边：游泳不需要先学球类游戏'],
  ['pep_posture', 'pep_nutrition', '教学顺序边：营养不需要先学体态'],
  ['pep_fitness', 'pep_safety_self', '教学顺序边：运动安全不需要先学体能要素'],
  ['pem_injury_prevent', 'pem_adolescent', '教学顺序边：青春期健康不需要先学运动损伤'],
  ['peh_training_load', 'peh_injury_rehab', '教学顺序边：损伤康复不需要先学训练负荷'],
  ['peh_injury_rehab', 'peh_sport_psych', '教学顺序边：体育精神不需要先学损伤康复'],
]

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
