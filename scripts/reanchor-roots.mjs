// 换锚点：把若干条跨课边的 from 从「同一个咽喉节点」改挂到更贴切的节点。
//
// 起因：新建的人文社科课全都锚在 `议论文与论述类文本写作` 上，
//       使它下游爆炸到 380，语文三课被误抬进 T1。分散锚点后下游摊平。
//
// 用法：node scripts/reanchor-roots.mjs [--apply]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const nodes = JSON.parse(readFileSync(join(root, 'data', 'nodes.json'), 'utf8'))
const edgePath = join(root, 'data', 'edges.json')
const idByName = new Map()
for (const n of nodes) if (!idByName.has(n.name)) idByName.set(n.name, n.id)

// [目标节点（课的起点）, 原 from, 新 from]
const LIST = [
  ['哲学与哲学问题', '议论文与论述类文本写作', '古代文化常识'],
  ['政治学的基本问题', '议论文与论述类文本写作', '时事评论写作'],
  ['教育的本质与功能', '议论文与论述类文本写作', '语言文字运用'],
  ['管理的本质与职能', '议论文与论述类文本写作', '社会与社会结构'],
  ['新闻与传播的基本概念', '现代文阅读与文本分析', '实用类文本阅读'],
]

const lines = readFileSync(edgePath, 'utf8').split('\n')
const problems = []
const changed = []
const counts = new Map()

for (const [targetName, oldFromName, newFromName] of LIST) {
  const to = idByName.get(targetName)
  const oldFrom = idByName.get(oldFromName)
  const newFrom = idByName.get(newFromName)
  if (!to || !oldFrom || !newFrom) {
    problems.push(`找不到节点：${!to ? targetName : !oldFrom ? oldFromName : newFromName}`)
    continue
  }
  const needle = `"from": "${oldFrom}", "to": "${to}"`
  let hit = false
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes(needle)) continue
    hit = true
    lines[i] = lines[i].replace(`"from": "${oldFrom}"`, `"from": "${newFrom}"`)
    changed.push(`${targetName}: ${oldFromName} → ${newFromName}`)
  }
  if (!hit) problems.push(`边不存在：${oldFromName} → ${targetName}`)
  counts.set(newFromName, (counts.get(newFromName) ?? 0) + 1)
}

console.log(`换锚点 ${changed.length} 条 · problems ${problems.length}`)
for (const p of problems) console.log('PROBLEM ' + p)
for (const c of changed) console.log('  ' + c)

if (process.argv.includes('--apply')) {
  if (problems.length) {
    console.log('有 PROBLEM，拒绝写入。')
    process.exit(1)
  }
  writeFileSync(edgePath, lines.join('\n'), 'utf8')
  const back = JSON.parse(readFileSync(edgePath, 'utf8'))
  console.log(`回读：${back.edges.length} 条边`)
} else {
  console.log('（dry-run，未写入；加 --apply 生效）')
}
