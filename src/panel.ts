// 左上角面板（左栏）：Logo + 三级导航（类别 → 课程 → 知识点）+ 知识点就地展开。
//
// ★ 这是**唯一**知道左侧 DOM 结构的地方：其它模块不拼任何左栏 HTML，
//   只通过 createPanel() 的 API 驱动（谁在什么时候调它 → 见 sidebar.ts 的交互全景）。
//   ★ 本模块**没有**开合/折叠 API —— 收起展开是布局的事，由 sidebar.ts 写 body 类、
//     style.css 做 transform 过渡；这里只管"内容画成什么样"。
//
// 三级导航怎么滑：
//   三块 .screen 排成一条横向 track（宽 300%），靠 CSS 变量 `--i` 平移 `-100%/3 * i` ——
//   100% 是 track 自己的宽度，除以 3 正好是一屏，于是 i=0/1/2 就是第 0/1/2 层。
//   裁剪由 #navView（overflow:hidden/clip）负责，所以**滑动只发生在面板内部**，不带动页面。
//
// 层级谁说了算：面板**不自己维护导航栈**，一律由 sidebar.ts 的 setMode 驱动（单一状态源）：
//   mode='none'   → showLegend()       第 0 层：类别（图例）
//   mode='disc'   → showDiscCourses()  第 1 层：该专业类的课程列表
//   mode='course' → showCourseNodes()  第 2 层：该课程的知识点列表
//   mode='node'   → showNode()         第 2 层 + 标出选中的知识点（就地展开详情块）
// 面板只额外记住 lastDisc（从哪个专业类进来的）/ curCourse（在看哪门课）/ curDiscs，
// 用来拼顶部状态条、判断"要不要换一门课"。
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
  /** Logo 七色渐变；colors 顺序 = 底盘扇区顺序（View.deckHex） */
  paintLogo(colors: string[]): void
  /** 顶部状态条里"当前选中的专业类"（-1 = 全不选中） */
  setActiveDisc(di: number): void
  /** 第 0 层：类别（图例） */
  showLegend(): void
  /** 第 1 层：某专业类的课程列表 */
  showDiscCourses(di: number): void
  /** 第 2 层：某标准课程的知识点列表 */
  showCourseNodes(ci: number): void
  /** 第 2 层：按知识点反查它所在的课再展示，并就地展开该知识点的详情块 */
  showNode(i: number): void
  /**
   * 当前正在看的课程（-1 = 没到课程层）。
   * ★ 右栏的「返回上一级」用它：从知识点回退时，应该回到**你刚才浏览的那门课**，
   *   而不是 NODE_COURSES 里的第一门（一个知识点可能挂在多门课下）。
   */
  currentCourse(): number
}

/** Logo 大字掺白比例：七个颜色不跟底盘抢眼 */
const LOGO_WHITE = 0.22

/** 知识点详情里每一类相关项最多列这么多（其余用「…还有 N 个」带过）
   ★ 6 而不是 24：详情块要短（用户要求“别占那么长”），且这些 chip 本身就能点着跳。
   名字长的时候一个 chip 就占一整行，所以数量得再收一点。 */
/* 知识点详情块只用三行（英文名 / 学科 / 所属课程），不再列前置·下游·关联，所以没有上限常量 */

