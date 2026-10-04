#!/usr/bin/env node
// 数据校验：node scripts/validate.mjs
// 检查：骨架完整性、id 唯一与命名、引用闭合、无自环、prereq 无环、枚举合法、重复名。
// 有「错误」时退出码非 0；「警告」只提示。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { SUBJECT_NAME, NAME_MAX_CN, THIN_COURSE, cnLen, isCourseLike } from './granularity-rules.mjs'
import { STAGES, OUT_OF_SCOPE } from './granularity-rules.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = p => JSON.parse(readFileSync(join(root, p), 'utf8'))

const disc = read('data/disciplines.json')
const courseDoc = read('data/courses.json')
const nodes = read('data/nodes.json')
const edges = read('data/edges.json').edges

const errors = []
const warns = []
const err = m => errors.push(m)
const warn = m => warns.push(m)

// ── 1. 骨架 ──
const groupCodes = new Set(disc.groups.map(g => g.code))
const subjIds = new Set(disc.subjects.map(s => s.id))
if (subjIds.size !== disc.subjects.length) err('subjects 有重复 id')
for (const s of disc.subjects) {
  if (!groupCodes.has(s.group)) err(`专业类 ${s.id} 的 group「${s.group}」不存在`)
}
if (disc.subjects.length !== 92) warn(`专业类 ${disc.subjects.length} 个（本科目录应为 92）`)
for (const g of disc.groups) {
  if (!disc.subjects.some(s => s.group === g.code)) warn(`门类 ${g.code} ${g.name} 下没有专业类`)
}

// 旧 id 迁移别名（必须与 src/data.ts 的 DISC_ALIAS 一致）
const ALIAS = { math: '0701', ee: '0807', ice: '0807', control: '0808', cs: '0809' }
const resolveSubj = id => ALIAS[id] ?? id

// ── 2. 节点 ──
const courseIds = new Set(courseDoc.courses.map(c => c.id))
const ids = new Set()
const nameSeen = new Map()
for (const n of nodes) {
  if (!n.id) {
    err(`节点缺 id：${JSON.stringify(n).slice(0, 60)}`)
    continue
  }
  if (ids.has(n.id)) err(`节点 id 重复：${n.id}`)
  ids.add(n.id)
  if (!/^[a-z][a-z0-9_]*$/.test(n.id)) warn(`id 非 snake_case：${n.id}`)
  if (!n.name) err(`${n.id} 缺中文名`)
  if (!n.nameEn) warn(`${n.id} 缺英文名`)
  const ds = n.disciplines ?? []
  if (!ds.length) err(`${n.id} 没有学科`)
  for (const d of ds) if (!subjIds.has(resolveSubj(d))) err(`${n.id} 的学科「${d}」不在骨架里`)
  const cs = n.courses ?? []
  if (!cs.length) err(`${n.id} 没有课程`)
  for (const c of cs) if (!courseIds.has(c)) err(`${n.id} 的课程「${c}」不存在`)
  if (nameSeen.has(n.name)) warn(`中文名重复：${n.name}（${nameSeen.get(n.name)} / ${n.id}）`)
  else nameSeen.set(n.name, n.id)
}

// ── 3. 边 ──
const TYPES = new Set(['prereq', 'related'])
const STATUS = new Set(['proposed', 'accepted', 'rejected'])
const prereq = []
const deg = new Map([...ids].map(i => [i, 0]))
for (const e of edges) {
  if (!ids.has(e.from)) err(`边 from 不存在：${e.from}`)
  if (!ids.has(e.to)) err(`边 to 不存在：${e.to}`)
  if (e.from === e.to) err(`自环：${e.from}`)
  if (!TYPES.has(e.type)) err(`边 type 非法「${e.type}」：${e.from}→${e.to}`)
  if (!STATUS.has(e.status)) err(`边 status 非法「${e.status}」：${e.from}→${e.to}`)
  if (deg.has(e.from)) deg.set(e.from, deg.get(e.from) + 1)
  if (deg.has(e.to)) deg.set(e.to, deg.get(e.to) + 1)
  if (e.status === 'accepted' && e.type === 'prereq') prereq.push(e)
}

// 重复边：同一 from→to 声明多次（同类型=错误，不同类型=冲突警告）
const pairSeen = new Map()
for (const e of edges) {
  const k = `${e.from}→${e.to}`
  if (pairSeen.has(k)) {
    const prev = pairSeen.get(k)
    if (prev === e.type) err(`重复边：${k}（${e.type}）声明了多次`)
    else warn(`边类型冲突：${k} 同时声明为 ${prev} 与 ${e.type}`)
  } else pairSeen.set(k, e.type)
}

