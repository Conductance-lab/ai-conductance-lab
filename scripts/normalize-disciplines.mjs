#!/usr/bin/env node
// 学科代码归一化（幂等）：node scripts/normalize-disciplines.mjs [--apply]
// 把节点里的历史别名代码换成《普通高等学校本科专业目录（2024）》的 4 位专业类代码。
// 别名只出现在**节点**上（课程数据是干净的），渲染层靠 data.ts 的 DISC_ALIAS 兜底所以看不出来，
// 但会让审计工具把「同课程内部」的边误判成「跨门类边」。
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ALIAS = { math: '0701', ee: '0807', ice: '0807', control: '0808', cs: '0809' }
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const apply = process.argv.includes('--apply')
const p = join(root, 'data/nodes.json')
const nodes = JSON.parse(readFileSync(p, 'utf8'))
const subjects = JSON.parse(readFileSync(join(root, 'data/disciplines.json'), 'utf8'))
const ok = new Set(subjects.subjects.map(s => s.id))

const hits = new Map()
let changed = 0
for (const n of nodes) {
  const cur = n.disciplines ?? []
  const bad = cur.filter(d => !ok.has(d))
  if (!bad.length) continue
  for (const b of bad) hits.set(b, (hits.get(b) ?? 0) + 1)
  const mapped = cur.map(d => ALIAS[d] ?? d)
  const next = [...new Set(mapped)]
  if (JSON.stringify(next) !== JSON.stringify(cur)) changed++
  n.disciplines = next
}
console.log(`别名命中：${[...hits].map(([k, v]) => `${k}(${v})`).join(' · ') || '无'}`)
console.log(`将被改写的节点：${changed}`)

const after = new Set()
for (const n of nodes) for (const d of n.disciplines ?? []) if (!ok.has(d)) after.add(d)
if (after.size) { console.error(`✗ 仍有非目录代码：${[...after].join(',')}`); process.exit(1) }
console.log(`归一化后所有学科代码均在专业目录内 ✓`)

if (!apply) { console.log('（dry-run；加 --apply 生效）'); process.exit(0) }
writeFileSync(p, JSON.stringify(nodes, null, 2) + '\n', 'utf8')
const back = JSON.parse(readFileSync(p, 'utf8'))
const left = new Set()
for (const n of back) for (const d of n.disciplines ?? []) if (!ok.has(d)) left.add(d)
if (back.length !== nodes.length || left.size) throw new Error('回读校验失败')
console.log(`已写入 data/nodes.json（节点 ${back.length}，回读 ✓）`)
