// 左上角面板：Logo + 「图例 / 卡片」二选一 + 折叠。
// ★ 这是**唯一**知道左侧 DOM 结构的地方：main.ts 不再拼任何 HTML，只通过 createPanel() 的 API 驱动。
//   面板内部保证「同一时间只显示图例或卡片」，外部不需要（也不应该）去动 legend/card 的显隐。
import {
  COURSE_MEMBERS,
  COURSES,
  DISC_HEX,
  DISCIPLINES,
  GROUPS,
  NODE_COURSES,
  NODE_DISCS,
  NODES,
  disciplineNameOf,
} from './data'
import type { Graph } from './graph'
import { R_COURSE, R_DOWN, R_RELATED, R_SELF, R_UP } from './graph'
import { formatPeople, MINI_COURSES, MINI_MEMBERS } from './mini-courses'

const STAGE_CN: Record<string, string> = {
  primary: '小学',
  middle: '初中',
  high_school: '高中',
  undergrad: '本科',
}

/** 角色 → 悬停提示里的徽标文案（main.ts 的 tooltip 用） */
export const ROLE_LABEL: Record<number, string> = {
  [R_SELF]: '选中',
  [R_UP]: '前置',
  [R_DOWN]: '下游',
  [R_COURSE]: '同课程',
  [R_RELATED]: '关联',
}

export type PanelHooks = {
  /** 点图例里的专业类 chip（"同一个再点一次 = 取消"由调用方判断） */
  onSelectDisc(di: number): void
  /** 卡片里的课程 / 知识点链接 */
  onSelectCourse(ci: number): void
  onSelectNode(i: number): void
  /** 卡片右上角 ✕ */
  onClose(): void
}

export type Panel = {
  /** Logo 七个字母上色；colors 顺序 = 底盘扇区顺序（View.deckHex） */
  paintLogo(colors: string[]): void
  /** 全局默认态：显示图例、隐藏卡片 */
  showLegend(): void
  /** 图例当前激活的 chip（-1 = 全不激活） */
  setActiveDisc(di: number): void
  /**
   * 折叠 / 展开面板。
   * ★ 目前**没有任何 UI 触发**（原来的折叠按钮已移除）：这项动效将来由入场/退场动画
   *   在时间轴上调用 setCollapsed(true/false) 自动完成。面板只负责挂 `.collapsed` 类，
   *   宽度过渡写在 CSS（#panel 的 transition）里。
   */
  setCollapsed(collapsed: boolean): void
  showNodeCard(i: number, roles: Uint8Array | null): void
  showDiscCard(di: number): void
  showCourseCard(ci: number): void
  /** 右侧列表里「独立的课」被点中时的卡片（mi = MINI_COURSES 下标） */
  showMiniCard(mi: number): void
}

/** Logo 大字掺白比例：七个颜色不跟底盘抢眼 */
const LOGO_WHITE = 0.22

function lighten(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const to = (v: number) => Math.round(v + (255 - v) * LOGO_WHITE).toString(16).padStart(2, '0')
  return `#${to((n >> 16) & 255)}${to((n >> 8) & 255)}${to(n & 255)}`
}

/**
 * 「独立的课」详情卡的 HTML。
 * ★ 抽成**共用函数**：左栏的 #card 与右二面板 #detail 用的是同一段 HTML
 *   （CSS 里那组规则也是 `#card, #detail` 成对写的），别再各写一份。
 * 可选操作：`.close`（关闭）、`.link[data-node]`（点知识点）。
 */
