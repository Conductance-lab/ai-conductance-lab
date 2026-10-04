#!/usr/bin/env node
// 追加前置边（幂等）：node scripts/add-edges.mjs [--apply]
// 用途：给某门课补一条「结构锚点」边，让它的起点高度落到同门类兄弟课的水平。
//
// 背景（2026-10-04 锚点体检发现）：
//   为了「内容上说得通」而把本科课程挂到 K12 根节点上，会让整门课沉到 d1~4，
//   和小学科学/初中生物并排，而它的兄弟课在 d11~17 —— 同一门类内高度差 8~16 层。
//   修法：*再加*一条来自真正主干的前置边（depth 取 max，自动被拉高），
//   原来那条 K12 边仍然保留 —— 它是真的学科基础（声学/生物），不是错的。
const LIST = [
  // [from, to, 理由, 原锚点高度 → 目标高度]
  ['med_physiology', 'spo_body', '运动生理学以生理学为直接基础（原锚 生物的基本特征 d0 → 整课沉到 d1~4，教育学兄弟课在 d8~17）', 'd1~4 → d14~17'],
  ['art_category', 'mt_sound', '音乐是艺术门类之一（原锚 声音的产生与传播 d2 → 基本乐理 d3~7，美术史/影视/设计在 d11~15）', 'd3~7 → d12~16'],
]

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const p = join(root, 'data/edges.json')
const apply = process.argv.includes('--apply')

const nodes = JSON.parse(readFileSync(join(root, 'data/nodes.json'), 'utf8'))
const byId = new Map(nodes.map(n => [n.id, n]))
const data = JSON.parse(readFileSync(p, 'utf8'))
const key = e => `${e.from}>${e.to}`
const have = new Set(data.edges.map(key))

let added = 0, skipped = 0
for (const [from, to, why, delta] of LIST) {
  for (const id of [from, to]) {
    if (!byId.has(id)) throw new Error(`节点不存在: ${id}`)
  }
  if (have.has(`${from}>${to}`)) { skipped++; console.log(`skip  ${byId.get(from).name} → ${byId.get(to).name}（已存在）`); continue }
  if (have.has(`${to}>${from}`)) throw new Error(`反向边已存在，会成环: ${from} ⇄ ${to}`)
  data.edges.push({ from, to, type: 'prereq', status: 'accepted' })
  have.add(`${from}>${to}`)
  added++
  console.log(`add   ${byId.get(from).name} → ${byId.get(to).name}\n      ${why}\n      高度 ${delta}`)
}

if (!apply) { console.log(`\n（dry-run：将新增 ${added} 条，跳过 ${skipped} 条；加 --apply 生效）`); process.exit(0) }
if (added) {
  writeFileSync(p, JSON.stringify(data, null, 2) + '\n', 'utf8')
  // 回读校验：写得对不对，JSON 能不能解析、条数对不对
  const back = JSON.parse(readFileSync(p, 'utf8'))
  if (back.edges.length !== data.edges.length) throw new Error(`回读条数不符: ${back.edges.length} ≠ ${data.edges.length}`)
  console.log(`\n已写入 data/edges.json：新增 ${added} 条，跳过 ${skipped} 条，回读 ${back.edges.length} 条 ✓`)
} else {
  console.log(`\n无需写入（新增 0 条）`)
}
