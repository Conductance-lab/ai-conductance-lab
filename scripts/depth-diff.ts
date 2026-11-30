// 深度快照 / 对比：批量加边前先拍快照，加完后对比，确保没有把任何子树推深。
//
// 用法：
//   npx esbuild scripts/depth-diff.ts --bundle --platform=node --format=esm \
//     --outfile=node_modules/.cache/dd.mjs --log-level=warning
//   node node_modules/.cache/dd.mjs            # 拍快照
//   ...（跑 graph-edit --apply）...
//   node node_modules/.cache/dd.mjs compare    # 报告哪些节点变深了 + maxDepth 变化
//
// ⚠️⚠️ 每次运行（拍快照 / compare）之前**都必须重新 esbuild 打包**！
// 原因：本脚本 `import { buildGraph } from '../src/graph'`，而 graph → data，
// esbuild 会把 **data/*.json 内联进 bundle**。若沿用旧 bundle：
//   快照与 compare 用的是**同一份旧数据** → 永远报「0 个变化」= 假阴性。
// 正确流程：
//   git checkout data/edges.json                       # 回到未改状态
//   esbuild ... -outfile=node_modules/.cache/dd.mjs    # 打包（内含旧数据）
//   node node_modules/.cache/dd.mjs                    # 拍快照
//   node scripts/graph-edit.mjs --apply                # 改边
//   esbuild ... -outfile=node_modules/.cache/dd.mjs    # ★ 重新打包（内含新数据）
//   node node_modules/.cache/dd.mjs compare
//
// 为什么必须做：`depth = 1 + max(父)`，任何「深 → 浅」的边会把目标整棵子树推深。
// 症状（真实踩过两次）：
//   ① `速度与平均速度(d13) → 匀变速直线运动(d13)` —— 同层，级联推深 452 个节点
//   ② `复分解反应(d9) → 离子反应(d9)` —— 同层，把高中化学链推深 4 个节点
//   → **判断「浅层节点」不能只看学段/名字，必须看实测 depth。**
import { buildGraph } from '../src/graph'
import { NODES } from '../src/data'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const SNAP = 'node_modules/.cache/depth-snap.json'
const g = buildGraph()
const cur: Record<string, number> = {}
for (let i = 0; i < g.n; i++) cur[(NODES as { id: string }[])[i].id] = g.depth[i]

if (process.argv[2] === 'compare') {
  const before = JSON.parse(readFileSync(SNAP, 'utf8')) as Record<string, number>
  const nameOf = (id: string) => (NODES as { id: string; name: string }[]).find(x => x.id === id)?.name ?? id
  const up: [string, number, number][] = []
  for (const k of Object.keys(cur)) if ((before[k] ?? 0) !== cur[k]) up.push([k, before[k] ?? 0, cur[k]])
  console.log(`深度变化的节点：${up.length} 个`)
  for (const [id, a, b] of up.slice(0, 30)) console.log(`  ${nameOf(id)}  d${a} → d${b}`)
  const mx = (o: Record<string, number>) => Math.max(...Object.values(o))
  console.log(`maxDepth: ${mx(before)} → ${mx(cur)}`)
  if (up.length === 0) console.log('✓ 零推深')
} else {
  mkdirSync('node_modules/.cache', { recursive: true })
  writeFileSync(SNAP, JSON.stringify(cur), 'utf8')
  console.log(`快照已写入 ${SNAP}（${Object.keys(cur).length} 个节点，maxDepth ${Math.max(...Object.values(cur))}）`)
}
