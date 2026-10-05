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
  disciplineNameOf,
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
  /** 点图例里的专业类 chip / 面包屑里的专业类 → 切到该专业类的课程列表 */
  onSelectDisc(di: number): void
  /** 点顶部状态条里的**类别**（门类名）→ 退回总目录（图例）重新选 */
  onSelectCat(): void
  /** 点课程行 */
  onSelectCourse(ci: number): void
  /** 点知识点行 */
  onSelectNode(i: number): void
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
  /** 第 2 层：某课程的知识点列表（sel ≥ 0 时标出该知识点并在它下面展开详情） */
  showCourseNodes(ci: number, sel?: number): void
  /** 第 2 层：按知识点反查它所在的课再展示（roles 用来分前置/下游/同课程/关联） */
  showNode(i: number, roles: Uint8Array | null): void
}

/** Logo 大字掺白比例：七个颜色不跟底盘抢眼 */
const LOGO_WHITE = 0.22

/** 知识点详情里每一类相关项最多列这么多（其余用「…还有 N 个」带过）
   ★ 6 而不是 24：详情块要短（用户要求“别占那么长”），且这些 chip 本身就能点着跳。
   名字长的时候一个 chip 就占一整行，所以数量得再收一点。 */
const MAX_REL = 6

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
  const crumbsEl = document.getElementById('crumbsBar')!
  const navView = document.getElementById('navView')!
  const track = document.getElementById('navTrack')!
  const legend = document.getElementById('legend')!
  const s2 = document.getElementById('scrCourses')!
  const s3 = document.getElementById('scrNodes')!
  const letters = document.querySelectorAll<HTMLElement>('#logo .l1 i')

  // ── 导航状态（只放"拼状态条 / 判断换课"用的最小信息）──
  let level = 0 // 0 = 类别 · 1 = 课程 · 2 = 知识点
  let lastDisc = 0 // 状态条第①格：从哪个专业类进来的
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
   * 顶部状态条（#crumbsBar）。
   * ★ 它在**滑动 track 之外**（#navView 的兄弟）：内容怎么滑，它都纹丝不动，
   *   只会随着"选到第几级"**增加 / 减少**几格（而不是跟着屏幕左右滑）：
   *     第 0 层（图例）→ 空
   *     第 1 层        → 类别 ▸ 专业类
   *     第 2 层        → 类别 ▸ 专业类 ▸ 课程
   * ★ 只写**真实选中的项**，不写层级占位名（用户要求：别出现「知识点」这类等级名）。
   *   选中的知识点由下方列表的高亮行表示。
   * 可点：类别（回总目录重选）、专业类（回该类的课程列表）、「专业类更多」（展开）。
   */
  function renderCrumbs(courseName: string | null): void {
    const multi = curDiscs.length > 1
    const segs: string[] = []
    if (level > 0) {
      const group = GROUPS.find(gr => gr.code === DISCIPLINES[lastDisc].group)
      segs.push(`<span class="cb link" data-cat="1">${group ? group.name : ''}</span>`)
      segs.push(
        multi
          ? `<span class="cb more${courseName ? '' : ' last'}" data-more="1">专业类更多<i>${curDiscs.length}</i></span>`
          : `<span class="cb link${courseName ? '' : ' last'}" data-disc="${lastDisc}">${DISCIPLINES[lastDisc].name}</span>`,
      )
      if (courseName) segs.push(`<span class="cb last cur">${courseName}</span>`)
    }
    const more =
      multi && moreOpen && level > 0
        ? `<div class="moreList">${curDiscs
            .map(d => `<span class="cb link" data-disc="${d}">${DISCIPLINES[d].name}</span>`)
            .join('')}</div>`
        : ''
    // 第 0 层（什么都没选）**整条不占位**：不留空白高，列表直接顶到面板内边
    crumbsEl.innerHTML = segs.length ? `<div class="crumbs">${segs.join('<i class="arw"></i>')}</div>${more}` : ''
  }

  /** 只重画状态条（展开/收起「专业类更多」不重画整屏） */
  function refreshCrumbs(): void {
    renderCrumbs(level === 2 && curCourse >= 0 ? COURSES[curCourse].name : null)
  }

  /** 记住这门课涉及的专业类；若之前进来的那个不属于它，就退回它的第一个 */
  function setCourse(ci: number): void {
    curCourse = ci
    curDiscs = COURSES[ci].disciplines.map(discIndex)
    if (!curDiscs.includes(lastDisc)) lastDisc = curDiscs[0] ?? 0
    moreOpen = false
  }

  /**
   * 选中知识点的详情 —— **就地展开在它那一行下面**（左栏永远只有一栏，没有"左二"）。
   * ★ 内容刻意压短（用户要求"别占那么长"）：只留
   *   ① 英文名 · 学科  ② 所属课程（可点）  ③ 前置 / 下游 / 关联 三组可点 chip
   *   ④ 同课程**不列 chip** —— 它就是下面那些列表行本身，只报个数。
   * 每组最多 MAX_REL 个，剩下的用「…还有 N 个」带过。
   */
  function nodeInfoHtml(i: number, roles: Uint8Array | null): string {
    const up: number[] = []
    const down: number[] = []
    const rel: number[] = []
    let same = 0
    if (roles) {
      for (let k = 0; k < roles.length; k++) {
        const r = roles[k]
        if (r === R_UP) up.push(k)
        else if (r === R_DOWN) down.push(k)
        else if (r === R_COURSE) same++
        else if (r === R_RELATED) rel.push(k)
      }
    }
    const chips = (list: number[]): string => {
      const head = list
        .slice(0, MAX_REL)
        .map(
          k =>
            `<span class="tag link" data-node="${k}"><i class="sw" style="background:${DISC_HEX[NODE_DISC[k]]}"></i>${NODES[k].name}</span>`,
        )
      const rest = list.length - head.length
      if (rest > 0) head.push(`<span class="tag rest">…还有 ${rest} 个</span>`)
      return head.join('')
    }
    const group = (title: string, list: number[]): string =>
      list.length ? `<div class="ltitle">${title} · ${list.length}</div><div class="tags">${chips(list)}</div>` : ''
    const courses = NODE_COURSES[i]
      .map(ci => `<span class="link" data-course="${ci}">${COURSES[ci].name}</span>`)
      .join('<i class="sep">·</i>')
    const n = NODES[i]
    return `<div class="nd">
      <div class="meta">${n.nameEn}<i class="sep">·</i>${n.disciplines.map(disciplineNameOf).join(' / ')}</div>
      <div class="meta">所属课程：${courses}</div>
      ${group('前置（要先学会）', up)}
      ${group('下游（学会后能到）', down)}
      ${group('关联知识点', rel)}
      <div class="hintline">同课程 ${same} 个（就是下面这些）</div>
    </div>`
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
    s3.innerHTML = `
      <div class="stat">知识点 <b>${members.length}</b> 个 · 深度 <b>d${dmin} ~ d${dmax}</b></div>
      <div class="rows">${members
        .map(
          i =>
            `<div class="row${i === sel ? ' active' : ''}" data-node="${i}"><i class="dotc" style="background:${DISC_HEX[NODE_DISC[i]]}"></i><span class="nm">${NODES[i].name}</span></div>` +
            (i === sel ? nodeInfoHtml(i, roles) : ''),
        )
        .join('')}</div>
    `
    // ★ 展开动画：把真实内容高度量出来写成 --ndh，再加 .open 触发 max-height 0 → --ndh 的过渡。
    //   两件事在同一个任务里（量高度会强制 reflow），所以页面不会先以完整高度闪一帧。
    const nd = s3.querySelector<HTMLElement>('.nd')
    if (nd) {
      nd.style.setProperty('--ndh', `${Math.ceil(nd.getBoundingClientRect().height)}px`)
      nd.classList.add('open')
    }
    // 选中的那行滚进视野。
    // ⚠ 绝不用 `scrollIntoView`：它会把**所有可滚动祖先**一起滚，而 #navView / #panelBody 是
    //   装着 300% 宽 track 的裁剪窗口，被滚一次就永久偏移（没有滚动条可滚回来）→
    //   表现为"左栏整块空白、点什么都没反应、取消选中也回不到图例"。只能自己算 s3 的 scrollTop。
    const on = s3.querySelector<HTMLElement>('.row.active')
    if (on) {
      const or = on.getBoundingClientRect()
      const sr = s3.getBoundingClientRect()
      const pad = 6
      if (sel >= 0) {
        // 选中行下面跟着详情块：把这一行顶到可视区顶部，保证详情一眼就能看到
        s3.scrollTop += or.top - sr.top - pad
      } else {
        const d = or.top < sr.top ? or.top - sr.top - pad : or.bottom > sr.bottom ? or.bottom - sr.bottom + pad : 0
        if (d) s3.scrollTop += d
      }
    }
    // 状态条不在这一屏里，单独画（此时 level 已经是 2）
    renderCrumbs(COURSES[ci].name)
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

  // 事件全部委托：状态条（类别 / 专业类 / 更多）、图例 chip、课程行、知识点行。
  // ★ 点空白**什么都不做**（不回上一级、不清高亮）：侧栏是一片浮在地图上的卡片，
  //   空白处占比很大，误点到就"退一级"体验很差。（要取消高亮请点三维视图的空白处或 Esc。）
  panelBody.addEventListener('click', e => {
    const el = e.target as HTMLElement
    const chip = el.closest<HTMLElement>('.chip[data-disc]')
    if (chip) return hooks.onSelectDisc(Number(chip.dataset.disc))
    if (el.closest('.cb[data-cat]')) return hooks.onSelectCat()
    if (el.closest('.cb[data-more]')) {
      moreOpen = !moreOpen
      refreshCrumbs()
      return
    }
    const cd = el.closest<HTMLElement>('.cb[data-disc]')
    if (cd) return hooks.onSelectDisc(Number(cd.dataset.disc))
    // 列表行和展开块里的 chip 都带 data-node / data-course（closest 会先命中里面的 chip）
    const rn = el.closest<HTMLElement>('[data-node]')
    if (rn) return hooks.onSelectNode(Number(rn.dataset.node))
    const rc = el.closest<HTMLElement>('[data-course]')
    if (rc) return hooks.onSelectCourse(Number(rc.dataset.course))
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
      renderCrumbs(null)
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
      renderCrumbs(null) // 第 1 层只到「专业类」为止（课程还没选）
    },

    /** 第 2 层：该课程的知识点列表 */
    showCourseNodes(ci, sel = -1) {
      setCourse(ci)
      curSel = sel
      go(2) // 先定层（renderCrumbs 要靠它判断画几格）
      renderNodes(ci, sel, null)
      s3.scrollTop = 0
    },

    /** 第 2 层：从知识点反查它所在的课（当前这门课就含它则不换课） */
    showNode(i, roles) {
      const ci = curCourse >= 0 && NODE_COURSES[i].includes(curCourse) ? curCourse : (NODE_COURSES[i][0] ?? -1)
      if (ci < 0) return
      setCourse(ci)
      curSel = i
      go(2) // 同上：先定层再画（renderNodes 里会画状态条）
      renderNodes(ci, i, roles)
    },
  }
}
