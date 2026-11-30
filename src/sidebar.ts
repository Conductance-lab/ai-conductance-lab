// ══════════════════════════════════════════════════════════════════════════
// 两侧边栏的**全部逻辑**都在这个文件里：一个 focus + 一个同步开合开关。
//
// ── 模块分工 ───────────────────────────────────────────────────
//   scene.ts   三维渲染与输入设备 —— 完全不知道侧栏存在
//   panel.ts   左栏 DOM：Logo / 类别图例 / 三级导航（类别 → 课程 → 知识点）/ 知识点详情块
//   intro.ts   右栏 DOM：**当前聚焦对象的介绍**（学科 / 课程 / 知识点）；没聚焦时 = 品牌介绍
//   ask.ts     星辰模式的提问条 + 回复窗
//   ★ 本文件 = 上面这些模块的唯一驱动者，也是全项目唯一的"侧栏状态机"。
//
// ── 状态（就这两个）────────────────────────────────────────────
//   open    两侧**一起**展开 / 一起收起（用户要求：开合同步绑定）
//   focus   当前聚焦：null（总览/图例页）| { kind:'disc'|'course'|'node', id }
//           ★ 左右两栏**共用**这一个 focus：左侧是它的"目录位置"，右侧是它的"介绍"。
//             所以任何一侧点了东西，两侧同时切到同一个对象 —— 不会有"两边各看各的"。
//   （另有一个 askOpen：星辰模式，独占；期间两侧一律按收起算，退出后回到原开合。）
//
// ── 三条铁则 ───────────────────────────────────────────────────
//   ① 开合与内容解耦：收放**绝不动** panel / intro 的内容，也不清 focus
//      —— 收起来再打开，还是刚才那页。
//   ② 三维高亮**只有一个出口**：applyHighlight()。收起 / 星辰模式期间按"回到默认全局态"算。
//   ③ 只有 `applyLayout()` 写 body 类；CSS 负责所有位移与过渡。
//
// ── 布局 ↔ body 类 ↔ CSS ──────────────────────────────────────
//   is-left / is-right / is-folded / is-ask
//   位移、淡入淡出、pointer-events 都在 style.css 的「布局状态机」那一段。
//
// ── 交互全景（点了什么 → 走哪个函数）────────────────────────────
//   左栏：图例 chip / 面包屑专业类 → setFocus('disc')
//   左栏：课程行                  → setFocus('course')
//   左栏：知识点行                → setFocus('node')（同一行再点不重放动画）
//   左栏：状态条「类别」          → setFocus(null)  回总览
//   右栏：介绍里的任意可点条目    → setFocus(...)  （与左栏同一出口，两侧同步跟过去）
//   3D 画布上的节点               → nodeFromCanvas()（与左/右栏点条目**完全相同**的语义：
//                                   聚焦 + 抽屉跟过去 + 镜头缓动缩放）
//   3D 画布空白 / Esc            → blank()（两侧一起收 / 一起开）
//   两侧边缘把手                  → 同样是 blank()，两个把手做同一件事
//   右上角 AI 星芒                → toggleAsk()
//
// ── "空白"的准确定义 ──────────────────────────────────────────
//   · 画布空白 → blank()；左栏/右栏面板内部的空白 → **什么都不做**
//     （面板是浮在画布上的实体卡片，缝很大，误点就"退一级"体验很差）。
//   ⚠ 绝不要给任何"看起来是装饰"的大盒子 pointer-events:auto —— #hint 就这样静默
//     吃掉过画布底部一整条（547×58）的点击。
// ══════════════════════════════════════════════════════════════════════════
import { createAsk, type Ask, type AskPick } from './ask'
import { COURSE_MEMBERS, COURSES, DISCIPLINES, NODES, NODE_COURSES, disciplineNameOf } from './data'
import { CHAT_URL } from './api'
import { buildSiteContext } from './siteContext'
import { rolesOf, type Graph } from './graph'
import { createIntro, type Focus, type Intro } from './intro'
import { createPanel, type Panel } from './panel'
import type { View, ViewMode } from './scene'

