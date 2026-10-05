// 左上角面板：Logo + 三级导航（类别 → 课程 → 知识点）+ 折叠。
// ★ 这是**唯一**知道左侧 DOM 结构的地方：main.ts 不拼任何 HTML，只通过 createPanel() 的 API 驱动。
//
// 三级导航怎么滑：
//   三块 .screen 排成一条横向 track（宽 300%），靠 CSS 变量 `--i` 平移 `-100%/3 * i` ——
//   100% 是 track 自己的宽度，除以 3 正好是一屏，于是 i=0/1/2 就是第 0/1/2 层。
//   裁剪由 #navView（overflow:hidden）负责，所以**滑动只发生在面板内部**，不带动页面。
//
// 层级谁说了算：面板**不自己维护导航栈**，一律由 setMode 驱动（单一状态源）：
//   mode='none'   → showLegend()       第 0 层：类别（图例）
//   mode='disc'   → showDiscCourses()  第 1 层：该专业类的课程列表
//   mode='course' → showCourseNodes()  第 2 层：该课程的知识点列表
//   mode='node'   → showNode()         第 2 层 + 标出选中的知识点
// 面板只额外记住 lastDisc（从哪个专业类进来的）/ curCourse（在看哪门课）/ curSel，
// 用来拼面包屑、判断"要不要换一门课"。
import {
  COURSES,
  COURSE_MEMBERS,
  DISC_HEX,
  DISCIPLINES,
  GROUPS,
  NODES,
  NODE_COURSES,
  NODE_DISC,
  NODE_DISCS,
  discIndex,
} from './data'
import type { Graph } from './graph'
import { R_COURSE, R_DOWN, R_RELATED, R_SELF, R_UP } from './graph'
import { formatPeople, MINI_COURSES, MINI_MEMBERS } from './mini-courses'

/** 角色 → 悬停提示里的徽标文案（main.ts 的 tooltip 用） */
export const ROLE_LABEL: Record<number, string> = {
  [R_SELF]: '选中',
  [R_UP]: '前置',
  [R_DOWN]: '下游',
  [R_COURSE]: '同课程',
  [R_RELATED]: '关联',
}

export type PanelHooks = {
  /** 点图例里的专业类 chip / 面包屑第一段 → 切到该专业类的课程列表 */
  onSelectDisc(di: number): void
  /** 点课程行 / 面包屑第二段 */
  onSelectCourse(ci: number): void
  /** 点知识点行 */
  onSelectNode(i: number): void
  /**
   * 点在面板的空白处（没命中任何可点元素）——
   * 语义与"点画布空白"一致：调用方见到有选中就取消选中（左栏随之退回整体图例）。
   */
  onBlank(): void
}