export function miniCourseCardHtml(mi: number): string {
  const c = MINI_COURSES[mi]
  const members = MINI_MEMBERS[mi]
  const byDisc = new Map<number, number>()
  for (const i of members) for (const di of NODE_DISCS[i]) byDisc.set(di, (byDisc.get(di) ?? 0) + 1)
  const topDisc = [...byDisc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  return `
    <span class="close">✕</span>
    <h2>${c.name}</h2>
    <div class="en">${c.nameEn}</div>
    <div class="tags"><span class="tag">${c.provider}</span></div>
    <div class="counts">
      知识点：<b>${members.length}</b> 个<br/>
      学过的人：<b>${formatPeople(c.learners)}</b><br/>
      跨越 <b>${byDisc.size}</b> 个专业类
    </div>
    <div class="row">${c.blurb}</div>
    <div class="ltitle">涉及的专业类</div>
    <div class="tags">${topDisc
      .map(
        ([di, n]) =>
          `<span class="tag"><i class="sw" style="background:${DISC_HEX[di]}"></i>${DISCIPLINES[di].name} · ${n}</span>`,
      )
      .join('')}</div>
    <div class="ltitle">本课知识点（可点击）</div>
    <div class="tags">${members
      .map(i => `<span class="tag link" data-node="${i}">${NODES[i].name}</span>`)
      .join('')}</div>
    <div class="note">点 ✕ 或 Esc 取消</div>
  `
}

export function createPanel(g: Graph, hooks: PanelHooks): Panel {
  const panel = document.getElementById('panel')!
  const legend = document.getElementById('legend')!
  const card = document.getElementById('card')!
  const letters = document.querySelectorAll<HTMLElement>('#logo .l1 i')

  // ── 折叠逻辑（保留，但没有 UI 触发）：将来由动画调用 setCollapsed() ──
  function setCollapsed(collapsed: boolean): void {
    panel.classList.toggle('collapsed', collapsed)
  }

  // ── 图例：只列"实际用到的学科"（骨架有 92 个专业类，未收录的不占版面）──
  const used = new Set<number>()
  for (let i = 0; i < g.n; i++) for (const di of NODE_DISCS[i]) used.add(di)
  legend.innerHTML = GROUPS.map(grp => {
    const chips = DISCIPLINES.map((d, i) => ({ d, i }))
      .filter(({ d, i }) => d.group === grp.code && used.has(i))
      .map(
        ({ d, i }) =>
          `<span class="chip clickable" data-disc="${i}"><i style="background:${DISC_HEX[i]}"></i>${d.name}</span>`,
      )
      .join('')
    return chips ? `<div class="g"><span class="gname">${grp.name}</span><span class="chips">${chips}</span></div>` : ''
  }).join('')

  /** 内容二选一 —— 显隐**只有这一处**，外面不碰 */
  function showContent(which: 'legend' | 'card'): void {
    legend.classList.toggle('hidden', which !== 'legend')
    card.classList.toggle('hidden', which !== 'card')
  }

  // 事件全部委托：图例 chip、卡片里的链接、卡片 ✕
  legend.addEventListener('click', e => {
    const el = (e.target as HTMLElement).closest('.chip') as HTMLElement | null
    if (el && el.dataset.disc !== undefined) hooks.onSelectDisc(Number(el.dataset.disc))
  })
  card.addEventListener('click', e => {
    const el = e.target as HTMLElement
    if (el.closest('.close')) return hooks.onClose()
    const link = el.closest('.link') as HTMLElement | null
    if (!link) return
    if (link.dataset.course !== undefined) hooks.onSelectCourse(Number(link.dataset.course))
    else if (link.dataset.node !== undefined) hooks.onSelectNode(Number(link.dataset.node))
  })

  return {
    paintLogo(colors) {
      colors.forEach((hex, k) => {
        const el = letters[k]
        if (el) el.style.color = lighten(hex)
      })
    },

    showLegend() {
      showContent('legend')
    },

    setActiveDisc(di) {
      for (const el of legend.querySelectorAll<HTMLElement>('.chip')) {
        el.classList.toggle('active', di >= 0 && Number(el.dataset.disc) === di)
      }
    },

    setCollapsed,

    /** 知识点卡片 */
    showNodeCard(i, roles) {
      const n = NODES[i]
      const discs = n.disciplines.map(disciplineNameOf).join(' / ')
      const courses = NODE_COURSES[i]
        .map(ci => `<span class="link" data-course="${ci}">${COURSES[ci].name}</span>`)
        .join(' · ')
      const members = new Set<number>()
      for (const c of NODE_COURSES[i]) for (const m of COURSE_MEMBERS[c]) members.add(m)
      members.delete(i)
      let up = 0
      if (roles) for (let k = 0; k < roles.length; k++) if (roles[k] === R_UP) up++

      card.innerHTML = `
        <span class="close">✕</span>
        <h2>${n.name}</h2>
        <div class="en">${n.nameEn}</div>
        <div class="tags">${n.tags.map(t => `<span class="tag">${t}</span>`).join('')}</div>
        <div class="row">学科：${discs}</div>
        <div class="row">所属课程：${courses}</div>
        <div class="counts">
          同课程知识点：<b>${members.size}</b> 个<br/>
          前置：<b>${up}</b> 个<br/>
          下游：<b>${g.closure[i]}</b> 个
        </div>
        <div class="note">点课程名可看该课程内部</div>
      `
      showContent('card')
    },

    /** 专业类卡片（点图例 chip） */
    showDiscCard(di) {
      const d = DISCIPLINES[di]
      const grp = GROUPS.find(x => x.code === d.group)
      const members: number[] = []
      // ★ 用**全部 disciplines**：66 个节点同时属于两个专业类（K12 艺术 = 音乐+美术）
      for (let i = 0; i < g.n; i++) if (NODE_DISCS[i].includes(di)) members.push(i)
      // 该类落在哪些课程里，按点数降序
      const byCourse = new Map<number, number>()
      for (const i of members) for (const c of NODE_COURSES[i]) byCourse.set(c, (byCourse.get(c) ?? 0) + 1)
      const top = [...byCourse.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
      card.innerHTML = `
        <span class="close">✕</span>
        <h2><span class="swatch" style="background:${DISC_HEX[di]}"></span>${d.name}</h2>
        <div class="en">${grp ? grp.name : ''}</div>
        <div class="counts">
          知识点：<b>${members.length}</b> 个<br/>
          分布在 <b>${byCourse.size}</b> 门课程里
        </div>
        <div class="ltitle">主要课程（可点击）</div>
        <div class="tags">${top
          .map(([c, n]) => `<span class="tag link" data-course="${c}">${COURSES[c].name} · ${n}</span>`)
          .join('')}</div>
        <div class="note">点 ✕ 或 Esc 可取消高亮</div>
      `
      showContent('card')
    },

    /** 课程卡片（点卡片里的课程名） */
    showCourseCard(ci) {
      const c = COURSES[ci]
      const members = COURSE_MEMBERS[ci]
      const byDisc = new Map<number, number>()
      let dmin = Infinity
      let dmax = -1
      for (const i of members) {
        for (const di of NODE_DISCS[i]) byDisc.set(di, (byDisc.get(di) ?? 0) + 1)
        if (g.depth[i] < dmin) dmin = g.depth[i]
        if (g.depth[i] > dmax) dmax = g.depth[i]
      }
      const topDisc = [...byDisc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
      card.innerHTML = `
        <span class="close">✕</span>
        <h2>${c.name}</h2>
        <div class="en">${(STAGE_CN[c.stage] ?? c.stage) + ' · ' + c.id}</div>
        <div class="counts">
          知识点：<b>${members.length}</b> 个<br/>
          深度范围：<b>d${dmin} ~ d${dmax}</b><br/>
          跨越 <b>${byDisc.size}</b> 个专业类
        </div>
        <div class="ltitle">涉及的专业类</div>
        <div class="tags">${topDisc
          .map(([di, n]) => `<span class="tag"><i class="sw" style="background:${DISC_HEX[di]}"></i>${DISCIPLINES[di].name} · ${n}</span>`)
          .join('')}</div>
        <div class="ltitle">课程内知识点（可点击）</div>
        <div class="tags">${members
          .map(i => `<span class="tag link" data-node="${i}">${NODES[i].name}</span>`)
          .join('')}</div>
        <div class="note">已高亮本课程的节点与连线（显示逻辑同图例分类）</div>
      `
      showContent('card')
    },

    /**
     * 「独立的课」卡片（点右侧列表里的课）。
     * ★ 与 showCourseCard 的区别：那门课是**骨架里的**大课程（几百个知识点、按教材编排）；
     *   这里是内容产品，只挑了若干知识点讲 —— 所以直接列 MINI_MEMBERS 的成员。
     * HTML 与右二面板（#detail）共用 miniCourseCardHtml()。
     */
    showMiniCard(mi) {
      card.innerHTML = miniCourseCardHtml(mi)
      showContent('card')
    },
  }
}