// ── 4. prereq 无环（Kahn）──
const adj = new Map([...ids].map(i => [i, []]))
const indeg = new Map([...ids].map(i => [i, 0]))
for (const e of prereq) {
  adj.get(e.from).push(e.to)
  indeg.set(e.to, indeg.get(e.to) + 1)
}
const queue = [...ids].filter(i => indeg.get(i) === 0)
const depth = new Map([...ids].map(i => [i, 0]))
let sorted = 0
for (let h = 0; h < queue.length; h++) {
  const u = queue[h]
  sorted++
  for (const v of adj.get(u)) {
    const dv = depth.get(u) + 1
    if (dv > depth.get(v)) depth.set(v, dv)
    const d = indeg.get(v) - 1
    indeg.set(v, d)
    if (d === 0) queue.push(v)
  }
}
if (sorted !== ids.size) err(`prereq 子图有环：仅 ${sorted}/${ids.size} 个节点可拓扑排序`)

// ── 5. 统计 ──
const roots = [...ids].filter(i => !prereq.some(e => e.to === i))
const leaves = [...ids].filter(i => !prereq.some(e => e.from === i))
const isolated = [...ids].filter(i => deg.get(i) === 0)
if (isolated.length) {
  warn(`孤立点 ${isolated.length} 个：${isolated.slice(0, 8).join(', ')}${isolated.length > 8 ? ' …' : ''}`)
}

console.log(`骨架：${disc.groups.length} 门类 · ${disc.subjects.length} 专业类 · ${disc.majors?.length ?? 0} 专业`)
console.log(`数据：${nodes.length} 知识点 · ${edges.length} 边（prereq ${prereq.length} / related ${edges.length - prereq.length}）`)
console.log(`图：${roots.length} 根 · ${leaves.length} 叶`)
const subjGroup = new Map(disc.subjects.map(s => [s.id, s.group]))
const coveredSubj = new Set()
const coveredGroup = new Set()
const addCover = d => {
  const s = resolveSubj(d)
  if (!subjIds.has(s)) return false
  coveredSubj.add(s)
  coveredGroup.add(subjGroup.get(s))
  return true
}
for (const c of courseDoc.courses) {
  for (const d of c.disciplines ?? []) {
    if (!addCover(d)) err(`课程 ${c.id} 的学科「${d}」不在骨架里`)
  }
}
for (const n of nodes) for (const d of n.disciplines ?? []) addCover(d)
console.log(
  `覆盖：${coveredSubj.size}/${disc.subjects.length} 专业类 · ` +
    `${coveredGroup.size}/${disc.groups.length} 门类 · ${courseDoc.courses.length} 门课程`,
)
const bySubj = new Map()
for (const n of nodes) {
  const s = resolveSubj(n.disciplines[0])
  bySubj.set(s, (bySubj.get(s) ?? 0) + 1)
}
console.log(
  `分布：` +
    [...bySubj.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([s, c]) => `${disc.subjects.find(x => x.id === s)?.name ?? s} ${c}`)
      .join(' · '),
)

// ── 6. 学段地基审计 ──
// 铁律：专业课分支的根必须向下追溯到底层基础学段；悬空的根 = 数据错误。
// 详见 docs/00-数据契约与架构设计.md 第 8.1 节。`--audit` 打印各课程 depth 区间全表。
const STAGE_RANK = { primary: 0, middle: 1, high_school: 2, undergrad: 3 }
const members = new Map(courseDoc.courses.map(c => [c.id, []]))
for (const n of nodes) {
  for (const c of n.courses ?? []) members.get(c)?.push(n.id)
}
for (const c of courseDoc.courses) {
  if (!members.get(c.id).length) warn(`空课程：${c.name}（${c.id}）没有任何知识点`)
}
for (const c of courseDoc.courses) {
  if ((STAGE_RANK[c.stage] ?? 0) === 0) continue
  for (const id of members.get(c.id)) {
    if (depth.get(id) === 0) {
      warn(`悬空根：${c.name}（${c.stage}）的「${id}」在 depth 0，未向下追溯基础学段`)
    }
  }
}
if (process.argv.includes('--audit')) {
  const missing = disc.subjects.filter(s => !coveredSubj.has(s.id))
  const byGroup = new Map()
  for (const s of missing) {
    if (!byGroup.has(s.group)) byGroup.set(s.group, [])
    byGroup.get(s.group).push(s.name)
  }
  console.log(`\n未覆盖的专业类 ${missing.length} 个（按门类）:`)
  for (const g of disc.groups) {
    const list = byGroup.get(g.code)
    if (!list) continue
    console.log(`  ${g.name} ${list.length} 个: ${list.join('、')}`)
  }
  const rows = courseDoc.courses
    .map(c => {
      const ds = members.get(c.id).map(i => depth.get(i))
      return { name: c.name, stage: c.stage, n: ds.length, min: Math.min(...ds), max: Math.max(...ds) }
    })
    .sort((a, b) => a.min - b.min || b.max - a.max)
  const rank = r => STAGE_RANK[r.stage] ?? 0
  const lowerCeil = r => Math.max(-1, ...rows.filter(x => rank(x) < rank(r)).map(x => x.min))
  console.log('\n学段地基审计（depth 区间）:')
  for (const r of rows) {
    const ref = lowerCeil(r)
    const note = rank(r) > 0 && r.min <= ref ? `\t← 与低学段重叠（最浅上界 ${ref}）` : ''
    console.log(`  ${r.name}\t${r.stage}\tn=${r.n}\tdepth ${r.min}~${r.max}${note}`)
  }
}

