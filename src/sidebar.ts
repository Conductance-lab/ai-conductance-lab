// ══════════════════════════════════════════════════════════════════════════
// 两侧边栏的**全部逻辑**都在这个文件里：状态机 + 高亮归属 + 四个 DOM 模块的接线。
//
// ── 模块分工（谁来画、谁来管）────────────────────────────────
//   scene.ts    三维渲染与输入设备 —— 完全不知道侧栏存在
//   panel.ts    左栏 DOM：Logo / 类别图例 / 三级导航（类别→课程→知识点）/ 知识点详情块
//   hud.ts      右栏 DOM：右上徽标 / 两个页签 / 课程清单（+ 顶部搜索钮的色环）
//   detail.ts   课程详情卡 DOM（场景 A 的"右 2"，场景 B/C 里占着"右 1"位的那张卡）
//   user.ts     个人页「大栏」DOM + 账号数据
//   ★ sidebar.ts（本文件）= 上面这些模块的**唯一驱动者**，也是全项目唯一的"侧栏状态机"。
//     main.ts 只负责：造数据 / 三维视图 / 悬停工具提示，然后把"用户点了画布什么"转发进来
//     （`nodeFromCanvas` / `blank`）。**别的地方不许自己改侧栏状态。**
//
// ── 状态（这就是全部）────────────────────────────────────────
//   leftOpen    左栏展开？        默认 false（**收起**）
//   rightOpen   右栏展示？        默认 true（**打开**）
//   rightStack  右栏排布：'list' 只有课程清单（= 用户口中的"右 1"）
//                        'pair' 清单 + 详情卡并列（场景 A 结束的样子）
//                        'detail' 详情卡占**右 1 的位置**、真实清单向右滑出（场景 B/C 双状态）
//   cardMi      详情卡里装的是哪门课（-1 = 没卡）—— 右栏的"内容焦点"
//   userOpen    个人页大栏
//   leftFocus   左栏最后聚焦过什么（disc/course/node）—— 折叠后只展开左栏时用它恢复高亮
//   activeSide  最后一次**操作**落在哪一侧 —— 两侧都有内容时决定高亮谁（要求 4）
//   beforeAll   上一次"折叠"之前两侧的开合（展开时原样恢复）
//   mode/modeId/roles  **树上**当前聚焦（只由 setMode / syncHighlight 写，两者语义一致）
//
// ── 三条铁则（改代码前先读）──────────────────────────────────
//   ① 开合与内容解耦：折叠/展开**绝不动** panel / hud / 卡片的内容，也不改 leftFocus /
//      cardMi —— 所以"收起来再打开"内容原样还在（用户要求）。
//   ② 只动一侧时另一侧不动：左栏点选只调 setMode(...)；右栏点选只改 rightStack / cardMi。
//   ③ 三维高亮只有**一个出口**：syncHighlight()，它挂在 applyLayout() 末尾，
//      按"当前谁可见 + 最后一次操作"重新裁决 —— 想改高亮逻辑只改这一个函数。
//
// ── 布局 ↔ body 类 ↔ CSS ────────────────────────────────────
//   is-left / is-right / is-pair / is-detail / is-folded / is-user
//   所有位移、淡入淡出、pointer-events 都在 style.css 的「布局状态机」那一段，
//   本文件**只写类名**，不碰 display / transform（否则会硬切、闪一下）。
//
// ── 交互全景（用户点了什么 → 走哪个函数）──────────────────────
//   3D 画布空白 / Esc / 右栏列表里的空白 → blank()        （折叠 ⇄ 展开）
//   3D 画布上的节点                     → nodeFromCanvas()（展开左栏 + 高亮该知识点）
//   左栏：图例 chip / 面包屑专业类      → setMode('disc')  （只动左栏）
//   左栏：课程行                        → setMode('course')
//   左栏：知识点行                      → setMode('node')   （同一行再点不重放动画）
//   左栏：状态条「类别」                → leftToRoot()     （回最外层根目录，右侧不动）
//   左栏：知识点里的「推荐课程」chip    → openCourse()     （场景 B 排布 + 左栏保持展开）
//   左栏：二级屏顶部的「推荐课程」框    → openCourse()     （同上）
//   右栏：课卡本体                      → selectMini() + sceneA()
//   右栏：卡上的「加入」/「开始学习」   → 加入是 hud 自己的纯前端状态 / 开始 = openCourse()
//   右栏：页签                          → tabChanged()     （把清单叫回来，不清选课）
//   右栏：详情卡里的知识点              → setMode('node') + openLeft()（场景 B）
//   右栏：详情卡右上角图标              → cardBackButton()（→ = 场景 C；✕ = 关掉卡片）
//   两侧边缘把手                        → toggleLeft() / toggleRight()（只开合，不动内容）
//   右上徽标                            → setUser(!userOpen)
//
// ── "空白"的准确定义 ─────────────────────────────────────────
//   · 画布空白、**右栏卡片之间的缝 / 列表下方空白 / 页签与列表之间那条缝** → blank()
//   · 左栏面板内部的空白 → **什么都不做**（面板是一片浮在画布上的卡片，缝隙很大，
//     误点就"退一级"体验很差）。panel.ts 的点击委托里**故意没有** fallback 分支。
//   · 详情卡内部的空白 → 无操作（它和左栏一样是实体面板）。
//   ⚠ 绝不要让任何"看起来是装饰"的大盒子默认 pointer-events:auto —— #hint 就这样静默
//     吃掉过画布底部一整条（547×58）的点击，表现为"点空白不折叠、点有的东西没反应"。
// ══════════════════════════════════════════════════════════════════════════
import { createAsk, type Ask, type AskPick, type AskReply } from './ask'
import { COURSE_MEMBERS, COURSES, NODE_COURSES, NODES } from './data'
import { createDetail, type DetailPanel } from './detail'
import { rolesOf, type Graph } from './graph'
import { createHud, type Hud } from './hud'
import { MINI_COURSES, MINI_MEMBERS } from './mini-courses'
import { createPanel, type Panel } from './panel'
import type { View, ViewMode } from './scene'
import { createUserPage } from './user'