function lighten(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const to = (v: number) => Math.round(v + (255 - v) * LOGO_WHITE).toString(16).padStart(2, '0')
  return `#${to((n >> 16) & 255)}${to((n >> 8) & 255)}${to(n & 255)}`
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
  const siteUrl = document.querySelector<HTMLElement>('#logo .siteUrl')!

  // ── 导航状态（只放"拼状态条 / 判断换课"用的最小信息）──
  let level = 0 // 0 = 类别 · 1 = 课程 · 2 = 知识点
  let lastDisc = 0 // 状态条第①格：从哪个专业类进来的
  let curCourse = -1 // 当前看的是哪门课
  let curDiscs: number[] = [] // 当前课涉及的专业类（>1 时显示「专业类更多」）
  let moreOpen = false // 「专业类更多」展开与否
  /** 当前展开详情的知识点（-1 = 没选）。只为了状态条那一格要不要变成可点的「退回课程」 */
  let curSel = -1
  /**
   * ★ 展开/收起的「视觉锚点」：在面板里点某个东西（行 / 详情块里的 chip）时，
   *   记下它相对列表视口的 y；重绘后把**新选中的行**放回同一个位置。
   *   不这么做的话：旧的详情块（在上面）被整体重建时瞬间消失 → 下面的内容向上跳一下，
   *   然后再被新块推下去，看着就是"错位"。（-1 = 没有锚点，用默认策略）
   */
  let anchorTop = -1
  /** 上一次"按行"动画的 rAF 句柄（连点时要取消，否则两个循环互相较劲） */
  let holdId = 0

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
   * ★ 已选中知识点时，最后一格（课程名）**也是可点的**：点它 = 取消知识点、退回课程态
   *   （用户要求：“上面地址的最后几个应该也可以再点”）。它同时是“当前位置”，所以保留白字粗体，
   *   只借可点格子的底色/悬停反馈 —— 靠 `data-back` 区分语义（不是 data-course，免得和详情块里的
   *   “所属课程” chip 混淆）。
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
      if (courseName) {
        segs.push(
          curSel >= 0
            ? `<span class="cb last cur link" data-back="${curCourse}">${courseName}</span>`
            : `<span class="cb last cur">${courseName}</span>`,
        )
      }
    }
    const more =
      multi && moreOpen && level > 0
        ? `<div class="moreList">${curDiscs
            .map(d => `<span class="cb link" data-disc="${d}">${DISCIPLINES[d].name}</span>`)
            .join('')}</div>`
        : ''
    // 第 0 层（什么都没选）**整条不占位**：不留空白高，列表直接顶到面板内边
    crumbsEl.innerHTML = segs.length ? `<div class="crumbs">${segs.join('<i class="arw"></i>')}</div>${more}` : ''
    // ★ 状态条是**绝对定位覆盖**在列表上方的（不占流），所以把它那层高度实测出来写成 --barh，
    //   由 .screen 的等高雄上边框把列表内容顶下去 —— 视觉上与"占位"时完全一样，
    //   而滚轮/点击落在它那条带子上时命中的是列表自己（原生滚动直接生效）。
    //   ⚠ 必须在写完 innerHTML 后量（会强制一次 reflow），否则“专业类更多”展开时高度是旧的。
    panelBody.style.setProperty('--barh', `${crumbsEl.offsetHeight}px`)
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
   * ★ 内容极简（用户要求）：只留 ① 英文名 ② 学科（专业类，多个用 / 分隔） ③ 所属课程（可点）。
   *   前置 / 下游 / 关联 / 同课程四组已按要求移除 —— 关系看三维高亮就够了，
   *   右栏的介绍卡（intro.ts）里另有完整的可点清单，两边不重复。
   */
  function nodeInfoHtml(i: number): string {
    const courses = NODE_COURSES[i]
      .map(ci => `<span class="link" data-course="${ci}">${COURSES[ci].name}</span>`)
      .join('<i class="sep">·</i>')
    const n = NODES[i]
    return `<div class="nd">
      <div class="meta">${n.nameEn}</div>
      <div class="meta">${n.disciplines.map(disciplineNameOf).join(' / ')}</div>
      <div class="meta">所属课程：${courses}</div>
    </div>`
  }

  /**
   * ★ 把某个元素按在列表视口的固定位置上（持续 ms 毫秒）。
   *   为什么要逐帧跟：切换知识点时旧详情块是**渐地收起**的，
   *   一次性补偿只能抵消开始那一瞬，随着它变矮，被点的行仍会慢慢漂。
   *   （只改 s3.scrollTop，不动任何祖先，所以不会重演"裁剪窗口被滚偏"那个坑）
   */
  function holdAnchor(rowEl: HTMLElement, target: number, ms: number): void {
    cancelAnimationFrame(holdId)
    const t0 = performance.now()
    const step = () => {
      const d = rowEl.getBoundingClientRect().top - s3.getBoundingClientRect().top - target
      if (Math.abs(d) > 0.5) s3.scrollTop += d
      if (performance.now() - t0 < ms) holdId = requestAnimationFrame(step)
    }
    holdId = requestAnimationFrame(step)
  }

  /** 第 2 层（知识点列表）的实际绘制 */
  function renderNodes(ci: number, sel: number): void {
    curSel = sel // 状态条要据此决定最后一格是不是「退回课程」按钮
    // ★ 切换知识点时，把**旧的详情块克隆一份**插回原位、加上 .ghost —— 它自己渐地收到 0 高。
    //   直接重建 HTML 会让旧块"瞬间消失"，下面内容一下子跳上去，看着就是错位。
    const prevNd = s3.querySelector<HTMLElement>('.nd')
    const prevSel = prevNd ? Number((prevNd.previousElementSibling as HTMLElement | null)?.dataset.node) : NaN
    const ghost = prevNd && Number.isFinite(prevSel) && prevSel !== sel ? (prevNd.cloneNode(true) as HTMLElement) : null
    const ghostH = ghost ? Math.ceil(prevNd!.getBoundingClientRect().height) : 0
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
            (i === sel ? nodeInfoHtml(i) : ''),
        )
        .join('')}</div>
    `
    // 旧块（幽灵）插回它原来那一行后面。它只是视觉效果：pointer-events 在 CSS 里关掉了。
    // ⚠ 换课后 prevSel 可能不在新列表里 → 找不到就丢，不影响功能。
    if (ghost) {
      const prevRow = s3.querySelector<HTMLElement>(`.row[data-node="${prevSel}"]`)
      if (prevRow) {
        ghost.classList.add('ghost')
        ghost.style.setProperty('--ndh', `${ghostH}px`)
        prevRow.insertAdjacentElement('afterend', ghost)
      }
    }
    // ★ 展开动画：把真实内容高度量出来写成 --ndh，再加 .open 触发 max-height 0 → --ndh 的过渡。
    //   （必须量在加 .open 之前 —— 那时 max-height 还是 none，量到的就是真实高度）
    //   ⚠ 要用 :not(.ghost) 取新块，否则可能拿到插在前面的那个收起的旧块
    const nd = s3.querySelector<HTMLElement>('.nd:not(.ghost)')
    if (nd) nd.style.setProperty('--ndh', `${Math.ceil(nd.getBoundingClientRect().height)}px`)
    // 选中的那行滚进视野 / 回到锚点。
    // ⚠ 绝不用 `scrollIntoView`：它会把**所有可滚动祖先**一起滚，而 #navView / #panelBody 是
    //   装着 300% 宽 track 的裁剪窗口，被滚一次就永久偏移（没有滚动条可滚回来）→
    //   表现为"左栏整块空白、点什么都没反应、取消选中也回不到图例"。只能自己算 s3 的 scrollTop。
    const anchor = anchorTop
    anchorTop = -1 // 一次性：只有紧接着这次重绘的那个点击才算数
    const on = s3.querySelector<HTMLElement>('.row.active')
    if (on) {
      const sr = s3.getBoundingClientRect()
      const rowTop = on.getBoundingClientRect().top - sr.top
      // 目标位置：面板内点击 → 回到"刚才点的位置"；从画布点的 → 顶到最上（留 6px）贴合视线
      const target = anchor >= 0 ? Math.min(anchor, Math.max(0, s3.clientHeight - 100)) : sel >= 0 ? 6 : -1
      if (target >= 0) {
        s3.scrollTop += rowTop - target
        // ★ 旧块是"渐渐收起"的，光靠一次性补偿会随着它变矮而漂移 → 动画期间一直按住这一行。
        //   （没地方可滚时会被浏览器夹到 0，那时内容必然上移，只能靠动画本身平滑）
        holdAnchor(on, target, 480)
      } else {
        const or = on.getBoundingClientRect()
        const pad = 6
        const d = or.top < sr.top ? or.top - sr.top - pad : or.bottom > sr.bottom ? or.bottom - sr.bottom + pad : 0
        if (d) s3.scrollTop += d
      }
    }
    // 位置定好了再开始动画（动画只改 max-height，不影响上面的行）
    nd?.classList.add('open')
    // 状态条不在这一屏里，单独画（此时 level 已经是 2）
    renderCrumbs(COURSES[ci].name)
  }

  // 开合（折叠/展开）**不在这里** —— 由 sidebar.ts 写 body 类、style.css 做过渡。
  // （早期这里有个 setCollapsed() 挂 #panel.collapsed（display:none 硬切），
  //   与过渡式开合冲突且无人使用，已删；别再把它加回来。）

  // ── 第 0 层：图例。只列"实际用到的学科"（骨架有 92 个专业类，未收录的不占版面）──
  const used = new Set<number>()
  for (let i = 0; i < g.n; i++) for (const di of NODE_DISCS[i]) used.add(di)
  legend.innerHTML = GROUPS.map(grp => {
    const chips = DISCIPLINES.map((d, i) => ({ d, i }))
      .filter(({ d, i }) => d.group === grp.code && used.has(i))
      .map(
        ({ d, i }) =>
          `<span class="chip" data-disc="${i}"><i style="background:${DISC_HEX[i]}"></i>${d.name}</span>`,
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
    // ★ 已选中知识点时，最后一格（课程名）= 「退回课程」：取消知识点、回到这门课的列表
    const back = el.closest<HTMLElement>('.cb[data-back]')
    if (back) {
      anchorTop = -1 // 详情块要收起，整个列表的版式都变了
      return hooks.onSelectCourse(Number(back.dataset.back))
    }
    const cd = el.closest<HTMLElement>('.cb[data-disc]')
    if (cd) return hooks.onSelectDisc(Number(cd.dataset.disc))
    // ★ 状态条是绝对定位盖在列表上方的，且对鼠标透明（好让滚轮穿到列表上）——
    //   所以它那条带子里的点击会落到**被盖住的行**上（那是看不见的东西，不能算数）。
    //   它自己可点的格子带了 pointer-events:auto，点它们时早已在上面返回，不会走到这里。
    const br = crumbsEl.getBoundingClientRect()
    if (br.height > 0 && e.clientY >= br.top && e.clientY <= br.bottom) return
    // 列表行和展开块里的 chip 都带 data-node / data-course（closest 会先命中里面的 chip）
    const rn = el.closest<HTMLElement>('[data-node]')
    if (rn) {
      // ★ 第三级：已经选中的那一行**再点一次什么都不做**（main 的 setMode 会直接 return）。
      //   这里先短路，免得留下一个没被消费的 anchorTop，害得下一次重绘把行摆到错位置。
      if (rn.classList.contains('active')) return
      // 记下点击位置：重绘后把新选中行放回这里，抵消上方旧详情块收起造成的跳动
      anchorTop = rn.getBoundingClientRect().top - s3.getBoundingClientRect().top
      return hooks.onSelectNode(Number(rn.dataset.node))
    }
    const rc = el.closest<HTMLElement>('[data-course]')
    if (rc) {
      anchorTop = -1 // 换课 = 整个列表都变了，没有"同一个位置"可锚
      return hooks.onSelectCourse(Number(rc.dataset.course))
    }
  })

  return {
    paintLogo(colors) {
      const domain = siteUrl.textContent ?? ''
      const middle = 'CONDUCTANCE-LAB'
      const middleStart = domain.indexOf(middle)
      const letterCount = Array.from(domain).filter((_, characterIndex) =>
        characterIndex < middleStart || characterIndex >= middleStart + middle.length,
      ).length
      let letterIndex = 0
      const characters = Array.from(domain, (character, characterIndex) => {
        const span = document.createElement('span')
        span.textContent = character
        const isMiddleCharacter =
          characterIndex >= middleStart &&
          characterIndex < middleStart + middle.length
        const isOuterCharacter = !isMiddleCharacter
        if (!isOuterCharacter || !colors.length) {
          span.style.color = '#fff'
        } else {
          const position = (letterIndex++ / Math.max(letterCount - 1, 1)) * (colors.length - 1)
          const start = Math.floor(position)
          const end = Math.min(start + 1, colors.length - 1)
          const blend = position - start
          const channel = (offset: number) => {
            const from = Number.parseInt(colors[start].slice(offset, offset + 2), 16)
            const to = Number.parseInt(colors[end].slice(offset, offset + 2), 16)
            return Math.round(from + (to - from) * blend)
              .toString(16)
              .padStart(2, '0')
          }
          span.style.color = lighten(`#${channel(1)}${channel(3)}${channel(5)}`)
        }
        return span
      })
      siteUrl.replaceChildren(...characters)
    },

    setActiveDisc(di) {
      for (const el of legend.querySelectorAll<HTMLElement>('.chip')) {
        el.classList.toggle('active', di >= 0 && Number(el.dataset.disc) === di)
      }
    },

    showLegend() {
      go(0)
      curSel = -1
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

    /** 第 2 层：该标准课程的知识点列表 */
    showCourseNodes(ci) {
      setCourse(ci)
      anchorTop = -1 // 整个列表都换了，没有可锚的位置
      go(2) // 先定层（renderCrumbs 要靠它判断画几格）
      renderNodes(ci, -1)
      s3.scrollTop = 0
    },

    /** 第 2 层：从知识点反查它所在的课（当前这门课就含它则不换课） */
    showNode(i) {
      const same = curCourse >= 0 && NODE_COURSES[i].includes(curCourse)
      const ci = same ? curCourse : (NODE_COURSES[i][0] ?? -1)
      if (ci < 0) return
      setCourse(ci)
      // 换了课就等于换了整个列表，锚点没意义（否则会把无关的行摆到刚才的位置上）
      if (!same) anchorTop = -1
      go(2) // 同上：先定层再画（renderNodes 里会画状态条）
      renderNodes(ci, i)
    },

    /** 当前正在看的课程（-1 = 没到课程层）。右栏「返回上一级」用它决定退回到哪门课 */
    currentCourse() {
      return curCourse
    },
  }
}
