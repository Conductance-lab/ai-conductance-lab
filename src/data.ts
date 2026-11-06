// 数据层：唯一与 data/*.json 打交道的地方。
// 职责：加载 → 规范化 → 把字符串 id 全部编译成数值索引，让上层零查找。
import discRaw from '../data/disciplines.json'
import coursesRaw from '../data/courses.json'
import nodesRaw from '../data/nodes.json'
import edgesRaw from '../data/edges.json'

export interface Group {
  code: string
  name: string
  nameEn?: string
}
export interface Discipline {
  id: string // = 专业类代码
  group: string
  name: string
  nameEn?: string
  /**
   * ★ 文本介绍（80–140 字，纯文本，可含最多一个换行）。
   *   只讲"这个学科研究什么"，**不列课程/知识点名**；右栏的学科卡会流式显示它。
   *   缺省 ⇒ 右栏自动跳过这一段（不会留空框）。
   */
  desc?: string
}
export interface Major {
  id: string
  subject: string
  name: string
}
export interface Course {
  id: string
  name: string
  nameEn: string
  stage: string
  disciplines: string[]
  prereqCourses: string[]
  /** 文本介绍（60–120 字，纯文本）。只讲这门课解决什么问题、学完能做什么，**不列知识点** */
  desc?: string
}
export interface KNode {
  id: string
  name: string
  nameEn: string
  disciplines: string[]
  courses: string[]
  tags: string[]
  /** 文本介绍（40–90 字，纯文本）。只讲这个概念是什么/为什么重要/用在哪，**不提前置下游** */
  desc?: string
}
export interface KEdge {
  from: string
  to: string
  type: 'prereq' | 'related'
  status: string
  main?: boolean
  source?: string
}
export interface EdgePair {
  a: number
  b: number
  type: 'prereq' | 'related'
}

const discDoc = discRaw as { groups: Group[]; subjects: Discipline[]; majors?: Major[] }
export const GROUPS: Group[] = discDoc.groups
export const DISCIPLINES: Discipline[] = discDoc.subjects
export const MAJORS: Major[] = discDoc.majors ?? []
export const COURSES: Course[] = (coursesRaw as { courses: Course[] }).courses
export const NODES: KNode[] = nodesRaw as unknown as KNode[]

/**
 * 一次性迁移映射：早期 POC 用的是"研究生一级学科"id，现在骨架换成"本科专业类代码"。
 * 新数据请直接写专业类代码（如 "0809"）。
 */
const DISC_ALIAS: Record<string, string> = {
  math: '0701',
  ee: '0807',
  ice: '0807',
  control: '0808',
  cs: '0809',
}

// ── 一次性建好的索引 ──
export const N: number = NODES.length
export const NODE_IDS: string[] = NODES.map(n => n.id)
export const NODE_INDEX: Map<string, number> = new Map(NODE_IDS.map((id, i) => [id, i]))
export const DISC_INDEX: Map<string, number> = new Map(DISCIPLINES.map((d, i) => [d.id, i]))
export const COURSE_INDEX: Map<string, number> = new Map(COURSES.map((c, i) => [c.id, i]))

/** 学科 id（含旧别名）→ 下标 */
export function discIndex(id: string): number {
  return DISC_INDEX.get(DISC_ALIAS[id] ?? id) ?? 0
}

/** 每个节点的主学科索引（决定颜色） */
export const NODE_DISC: Int32Array = Int32Array.from(NODES.map(n => discIndex(n.disciplines[0] ?? '')))

/**
 * ★ 每个节点**所属的全部**专业类索引（不是只有 disciplines[0]）。
 * 66 个节点同时属于两个专业类（如 K12 艺术三门课 = `['1302','1304']`）。
 * 「按专业类筛选/统计」必须用这个，否则音乐/美术之类的类别会少算 3/4 的节点。
 */
export const NODE_DISCS: number[][] = NODES.map(n => {
  const s = new Set<number>()
  for (const id of n.disciplines) s.add(discIndex(id))
  if (!s.size) s.add(0)
  return [...s]
})

/** 每个节点所属的课程索引 */
export const NODE_COURSES: number[][] = NODES.map(n =>
  n.courses.map(c => COURSE_INDEX.get(c) ?? -1).filter(i => i >= 0),
)

/** 每门课程的成员节点索引（课程 → 成员，反向索引） */
export const COURSE_MEMBERS: number[][] = (() => {
  const m: number[][] = COURSES.map(() => [])
  NODE_COURSES.forEach((cs, i) => {
    for (const c of cs) m[c].push(i)
  })
  return m
})()

/** accepted 的边，编译成索引对 */
export const EDGE_PAIRS: EdgePair[] = []
for (const e of (edgesRaw as { edges: KEdge[] }).edges) {
  if (e.status !== 'accepted') continue
  const a = NODE_INDEX.get(e.from)
  const b = NODE_INDEX.get(e.to)
  if (a === undefined || b === undefined) continue
  EDGE_PAIRS.push({ a, b, type: e.type })
}

/**
 * 数据指纹（FNV-1a，覆盖节点数与全部边的端点）。
 * 用途：`scripts/precompute-layout.ts` 把布局坐标烘成 `public/layout.json` 并写入本指纹；
 * 运行时若指纹对不上（说明数据改过、烘出来的坐标已过期），就退回现场计算。
 * ⚠️ 改了 relax.ts 的参数但没重跑预计算时指纹不会变，此时结果是"旧参数"的布局——
 *    改参数后请手动 `npm run precompute`。
 */
export const DATA_SIGNATURE: number = (() => {
  let h = 2166136261 >>> 0
  const mix = (v: number) => {
    h ^= v >>> 0
    h = Math.imul(h, 16777619) >>> 0
  }
  mix(N)
  for (const p of EDGE_PAIRS) {
    mix(p.a)
    mix(p.b)
  }
  return h >>> 0
})()

/**
 * 颜色**不写死在分类标准里**，由渲染层按骨架生成：
 * · **色相由门类决定**（12 门类均分 360°，同门类 = 同色系，一眼可辨归属）；
 * · **专业类在门类内错开**：小范围色相偏移 + 三档明度 + 两档饱和。
 */
export const DISC_HEX: string[] = (() => {
  const groupIdx = new Map(GROUPS.map((g, i) => [g.code, i]))
  const counts = new Map<string, number>()
  for (const s of DISCIPLINES) counts.set(s.group, (counts.get(s.group) ?? 0) + 1)
  const seen = new Map<string, number>()
  const band = (360 / GROUPS.length) * 0.78 // 门类色相带宽（留 22% 间隙）
  return DISCIPLINES.map(s => {
    const gi = groupIdx.get(s.group) ?? 0
    const n = counts.get(s.group) ?? 1
    const k = seen.get(s.group) ?? 0
    seen.set(s.group, k + 1)
    const t = n > 1 ? k / (n - 1) : 0.5
    const hue = (gi * (360 / GROUPS.length) + (t - 0.5) * band + 360) % 360
    const light = 0.45 + (k % 3) * 0.1
    const sat = 0.58 + (Math.floor(k / 3) % 2) * 0.16
    return hslToHex(hue, sat, light)
  })
})()

/** 学科 id（含旧别名）→ 显示名 */
export function disciplineNameOf(id: string): string {
  return DISCIPLINES[discIndex(id)]?.name ?? id
}

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(255 * v)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}
