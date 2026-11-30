// 把语义上"不是先修关系"的跨课程边从 prereq 降级为 related。
//
// 背景：height(depth) = 1 + max(前置 depth)。一条被误标为 prereq 的"支撑/引用"边
//       会把后继整体拖到远超本课程的高度，形成"树梢尖刺"（实测 87 个尖刺全部由此产生）。
//       这些边信息不该丢，只是类型错了 —— 降为 related 后仍会渲染/高亮，但不再决定高度。
//
// 用法：
//   node scripts/demote-edges.mjs            # dry-run，只打印将要改的边
//   node scripts/demote-edges.mjs --apply    # 真正写回 data/edges.json
//
// 判定标准（逐条人工复核过）：目标知识点是否**真的用到**源概念。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const nodes = JSON.parse(readFileSync(join(root, 'data/nodes.json'), 'utf8'))
const edgePath = join(root, 'data', 'edges.json')

const idByName = new Map()
for (const n of nodes) if (!idByName.has(n.name)) idByName.set(n.name, n.id)

// [源知识点, 目标知识点, 降级理由]
const TARGETS = [
  ['电流与欧姆定律', '串联与并联电路', '反向：单片机(大二)不可能是初中物理的先修'],
  ['常用逻辑用语', '程序与程序设计语言', '无关：程序设计不需要命题逻辑'],
  ['应用层 HTTP 与 DNS', '电子数据取证', '无关：电子取证不依赖 HTTP/DNS'],
  ['网络攻防与防火墙', '软件安全与漏洞', '跨域：软件工程不依赖网络攻防课'],
  ['传输层 TCP 与 UDP', '消息传递与 MPI', '无关：MPI 是并行编程模型，不依赖 TCP 先修'],
  ['环境生态与可持续发展', '生物安全与法规', '无关'],
  ['传感器与敏感元件', '生物过程检测与控制', '弱：生物过程检测是独立课程'],
  ['太阳能与风能发电', '生物质能源', '无关：同属可再生能源，非先后'],
  ['热力学第一定律与焓变', '表面活性剂与日化', '无关'],
  ['黑体辐射与光电效应', '分子轨道理论', '无关：分子轨道靠量子力学'],
  ['导数', '热力学第一定律与焓变', '无关：高中导数不是大学化学的先修'],
  ['采样与采样定理', 'ADC 模数转换', '反向：单片机(大二)在信号与系统(大三)之前'],
  ['PID 控制', '电机拖动与调速', '反向：电气基础在自动控制之前'],
  ['PID 控制', '显示与控制系统', '弱：测控课程不需要自控原理作先修'],
  ['PID 控制', '化工过程控制与设计', '弱：化工自有过程控制内容'],
  ['弹道方程与射表', '枪弹痕迹与弹道', '跨域：刑事科学技术不依赖兵器工程课'],
  ['水污染控制', '养殖水环境与增养殖', '跨域：水产养殖自有水质调控内容'],
  ['动物传染病学', '水产动物疾病防治', '跨域：水产动物疾病有独立课程'],
  ['图像分割', '机器人感知与 SLAM', '跨域：机器人学不依赖数字图像处理课'],
  ['边缘与特征提取', '机器人感知与 SLAM', '跨域：同上'],
]

let text = readFileSync(edgePath, 'utf8')
const lines = text.split('\n')

const problems = []
const changes = []
const used = new Set()

for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(/"from":\s*"([^"]+)",\s*"to":\s*"([^"]+)"/)
  if (!m) continue
  const [, from, to] = m
  for (const [srcName, dstName, why] of TARGETS) {
    const srcId = idByName.get(srcName)
    const dstId = idByName.get(dstName)
    if (!srcId || !dstId) {
      problems.push(`找不到节点：「${srcName}」或「${dstName}」`)
      used.add(srcName + '>' + dstName)
      continue
    }
    if (from !== srcId || to !== dstId) continue
    used.add(srcName + '>' + dstName)
    if (!/"type":\s*"prereq"/.test(lines[i])) {
      problems.push(`已是非 prereq，跳过：${srcName} → ${dstName}`)
      continue
    }
    const before = lines[i]
    lines[i] = lines[i]
      .replace(/"type":\s*"prereq"/, '"type": "related"')
      .replace(/,\s*"source":\s*"curriculum"/, '')
      .replace(/,\s*"main":\s*(true|false)/, '')
    changes.push({ line: i + 1, srcName, dstName, why, before, after: lines[i] })
  }
}

for (const [srcName, dstName] of TARGETS) {
  if (!used.has(srcName + '>' + dstName)) problems.push(`边不存在：${srcName} → ${dstName}`)
}

console.log(`targets=${TARGETS.length} changed=${changes.length} problems=${problems.length}`)
for (const p of problems) console.log('PROBLEM ' + p)
for (const c of changes) console.log(`L${c.line}  ${c.srcName} -> ${c.dstName}  (${c.why})`)

if (process.argv.includes('--apply')) {
  if (problems.length) {
    console.log('有 PROBLEM，拒绝写入。')
    process.exit(1)
  }
  writeFileSync(edgePath, lines.join('\n'), 'utf8')
  // 写后立即回读校验（写文件脚本必须自证，不能靠外部命令）
  const back = JSON.parse(readFileSync(edgePath, 'utf8'))
  const stillPre = new Set(
    back.edges.filter(e => e.type === 'prereq').map(e => e.from + '>' + e.to),
  )
  const leaked = changes.filter(c => {
    const srcId = idByName.get(c.srcName)
    const dstId = idByName.get(c.dstName)
    return stillPre.has(srcId + '>' + dstId)
  })
  console.log(
    `回读校验：${back.edges.length} 条边（prereq ${stillPre.size} / related ${back.edges.length - stillPre.size}）` +
    `，未生效 ${leaked.length} 条`,
  )
  if (leaked.length) process.exit(1)
} else {
  console.log('（dry-run，未写入；加 --apply 生效）')
}