// ── 7. 颗粒度守则 ──
// 铁律：一个节点 = 一个「可独立讲授、可单独命题」的知识点（约 0.5~1 课时）。
// 判据定义在 scripts/granularity-rules.mjs（与 granularity.mjs 共用）；全量清单跑 `npm run granularity`。
// 详见 docs/00-数据契约与架构设计.md 第 9 节。
{
  const byCourse = new Map(courseDoc.courses.map(c => [c.id, 0]))
  for (const n of nodes) for (const c of n.courses ?? []) if (byCourse.has(c)) byCourse.set(c, byCourse.get(c) + 1)
  const courseName = new Map(courseDoc.courses.map(c => [c.id, c.name]))
  const subjectNamed = []
  const tooLong = []
  const sameAsCourse = []
  const courseLike = []
  for (const n of nodes) {
    if (SUBJECT_NAME.test(n.name)) subjectNamed.push(`${n.name}(${n.id})`)
    if (cnLen(n.name) > NAME_MAX_CN) tooLong.push(`${n.name}(${cnLen(n.name)}字)`)
    if (isCourseLike(n.name)) courseLike.push(`${n.name}(${n.id})`)
    for (const c of n.courses ?? []) if (courseName.get(c) === n.name) sameAsCourse.push(`${n.name}(${n.id})`)
  }
  const soloCourses = courseDoc.courses.filter(c => byCourse.get(c.id) === 1).map(c => c.name)
  const thinCourses = courseDoc.courses.filter(c => byCourse.get(c.id) < THIN_COURSE)
  const sample = (arr, k = 3) => arr.slice(0, k).join('、') + (arr.length > k ? ' …' : '')
  if (subjectNamed.length) warn(`颗粒度：${subjectNamed.length} 个节点名是「学科名」而非知识点（${sample(subjectNamed)}）`)
  if (courseLike.length) warn(`颗粒度：${courseLike.length} 个节点名带「基础/概论」等课名式后缀，请确认不是整门课（${sample(courseLike)}）`)
  if (tooLong.length) warn(`颗粒度：${tooLong.length} 个节点名超过 ${NAME_MAX_CN} 个汉字，可能是两个概念挤在一起（${sample(tooLong)}）`)
  if (sameAsCourse.length) warn(`颗粒度：${sameAsCourse.length} 个节点名与课程名相同（${sample(sameAsCourse)}）`)
  if (soloCourses.length) warn(`密度：${soloCourses.length} 门课程只有 1 个知识点（${sample(soloCourses)}）`)
  if (thinCourses.length) warn(`密度：${thinCourses.length} 门课程知识点 < ${THIN_COURSE} 个，需按下游闭包分层补齐（跑 \`npm run granularity\`）`)
}

// ── 8. 范围守则：截止「本科毕业」──
// 覆盖范围 = 从零到本科毕业。研究生课程与科研前沿一律不做。详见 docs 第 1.1 节。
{
  const invalid = courseDoc.courses.filter(c => !STAGES.includes(c.stage))
  for (const c of invalid) err(`课程 ${c.name}（${c.id}）的 stage「${c.stage}」非法，只能是 ${STAGES.join(' / ')}`)
  const outside = []
  for (const c of courseDoc.courses) if (OUT_OF_SCOPE.test(c.name)) outside.push(`课程「${c.name}」`)
  for (const n of nodes) if (OUT_OF_SCOPE.test(n.name)) outside.push(`知识点「${n.name}」`)
  if (outside.length) warn(`范围：${outside.length} 处命中研究生/科研前沿词表，请确认不越界（${outside.slice(0, 3).join('、')}）`)
  console.log(`范围：截止本科毕业 · 学段 ${STAGES.map(s => `${s} ${courseDoc.courses.filter(c => c.stage === s).length}`).join(' · ')}`)
}

if (warns.length) {
  console.log(`\n⚠ 警告 ${warns.length} 条`)
  for (const w of warns.slice(0, 40)) console.log('  · ' + w)
  if (warns.length > 40) console.log(`  …其余 ${warns.length - 40} 条省略`)
}
if (errors.length) {
  console.log(`\n✖ 错误 ${errors.length} 条`)
  for (const e of errors) console.log('  · ' + e)
  process.exit(1)
}
console.log('\n✓ 校验通过')
