// 松弛层：以树布局为锚点做局部力松弛 —— 消重叠 + 关联靠拢 + **受控的高度自由**。
//
// x/z 有锚点（保树形与位置稳定）；y 自由但有上限 maxYDev（同层节点越多、
// 互斥推动次数越多，Y 漂移越会累积 —— 曾把 depth0 铺开 52 单位，层距才 11）。
// ⚠️ 上限用**软边界 + 每节点上限不同**，不能用「硬钳制到同一个平面」：
//    同层节点会被互斥一直推到边界，然后**全部停在同一个 Y**上 → 每个深度分成
//    上下两张薄片，层薄、节点少的中上段看起来就是「一层一层」（实测 42.7% 的
//    节点卡在钳制面上）。现在：dev → lim*tanh(dev/lim)，且 lim 按节点哈希取
//    [0.55,1]*maxYDev → 堆叠位置各不相同，薄片被抹成连续的一团，而 |dev| < lim
//    的不等式仍然严格成立（防漂移的作用不变）。
// 唯一硬约束是"前置必须低于后继"（Y 轴顺序投影），保证"基础 → 先进"不翻转。
//
// 两股**水平面**吸引力（**绝不碰 Y**，Y 被 depth 与顺序约束独占）：
//   ① prereqRestLen 弹簧：沿**所有** prereq 边拉，超过静息长度才生效。
//      必不可少 —— 布局是沿**布局树**做极坐标区域切分的，而布局树里每个非根
//      节点只认一个父（graph.ts 的 treeParent），全树 26% 的 prereq 边是非树边，
//      若没有这股力，它们的两端会永远分居树的两侧（实测最长 253，而树边中位 15）。
//   ② 同课程凝聚：拉向本课程质心，治"同类散开"。
// 每轮的位移上限 maxStep 就是安全兜底，**不需要给吸引力再加力上限**
// （加过，实测反而更差：长边被压制，拉不回来）。
//
// 互斥用均匀空间网格加速：每轮 O(n)，而不是 O(n²)。
import { COURSE_MEMBERS, NODE_COURSES } from './data'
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
  /**
   * ⚠ 高度自由度上限：节点最多偏离自己层平面多少。
   * 它与「层间距」的比值决定「一层一层」的强弱：
   *   - 太小（≤ 层间距）→ 每层是一条独立的带，中间有看得见的空隙 → 明显的层状
   *   - 约 1.5× 层间距 → 相邻层的 Y 带互相重叠，层状被抹成连续的一团
   * 实测（层间距 5.5~12）：6.5 → 12 时中上段 Y 密度调制 1.09→0.75、空白带 39%→25%，
   * 而且**最近距离反而变好**（4.47→4.92），顺序违反仍为 0。
   * 取 16 是为了**不压回 layout.ts 给每层加的 Y 抖动**（抖动幅度 = ±0.85×层间距，
   * 最大层间距 ~12 → 需要 4 之上还有余量）。
   * 配合下面的 tanh 软边界 + 每节点上限不同，不会再堆出一堆完美的平面。
   */
  maxYDev?: number
  /** 互斥力在 Y 方向的权重（<1 让节点优先在层内散开） */
  yRepelFactor?: number
  damping?: number
  maxStep?: number

  // ── 前置边吸引（静息长度弹簧，**只作用在水平面，绝不碰 Y**）──
  /** 理想边长：两点的水平距离小于它就完全不受力（避免与互斥打架） */
  prereqRestLen?: number
  /** 树边的吸引强度 */
  prereqStrength?: number
  /** 非树边（布局树不承认的那 ~26%）的强度倍率 —— 它们才是需要被拉回来的那些 */
  crossBoost?: number

  // ── 同课程凝聚（治"同类散开"）──
  /** 指向本课程质心的强度；0 = 关闭 */
  courseStrength?: number
  /** 死区：离质心水平距离小于它的节点完全不受力（保住课程内部的自然展布） */
  courseDeadZone?: number
  /** 凝聚力的单轮上限（实测必要：无上限会把课程压成团、最近距离从 5.2 掉到 3.9） */
  courseMaxForce?: number
}

/** 确定性哈希（0~1）。布局必须可重现，**不能用 Math.random** */
function hash01(i: number, salt: number): number {
  let x = (i + 1) * 2654435761 + salt * 40503
  x ^= x >>> 15
  x = Math.imul(x, 2246822519)
  x ^= x >>> 13
  return ((x >>> 0) % 100003) / 100003
}

