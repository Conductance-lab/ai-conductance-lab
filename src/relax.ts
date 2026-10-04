// 松弛层：以树布局为锚点做局部力松弛 —— 消重叠 + 关联自动靠拢 + **受控的高度自由**。
//
// 不是纯力导向：x/z 有强锚点（保树形与位置稳定）；y 是自由的，但有**上限** ——
//   节点最多偏离自己层平面 maxYDev（默认 5），所以层会自然起伏、却不会揉成一团。
// 为什么需要上限：同层节点越多，三维互斥推动的次数越多，Y 漂移就会累积 ——
//   实测 220 节点时曾把 depth0 铺开 52 单位（层距才 11），层次完全看不清。
// 互斥力在 Y 方向另乘 yRepelFactor（默认 0.3），让节点优先在层内散开。
// 唯一硬约束是"前置必须低于后继"（Y 轴顺序投影），保证"基础 → 先进"不翻转。
// 互斥用均匀空间网格加速：每轮 O(n)，而不是 O(n²)。
import type { Graph } from './graph'

export interface RelaxOptions {
  iterations?: number
  /** 互斥半径（= 网格粒度） */
  repelRadius?: number
  repelStrength?: number
  /** x/z 锚点强度（保树形与位置稳定） */
  anchorStrength?: number
  /** y 锚点强度（越小，高度越自由） */
  anchorYStrength?: number
  relatedStrength?: number
  /** 前置与后继之间的最小垂直间距（顺序硬约束） */
  minSepY?: number
  /** ⚠ 高度自由度上限：节点最多偏离自己层平面多少（防止同层被揉成一团） */
  maxYDev?: number
  /** 互斥力在 Y 方向的权重（<1 让节点优先在层内散开） */
  yRepelFactor?: number
  damping?: number
  maxStep?: number
}