/** 右栏三种排布，见文件头「状态」 */
type RightStack = 'list' | 'pair' | 'detail'

export type Sidebar = {
  /** 树上当前聚焦（main 的悬停工具提示用它显示「前置 / 下游 / …」徽标） */
  readonly mode: ViewMode
  readonly modeId: number
  readonly roles: Uint8Array | null
  /** 3D 画布上点到了某个节点（i ≥ 0；灰点也算点到了） */
  nodeFromCanvas(i: number): void
  /** 画布空白 / Esc / 右栏列表里的空白 */
  blank(): void
  /**
   * ★ 星辰模式开合（顶部星芒钮）：两侧**所有**窗口折叠 + 镜头原地上升 + 顶部提问条展开。
   *   与个人页同级，都是**独占**状态；退出时镜头落回、两侧恢复进入前的开合。
   */
  toggleAsk(): void
  /**
   * ★ 侧栏感知的取景锚点（main 的渲染循环每帧取一次，见 createSidebar 里的 anchor()）：
   *   offsetX/Y = "视觉中心"相对画布中心的偏移（CSS 像素）；
   *   spanW/H   = 未被侧栏遮住的那条自由带的尺寸。View 用它平移画面 + 判定取景画幅。
   */
  anchor(vw: number, vh: number): { offsetX: number; offsetY: number; spanW: number; spanH: number }
  /** 只读状态快照（自检与调试用，**不要**拿它做业务判断） */
  state(): {
    leftOpen: boolean
    rightOpen: boolean
    rightStack: RightStack
    cardMi: number
    userOpen: boolean
    activeSide: 'left' | 'right'
    leftFocus: { mode: string; id: number } | null
    beforeAll: { left: boolean; right: boolean }
    bodyClass: string
    /** 星辰模式（顶部提问条）是否展开 */
    askOpen: boolean
  }
  /** 下面三个是给调试钩子 / 自检用的实例（业务代码一律走上面的高层入口） */
  readonly panel: Panel
  readonly hud: Hud
  readonly detail: DetailPanel
  /** 提问条 / 回复窗实例（调试与自检用） */
  readonly ask: Ask
}

/**
 * @param g        知识骨架（算 roles、取节点数）
 * @param view     三维视图（唯一改高亮的地方）
 * @param onFocusChanged 树上聚焦变化时回调（main 用它收掉悬停工具提示）
 * @param notify   轻提示（语音未接入这类）；main 传进来的是页面顶部的 toast
 */
