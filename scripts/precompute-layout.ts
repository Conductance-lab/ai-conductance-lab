// 构建期预计算：把 `layout + relax` 的结果烘成 public/layout.json。
//
// 为什么需要它：relax 是所有阶段里唯一随节点数线性增长的瓶颈
// （887 节点 ≈ 455ms，万级预计 ≈ 7s），而它产出的是**确定性**坐标，
// 与用户交互无关。烘到磁盘后，运行时只做一次 fetch + Float32Array 还原，
// 首屏开销从 O(n·iter) 降到 O(n)。
//
// 用法：`npm run precompute`（`npm run build` 会自动先跑一次）。
// 数据改动后指纹会变，运行时检测到不符会自动退回现场计算并给出提示。
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_SIGNATURE } from '../src/data'
import { buildGraph } from '../src/graph'
import { layout } from '../src/layout'
import { relax } from '../src/relax'

// ⚠️ 不能用 `import.meta.url` 推项目根：本脚本会被 esbuild 先 bundle 到
//    `node_modules/.cache/precompute.mjs` 再执行，那时的 import.meta.url 指向缓存目录。
//    npm script 的 cwd 一定是包根，用它最可靠。
const root = process.cwd()

const t0 = performance.now()
const g = buildGraph()
const t1 = performance.now()
const { pos } = layout(g)
const t2 = performance.now()
relax(pos, g)
const t3 = performance.now()

// 保留三位小数：节点直径 3、坐标量级 ~10²，0.001 完全不可见，但体积能省一半。
const payload = {
  signature: DATA_SIGNATURE,
  n: g.n,
  pos: Array.from(pos, v => Math.round(v * 1000) / 1000),
}

const json = JSON.stringify(payload)
const outDir = join(root, 'public')
mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, 'layout.json'), json)

console.log(
  `[precompute] ${g.n} 节点 · buildGraph ${(t1 - t0).toFixed(1)}ms · ` +
    `layout ${(t2 - t1).toFixed(1)}ms · relax ${(t3 - t2).toFixed(0)}ms ` +
    `→ public/layout.json (${(Buffer.byteLength(json) / 1024).toFixed(0)} KB, signature ${DATA_SIGNATURE})`,
)