export function relax(pos: Float32Array, g: Graph, opts: RelaxOptions = {}): void {
  const {
    iterations = 320,
    repelRadius = 16,
    repelStrength = 0.9,
    anchorStrength = 0.12,
    anchorYStrength = 0.006,
    relatedStrength = 0.07,
    minSepY = 4,
    maxYDev = 6.5,
    yRepelFactor = 0.6,
    damping = 0.85,
    maxStep = 2.5,
  } = opts

  const n = g.n
  if (n < 2) return

  const px = new Float32Array(n)
  const py = new Float32Array(n)
  const pz = new Float32Array(n)
  const ax = new Float32Array(n)
  const ay = new Float32Array(n)
  const az = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3]
    const y = pos[i * 3 + 1]
    const z = pos[i * 3 + 2]
    px[i] = ax[i] = x
    py[i] = ay[i] = y
    pz[i] = az[i] = z
  }

  const { preFrom, preTo, related } = g

  // ── 均匀空间网格（CSR，cell = 互斥半径）：每轮 O(n)，无 Map、无逐格数组 ──
  const inv = 1 / repelRadius
  const margin = repelRadius * 3
  let loX = Infinity
  let loY = Infinity
  let loZ = Infinity
  let hiX = -Infinity
  let hiY = -Infinity
  let hiZ = -Infinity
  for (let i = 0; i < n; i++) {
    const x = ax[i]
    const y = ay[i]
    const z = az[i]
    if (x < loX) loX = x
    if (x > hiX) hiX = x
    if (y < loY) loY = y
    if (y > hiY) hiY = y
    if (z < loZ) loZ = z
    if (z > hiZ) hiZ = z
  }
  const oX = loX - margin
  const oY = loY - margin
  const oZ = loZ - margin
  const nx = Math.max(1, Math.ceil((hiX - loX + margin * 2) * inv))
  const ny = Math.max(1, Math.ceil((hiY - loY + margin * 2) * inv))
  const nz = Math.max(1, Math.ceil((hiZ - loZ + margin * 2) * inv))
  const cellCount = nx * ny * nz
  const cellStart = new Int32Array(cellCount + 1)
  const cellCursor = new Int32Array(cellCount)
  const cellItems = new Int32Array(n)
  const cellX = new Int32Array(n)
  const cellY = new Int32Array(n)
  const cellZ = new Int32Array(n)
  const near: number[] = []

  for (let it = 0; it < iterations; it++) {
    // 重建网格：计数 → 前缀和 → 填充（全部连续内存）
    cellStart.fill(0)
    for (let i = 0; i < n; i++) {
      let cx = Math.floor((px[i] - oX) * inv)
      let cy = Math.floor((py[i] - oY) * inv)
      let cz = Math.floor((pz[i] - oZ) * inv)
      if (cx < 0) cx = 0
      else if (cx >= nx) cx = nx - 1
      if (cy < 0) cy = 0
      else if (cy >= ny) cy = ny - 1
      if (cz < 0) cz = 0
      else if (cz >= nz) cz = nz - 1
      cellX[i] = cx
      cellY[i] = cy
      cellZ[i] = cz
      cellStart[cx + cy * nx + cz * nx * ny + 1]++
    }
    for (let k = 1; k <= cellCount; k++) cellStart[k] += cellStart[k - 1]
    cellCursor.set(cellStart.subarray(0, cellCount))
    for (let i = 0; i < n; i++) {
      const ci = cellX[i] + cellY[i] * nx + cellZ[i] * nx * ny
      cellItems[cellCursor[ci]++] = i
    }

    let maxMove = 0
    for (let i = 0; i < n; i++) {
      let dx = 0
      let dy = 0
      let dz = 0

      // ① 三维互斥：只扫 3×3×3 邻域
      near.length = 0
      const cxc = cellX[i]
      const cyc = cellY[i]
      const czc = cellZ[i]
      for (let a = -1; a <= 1; a++) {
        const ca = cxc + a
        if (ca < 0 || ca >= nx) continue
        for (let b = -1; b <= 1; b++) {
          const cb = cyc + b
          if (cb < 0 || cb >= ny) continue
          for (let c = -1; c <= 1; c++) {
            const cc = czc + c
            if (cc < 0 || cc >= nz) continue
            const ci = ca + cb * nx + cc * nx * ny
            for (let k = cellStart[ci]; k < cellStart[ci + 1]; k++) near.push(cellItems[k])
          }
        }
      }
      for (const j of near) {
        if (i === j) continue
        let ddx = px[i] - px[j]
        let ddy = py[i] - py[j]
        let ddz = pz[i] - pz[j]
        let dist = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz)
        if (dist < 1e-4) {
          // 确定性抖动（不用 Math.random，保证结果可复现）
          ddx = ((i * 31 + j * 17) % 7) / 7 - 0.5
          ddy = ((i * 11 + j * 23) % 7) / 7 - 0.5
          ddz = ((i * 13 + j * 29) % 7) / 7 - 0.5
          dist = 1e-2
        }
        if (dist < repelRadius) {
          const f = (repelStrength * (repelRadius - dist)) / repelRadius / dist
          dx += ddx * f
          dy += ddy * f * yRepelFactor
          dz += ddz * f
        }
      }

      // ② 锚点：x/z 强（保树形）、y 弱（高度自由）
      dx += (ax[i] - px[i]) * anchorStrength
      dz += (az[i] - pz[i]) * anchorStrength
      dy += (ay[i] - py[i]) * anchorYStrength

      // ③ related 吸引（含高度）
      for (const j of related[i]) {
        dx += (px[j] - px[i]) * relatedStrength
        dy += (py[j] - py[i]) * relatedStrength * 0.5
        dz += (pz[j] - pz[i]) * relatedStrength
      }

      const step = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const scale = step > maxStep ? maxStep / step : 1
      px[i] += dx * scale * damping
      py[i] += dy * scale * damping
      pz[i] += dz * scale * damping
      const moved = step * scale * damping
      if (moved > maxMove) maxMove = moved
    }

    // ④ 高度自由度钳制：允许层内自然起伏，但不允许漂到别的层去。
    //    否则同层节点越多、互斥推动次数越多，Y 漂移越会累积（曾经 depth0 铺开 52 单位）。
    for (let i = 0; i < n; i++) {
      const lo = ay[i] - maxYDev
      const hi = ay[i] + maxYDev
      if (py[i] < lo) py[i] = lo
      else if (py[i] > hi) py[i] = hi
    }

    // ⑤ 唯一的硬约束：前置必须低于后继（放在钳制之后，防止钳制造出逆序）
    for (let pass = 0; pass < 2; pass++) {
      for (let e = 0; e < preFrom.length; e++) {
        const u = preFrom[e]
        const v = preTo[e]
        const gap = py[v] - py[u]
        if (gap < minSepY) {
          const push = (minSepY - gap) * 0.5
          py[u] -= push
          py[v] += push
        }
      }
    }

    // ⑥ 收敛提前退出：迭代是对称的，跑满 iterations 是浪费。
    //    moved 已含 maxStep 截断与阻尼，能真实反映本轮最大位移。
    if (maxMove < 0.01) break
  }

  // 写回 + 重新垂直居中
  let meanY = 0
  for (let i = 0; i < n; i++) meanY += py[i]
  meanY /= n
  for (let i = 0; i < n; i++) {
    pos[i * 3] = px[i]
    pos[i * 3 + 1] = py[i] - meanY
    pos[i * 3 + 2] = pz[i]
  }
}