export function createSidebar(
  g: Graph,
  view: View,
  onFocusChanged: () => void,
  notify?: (msg: string) => void,
): Sidebar {
  // ══ 1. 状态 ══════════════════════════════════════════════════════════
  let leftOpen = false
  let rightOpen = true
  let rightStack: RightStack = 'list'
  let cardMi = -1
  let userOpen = false
  /** ★ 星辰模式（顶部星芒）：独占状态，进入期间两侧一律按"收起"算（见 applyLayout） */
  let askOpen = false
  /** 进入星辰模式之前两侧的开合（退出时恢复）—— 与 beforeAll 分开记，别互相覆盖 */
  let beforeAsk = { left: false, right: true }
  /** 左栏最后聚焦（折叠后只展开左栏时，用它恢复高亮）；右栏的对应物就是 cardMi */
  let leftFocus: { mode: 'disc' | 'course' | 'node'; id: number } | null = null
  /** 最后一次"操作"落在哪一侧 —— 两侧都有内容时按它决定高亮谁（要求 4） */
  let activeSide: 'left' | 'right' = 'left'
  /** 上一次折叠之前两侧的开合（点空白展开时原样恢复） */
  let beforeAll = { left: false, right: true }

  /** 三维当前聚焦（= mode/modeId/roles 三个一起变；见 setMode 与 syncHighlight） */
  let mode: ViewMode = 'none'
  let modeId = -1
  let roles: Uint8Array | null = null

  // ══ 2. 四个 DOM 模块 ═══════════════════════════════════════════════════
  // ★ 它们的回调**直接**调下面的函数（TDZ 安全：回调都在用户交互时才执行）。
  const panel = createPanel(g, {
    // 左栏三级导航：点什么都**只改左侧** —— 右侧排布与两侧开合一律不动（铁则 ②）
    // ★ 这四条都是"侧栏里明确点选"，所以都跟上一次镜头缓动缩放（见 focusCurrent）
    onSelectDisc: di => {
      setMode('disc', di)
      focusCurrent()
    },
    onSelectCourse: ci => {
      setMode('course', ci)
      focusCurrent()
    },
    onSelectNode: i => {
      setMode('node', i)
      focusCurrent()
    },
    // 状态条里的「类别」= 唯一的"回最外层根目录"入口（回全面，不缩放）
    onSelectCat: () => leftToRoot(),
    // 知识点里的「推荐课程」（chip 与二级屏顶部的框）→ 场景 B 的排布
    onSelectMini: mi => openCourse(mi),
  })
  panel.paintLogo(view.deckHex)

  const hud = createHud({
    // 场景 A：右栏清单里点课 → 详情卡从清单底下滑出 + **同时折叠左栏**
    onSelectMini: mi => {
      selectMini(mi)
      sceneA()
    },
    // 「立即开始学习」= POC 里最接近"开始学"的动作（真接上学习页时换跳转即可）
    onStart: mi => {
      console.info(`[课] 开始学习：${MINI_COURSES[mi].name}`)
      openCourse(mi)
    },
    // 右上徽标（与左上 Logo 同性质，不属于侧栏内容）→ 个人页大栏
    onToggleUser: () => setUser(!userOpen),
    // 手动切页签 = "我要看清单"：把排布从 detail 退回 pair，**不清选课、不动左栏**
    onTabChange: () => showList(),
  })
  hud.paintSearchRing(view.deckHex) // 顶部正中搜索钮的色环（与 Logo 字母同源）

  // 详情卡：is-pair 时从清单底下滑出停在清单左边；is-detail 时占右 1 位（清单滑出）
  const detail = createDetail({
    // 场景 B：卡里点知识点 → 展开左栏 + 右栏整体向右（卡站到右 1 的位置）；也是明确点选 → 缩放
    onSelectNode: i => {
      setMode('node', i)
      openLeft()
      focusCurrent()
    },
    // 卡右上角图标：→ 见 sceneC()；✕ 只关掉这张卡
    onClose: () => cardBackButton(),
  })

  // 个人页大栏：内容在 user.ts，这里只管开合
  createUserPage({ onClose: () => setUser(false) })

  // 星辰模式的提问条 + 回复窗：DOM 与它自己的小交互在 ask.ts，状态与跳转全在本文件
  const ask = createAsk({
    onSend: text => askSend(text),
    onVoice: () => notify?.('语音输入未接入（POC 演示）'),
    onPick: p => askPick(p),
    onClose: () => setAsk(false),
  })

  // ══ 3. 布局写入（body 类）⭐ 三维高亮的唯一出口就在这里 ═══════════════
  const collapsed = (): boolean => !leftOpen && !rightOpen && !userOpen

  /**
   * 当前树上"该高亮什么"（要求 2 / 3 / 4）：
   *   · 只看**当前可见的那几侧**的内容（收起的那一侧即使记着内容也不高亮）；
   *   · 两侧都可见又都有内容 → 取"最后一次操作的那一侧"；
   *   · 都没有 → null = **默认全局状态**（折叠时必然如此，见要求 2）。
   */
  function focusedTarget(): { mode: ViewMode; id: number } | null {
    const lf = leftOpen && leftFocus ? { mode: leftFocus.mode as ViewMode, id: leftFocus.id } : null
    const rf = rightOpen && cardMi >= 0 ? { mode: 'set' as ViewMode, id: cardMi } : null
    if (lf && rf) return activeSide === 'right' ? rf : lf
    return lf ?? rf
  }

  /**
   * 把"该高亮什么"应用到三维。**不碰** panel / hud / 卡片 / 列表选中。
   * ★ 它是唯一改三维高亮的出口 —— 想让高亮换规则，只改 focusedTarget()。
   */
  function syncHighlight(): void {
    const t = focusedTarget()
    mode = t ? t.mode : 'none'
    modeId = t ? t.id : -1
    roles = t && t.mode === 'node' ? rolesOf(g, t.id, NODE_COURSES, COURSE_MEMBERS) : null
    view.setSelected(t && t.mode === 'node' ? t.id : -1)
    view.setView(mode, modeId, roles, t && t.mode === 'set' ? MINI_MEMBERS[t.id] : null)
    onFocusChanged()
  }

  /**
   * 把状态开关写成 body 类（CSS 负责所有位移/过渡），并**重算高亮**。
   * ★ 凡是改"谁可见"的地方都要调它 —— 高亮就是在这里被统一裁决的。
   */
  function applyLayout(): void {
    const c = document.body.classList
    // 个人页与星辰模式一开，两层栏就按"收起"算（不再单独用 is-user 去盖它们，省得优先级打架）
    const l = leftOpen && !userOpen && !askOpen
    const r = rightOpen && !userOpen && !askOpen
    c.toggle('is-left', l)
    c.toggle('is-right', r)
    // ⚠ 排布类只由 rightStack 决定，**不随 rightOpen 一起消失**：
    //   右栏收起时若把它摘掉，`#hud .hudScroll`（清单滑出屏外）那条规则会一起失效
    //   → 卡片先跳回原位再跟着容器折出去（用户报过"折叠时课程列表闪一下"）。
    c.toggle('is-pair', rightStack === 'pair')
    c.toggle('is-detail', rightStack === 'detail')
    c.toggle('is-folded', !l && !r && !userOpen)
    c.toggle('is-user', userOpen)
    c.toggle('is-ask', askOpen)
    // 详情卡右上角：占着右 1 位（场景 B/C）时画 → ，其余画 ✕
    if (cardMi >= 0) detail.setBack(rightStack === 'detail')
    syncHighlight()
  }

  // ══ 4. 开合（只动开关，绝不动内容）════════════════════════════════════
  /**
   * 展开左栏；若右栏有详情卡且是并列排布 → 切成场景 B（卡占右 1 位）
   * ⚠ 星辰模式期间把两侧开合锁住（把手已藏，这里是防御性的）—— 进它之前先退出。
   */
  function openLeft(): void {
    if (askOpen) return
    leftOpen = true
    activeSide = 'left' // 手动展开左栏也算"一次左侧操作"（要求 3：展开哪侧就亮哪侧的内容）
    if (cardMi >= 0 && rightStack === 'pair') rightStack = 'detail'
    applyLayout()
  }

  /** 收起左栏；若正处在"卡占右 1 位"，同步回到并列排布（与场景 C 对偶） */
  function closeLeft(): void {
    leftOpen = false
    if (rightStack === 'detail') rightStack = cardMi >= 0 ? 'pair' : 'list'
    applyLayout()
  }

  /** 右栏整体开合（把手用） */
  function toggleRight(): void {
    if (askOpen) return
    rightOpen = !rightOpen
    if (rightOpen) activeSide = 'right'
    applyLayout()
  }

  /** 个人页大栏开合（进个人页先退出星辰模式，两者都是独占大屏） */
  function setUser(on: boolean): void {
    if (on && askOpen) setAsk(false)
    userOpen = on
    applyLayout()
  }

  /**
   * ★ 星辰模式（点顶部星芒）：两侧**所有**窗口折叠 + 镜头原地上升 + 顶部提问条展开。
   *   · 与个人页同级：进入期间两侧一列按"收起"算（见 applyLayout），折叠把手也藏起来；
   *   · 内容状态一个字都不动（铁则 ①）—— 退出时恢复进入前两侧各自的开合；
   *   · 镜头只抬 rig（角度/距离/焦段全不变），见 View.setStars。
   */
  function setAsk(on: boolean): void {
    if (on === askOpen) return
    askOpen = on
    if (on) {
      beforeAsk = { left: leftOpen, right: rightOpen }
      leftOpen = false
      rightOpen = false
    } else {
      leftOpen = beforeAsk.left
      rightOpen = beforeAsk.right
    }
    applyLayout()
    view.setStars(on)
    if (on) ask.open()
    else ask.close()
  }

  /**
   * 折叠（点空白 / Esc）：两侧一起收起，内容与选中**全部保留**，
   * 三维自动回落到"默认全局状态"（要求 1：只折叠、不回根目录；要求 2）。
   */
  function foldAll(): void {
    beforeAll = { left: leftOpen, right: rightOpen }
    leftOpen = false
    rightOpen = false
    applyLayout()
  }

  /** 展开折叠：回到折叠前两侧各自的开合，高亮由 syncHighlight 按可见侧恢复 */
  function unfoldAll(): void {
    leftOpen = beforeAll.left
    rightOpen = beforeAll.right
    applyLayout()
  }

  // ══ 5. 内容焦点（左栏 setMode / 右栏 selectMini）═══════════════════════
  /**
   * ★ 左栏聚焦的唯一入口：三维高亮 + 左栏内容一起切。
   *   四种聚焦**互斥**：none（图例）/ disc（专业类）/ course（标准课程）/ node（知识点）。
   *   'set'（右栏选课）是**另一侧**的东西，只换右栏卡片、完全不动左栏（铁则 ②）。
   */
  function setMode(next: ViewMode, id: number, members: readonly number[] | null = null): void {
    // 短路：同一个**知识点**再点一次什么都不做（用户要求"第三级里点已选中那个不重放动画"）。
    // ⚠ ① 只对 'node' 生效 —— 'set'（右栏选课）绝不能短路，否则关掉详情卡后再点同一门课
    //      弹不出卡片；② 折叠态下也不能短路 —— 那时三维显示的是默认全局态，需要重新打亮。
    if (!collapsed() && next === 'node' && next === mode && id === modeId) return
    mode = next
    modeId = next === 'none' ? -1 : id
    roles = next === 'node' ? rolesOf(g, id, NODE_COURSES, COURSE_MEMBERS) : null
    view.setSelected(next === 'node' ? id : -1)
    view.setView(next, modeId, roles, members)

    // —— 左栏内容（'set' 完全不动左栏，这就是"只改一侧"的落点）——
    panel.setActiveDisc(next === 'disc' ? id : -1)
    if (next === 'node') panel.showNode(id, roles)
    else if (next === 'disc') panel.showDiscCourses(id)
    else if (next === 'course') panel.showCourseNodes(id)
    else if (next !== 'set') panel.showLegend()

    // —— 记住"这一侧最后聚焦了什么"（折叠后恢复高亮要用）——
    if (next === 'disc' || next === 'course' || next === 'node') {
      leftFocus = { mode: next, id }
      activeSide = 'left'
    } else if (next === 'set') {
      activeSide = 'right'
    } else if (next === 'none') {
      leftFocus = null
    }

    // —— 右栏卡片（'set' 时换成这门课）——
    if (next === 'set') {
      cardMi = id
      detail.showMini(id, rightStack === 'detail')
    }
    // ★ 列表里高亮的始终是"卡片里那门课"（cardMi）：左侧换个知识点不该把右侧选课清掉
    hud.setActive(cardMi)
    onFocusChanged()
  }

  /**
   * 选中一门「独立的课」：切到包含它的那页页签 + 让树亮起它的知识点 + 右栏卡片换成它。
   * ⚠ 先 setTab（重建列表）再 setMode —— 这样 setActive 里的"滚进视野"才找得到新卡。
   */
  function selectMini(mi: number): void {
    hud.setTab(MINI_COURSES[mi].recommended ? 'rec' : 'mine')
    setMode('set', mi, MINI_MEMBERS[mi])
    focusCurrent() // 点课卡 / 点推荐课程 都是明确点选 → 缩放
  }

  /**
   * 选中一门课、并让它在右栏**占住右 1 位**（场景 B 排布）+ 展开左栏。
   * 用在：知识点里的「推荐课程」chip、二级屏顶部的「推荐课程」框、「立即开始学习」。
   * ★ 此时卡片实质上是 U2 组件，但"真实右 1"清单里选中的仍是这门课（selectMini 负责）。
   */
  function openCourse(mi: number): void {
    selectMini(mi)
    showDetail('detail')
    leftOpen = true
    applyLayout()
  }

  /** 场景 A：右栏清单里点课 —— 详情卡滑到"清单左边"并列，**并把左栏折叠** */
  function sceneA(): void {
    showDetail('pair')
    leftOpen = false
    applyLayout()
  }

  /** 把详情卡摆到指定排布（不碰左栏）；没有卡就直接返回 */
  function showDetail(stack: 'pair' | 'detail'): void {
    if (cardMi < 0) return
    rightOpen = true
    rightStack = stack
    applyLayout()
  }

  /**
   * 详情卡右上角图标：
   *   →（此时是 detail 排布）= 场景 C：回到"右 1（清单）+ 右 2（卡）"并列，**并再次折叠左栏**；
   *   ✕（其余排布）= 只关掉这张卡（清选课），左栏完全不动。
   */
  function cardBackButton(): void {
    if (rightStack === 'detail') {
      rightStack = cardMi >= 0 ? 'pair' : 'list'
      leftOpen = false
      applyLayout()
      return
    }
    closeCard()
  }

  /** 把课程清单叫回视野（detail → pair）；已在 list/pair 就什么都不做，**不清选课、不动左栏** */
  function showList(): void {
    if (rightStack !== 'detail') return
    rightStack = cardMi >= 0 ? 'pair' : 'list'
    applyLayout()
  }

  /** 只收起详情卡：清掉选课，右栏回到"只有清单"（**完全不动左栏**） */
  function closeCard(): void {
    if (rightStack === 'list' && cardMi < 0) return
    cardMi = -1
    rightStack = 'list'
    hud.setActive(-1)
    applyLayout()
  }

  /**
   * 左栏退回**最外层根目录**（类别图例）。也是状态条「类别」那一格的行为。
   * ★ 只动左栏：右栏排布、选课（cardMi）与详情卡一律不动；
   *   回根后树上该亮什么交给 applyLayout → syncHighlight 统一裁决
   *   （右栏还开着课就继续亮那门课）。
   */
  function leftToRoot(): void {
    leftFocus = null
    panel.showLegend()
    panel.setActiveDisc(-1)
    leftOpen = true // "退回到顶层"要看得见（本来就开着则无感）
    applyLayout()
  }

  // ══ 6. 用户手势入口 ══════════════════════════════════════════════════
  /**
   * 点"空白" / Esc（要求 1）：**只折叠 ⇄ 展开，不回根目录、不清内容**。
   * 想回最外层根目录只有两个入口：状态条「类别」、以及左栏自己的三级导航。
   */
  function blank(): void {
    if (askOpen) return setAsk(false) // ★ 星辰模式：第一下就是退出（镜头落回 + 两侧恢复）
    if (userOpen) return setUser(false)
    if (collapsed()) unfoldAll()
    else foldAll()
  }

  /** 3D 画布上点了节点（点 4：左栏要展开显示它；高亮当然也跟着切）
   *  ⚠ 这里**不**调 focusCurrent()：镜头缩放只由"侧栏里明确点选"触发（要求 B/2）。
   *  星辰模式下点树 = 先退出星辰，再照常选中。 */
  function nodeFromCanvas(i: number): void {
    if (askOpen) setAsk(false)
    setMode('node', i)
    openLeft()
  }

  /**
   * ★ 镜头缓动缩放：把取景收到"当前内容"上（侧栏**明确点选**条目时才调）。
   *   ⚠ 只在点选了 学科 / 标准课程 / 知识点 / 独立课 这四条路径上调：
   *     画布点节点、折叠展开、点空白、恢复高亮都不调 ——
   *     所以缩放是"一次性动作"而非状态，不会有"再点一下就把镜头弹回去"这种事（要求 2 / 3）。
   *   具体距离/中心/缓动都交给 View.focusOn（它还得把"自由带"算进去）。
   */
  function focusCurrent(): void {
    if (mode === 'none') return
    view.focusOn(mode, modeId, mode === 'set' ? MINI_MEMBERS[modeId] : null)
  }

  /**
   * ★ 侧栏感知的取景锚点（每帧由 main 的渲染循环取一次，传入**画布**尺寸）：
   *   算出"没被侧栏遮住的那条自由带"的中心与尺寸（CSS 像素）。
   *     offsetX/Y = 自由带中心相对画布中心的偏移 → View 用它做 setViewOffset（**平移画面**）
   *     spanW/H   = 自由带尺寸 → View 用它判定"内容装不装得进画幅"
   *   做法：把**看得见**的侧栏矩形从画布宽度里扣掉，取剩下的**最宽那段**。
   *   · 逐帧调用（侧栏滑动过程中几何一直在变），所以只读几次 rect、不分配数组；
   *   · "看得见"用 getComputedStyle 判（与滚轮守卫同一套道理）：面板滑出期间
   *     visibility 要到动画结束才变，所以锚点会**跟着面板一起滑**，不会在开始就跳；
   *   · ⚠ 尺寸必须用**画布**的 clientWidth/Height（window.innerWidth 与实际画布能差几像素，
   *     会让右侧面板的坐标偏掉）；
   *   · 上下不参与（侧栏都贴边），所以 offsetY 恒为 0、spanH = 画布高。
   */
  function anchor(vw: number, vh: number): { offsetX: number; offsetY: number; spanW: number; spanH: number } {
    const spans: number[] = [] // [l, r, l, r, …] 扁平存，避免每帧建对象数组
    for (const sel of ['#panelBody', '#hudBody', '#detail', '#user']) {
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
      bestR = vw // 画面全被遮住（理论上不会）：退回整幅
    }
    const cx = (bestL + bestR) / 2
    const offsetX = cx - vw / 2
    const spanW = Math.max(160, bestR - bestL)
    // ★ 顺手把自由带喂给星辰模式的提问条 / 回复窗：它的宽度与水平位置就按这条带子摆，
    //   于是**结构上不可能**压住任何一侧栏（最多开两列 ⇒ 自由带恒 ≥ 560px）。
    ask.setBand(offsetX, spanW)
    return { offsetX, offsetY: 0, spanW, spanH: vh }
  }

  // ══ 6.5 星辰模式：提问 → 回复 → 跳转 ═══════════════════════════════════
  /**
   * ★ 提问 → 回复（**POC 的本地假实现**）。
   *   真接口接进来时只要把这里换成"发请求 + 把响应映射成 AskReply"，其余（提问条、
   *   思考中、卡片跳转）一个字都不用改 —— `AskReply.tools` 就是工具调用的展示位。
   *   打分：查询的每个 2-gram 在名字里出现 +1，整串命中再 +6（够用、可预测、无依赖）。
   */
  function replyFor(q: string): AskReply {
    const score = (name: string): number => {
      let s = 0
      for (let i = 0; i + 1 < q.length; i++) if (name.includes(q.slice(i, i + 2))) s++
      if (name.includes(q)) s += 6
      return s
    }
    const picks: AskPick[] = []
    const tools: string[] = ['local.match(关键词)']
    // ① 主题课（MINI_COURSES）：最像"我想学 X"的答案
    const mins = MINI_COURSES.map((c, mi) => ({ c, mi, s: score(c.name) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 2)
    for (const x of mins) {
      picks.push({
        kind: 'set',
        id: x.mi,
        title: x.c.name,
        sub: `${x.c.provider} · ${MINI_MEMBERS[x.mi].length} 个知识点`,
      })
    }
    if (mins.length) tools.push(`recommend.mini(${mins.length})`)
    // ② 标准课程 / ③ 知识点：只在还没凑够三张时才扫（它们的量级大得多，别白算）
    if (picks.length < 3) {
      const cs = COURSES.map((c, ci) => ({ c, ci, s: score(c.name) }))
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 3 - picks.length)
      for (const x of cs) {
        const n = COURSE_MEMBERS[x.ci] ? COURSE_MEMBERS[x.ci].length : 0
        picks.push({ kind: 'course', id: x.ci, title: x.c.name, sub: `标准课程 · ${n} 个知识点` })
      }
      if (cs.length) tools.push(`recommend.course(${cs.length})`)
    }
    if (picks.length < 3) {
      const ns = NODES.map((n, i) => ({ n, i, s: score(n.name) }))
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 3 - picks.length)
      for (const x of ns) picks.push({ kind: 'node', id: x.i, title: x.n.name, sub: '知识点' })
      if (ns.length) tools.push(`recommend.node(${ns.length})`)
    }
    if (!picks.length) {
      // 没命中：先给三门主题课（POC 阶段后端未接，得让演示有东西看）
      const top = Math.min(3, MINI_COURSES.length)
      for (let mi = 0; mi < top; mi++) {
        picks.push({
          kind: 'set',
          id: mi,
          title: MINI_COURSES[mi].name,
          sub: `${MINI_COURSES[mi].provider} · ${MINI_MEMBERS[mi].length} 个知识点`,
        })
      }
      tools.push('recommend.top(3)')
      return {
        intro: `「${q}」我暂时没对上具体内容（POC 阶段用的是本地关键词打分，真接口还没接）。\n先给你三门最受欢迎的课，或者换个说法再问我一次。`,
        tools,
        picks,
      }
    }
    return { intro: `围绕「${q}」我找到这些，点一下直接跳到对应内容：`, tools, picks }
  }

  /** 发提问：先占位"思考中"，再把假回复追加进对话窗（真接口只需替换 replyFor） */
  function askSend(text: string): void {
    ask.setBusy(true)
    window.setTimeout(() => {
      ask.setBusy(false)
      ask.push(text, replyFor(text))
    }, 360)
  }

  /**
   * ★ AI 推荐卡片的跳转：先退出星辰模式（镜头落回 + 两侧恢复），再走**现成**的入口 ——
   *   不新写一套"跳转逻辑"，就是 openCourse / setMode，免得两个状态机打架。
   */
  function askPick(p: AskPick): void {
    setAsk(false)
    if (p.kind === 'set') openCourse(p.id)
    else if (p.kind === 'course') {
      setMode('course', p.id)
      openLeft()
      focusCurrent()
    } else {
      setMode('node', p.id)
      openLeft()
      focusCurrent()
    }
  }

  // ══ 7. 常驻控件的监听（把手 / 右栏列表里的空白）══════════════════════
  // 两侧统一的折叠把手（index.html 的 #railL / #railR）：只开合，绝不动内容。
  document.getElementById('railL')?.addEventListener('click', () => (leftOpen ? closeLeft() : openLeft()))
  document.getElementById('railR')?.addEventListener('click', toggleRight)

  // 右栏容器是 pointer-events:auto 的（换来了"卡片缝/列表下方空白"走原生滚动），
  // 所以那些地方漏不到画布 —— 在这里把"点空白"的语义补回来，和画布空白完全同义。
  // ⚠ 挂在 #hudBody 整体上（不是 .hudScroll）：页签与列表之间那条 10px 缝也算空白。
  // ⚠ 卡片 / 页签 / 徽标 / 封面按钮都是可点控件，一律放过（它们自己有处理器）。
  document.getElementById('hudBody')?.addEventListener('click', e => {
    const el = e.target as HTMLElement
    if (el.closest('.course, .tab, .ubadge, .cbtns')) return
    blank()
  })

  // ══ 8. 启动：默认状态 = **左栏折叠、右栏打开** ═══════════════════════
  // 这里也顺手把三维走一遍统一入口 —— View 构造时只设了颜色/alpha，
  // 默认态该开的 depthWrite 等只有经过 setView 才会生效。
  setMode('none', -1)
  applyLayout()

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
    toggleAsk: () => setAsk(!askOpen),
    anchor,
    state: () => ({
      leftOpen,
      rightOpen,
      rightStack,
      cardMi,
      userOpen,
      askOpen,
      activeSide,
      leftFocus: leftFocus ? { ...leftFocus } : null,
      beforeAll: { ...beforeAll },
      bodyClass: document.body.className,
    }),
    panel,
    hud,
    detail,
    ask,
  }
}