export type Sidebar = {
  /** 树上当前聚焦（main 的悬停工具提示用它显示「前置 / 下游 / …」徽标） */
  readonly mode: ViewMode
  readonly modeId: number
  readonly roles: Uint8Array | null
  /** 3D 画布上点到了某个节点（i ≥ 0；灰点也算点到了） */
  nodeFromCanvas(i: number): void
  /** 画布空白 / Esc：两侧一起收 / 一起开（内容与 focus 全保留） */
  blank(): void
  /**
   * 外部指定聚焦 —— 与左栏点选、右栏点条目走**同一条**路径（setFocus）：
   * 首屏默认落点、将来的深链接都用它，不要再另写一套。
   */
  focus(next: Focus): void
  /** 星辰模式开合（右上角 AI 星芒） */
  toggleAsk(): void
  /**
   * 侧栏感知的取景锚点（main 的渲染循环每帧取一次）：
   *   offsetX/Y = "视觉中心"相对画布中心的偏移；spanW/H = 未被侧栏遮住的那条自由带。
   */
  anchor(vw: number, vh: number): { offsetX: number; offsetY: number; spanW: number; spanH: number }
  /** 只读状态快照（自检与调试用） */
  state(): {
    open: boolean
    focus: Focus
    askOpen: boolean
    mode: ViewMode
    modeId: number
    bodyClass: string
    /** 是否竖屏骨架（宽度不足 / 竖屏）；此时 open 无意义，看 side */
    portrait: boolean
    /** 竖屏下当前展开的那一侧（互斥）；横屏恒为 null */
    side: 'l' | 'r' | null
  }
  /** 调试 / 自检用实例（业务代码一律走上面的高层入口） */
  readonly panel: Panel
  readonly intro: Intro
  readonly ask: Ask
}

/**
 * @param g        知识骨架（算 roles、取节点数）
 * @param view     三维视图（唯一改高亮的地方）
 *
 * ★ 以前还多一个 `onFocusChanged` 回调，只用于“收掉三维悬停提示”——
 *   提示整个下线后它永远是个空函数，所以连参数一起删了（少一个需同步的状态出口）。
 */
