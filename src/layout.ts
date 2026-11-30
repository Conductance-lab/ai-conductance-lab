// 布局：由依赖树长出一棵 3D 的树（极坐标二维区域切分）。
// 输出裸坐标数组 pos[i*3 …]，节点下标与 data/graph 完全一致。
import { NODE_DISC } from './data'
import type { Graph } from './graph'

const Y_GAP = 11 // 基准层高
const Y_MIN_RATIO = 0.45 // 最稀疏的层至少保留多少比例的高度（1 = 等距）
const R_BASE = 26 // 基部盘半径：必须够大，否则底部几层会挤成一团
const R_STEP = 8 // 每深一层向外扩张 → 形成树冠
const NODE_AREA = 30 // 每个节点大约需要的盘面积（防挤兜底）
const U_MIN = 0.05 // 内圈留白，不贴死圆心
/**
 * 层内 Y 抖动幅度（单位 = **本地层间距**）。
 * ⚠ 没有抖动就一定看得见「一层一层」：relax 的 Y 方向力极弱（水平互斥一旦超过
 *   repelRadius 就不再有 Y 分量），Y 会停在 layerY 附近 ±3 内 → 每层只有 ~7 厚，
 *   而层间距 5.5~12 → 每层都是一张**带可见空隙的薄板**（实测相邻层之间 28/29 对
 *   都有正空隙，最大 4.3）。取 ±0.85 倍层间距后，相邻层的 Y 带明显交叠，
 *   薄板融成连续的一团（深度结构仍然统计上存在，只是不再是一张张板）。
 */
const Y_SPREAD = 0.85

/** 确定性哈希（0~1）。布局必须可重现，**不能用 Math.random** */
function hash01(i: number, salt: number): number {
  let x = (i + 1) * 2654435761 + salt * 40503
  x ^= x >>> 15
  x = Math.imul(x, 2246822519)
  x ^= x >>> 13
  return ((x >>> 0) % 100003) / 100003
}

/** 区域/层信息：底层扇形图、分层投影环都要用它（`pos` 本身算不出来） */
export interface LayoutMeta {
  /** 每个节点的角向区间 */
  t0: Float32Array
  t1: Float32Array
  /** 每个节点的归一化径向区间（半径 = u × radius[depth]） */
  u0: Float32Array
  u1: Float32Array
  /** 每层的 y（已居中） */
  layerY: Float32Array
  /** 每层的盘半径 */
  radius: Float32Array
  maxDepth: number
}

