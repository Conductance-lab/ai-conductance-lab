// 从构建产物恢复 data/edges.json。
//
// 背景：data/edges.json 曾被误操作截断为 0 字节，且本仓库没有 git。
//       但 esbuild 打包时把 `import edgesRaw from '../data/edges.json'`
//       **内联**进了 node_modules/.cache/precompute.mjs，字段完整保留
//       （from / to / type / status / source / main），可据此还原。
//
// 用法：node scripts/restore-edges.mjs [--apply]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const CANDIDATES = [
  'node_modules/.cache/precompute.mjs',
  'dist/assets/index-C_PG25w2.js',
]

/** 从 JS 源码里取 `var <name> = {…}` 的平衡括号片段 */
function extractObject(src, name) {
  const key = `var ${name} = `
  const i = src.indexOf(key)
  if (i < 0) return null
  const start = src.indexOf('{', i)
  let depth = 0
  let inStr = false
  let esc = false
  for (let k = start; k < src.length; k++) {
    const ch = src[k]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') { inStr = true; continue }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return src.slice(start, k + 1)
    }
  }
  return null
}

let picked = null
for (const rel of CANDIDATES) {
  const p = join(root, rel)
  if (!existsSync(p)) continue
  const src = readFileSync(p, 'utf8')
  const body = extractObject(src, 'edges_default')
  if (!body) { console.log(`跳过 ${rel}：找不到 edges_default`); continue }
  const doc = new Function('return ' + body)()
  console.log(`${rel}: version=${JSON.stringify(doc.version)} keys=[${Object.keys(doc).join(',')}] edges=${doc.edges?.length ?? 0}`)
  if (picked === null && doc.edges?.length) picked = { rel, doc }
}

if (!picked) {
  console.log('没有可用的数据源，放弃。')
  process.exit(1)
}

const { rel, doc } = picked
const edges = doc.edges
const KEY_ORDER = ['from', 'to', 'type', 'status', 'source', 'main']
const body = edges.map((e, idx) => {
  const parts = []
  for (const k of KEY_ORDER) {
    if (e[k] === undefined) continue
    parts.push(`"${k}": ${JSON.stringify(e[k])}`)
  }
  return '    { ' + parts.join(', ') + ' }' + (idx === edges.length - 1 ? '' : ',')
})

const out =
  '{\n' +
  `  "version": ${JSON.stringify(doc.version ?? '0.1.0')},\n` +
  '  "edges": [\n' +
  body.join('\n') + '\n' +
  '  ]\n' +
  '}\n'

const stats = {}
for (const e of edges) stats[e.type] = (stats[e.type] ?? 0) + 1
console.log(`来源 ${rel}：${edges.length} 条（${JSON.stringify(stats)}），输出 ${(out.length / 1024).toFixed(0)} KB`)

if (process.argv.includes('--apply')) {
  writeFileSync(join(root, 'data', 'edges.json'), out, 'utf8')
  // 立即回读校验
  const back = JSON.parse(readFileSync(join(root, 'data', 'edges.json'), 'utf8'))
  console.log(`已写回并回读校验：${back.edges.length} 条，首个 ${JSON.stringify(back.edges[0])}`)
} else {
  console.log('（dry-run，未写入；加 --apply 生效）')
}