export function relax(pos: Float32Array, g: Graph, opts: RelaxOptions = {}): number {
  const {
    iterations = 320,
    repelRadius = 16,
    repelStrength = 0.9,
    anchorStrength = 0.06,
    anchorYStrength = 0.006,
    relatedStrength = 0.07,
    minSepY = 4,
    maxYDev = 16,
    yRepelFactor = 0.6,
    damping = 0.85,
    maxStep = 2.5,
    prereqRestLen = 18,
    prereqStrength = 0.12,
    crossBoost = 3.5,
    courseStrength = 0.2,
    courseDeadZone = 26,
    courseMaxForce = 0.05,
  } = opts

  const n = g.n
  if (n < 2) return 0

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

  // ── 同课程质心缓冲（只登记有成员的课程；每轮重算，O(n)）──
  const activeCourses: number[] = []
  for (let c = 0; c < COURSE_MEMBERS.length; c++) if (COURSE_MEMBERS[c].length) activeCourses.push(c)
  const cenX = new Float64Array(COURSE_MEMBERS.length)
  const cenZ = new Float64Array(COURSE_MEMBERS.length)

  let itersRun = 0

  for (let it = 0; it < iterations; it++) {
    itersRun = it + 1
    if (courseStrength > 0) {
      for (const c of activeCourses) {
        const mem = COURSE_MEMBERS[c]
        let sx = 0
        let sz = 0
        for (const m of mem) {
          sx += px[m]
          sz += pz[m]
        }
        cenX[c] = sx / mem.length
        cenZ[c] = sz / mem.length
      }
    }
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

      // ④ 前置边吸引（静息长度弹簧，只走水平面）
      //    树边很近（p50 < rest），基本不受力；真正被拉的是那些非树边。
      if (prereqStrength > 0) {
        const rest = prereqRestLen
        const px0 = px[i]
        const pz0 = pz[i]
        for (let k = 0; k < 2; k++) {
          const list = k === 0 ? g.parents[i] : g.children[i]
          for (const j of list) {
            const isTree = k === 0 ? g.treeParent[i] === j : g.treeParent[j] === i
            const kk = isTree ? prereqStrength : prereqStrength * crossBoost
            const ddx = px[j] - px0
            const ddz = pz[j] - pz0
            const d = Math.sqrt(ddx * ddx + ddz * ddz)
            if (d <= rest || d < 1e-6) continue
            const f = ((d - rest) / d) * kk
            dx += ddx * f
            dz += ddz * f
          }
        }
      }

      // ⑤ 同课程凝聚：把同一门课的点拉向该课质心（治"同类散开"）。
      //    死区保住了课程内部的自然展布；只走水平面。
      if (courseStrength > 0) {
        const cs = NODE_COURSES[i]
        if (cs.length) {
          let tx = 0
          let tz = 0
          for (const c of cs) {
            tx += cenX[c]
            tz += cenZ[c]
          }
          const ddx = tx / cs.length - px[i]
          const ddz = tz / cs.length - pz[i]
          const d = Math.sqrt(ddx * ddx + ddz * ddz)
          if (d > courseDeadZone) {
            let f = ((d - courseDeadZone) / d) * courseStrength
            if (f > courseMaxForce) f = courseMaxForce
            dx += ddx * f
            dz += ddz * f
          }
        }
      }

      const step = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const scale = step > maxStep ? maxStep / step : 1
      px[i] += dx * scale * damping
      py[i] += dy * scale * damping
      pz[i] += dz * scale * damping
      const moved = step * scale * damping
      if (moved > maxMove) maxMove = moved
    }

    // ④ 高度：**软边界 + 每节点不同的上限**（取代原来的"硬钳到同一个平面"）
    //    旧做法让同层节点被互斥推到边界后全部停在同一个 Y 上 → 每个深度变成上下
    //    两张薄片；层薄、节点少的中上段看起来就是「一层一层」（实测 42.7% 卡在钳制面）。
    //    tanh 让贴近边界时平滑压缩、不会硬切；上限本身按节点哈希在 [0.55, 1] 变化
    //    → 堆叠高度各不相同，薄片被抹成连续的一团。|dev| < lim ≤ maxYDev 仍然成立。
    for (let i = 0; i < n; i++) {
      if (g.depth[i] === 0) continue // 根节点严格同高（snapRootsToCircle 会再对齐一次）
      const lim = maxYDev * (0.55 + 0.45 * hash01(i, 7))
      const dev = py[i] - ay[i]
      py[i] = ay[i] + lim * Math.tanh(dev / lim)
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
  return itersRun
}