export type Panel = {
  /** Logo 七个字母上色；colors 顺序 = 底盘扇区顺序（View.deckHex） */
  paintLogo(colors: string[]): void
  /** 图例当前激活的 chip（-1 = 全不激活） */
  setActiveDisc(di: number): void
  /**
   * 折叠 / 展开面板。
   * ★ 目前**没有任何 UI 触发**：这项动效将来由入场/退场动画在时间轴上调用 setCollapsed()。
   */
  setCollapsed(collapsed: boolean): void
  /** 第 0 层：类别（图例） */
  showLegend(): void
  /** 第 1 层：某专业类的课程列表 */
  showDiscCourses(di: number): void
  /** 第 2 层：某课程的知识点列表（sel ≥ 0 时标出选中的知识点） */
  showCourseNodes(ci: number, sel?: number): void
  /** 第 2 层：按知识点反查它所在的课再展示（roles 用于算前置数） */
  showNode(i: number, roles: Uint8Array | null): void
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
  const panelBody = document.getElementById('panelBody')!
  const navView = document.getElementById('navView')!
  const track = document.getElementById('navTrack')!
  const legend = document.getElementById('legend')!
  const s2 = document.getElementById('scrCourses')!
  const s3 = document.getElementById('scrNodes')!
  const letters = document.querySelectorAll<HTMLElement>('#logo .l1 i')

  // ── 导航状态（只放"拼面包屑 / 判断换课"用的最小信息）──
  let level = 0 // 0 = 类别 · 1 = 课程 · 2 = 知识点
  let lastDisc = 0 // 面包屑第一段：从哪个专业类进来的
  let curCourse = -1 // 当前看的是哪门课
  let curSel = -1 // 当前标出的知识点（-1 = 没选）
  let curDiscs: number[] = [] // 当前课涉及的专业类（>1 时显示「专业类更多」）
  let moreOpen = false // 「专业类更多」展开与否

  /** 滑到第 k 层（CSS 里 --i 决定 track 的位移） */
  function go(k: number): void {
    level = k
    track.style.setProperty('--i', String(k))
    // ★ 这两个是 300% 宽 track 的**裁剪窗口**（不是滚动容器）。万一被谁滚过，
    //   它们没有滚动条、用户永远滚不回来 → 左栏看起来"整块空白、点什么都没反应"。
    //   每次换层都归零，既是自愈也是保险。
    navView.scrollLeft = 0
    panelBody.scrollLeft = 0
  }

  /**
   * 面包屑：**固定三段 + 小箭头**（过长用省略号，见 CSS 的 .cb）。
   *   ① 专业类（涉及多个则换成「专业类更多」，点开展开全部）
   *   ② 课程名（还没选具体课程时是暗色的「课程」= 当前位置）
   *   ③ 知识点名（同上）
   */
  function crumbBar(courseName: string | null, nodeName: string | null): string {
    const multi = curDiscs.length > 1
    const first = multi
      ? `<span class="cb more" data-more="1">专业类更多<i>${curDiscs.length}</i></span>`
      : `<span class="cb link" data-disc="${lastDisc}">${DISCIPLINES[lastDisc].name}</span>`
    const second = courseName
      ? `<span class="cb link" data-course="${curCourse}">${courseName}</span>`
      : `<span class="cb ph">课程</span>`
    const third = nodeName
      ? `<span class="cb cur">${nodeName}</span>`
      : level === 2
        ? `<span class="cb ph">知识点</span>`
        : `<span class="cb dim">知识点</span>`
    const more =
      multi && moreOpen
        ? `<div class="moreList">${curDiscs
            .map(d => `<span class="cb link" data-disc="${d}">${DISCIPLINES[d].name}</span>`)
            .join('')}</div>`
        : ''
    return `<div class="crumbs">${first}<i class="arw"></i>${second}<i class="arw"></i>${third}</div>${more}`
  }

  /** 只重画面包屑（展开/收起「专业类更多」不重画整屏） */
  function refreshCrumbs(): void {
    const host = level === 2 ? s3 : s2
    const old = host.querySelector('.crumbs')
    if (!old) return
    const courseName = level === 2 && curCourse >= 0 ? COURSES[curCourse].name : null
    const nodeName = level === 2 && curSel >= 0 ? NODES[curSel].name : null
    const oldMore = host.querySelector('.moreList') // 旧的展开列表要一起换掉，否则会残留/重复
    const tmp = document.createElement('div')
    tmp.innerHTML = crumbBar(courseName, nodeName)
    const frag = document.createDocumentFragment()
    while (tmp.firstChild) frag.appendChild(tmp.firstChild)
    old.parentElement!.insertBefore(frag, old)
    old.remove()
    oldMore?.remove()
  }

  /** 记住这门课涉及的专业类；若之前进来的那个不属于它，就退回它的第一个 */
  function setCourse(ci: number): void {
    curCourse = ci
    curDiscs = COURSES[ci].disciplines.map(discIndex)
    if (!curDiscs.includes(lastDisc)) lastDisc = curDiscs[0] ?? 0
    moreOpen = false
  }

  /** 第 2 层（知识点列表）的实际绘制 */
  function renderNodes(ci: number, sel: number, roles: Uint8Array | null): void {
    const members = COURSE_MEMBERS[ci]
    let dmin = Infinity
    let dmax = -1
    for (const i of members) {
      if (g.depth[i] < dmin) dmin = g.depth[i]
      if (g.depth[i] > dmax) dmax = g.depth[i]
    }
    let up = -1
    if (sel >= 0 && roles) {
      up = 0
      for (let k = 0; k < roles.length; k++) if (roles[k] === R_UP) up++
    }
    s3.innerHTML = `
      ${crumbBar(COURSES[ci].name, sel >= 0 ? NODES[sel].name : null)}
      <div class="stat">知识点 <b>${members.length}</b> 个 · 深度 <b>d${dmin} ~ d${dmax}</b></div>
      ${
        sel >= 0
          ? `<div class="selInfo">前置 <b>${up >= 0 ? up : '—'}</b> · 下游 <b>${g.closure[sel]}</b> · 同课程 <b>${members.length - 1}</b></div>`
          : ''
      }
      <div class="rows">${members
        .map(
          i =>
            `<div class="row${i === sel ? ' active' : ''}" data-node="${i}"><i class="dotc" style="background:${DISC_HEX[NODE_DISC[i]]}"></i><span class="nm">${NODES[i].name}</span></div>`,
        )
        .join('')}</div>
    `
    // 选中的那行滚进视野。
    // ⚠ 绝不用 `scrollIntoView`：它会把**所有可滚动祖先**一起滚，而 #navView / #panelBody 是
    //   装着 300% 宽 track 的裁剪窗口，被滚一次就永久偏移（没有滚动条可滚回来）→
    //   表现为"左栏整块空白、点什么都没反应、取消选中也回不到图例"。只能自己算 s3 的 scrollTop。
    const on = s3.querySelector<HTMLElement>('.row.active')
    if (on) {
      const or = on.getBoundingClientRect()
      const sr = s3.getBoundingClientRect()
      const pad = 6
      const d = or.top < sr.top ? or.top - sr.top - pad : or.bottom > sr.bottom ? or.bottom - sr.bottom + pad : 0
      if (d) s3.scrollTop += d
    }
  }

  // ── 折叠逻辑（保留，但没有 UI 触发）：将来由动画调用 setCollapsed() ──
  function setCollapsed(collapsed: boolean): void {
    panel.classList.toggle('collapsed', collapsed)
  }

  // ── 第 0 层：图例。只列"实际用到的学科"（骨架有 92 个专业类，未收录的不占版面）──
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

  // 事件全部委托：图例 chip、面包屑、课程行、知识点行；都没命中 = 点空白
  panelBody.addEventListener('click', e => {
    const el = e.target as HTMLElement
    const chip = el.closest<HTMLElement>('.chip[data-disc]')
    if (chip) return hooks.onSelectDisc(Number(chip.dataset.disc))
    if (el.closest('.cb[data-more]')) {
      moreOpen = !moreOpen
      refreshCrumbs()
      return
    }
    const cd = el.closest<HTMLElement>('.cb[data-disc]')
    if (cd) return hooks.onSelectDisc(Number(cd.dataset.disc))
    const cc = el.closest<HTMLElement>('.cb[data-course]')
    if (cc) return hooks.onSelectCourse(Number(cc.dataset.course))
    const rc = el.closest<HTMLElement>('.row[data-course]')
    if (rc) return hooks.onSelectCourse(Number(rc.dataset.course))
    const rn = el.closest<HTMLElement>('.row[data-node]')
    if (rn) return hooks.onSelectNode(Number(rn.dataset.node))
    // 空白处（面包屑那条只是文字，不算）——与点画布空白同义
    if (!el.closest('.crumbs')) hooks.onBlank()
  })

  return {
    paintLogo(colors) {
      colors.forEach((hex, k) => {
        const el = letters[k]
        if (el) el.style.color = lighten(hex)
      })
    },

    setActiveDisc(di) {
      for (const el of legend.querySelectorAll<HTMLElement>('.chip')) {
        el.classList.toggle('active', di >= 0 && Number(el.dataset.disc) === di)
      }
    },

    setCollapsed,

    showLegend() {
      go(0)
    },

    /** 第 1 层：该专业类的课程列表（按含多少个知识点降序） */
    showDiscCourses(di) {
      lastDisc = di
      curCourse = -1
      curSel = -1
      curDiscs = [di]
      moreOpen = false
      const members: number[] = []
      for (let i = 0; i < g.n; i++) if (NODE_DISCS[i].includes(di)) members.push(i)
      const byCourse = new Map<number, number>()
      for (const i of members) for (const c of NODE_COURSES[i]) byCourse.set(c, (byCourse.get(c) ?? 0) + 1)
      const list = [...byCourse.entries()].sort((a, b) => b[1] - a[1])
      s2.innerHTML = `
        ${crumbBar(null, null)}
        <div class="stat">知识点 <b>${members.length}</b> 个 · 分布在 <b>${list.length}</b> 门课程</div>
        <div class="rows">${list
          .map(
            ([ci, n]) =>
              `<div class="row" data-course="${ci}"><i class="dotc" style="background:${DISC_HEX[di]}"></i><span class="nm">${COURSES[ci].name}</span><span class="kn">${n}</span></div>`,
          )
          .join('')}</div>
      `
      s2.scrollTop = 0
      go(1)
    },

    /** 第 2 层：该课程的知识点列表 */
    showCourseNodes(ci, sel = -1) {
      setCourse(ci)
      curSel = sel
      renderNodes(ci, sel, null)
      s3.scrollTop = 0
      go(2)
    },

    /** 第 2 层：从知识点反查它所在的课（当前这门课就含它则不换课） */
    showNode(i, roles) {
      const ci = curCourse >= 0 && NODE_COURSES[i].includes(curCourse) ? curCourse : (NODE_COURSES[i][0] ?? -1)
      if (ci < 0) return
      setCourse(ci)
      curSel = i
      renderNodes(ci, i, roles)
      go(2)
    },
  }
}