export function createSidebar(g: Graph, view: View): Sidebar {
  // ══ 1. 状态 ══════════════════════════════════════════════════════════
  /** 两侧同步开合（**横屏语义**）。默认**打开**：左侧图例 + 右侧品牌介绍（用户要求） */
  let open = true
  /** 当前聚焦（左右两栏共用）。null = 总览 */
  let focus: Focus = null
  /** 星辰模式（独占；期间两侧按收起算） */
  let askOpen = false

  // ── 竖屏模式（视口比例放不下两栏时）───────────────────────────────
  /**
   * ★ 唯一判据：竖屏（宽 < 高）**或**宽度不足以并排放下两栏（< 900px）。
   *   写进 body.is-portrait，CSS 那边不再重复一遍媒体查询（免得两边判据漂移）。
   *   900 的由来：16 + 272 + 中间自由带 + 272 + 16，再窄就没得看了。
   */
  const PORTRAIT_MQ = window.matchMedia('(max-aspect-ratio: 1/1), (max-width: 900px)')
  let portrait = PORTRAIT_MQ.matches
  /**
   * 竖屏下当前展开的**那一侧**（互斥）：'l' 知识架构 / 'r' 详细文本 / null 都收起。
   * 横屏不用它 —— 横屏是 open 一个开关同时管两侧。两者共用同一块抽屉区域。
   */
  let side: 'l' | 'r' | null = null
  /**
   * 底部为 dock 留出的高度：`--dock-b + --dock-h + 10`，与 portrait.css 里抽屉的
   * `bottom: calc(var(--dock-b) + var(--dock-h) + 10px)` **完全同一套算法**。
   * ★ 从 CSS 变量现算（带缓存）而不是写死 110 —— 以后改胶囊尺寸不会两边漂移；
   *   而 anchor() 是每帧调用的，所以只读一次 getComputedStyle。
   */
  let dockReserveCache = 0
  function dockReserve(): number {
    if (dockReserveCache) return dockReserveCache
    const cs = getComputedStyle(document.body)
    const h = parseFloat(cs.getPropertyValue('--dock-h'))
    const b = parseFloat(cs.getPropertyValue('--dock-b'))
    dockReserveCache = (Number.isFinite(h) ? h : 56) + (Number.isFinite(b) ? b : 16) + 10
    return dockReserveCache
  }

  /** 三维当前状态（由 applyHighlight 写，只读给外部） */
  let mode: ViewMode = 'none'
  let modeId = -1
  let roles: Uint8Array | null = null

  // ══ 2. 两个 DOM 模块 ═══════════════════════════════════════════════════
  const panel = createPanel(g, {
    onSelectDisc: di => setFocus({ kind: 'disc', id: di }),
    onSelectCourse: ci => setFocus({ kind: 'course', id: ci }),
    onSelectNode: i => setFocus({ kind: 'node', id: i }),
    // 状态条里的「类别」= 回到全局（什么都没选）的那个状态
    onSelectCat: () => goHome(),
  })
  panel.paintLogo(view.deckHex)

  const intro = createIntro(g, {
    // 右栏里点条目 = 和左栏点条目**完全相同**的语义（同开同合、同步切换）
    onPick: next => setFocus(next),
    onBack: () => goUp(),
  })
  intro.paintThemeColors(view.deckHex) // 主题色注入 :root：AI 星芒色环 / 确定钮 / 把手箭头

  const ask = createAsk({
    onSend: text => askSend(text),
    onPick: p => askPick(p),
    onClose: () => setAsk(false),
  })

  // ══ 3. 布局写入（body 类）⭐ 三维高亮的唯一出口就在这里 ═══════════════
  /**
   * 当前是不是"有一栏可见"：
   *   横屏 = open（两侧同进同出）；竖屏 = side !== null（一次只开一侧）。
   * 三维高亮与布局类都只读这一个判据，所以两套语义不会打架。
   */
  function sideVisible(): boolean {
    return portrait ? side !== null : open
  }

  /**
   * 三维当前该显示什么：
   *   · 没有栏可见 / 星辰模式 → **默认全局态**（内容保留，只是不亮）；
   *   · 否则按 focus：disc / course / node 三选一（互斥）。
   */
  function applyHighlight(): void {
    const t = sideVisible() && !askOpen ? focus : null
    mode = t ? t.kind : 'none'
    modeId = t ? t.id : -1
    view.setSelected(t && t.kind === 'node' ? t.id : -1)
    view.setView(mode, modeId, roles)
  }

  /** 把状态写成 body 类（CSS 负责位移/过渡），并重算高亮 */
  function applyLayout(): void {
    const c = document.body.classList
    const vis = sideVisible() && !askOpen
    // 竖屏里"哪一侧出来"由 side 决定；横屏永远是两侧一起
    c.toggle('is-portrait', portrait)
    c.toggle('is-left', vis && (!portrait || side === 'l'))
    c.toggle('is-right', vis && (!portrait || side === 'r'))
    c.toggle('is-folded', !vis)
    c.toggle('is-ask', askOpen)
    applyHighlight()
  }

  // ══ 4. 聚焦（左右两栏的唯一入口）══════════════════════════════════════
  /**
   * ══ 聚焦的唯一出口（左栏 / 右栏 / 3D 画布 / AI 推荐卡 全部走这里）══
   * 一次做完四件事：左栏导航到位、右栏渲染介绍、三维高亮、镜头缓动缩放。
   *
   * ★ 「镜头要不要跟」**不是参数、是规则**：
   *     next 非空 → 一定缓动缩放到它（focusCurrent）；
   *     next 为空 → 不动镜头（回总览的镜头由 goHome() 自己 reframe）。
   *   以前靠一个 `withCamera` 布尔在调用点逐个传，结果"点画布不缩放、点左栏缩放"
   *   变成两套语义；现在把判据收进这里，任何入口都自动一致。
   */
  function setFocus(next: Focus): void {
    // ★ 短路只省"面板动画"，不省"镜头"：同一个知识点、且那一栏已经看得见时，
    //   不重放三级屏的展开动画，但镜头**仍然重新缓动到它**
    //   （用户要求：任何一次点节点都要执行自动缩放 —— 转完视角想回到这个点，
    //     再点一次就应该回中，而不是毫无反应）。
    //   ⚠ 判据用 sideVisible() 而不是 `open`：竖屏是互斥抽屉，open 不代表看得见。
    const same = !!next && !!focus && next.kind === 'node' && focus.kind === 'node' && next.id === focus.id && sideVisible() && !askOpen
    if (same) {
      focusCurrent()
      return
    }
    focus = next
    roles = next && next.kind === 'node' ? rolesOf(g, next.id, NODE_COURSES, COURSE_MEMBERS) : null

    // —— 左栏（目录位置）——
    panel.setActiveDisc(next && next.kind === 'disc' ? next.id : -1)
    if (!next) panel.showLegend()
    else if (next.kind === 'disc') panel.showDiscCourses(next.id)
    else if (next.kind === 'course') panel.showCourseNodes(next.id)
    else panel.showNode(next.id)

    // —— 右栏（介绍）——
    intro.show(next)

    // 选了东西就一定看得见：横屏把两侧一起打开。
    // ★ 竖屏**不自动切抽屉**（用户要求）：在「知识架构」里点条目只更新三维高亮与两侧内容，
    //   要不要看详情由用户自己点底部右边那个钮 —— 互斥抽屉的切换权只归用户。
    //   （唯一例外：直接点**3D 画布上的节点**，那条走 nodeFromCanvas()，会自动打开详情抽屉）
    if (next) open = true
    applyLayout()
    // ★ 先落布局再动镜头：focusCurrent() 要按"抽屉已经出来"的自由带算距离，
    //   顺序反了会按旧画幅算，缓动到位后还会偏。
    if (next) focusCurrent()
  }

  /**
   * ★ 右栏的「返回上一级」：按 focus 的层级往上退一层 ——
   *   知识点 → 它所在的**当前那门课**（panel 记着，不取 NODE_COURSES[0]：
   *   一个知识点可能挂在多门课下，退回到你刚才浏览的那门才符合直觉）
   *   课程   → 它所属的专业类（取 COURSES[ci].disciplines[0]）
   *   专业类 → 全局（goHome：清选中 + 镜头回全览）
   *   每一层都用 setFocus（带镜头缓动），退到哪里就看到哪一块，和直接点进去的观感一致。
   */
  function goUp(): void {
    if (!focus) return
    if (focus.kind === 'node') {
      const cur = panel.currentCourse()
      const ci = cur >= 0 && NODE_COURSES[focus.id].includes(cur) ? cur : (NODE_COURSES[focus.id][0] ?? -1)
      if (ci >= 0) setFocus({ kind: 'course', id: ci })
      else goHome()
      return
    }
    if (focus.kind === 'course') {
      const discId = COURSES[focus.id].disciplines[0]
      const di = DISCIPLINES.findIndex(d => d.id === discId)
      if (di >= 0) setFocus({ kind: 'disc', id: di })
      else goHome()
      return
    }
    goHome() // 专业类 → 全局
  }

  /**
   * ★ 回到「全局 · 什么都没选」：清 focus（左右两栏回首页、三维全部点亮）
   *   **再把镜头平滑拉回全览** —— 只改状态不动机位的话，会停在刚才那个
   *   聚焦近景上，看上去不像“全局”。左栏状态条的「类别」走这一条路径。
   *   （reframe(false) = 缓入缓出到全览；reframe() 是瞬时版，别用在这里，会硬跳）
   */
  function goHome(): void {
    setFocus(null) // next 为空 ⇒ setFocus 不碰镜头
    view.reframe(false)
  }

  /**
   * ★ 镜头缓动缩放：把取景收到当前 focus 上（只有明确点选时才调）。
   *   距离/中心/缓动全交给 View.focusOn（它还会把"自由带"算进去）。
   */
  function focusCurrent(): void {
    if (!focus) return
    view.focusOn(focus.kind, focus.id, null)
  }

  // ══ 5. 星辰模式 ═══════════════════════════════════════════════════════
  /**
   * 星芒 → 两侧收起 + 镜头原地上升 + 中部提问条展开。
   * `open` 不被改写 ⇒ 退出后自动回到进入前的开合（不需要 beforeAsk）。
   */
  function setAsk(on: boolean): void {
    if (on === askOpen) return
    askOpen = on
    applyLayout()
    view.setStars(on)
    if (on) ask.open()
    else ask.close()
  }

  // ══ 6. 用户手势入口 ═══════════════════════════════════════════════════
  /**
   * ★ 竖屏抽屉的**唯一写入口**（side 只能从这里改）。
   *
   * 它要区分两件外观完全不同的事（用户要求，见 portrait.css 的抽屉一段）：
   *   · 进出：null ⇄ 'l' / 'r' —— 要看到抽屉从底部升起 / 落回；
   *   · 互换：'l' ⇄ 'r' —— 只是换了内容，**不能**看到一块升一块降，
   *     所以这一帧给 body 挂 `.drawer-swap`（CSS 里把过渡关掉），换完再放开。
   * 而“抽屉内部翻子页”根本不会进这里 —— side 没变，自然没有动画。
   */
  function setSide(next: 'l' | 'r' | null): void {
    if (side === next) return
    const swap = side !== null && next !== null
    if (swap) {
      document.body.classList.add('drawer-swap')
      clearDrawerSwapSoon()
    }
    side = next
    applyLayout()
  }

  /**
   * 把 `.drawer-swap`（临时关掉抽屉过渡）摘掉。
   * 两帧后摘是为了让这次样式变更先落到画面上；再配一个 setTimeout 兜底：
   * rAF 在后台标签页会被节流/暂停，光靠它有可能一直挂在 body 上，
   * 那之后所有抽屉就再也没有过渡了。
   */
  function clearDrawerSwapSoon(): void {
    const clear = () => document.body.classList.remove('drawer-swap')
    requestAnimationFrame(() => requestAnimationFrame(clear))
    window.setTimeout(clear, 120)
  }

  /** 点"空白" / Esc：横屏两侧一起收 / 一起开；竖屏只收起当前那道抽屉 */
  function blank(): void {
    if (askOpen) return setAsk(false)
    if (portrait) {
      // 竖屏的抽屉是**互斥**的，没有"两侧一起开"这回事：空白 = 收起当前那道
      setSide(null)
      return
    }
    open = !open
    applyLayout()
  }

  /**
   * 竖屏底部两个方形开关：开/关对应那一侧的抽屉（互斥 + 再点一次收起）。
   * 横屏时它们不可见（dock 只在 is-portrait 显示），所以不做横屏兼容。
   */
  function toggleSide(which: 'l' | 'r'): void {
    if (askOpen) return
    setSide(side === which ? null : which)
  }

  // 竖屏底部栏：左 = 知识架构、右 = 详细文本、中间星芒 = 星辰模式（与右上角那颗同一动作）
  document.getElementById('dockL')?.addEventListener('click', () => toggleSide('l'))
  document.getElementById('dockR')?.addEventListener('click', () => toggleSide('r'))
  document.getElementById('dockStar')?.addEventListener('click', () => setAsk(!askOpen))

  /**
   * 视口比例跨过阈值（旋转屏幕 / 拖窗口）：换一套骨架。
   * 自由带从「横向一条」变成「纵向一条」，所以要让 View 按新锚点重新取景
   * （否则内容会按旧画幅算出来的距离挂着，竖屏一看就溢出）。
   */
  function onPortraitChange(): void {
    const next = PORTRAIT_MQ.matches
    if (next === portrait) return
    portrait = next
    // 换骨架时直接清空（不走 setSide）：这一次要的是“瞬时重排”，不需要抽屉过渡
    document.body.classList.add('drawer-swap')
    clearDrawerSwapSoon()
    side = null
    applyLayout()
    view.refit()
  }
  PORTRAIT_MQ.addEventListener('change', onPortraitChange)

  /**
   * 3D 画布上点了节点：与左栏/右栏点条目**完全同一套语义** ——
   *   setFocus() 负责聚焦 + 镜头缓动缩放（判据在 setFocus 里，这里不传任何开关）；
   *   本函数只多做一件画布特有的事：竖屏下自动切到最右侧的详情抽屉
   *   （手机里点节点，本意就是"我要读这个知识点的内容"）。
   *   ⚠ 在左栏「知识架构」里点条目仍然**不自动切抽屉**（切换权归用户，之前明确要求）。
   */
  function nodeFromCanvas(i: number): void {
    if (askOpen) setAsk(false)
    // 先改 side 再 setFocus：setFocus 对"同一个知识点再点一次"有短路，
    // 短路时不调 applyLayout，所以这里得自己补一次（幂等，重复调用无害）。
    if (portrait) setSide('r')
    setFocus({ kind: 'node', id: i })
    if (portrait) applyLayout()
  }

  /**
   * 侧栏感知的取景锚点（每帧由 main 的渲染循环取一次，传入**画布**尺寸）：
   * 把**看得见**的面板矩形从画布宽度里扣掉，取剩下的最宽那段。
   *   offsetX/Y = 自由带中心相对画布中心的偏移 → View.setViewOffset（平移画面，相机不动）
   *   spanW/H   = 自由带尺寸 → View 判定"内容装不装得进画幅"
   * ⚠ 必须用画布的 clientWidth/Height；上下不参与（侧栏都贴边）。
   */
  function anchor(vw: number, vh: number): { offsetX: number; offsetY: number; spanW: number; spanH: number } {
    // ── 竖屏：抽屉贴在屏幕下方，自由带是**纵向**的一条（抽屉上沿以上、且避开 dock）──
    //   三维内容因此被推到上半屏，不会被抽屉压住；没开抽屉时也只让出 dock 那一条。
    if (portrait) {
      let top = Math.max(0, vh - dockReserve())
      for (const sel of ['#panelBody', '#hudBody']) {
        const el = document.querySelector(sel)
        if (!el) continue
        const cs = getComputedStyle(el)
        if (cs.visibility === 'hidden' || cs.display === 'none') continue
        const r = el.getBoundingClientRect()
        if (r.height > 0) top = Math.min(top, Math.max(0, r.top))
      }
      const spanH = Math.max(160, top)
      return { offsetX: 0, offsetY: spanH / 2 - vh / 2, spanW: vw, spanH }
    }
    const spans: number[] = []
    for (const sel of ['#panelBody', '#hudBody']) {
      const el = document.querySelector(sel)
      if (!el) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none') continue
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.right > 0 && r.left < vw) spans.push(r.left, r.right)
    }
    // 按左边界插入排序后扫描"最宽的缝"
    for (let i = 2; i < spans.length; i += 2) {
      const l = spans[i]
      const r = spans[i + 1]
      let j = i - 2
      while (j >= 0 && spans[j] > l) {
        spans[j + 2] = spans[j]
        spans[j + 3] = spans[j + 1]
        j -= 2
      }
      spans[j + 2] = l
      spans[j + 3] = r
    }
    let bestL = 0
    let bestR = 0
    let cur = 0
    for (let i = 0; i < spans.length; i += 2) {
      const l = spans[i]
      const r = spans[i + 1]
      if (l > cur && l - cur > bestR - bestL) {
        bestL = cur
        bestR = l
      }
      if (r > cur) cur = r
    }
    if (vw - cur > bestR - bestL) {
      bestL = cur
      bestR = vw
    }
    if (bestR - bestL < 1) {
      bestL = 0
      bestR = vw
    }
    const offsetX = (bestL + bestR) / 2 - vw / 2
    return { offsetX, offsetY: 0, spanW: Math.max(160, bestR - bestL), spanH: vh }
  }

  // ══ 6.5 星辰模式：提问 → 流式回答 ══════════════════════════════════════
  /**
   * ★ 与 docs-conductance-lab **完全同一套中转方案**：
   *   前端 `POST /chat`（EdgeOne Pages 的 AI Agent，agents/chat/index.ts）→ 后端拿
   *   `AI_GATEWAY_BASE_URL / AI_GATEWAY_API_KEY` 去调 OpenAI 兼容网关 → 前端按 SSE 读回来。
   *   · 事件：`{"type":"text_delta","delta":"…"}`（正文增量）、`ping`（心跳）、
   *     `error_message`（错误）、`data: [DONE]`（结束）；
   *   · 请求头带 `makers-conversation-id`：后端按它把同一个会话路由到同一个实例、串对话历史。
   *   ⚠ 本地 `npm run dev` 时没有 EdgeOne 函数，由 scripts/dev-chat-mock.mjs 在 Vite 里模拟 /chat；
   *     要用真接口可设 `VITE_API_BASE`（整站后端）或 `VITE_CHAT_URL`（只指聊天）。
   */
  /** 会话 id：这次页面会话里复用，后端凭它保存多轮上下文 */
  const CHAT_CID = globalThis.crypto?.randomUUID?.() ?? `c${Date.now()}${Math.random().toString(16).slice(2)}`
  /** 当前这条流的取消句柄（关掉星辰模式时要掐断） */
  let chatAbort: AbortController | null = null

  /**
   * ★ 内测开关：false = 走真实 `/chat`（EdgeOne AI Agent 的 SSE 流）。
   *   临时想让站内 AI 只回一句提示时，把它置 true 即可（下面的流式代码一行都不用动）。
   */
  const AI_INTERNAL_TEST = false
  const AI_INTERNAL_TEST_TEXT = '功能内测使用中，敬请期待'

  /**
   * 当前聚焦对象 → 给模型的 pageContext（纯文本，几百字以内）。
   * 只交代"是什么、在哪一层、和谁有关"，不把整棵树塞进去。
   */
  function contextOf(f: Focus): { title: string; content: string } {
    if (!f) {
      return {
        title: 'AICLASS.CENTER · 人类知识树',
        content: `用户当前在首页，没有选中具体内容。整棵树有 ${DISCIPLINES.length} 个学科、${COURSES.length} 门课程、${NODES.length} 个知识点。`,
      }
    }
    if (f.kind === 'disc') {
      const d = DISCIPLINES[f.id]
      const cs = COURSES.filter(c => c.disciplines.includes(d.id))
      return {
        title: `学科：${d.name}`,
        content: [
          `层级：学科（顶层）`,
          d.nameEn ? `英文名：${d.nameEn}` : '',
          `包含 ${cs.length} 门课程：${cs.map(c => c.name).join('、')}`,
          d.desc ? `学科介绍：${d.desc}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      }
    }
    if (f.kind === 'course') {
      const c = COURSES[f.id]
      const discs = c.disciplines.map(id => DISCIPLINES.find(d => d.id === id)?.name).filter(Boolean)
      const members = COURSE_MEMBERS[f.id] ?? []
      return {
        title: `课程：${c.name}`,
        content: [
          `层级：课程`,
          c.nameEn ? `英文名：${c.nameEn}` : '',
          discs.length ? `所属学科：${discs.join('、')}` : '',
          `包含 ${members.length} 个知识点`,
          c.desc ? `课程介绍：${c.desc}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      }
    }
    const n = NODES[f.id]
    const cs = NODE_COURSES[f.id].map(ci => COURSES[ci].name)
    return {
      title: `知识点：${n.name}`,
      content: [
        `层级：知识点（最细一层）`,
        n.nameEn ? `英文名：${n.nameEn}` : '',
        `所属学科：${n.disciplines.map(disciplineNameOf).join('、')}`,
        cs.length ? `所属课程：${cs.join('、')}` : '',
        n.desc ? `知识点介绍：${n.desc}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    }
  }

  /**
   * 提问 → 流式回答。失败就写一句友好提示（与 docs 项目同一句话），不抛到控制台以外。
   *
   * ★ 星芒助手的定位：**只讲解这个知识库的概况与用法**（是什么 / 怎么组织 / 怎么用 /
   *   怎么接给外部 AI）。具体的学科讲解、学习路线这类复杂逻辑不在站内做 ——
   *   提示词、职责边界与对外接口清单全在 data/site-kb.json，后端拼进 system prompt
   *   （见 agents/chat/index.ts 的 buildSystemPrompt）。
   * ★ 每次提问都附带两份上下文：pageContext（用户在看哪块内容）+ siteContext（网站情况：
   *   地址 / 布局 / 当前视图 / 规模，见 src/siteContext.ts）。
   * ⚠ 关掉星辰模式会 abort 当前流：不要在这里做 resume 之类的补偿。
   */
  async function askSend(text: string): Promise<void> {
    ask.beginAnswer(text)
    // ★ 内测期：不发请求，直接把这句写进回答区（见上面的 AI_INTERNAL_TEST）
    if (AI_INTERNAL_TEST) {
      ask.appendAnswer(AI_INTERNAL_TEST_TEXT)
      ask.endAnswer()
      return
    }
    ask.setBusy(true)
    chatAbort = new AbortController()
    try {
      const resp = await fetch(CHAT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'makers-conversation-id': CHAT_CID },
        body: JSON.stringify({
          message: text,
          pageContext: contextOf(focus),
          siteContext: buildSiteContext({
            portrait,
            view: mode,
            focus: focus ? focus.kind : null,
          }),
        }),
        signal: chatAbort.signal,
      })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      if (!resp.body) throw new Error('no body')

      const reader = resp.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      let gotText = false
      let done = false
      while (!done) {
        const chunk = await reader.read()
        if (chunk.done) break
        buf += dec.decode(chunk.value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data:')) continue
          const raw = line.slice(5).trim()
          if (!raw) continue
          if (raw === '[DONE]') {
            done = true
            break
          }
          let ev: any
          try {
            ev = JSON.parse(raw)
          } catch {
            continue // 半包/噪声
          }
          if (ev.type === 'text_delta' && ev.delta) {
            if (!gotText) {
              gotText = true
              ask.setBusy(false) // 第一个字到了就撤掉「正在想…」
            }
            ask.appendAnswer(ev.delta)
          } else if (ev.type === 'error_message') {
            // 服务端只说一句人话（FAIL_TEXT），细节在它自己的日志里
            throw new Error(ev.content || 'stream error')
          }
        }
      }
      if (!gotText) throw new Error('empty stream')
    } catch (err) {
      if ((err as any)?.name !== 'AbortError') {
        // ★ 对用户只给**一句话**（用户要求：不要暴露网关 / HTTP / 上游的复杂原因）；
        //   具体成因仍然打到控制台，方便自己排查。文案与 agents/chat 的 FAIL_TEXT 保持一致。
        console.warn('[ask] 失败：', (err as any)?.message || err)
        ask.failAnswer('😵 AI 暂时没能回答，请稍后再试')
      }
    } finally {
      ask.setBusy(false)
      ask.endAnswer()
      chatAbort = null
    }
  }

  /** 推荐卡片 → 退出星辰，再走**现成**的 setFocus（不另写一套跳转） */
  function askPick(p: AskPick): void {
    setAsk(false)
    setFocus({ kind: p.kind, id: p.id })
  }

  // ══ 7. 常驻控件的监听 ═════════════════════════════════════════════════
  // ★ 两个把手现在是**同一个动作**（两侧同步开合），这就是"绑定"的落点。
  document.getElementById('railL')?.addEventListener('click', () => blank())
  document.getElementById('railR')?.addEventListener('click', () => blank())

  // ══ 8. 启动：两侧都打开 + 右栏品牌介绍 ═════════════════════════════════
  setFocus(null) // 初始化不缩放（镜头保持全览）

  return {
    get mode() {
      return mode
    },
    get modeId() {
      return modeId
    },
    get roles() {
      return roles
    },
    nodeFromCanvas,
    blank,
    focus: next => setFocus(next),
    toggleAsk: () => setAsk(!askOpen),
    anchor,
    state: () => ({ open, focus, askOpen, mode, modeId, portrait, side, bodyClass: document.body.className }),
    panel,
    intro,
    ask,
  }
}
