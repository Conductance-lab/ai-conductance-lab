// 把「时序课」的长直线链改成「分期并列」结构。
//
// 问题：height = 最长前置链长度。中国古代史被写成 12 个朝代首尾相连的**纯直线**
//       （史前→夏商→西周→秦汉→魏晋→隋唐→宋→元→明→清→晚清→民国，11 跳），
//       于是「民国」被推到 d20，反而高于「全球化与当代资本主义」(d16) —— 时序倒置。
//       根因：朝代之间的边是**教材顺序（时序）**，不是**先修关系**（不懂秦汉史也能学民国史）。
//
// 手法：与修「跨课程支撑边」完全一致 —— 把**跨期**的时序边降级为 related（信息不丢，
//       仍会渲染/高亮，只是不再参与高度累加），并让各期的**首个节点并列**挂在课程起点下。
//
// 用法：node scripts/flatten-history.mjs [--apply]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const nodes = JSON.parse(readFileSync(join(root, 'data', 'nodes.json'), 'utf8'))
const edgePath = join(root, 'data', 'edges.json')

const idByName = new Map()
for (const n of nodes) if (!idByName.has(n.name)) idByName.set(n.name, n.id)

// 降级为 related：跨期的时序边（保留信息，不再累加高度）
const DEMOTE = [
  ['西周与春秋战国', '秦汉帝国与大一统', '跨期：先秦 → 秦汉'],
  ['魏晋南北朝与民族融合', '隋唐盛世与制度文明', '跨期：魏晋 → 隋唐'],
  ['元朝与中外交流', '明代政治与社会经济', '跨期：元 → 明'],
  ['清代前期与疆域奠定', '晚清变局与近代化', '跨期：清 → 近代'],
  ['英国革命与立宪', '工业革命与工业化', '跨期：政治革命 → 产业革命'],
  ['美国独立与法国大革命', '民族主义与统一运动', '跨期：革命 → 民族主义'],
  ['一战与凡尔赛体系', '俄国革命与苏联模式', '跨期：大战 → 俄国革命'],
]

// 新增先修边：让各期的首个节点并列挂在「同期起点」下
const ADD = [
  ['史前与早期文明', '秦汉帝国与大一统', '并列分期：秦汉起点'],
  ['史前与早期文明', '隋唐盛世与制度文明', '并列分期：隋唐起点'],
  ['史前与早期文明', '明代政治与社会经济', '并列分期：明清起点'],
  ['史前与早期文明', '晚清变局与近代化', '并列分期：近代起点'],
  ['宗教改革与民族国家', '工业革命与工业化', '产业革命的思想—社会前提'],
  ['启蒙运动与思想解放', '民族主义与统一运动', '民族主义源于启蒙'],
  ['殖民扩张与帝国主义', '俄国革命与苏联模式', '帝国主义战争催生俄国革命'],
]

// ── 解析 ──
function resolve(name) {
  const id = idByName.get(name)
  if (!id) throw new Error('找不到节点：' + name)
  return id
}

let text = readFileSync(edgePath, 'utf8')
const lines = text.split('\n')

const problems = []
const done = { demoted: [], added: [], skipped: [] }
const existingPairs = new Set()
for (const l of lines) {
  const m = l.match(/"from": "([^"]+)", "to": "([^"]+)"/)
  if (m) existingPairs.add(m[1] + '>' + m[2])
}

// ① 降级
for (const [fromName, toName, why] of DEMOTE) {
  const from = resolve(fromName)
  const to = resolve(toName)
  let hit = false
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes(`"from": "${from}", "to": "${to}"`)) continue
    hit = true
    if (!/"type": "prereq"/.test(lines[i])) {
      done.skipped.push(`${fromName} → ${toName}（已是 related）`)
      continue
    }
    lines[i] = lines[i]
      .replace(/"type": "prereq"/, '"type": "related"')
      .replace(/,\s*"source": "curriculum"/, '')
      .replace(/,\s*"main": (true|false)/, '')
    done.demoted.push(`${fromName} → ${toName}   (${why})`)
  }
  if (!hit) problems.push(`边不存在：${fromName} → ${toName}`)
}

// ② 新增（插在数组末尾）
const newLines = []
for (const [fromName, toName, why] of ADD) {
  const from = resolve(fromName)
  const to = resolve(toName)
  const k = from + '>' + to
  if (existingPairs.has(k)) {
    done.skipped.push(`${fromName} → ${toName}（已存在）`)
    continue
  }
  existingPairs.add(k)
  newLines.push(`    { "from": "${from}", "to": "${to}", "type": "prereq", "status": "accepted", "source": "curriculum" },`)
  done.added.push(`${fromName} → ${toName}   (${why})`)
}

let out = lines.join('\n')
if (newLines.length) {
  const matches = [...out.matchAll(/\n([ \t]*)\]/g)]
  const m = matches[matches.length - 1]
  let head = out.slice(0, m.index)
  const tail = out.slice(m.index)
  if (!head.endsWith(',')) head += ','
  out = head + '\n' + newLines.join('\n').replace(/,\s*$/, '') + tail
}

console.log(`降级 ${done.demoted.length} · 新增 ${done.added.length} · 跳过 ${done.skipped.length} · problems ${problems.length}`)
for (const p of problems) console.log('PROBLEM ' + p)
for (const s of done.demoted) console.log('  DEMOTE ' + s)
for (const s of done.added) console.log('  ADD    ' + s)
for (const s of done.skipped) console.log('  SKIP   ' + s)

if (process.argv.includes('--apply')) {
  if (problems.length) {
    console.log('有 PROBLEM，拒绝写入。')
    process.exit(1)
  }
  writeFileSync(edgePath, out, 'utf8')
  const back = JSON.parse(readFileSync(edgePath, 'utf8'))
  console.log(`回读：${back.edges.length} 条边（prereq ${back.edges.filter(e => e.type === 'prereq').length}）`)
} else {
  console.log('（dry-run，未写入；加 --apply 生效）')
}
