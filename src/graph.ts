// 图与派生量：全部基于数值索引，热路径里不再出现任何字符串查找。
// 一次性算出：邻接表、拓扑序、depth、后代闭包（位集）、布局树、子树大小。
import { EDGE_PAIRS, N } from './data'

export interface Graph {
  n: number
  children: number[][]
  parents: number[][]
  related: number[][]
  /** 前置边（扁平数组，提速松弛时的 Y 顺序投影） */
  preFrom: Int32Array
  preTo: Int32Array
  depth: Int32Array
  /** 后代闭包大小 */
  closure: Int32Array
  /** 后代位集：reach[v] = words 个 uint32 */
  reach: Uint32Array[]
  words: number
  /** 布局树：-1 = 根 */
  treeParent: Int32Array
  treeChildren: number[][]
  subtreeSize: Int32Array
  roots: number[]
}

// ── 角色（选中高亮用）──
export const R_NONE = 0
export const R_SELF = 1
export const R_UP = 2
export const R_DOWN = 3
export const R_COURSE = 4
export const R_RELATED = 5
/** 优先级：self > up/down > course > related > none（数值越小越优先） */
const RANK = [4, 0, 1, 1, 2, 3]

export function buildGraph(): Graph {
  const children: number[][] = Array.from({ length: N }, () => [])
  const parents: number[][] = Array.from({ length: N }, () => [])
  const related: number[][] = Array.from({ length: N }, () => [])
  const preFrom: number[] = []
  const preTo: number[] = []
  for (const e of EDGE_PAIRS) {
    if (e.type === 'prereq') {
      children[e.a].push(e.b)
      parents[e.b].push(e.a)
      preFrom.push(e.a)
      preTo.push(e.b)
    } else {
      related[e.a].push(e.b)
      related[e.b].push(e.a)
    }
  }

  // ── 拓扑序（Kahn）──
  const order = topoOrder(children, parents)

  // ── depth = 最长路径分层 ──
  const depth = new Int32Array(N)
  for (const v of order) {
    let d = 0
    for (const p of parents[v]) {
      const dp = depth[p] + 1
      if (dp > d) d = dp
    }
    depth[v] = d
  }

  // ── 后代闭包（位集，倒序拓扑 DP）──
  const words = (N + 31) >> 5
  const reach: Uint32Array[] = Array.from({ length: N }, () => new Uint32Array(words))
  for (let k = order.length - 1; k >= 0; k--) {
    const v = order[k]
    const rv = reach[v]
    for (const c of children[v]) {
      rv[c >> 5] |= 1 << (c & 31)
      const rc = reach[c]
      for (let w = 0; w < words; w++) rv[w] |= rc[w]
    }
  }
  const closure = new Int32Array(N)
  for (let i = 0; i < N; i++) {
    let s = 0
    const r = reach[i]
    for (let w = 0; w < words; w++) s += popcount(r[w])
    closure[i] = s
  }

  // ── 布局树：多前置时只认一个"树父"（depth 最大 → 闭包最大 → 下标最小）──
  const treeParent = new Int32Array(N).fill(-1)
  for (let v = 0; v < N; v++) {
    let best = -1
    let bd = -1
    let bc = -1
    for (const p of parents[v]) {
      const dp = depth[p]
      const cp = closure[p]
      if (dp > bd || (dp === bd && cp > bc) || (dp === bd && cp === bc && best >= 0 && p < best)) {
        best = p
        bd = dp
        bc = cp
      }
    }
    treeParent[v] = best
  }

  const treeChildren: number[][] = Array.from({ length: N }, () => [])
  for (let v = 0; v < N; v++) {
    const p = treeParent[v]
    if (p >= 0) treeChildren[p].push(v)
  }

  // ── 子树节点数（倒序拓扑累加）──
  const subtreeSize = new Int32Array(N).fill(1)
  for (let k = order.length - 1; k >= 0; k--) {
    const v = order[k]
    const p = treeParent[v]
    if (p >= 0) subtreeSize[p] += subtreeSize[v]
  }

  // 子节点按子树大小降序（大分支先分到更好的位置）；此处只排一次，布局直接复用
  for (let v = 0; v < N; v++) {
    const kids = treeChildren[v]
    if (kids.length > 1) kids.sort((a, b) => subtreeSize[b] - subtreeSize[a] || a - b)
  }

  const roots: number[] = []
  for (let v = 0; v < N; v++) if (treeParent[v] < 0) roots.push(v)

  return {
    n: N,
    children,
    parents,
    related,
    preFrom: Int32Array.from(preFrom),
    preTo: Int32Array.from(preTo),
    depth,
    closure,
    reach,
    words,
    treeParent,
    treeChildren,
    subtreeSize,
    roots,
  }
}

/** 前序知识点（祖先闭包，含间接） */
export function ancestorsOf(g: Graph, v: number): number[] {
  const out: number[] = []
  const seen = new Uint8Array(g.n)
  const stack: number[] = []
  for (const p of g.parents[v]) {
    if (!seen[p]) {
      seen[p] = 1
      stack.push(p)
    }
  }
  while (stack.length) {
    const x = stack.pop()!
    out.push(x)
    for (const p of g.parents[x]) {
      if (!seen[p]) {
        seen[p] = 1
        stack.push(p)
      }
    }
  }
  return out
}

/** 选中 v 后每个节点的角色（长度 = n 的 Uint8Array，0 = none） */
export function rolesOf(
  g: Graph,
  v: number,
  nodeCourses: number[][],
  courseMembers: number[][],
): Uint8Array {
  const r = new Uint8Array(g.n)
  const put = (i: number, role: number) => {
    if (RANK[role] < RANK[r[i]]) r[i] = role
  }
  // 同课程成员
  for (const c of nodeCourses[v]) for (const m of courseMembers[c]) put(m, R_COURSE)
  // 前序（祖先）
  for (const a of ancestorsOf(g, v)) put(a, R_UP)
  // 延伸（后代，直接读位集，无需遍历）
  const rv = g.reach[v]
  for (let w = 0; w < g.words; w++) {
    const bits = rv[w]
    if (!bits) continue
    const base = w << 5
    for (let b = 0; b < 32; b++) if (bits & (1 << b)) put(base + b, R_DOWN)
  }
  // 关联
  for (const x of g.related[v]) put(x, R_RELATED)
  r[v] = R_SELF
  return r
}

// ── 内部工具 ──
function topoOrder(children: number[][], parents: number[][]): number[] {
  const n = children.length
  const indeg = new Int32Array(n)
  for (let i = 0; i < n; i++) indeg[i] = parents[i].length
  const order: number[] = []
  for (let i = 0; i < n; i++) if (indeg[i] === 0) order.push(i)
  for (let h = 0; h < order.length; h++) {
    for (const c of children[order[h]]) if (--indeg[c] === 0) order.push(c)
  }
  return order
}

function popcount(x: number): number {
  let v = x | 0
  v = v - ((v >>> 1) & 0x55555555)
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333)
  v = (v + (v >>> 4)) & 0x0f0f0f0f
  return Math.imul(v, 0x01010101) >>> 24
}
