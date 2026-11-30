/**
 * ★「网站情况」—— 每次向 `/chat` 提问时，随消息一起发给后端的**运行时快照**。
 *
 * 为什么要有它：站内助手只讲解"这个知识库是什么、怎么用"。要答得准，它得知道
 * 用户此刻站在哪个地址、用的是竖屏还是横屏、三四维视图停在哪一层、这棵树有多大 ——
 * 这些**服务端推不出来**，只能由前端在提问时上报。
 *
 * 分工（改文案时别找错地方）：
 *   · 静态说明（是什么 / 怎么用 / FAQ / 职责边界 / 对外接口清单）→ `data/site-kb.json`
 *     （构建时烘成 `public/kb/site.json`，服务端 `buildSiteBrief` / `buildScopeBrief` 渲染）
 *   · 实时情况（本文件）→ 只放"这一刻"的东西，不写任何科普文案。
 *
 * 后端接收处：`agents/chat/index.ts` 的 `SiteContext` / `buildSiteContextText()`，
 * 那边对每个字段都做类型与长度兜底（这是会被拼进 prompt 的外部输入）。
 */
import { COURSES, DISCIPLINES, NODES } from './data'

export type SiteContext = {
  /** 站点名（固定） */
  site: string
  /** 对外地址，例如 https://ai.conductance-lab.xyz —— 知识库就是它下面的 /kb/** 静态文件 */
  origin: string
  /** 用户此刻打开的完整地址 */
  url: string
  /** 当前是竖屏骨架还是横屏骨架 */
  layout: 'portrait' | 'landscape'
  /** 三维高亮停在哪一层：none / disc / course / node / set */
  view: string
  /** 选中的对象类型（没有选中就是 null） */
  focus: 'disc' | 'course' | 'node' | null
  /** 这棵树的规模（前端手上就是权威数据，不用再请求） */
  kb: { disciplines: number; courses: number; nodes: number }
}

/** 站名只在这里写一次，前端与提示词两边都对得上 */
const SITE_NAME = 'AICLASS.CENTER'

/**
 * 组装一份网站情况快照。
 * @param portrait 当前是否竖屏骨架（sidebar 的判据，不要在这里重新 matchMedia）
 * @param view     三维当前高亮模式（ViewMode）
 * @param focus    当前聚焦对象的层级（没有选中传 null）
 */
export function buildSiteContext(input: {
  portrait: boolean
  view: string
  focus: 'disc' | 'course' | 'node' | null
}): SiteContext {
  const loc = globalThis.location
  return {
    site: SITE_NAME,
    origin: loc?.origin ?? '',
    url: loc?.href ?? '',
    layout: input.portrait ? 'portrait' : 'landscape',
    view: input.view,
    focus: input.focus,
    kb: { disciplines: DISCIPLINES.length, courses: COURSES.length, nodes: NODES.length },
  }
}