export function layout(g: Graph, opts: { ySpread?: number } = {}): { pos: Float32Array; meta: LayoutMeta } {
  const ySpread = opts.ySpread ?? Y_SPREAD
  const n = g.n
  const pos = new Float32Array(n * 3)

  // 层半径 = max(树形外扩, 该层实际需求)
  const countByDepth = new Int32Array(n)
  for (let i = 0; i < n; i++) countByDepth[g.depth[i]]++
  const radiusAt = (d: number) =>
    Math.max(R_BASE + d * R_STEP, Math.sqrt((countByDepth[d] * NODE_AREA) / Math.PI))

  // 层高按**该层节点数**自适应：节点少→层薄，节点多→层厚。
  // 避免"层距恒定但各层信息量差几倍"造成的底部糊、顶部尖。
  let maxD = 0
  for (let i = 0; i < n; i++) if (g.depth[i] > maxD) maxD = g.depth[i]
  let cMax = 1
  for (let d = 0; d <= maxD; d++) if (countByDepth[d] > cMax) cMax = countByDepth[d]
  const layerY = new Float32Array(maxD + 1)
  let accY = 0
  for (let d = 0; d <= maxD; d++) {
    layerY[d] = accY
    accY += Y_GAP * (Y_MIN_RATIO + (1 - Y_MIN_RATIO) * Math.sqrt(countByDepth[d] / cMax))
  }

  // 每个节点占据的极坐标二维区域
  const t0 = new Float32Array(n)
  const t1 = new Float32Array(n)
  const u0 = new Float32Array(n)
  const u1 = new Float32Array(n)

  // 一个节点拿到区域后，把自己的区域分给子节点
  function place(v: number, a0: number, a1: number, b0: number, b1: number, level: number) {
    t0[v] = a0
    t1[v] = a1
    u0[v] = b0
    u1[v] = b1
    const kids = g.treeChildren[v]
    if (kids.length) assign(kids, a0, a1, b0, b1, level + 1)
  }

  // 二维切分（slice-and-dice）：沿区域"长边"按权重二分，递归到每个孩子一块
  function assign(items: number[], a0: number, a1: number, b0: number, b1: number, level: number) {
    if (items.length === 1) {
      place(items[0], a0, a1, b0, b1, level)
      return
    }
    const subs = g.subtreeSize
    let total = 0
    for (const k of items) total += subs[k]
    let acc = 0
    let cut = 1
    for (let i = 0; i < items.length - 1; i++) {
      acc += subs[items[i]]
      if (acc * 2 >= total) {
        cut = i + 1
        break
      }
    }
    let leftW = 0
    for (let i = 0; i < cut; i++) leftW += subs[items[i]]
    const frac = total > 0 ? leftW / total : 0.5

    const R = radiusAt(level)
    const arcLen = (a1 - a0) * ((b0 + b1) / 2) * R // 角向弧长
    const radLen = (b1 - b0) * R // 径向长度

    if (arcLen >= radLen) {
      const mid = a0 + (a1 - a0) * frac
      assign(items.slice(0, cut), a0, mid, b0, b1, level)
      assign(items.slice(cut), mid, a1, b0, b1, level)
    } else {
      const mid = b0 + (b1 - b0) * frac
      assign(items.slice(0, cut), a0, a1, b0, mid, level)
      assign(items.slice(cut), a0, a1, mid, b1, level)
    }
  }

  // ── 树根：**等角分布** ──
  // 以前用 assign(roots, …) 按子树大小瓜分 360°，结果 `认识数` 独占 62%
  // （1828/2949），其余 6 个根挤在剩下的 38% 里 —— 做不出「七个方向」的底盘。
  // 改成每个根固定分得 360°/7，子树在其内部再按大小细分。
  const roots = g.roots.slice().sort((a, b) => NODE_DISC[a] - NODE_DISC[b] || a - b)
  if (roots.length) {
    const step = (Math.PI * 2) / roots.length
    for (let k = 0; k < roots.length; k++) place(roots[k], k * step, (k + 1) * step, U_MIN, 1, 0)
  }

  // 区域中心 = 节点位置；r 由 u 决定（所以同一深度上半径各异 → 是"体"不是"面"）
  // 本地层间距（相邻两层 Y 差的均值）——  Y 抖动按它取比例，薄层小抖、厚层大抖
  const gapAt = (d: number) => {
    const lo = Math.max(0, d - 1)
    const hi = Math.min(maxD, d + 1)
    return hi > lo ? (layerY[hi] - layerY[lo]) / (hi - lo) : Y_GAP
  }
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < n; i++) {
    const d = g.depth[i]
    const th = (t0[i] + t1[i]) / 2
    const r = ((u0[i] + u1[i]) / 2) * radiusAt(d)
    // 层内 Y 抖动（根除外：七个根必须严格同高）
    const y = d === 0 ? layerY[d] : layerY[d] + (hash01(i, 11) * 2 - 1) * gapAt(d) * ySpread
    pos[i * 3] = Math.cos(th) * r
    pos[i * 3 + 1] = y
    pos[i * 3 + 2] = Math.sin(th) * r
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  // 垂直居中
  const mid = (minY + maxY) / 2
  for (let i = 0; i < n; i++) pos[i * 3 + 1] -= mid

  const radius = new Float32Array(maxD + 1)
  for (let d = 0; d <= maxD; d++) radius[d] = radiusAt(d)
  for (let d = 0; d <= maxD; d++) layerY[d] -= mid

  return { pos, meta: { t0, t1, u0, u1, layerY, radius, maxDepth: maxD } }
}

/**
 * 把树根**强行摆回同一个圆上**：半径统一、落在自己扇区的中线。
 * 为什么需要：relax 的互斥会把根推离各自的区域中心，于是「七个方向」的底盘就不圆了。
 * y 用第 0 层节点的实际均值平面（relax 会再次垂直居中，`meta.layerY` 不再是同一个坐标系）。
 * 必须在 relax 之后调用；调用后 pos 被改写，边的顶点由 pos 重建，所以渲染层会自动跟上。
 */
export function snapRootsToCircle(pos: Float32Array, g: Graph, meta: LayoutMeta): void {
  let sum = 0
  let cnt = 0
  for (let i = 0; i < g.n; i++) {
    if (g.depth[i] === 0) {
      sum += pos[i * 3 + 1]
      cnt++
    }
  }
  const y0 = cnt ? sum / cnt : 0
  const r = (meta.radius[0] * (U_MIN + 1)) / 2
  for (const v of g.roots) {
    const mid = (meta.t0[v] + meta.t1[v]) / 2
    pos[v * 3] = Math.cos(mid) * r
    pos[v * 3 + 1] = y0
    pos[v * 3 + 2] = Math.sin(mid) * r
  }
}