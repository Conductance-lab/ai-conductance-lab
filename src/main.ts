// 装配层（组合根）：构图 → 布局 → 渲染，再把「视图 / 面板 / 交互」三者接起来。
// 分工：scene.ts 管三维渲染与输入设备，panel.ts 管左上角面板（Logo/图例/卡片），
//       hud.ts 管右上角「用户 + 课」卡片，graph|layout|relax 管数据与几何，
//       本文件只做接线与全局交互状态（mode / modeId / roles）。
import './style.css'
import { COURSE_MEMBERS, DATA_SIGNATURE, DISC_HEX, NODE_COURSES, NODES } from './data'
import { createDetail } from './detail'
import { buildGraph, rolesOf, type Graph } from './graph'
import { createHud } from './hud'
import { layout, snapRootsToCircle, type LayoutMeta } from './layout'
import { MINI_COURSES, MINI_MEMBERS } from './mini-courses'
import { createPanel, ROLE_LABEL } from './panel'
import { relax } from './relax'
import { View, type ViewMode } from './scene'
import { createUserPage } from './user'

// ── 构图 → 取坐标 ──
// 坐标优先取自构建期烘好的 public/layout.json（`npm run precompute`）：
// relax 是唯一随规模线性增长的瓶颈，烘过之后首屏只做一次 fetch + Float32Array 还原。
// 指纹对不上（数据改过、没重跑预计算）或文件不存在时，自动退回现场计算。
async function obtainLayout(g: Graph): Promise<{ pos: Float32Array; meta: LayoutMeta; baked: boolean }> {
  try {
    const res = await fetch('layout.json', { cache: 'no-cache' })
    if (res.ok) {
      const baked = (await res.json()) as { signature: number; n: number; pos: number[] }
      if (baked.signature === DATA_SIGNATURE && baked.n === g.n && baked.pos?.length === g.n * 3) {
        // layout.json 只烘了坐标。七个根要落回同一圆周，而圆半径/扇区中线在
        // 布局元数据里，不在烘好的文件里 —— 重跑一次 layout 拿元数据。
        // layout 很便宜（实测 ~9ms），贵的是 relax（已烘）。
        return { pos: Float32Array.from(baked.pos), meta: layout(g).meta, baked: true }
      }
      console.warn('[layout] public/layout.json 已过期（数据指纹不符），退回现场计算。请跑 `npm run precompute`。')
    }
  } catch {
    /* 没有烘好的布局 —— 正常回退 */
  }
  const { pos, meta } = layout(g)
  relax(pos, g)
  return { pos, meta, baked: false }
}

const g = buildGraph()
const { pos, meta, baked } = await obtainLayout(g)
// 七个根强行摆回同一个圆（relax 的互斥会把它们推歪）
snapRootsToCircle(pos, g, meta)

const app = document.getElementById('app')!
const view = new View(app, g, pos, DISC_HEX, meta)
if (baked) console.info('[layout] 使用构建期预计算坐标 public/layout.json')

// ── 状态 ──
const tooltip = document.getElementById('tooltip')!
let hovered = -1
/** ★ 唯一的交互状态：三种高亮互斥（与 View.mode 同步），同一时间只有一种生效 */
let mode: ViewMode = 'none'
let modeId = -1
let roles: Uint8Array | null = null

// ── 左上角面板（Logo 配色 / 图例 / 卡片 / 折叠 全在 panel.ts 里，这里只接线）──
const panel = createPanel(g, {
  // 左边这一栏的三级导航：点什么都**只改左侧**，右侧（课程清单/介绍卡）与布局都不动
  onSelectDisc: di => setMode('disc', di),
  onSelectCourse: ci => setMode('course', ci),
  onSelectNode: i => setMode('node', i),
  // 唯一的"返回根目录"入口：点顶部状态条里的「类别」（门类名）
  onSelectCat: () => returnToRoot(),
  // 知识点详情里的「推荐课程」→ 选中该课 + 进入双状态
  onSelectMini: mi => openCourse(mi),
})
panel.paintLogo(view.deckHex)

// ── 右上角「用户 + 课」卡片（用户状态 / 发现·我的 / 课程清单 全在 hud.ts 里）──
const hud = createHud({
  onSelectMini: mi => openCourse(mi),
  // 「立即开始学习」：POC 里最接近"开始学"的动作就是把该课的知识点在树里点亮
  // （真接上学习页时，把这里换成跳转即可）
  onStart: mi => {
    console.info(`[课] 开始学习：${MINI_COURSES[mi].name}`)
    openCourse(mi)
  },
  // 点右上角徒标（头像 / 昵称 / 点·元）→ 进/退「个人页面」大栏
  onToggleUser: () => setLayout(layoutMode === 'user' ? layoutBeforeUser : 'user'),
  // 手动切页签 = 想看清单 → 从双状态/纯右栏回到"左右双栏"（课程卡收起来，清单回来）
  onTabChange: () => {
    if (layoutMode === 'both' || layoutMode === 'docked') setLayout('split')
  },
})
// 顶部正中搜索钮的色环：与 Logo 字母共用底盘七色（顺序也一致）
hud.paintSearchRing(view.deckHex)

/**
 * 选中一门「独立的课」：树里点亮它的知识点 + 右栏卡片换成它。
 * ★ 不再"再点一次就取消" —— 按新规则，只有主动点「类别」才回根目录，其它操作都不清状态。
 */
function selectMini(mi: number) {
  // 先切页签（重建列表），再选中 —— 这样 setActive 里的"滚进视野"才找得到那张卡
  hud.setTab(MINI_COURSES[mi].recommended ? 'rec' : 'mine')
  setMode('set', mi, MINI_MEMBERS[mi])
}

/** 选中一门课并进入**双状态**（左一 + 右一'）—— 左栏内容保持不变 */
function openCourse(mi: number) {
  selectMini(mi)
  layoutBeforeFold = 'both'
  setLayout('both')
}

// ── 个人页面（大栏）：内容在 user.ts 里 ──
createUserPage({ onClose: () => setLayout(layoutBeforeUser) })

// ── 右二（第二级）：课程介绍卡。滑动全在 CSS ──
//   纯右1/右2（body.is-docked）：它在右1 左边；
//   双状态（body.is-both）：它滑到右1 的位置（清单已向右滑出）。
const detail = createDetail({
  onSelectNode: i => setMode('node', i), // 卡里点知识点 → setMode 会把 docked 升成 both
  onClose: () => {
    // 双状态里的 → = "折起左侧、回到纯右1/右2"；纯右1/右2 里的 ✕ = "关掉课程详情，回到左右双栏"
    if (layoutMode === 'both') setLayout('docked')
    else setLayout('split')
  },
})

/**
 * ★ 侧栏布局状态机（只管"哪几栏显示、在哪里"；内容状态分别存在 panel.ts / hud.ts 里）。
 *
 *   split  ：默认 —— 左一（三级导航）+ 右一（发现/我的 + 课程清单）
 *   both   ：**双状态** —— 左一（知识点）+ 右一'（课程介绍卡站在右一的位置；
 *            课程清单向右滑出）。右上角是 → ，点它 → docked。
 *   docked ："纯右1/右2" —— 左一折到左边外；右一（清单）+ 右二（介绍卡）并列。
 *            右上角是 ✕，点它 → split（关掉详情，左栏回来）。
 *   folded ：左右两栏一起收起（**只折叠，不清内容**）
 *   user   ：个人页面大栏
 *
 * ★ 两条铁则：
 *   ① 只改一侧时另一侧不动：左侧的点选只动 panel，右侧的点选只动 hud，两边互不干涉
 *   ② 状态保存：折叠、点空白、Esc、三维里点知识点都**不清空**内容；
 *      只有点状态条里的「类别」（returnToRoot）才回最外层根目录。
 */
type Layout = 'split' | 'both' | 'docked' | 'folded' | 'user'
let layoutMode: Layout = 'split'
/** 右栏卡片里现在装的是哪门课（-1 = 没有）。与"三维在聚焦什么"解耦，见 setMode */
let cardMi = -1
/** 折叠前是哪一种布局（再点空白/Esc 展开时回到它） */
let layoutBeforeFold: Layout = 'split'
/** 进"个人页面"前是哪一种，退出来回到它 */
let layoutBeforeUser: Layout = 'split'

function setLayout(next: Layout) {
  if (next === layoutMode) return // 同一种就不做事（也就不会重复触发动画）
  if (next === 'folded') layoutBeforeFold = layoutMode
  if (next === 'user') layoutBeforeUser = layoutMode === 'folded' ? layoutBeforeFold : layoutMode
  layoutMode = next
  const b = document.body.classList
  b.toggle('is-both', next === 'both')
  b.toggle('is-docked', next === 'docked')
  b.toggle('is-user', next === 'user')
  b.toggle('is-folded', next === 'folded')
  // 两栏的显隐/位移**全由 CSS 过渡驱动**（body 类），这里不碰 display，否则会硬切、闪一下
  syncCardChrome()
}

/** 布局一变，右栏卡片右上角的图标要跟着换（双状态 →，纯右1/右2 ✕）。
 *  ⚠ 判据是**卡片里装的是哪门课**（cardMi），不是三维的 mode —— 在双状态里点了个知识点，
 *    卡片内容并没变，图标仍应是 →。 */
function syncCardChrome(): void {
  if (cardMi >= 0) detail.setBack(layoutMode === 'both')
}

/** 点"空白"（画布空白 / Esc）：**只折叠/展开两栏，不清空任何内容与高亮** */
function blankAction(): void {
  if (layoutMode === 'user') return setLayout(layoutBeforeUser)
  setLayout(layoutMode === 'folded' ? layoutBeforeFold : 'folded')
}

/** 唯一的"回最外层根目录"：点状态条里的「类别」时才走这里 */
function returnToRoot(): void {
  setMode('none', -1)
  cardMi = -1
  hud.setActive(-1)
  layoutBeforeFold = 'split'
  setLayout('split')
}

/**
 * ★ 防误触：侧栏是一块块浮着的小卡片，**卡片之间的缝隙**是空的（pointer-events:none），
 *   而三维视图的滚轮监听挂在 window 上（见 scene.ts）—— 所以滚轮落在缝隙里、甚至落在
 *   卡片上时，**背景都会跟着缩放**，很恼人。
 *   这里在**捕获阶段**（window 的第一个节点，比 scene 的监听更早）先拦一道：
 *   指针落在侧栏那条带上就 `stopPropagation()`，三维视图收不到这次滚轮。
 *   ⚠ 只 stopPropagation、**绝不 preventDefault** —— 默认动作还在，
 *     所以列表/面板自己的原生滚动照旧（这也是"在卡片上滚动只滚列表"的实现方式）。
 *   ⚠ 判据用**内容块的矩形**（#panelBody/#hudBody/#detail/#user）而不是容器：折叠/隐藏时
 *     它们会瞬间失格，那块空出来的地方应该还给三维视图。
 */
const BAND = ['#panelBody', '#hudBody', '#detail', '#user']
function overSidebarBand(x: number, y: number): boolean {
  for (const sel of BAND) {
    const el = document.querySelector(sel)
    if (!el) continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const r = el.getBoundingClientRect()
    if (r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true
  }
  return false
}

window.addEventListener(
  'wheel',
  e => {
    // 捕获阶段拦在 scene 的监听之前：侧栏那条带上的滚轮一律不缩三维视图。
    // ★ 只 stopPropagation（不 preventDefault）：默认动作还在，所以那一栏自己的原生滚动照旧。
    //   侧栏里已经**没有"空洞"**了（右一让 .hudScroll 接管指针、左一让状态条对鼠标透明），
    //   所以不需要任何"手动把滚动转交给列表"的代码。
    if (overSidebarBand(e.clientX, e.clientY)) e.stopPropagation()
  },
  { capture: true },
)
console.info(
  `[课] 示例课程 ${MINI_COURSES.length} 门：`,
  MINI_COURSES.map(c => `${c.name}(${c.nodes.length} 知识点)`).join(' / '),
)

/**
 * ★ 唯一的状态切换入口。四种高亮（节点 / 图例分类 / 骨架课程 / 自定义课集合）**互斥**：
 * 高亮怎么画交给 View.setView（一个函数把节点色/透明、底盘、连线全定了），
 * 面板该显示什么交给 panel（图例与卡片同时只显示一个），
 * 右侧卡片的高亮态交给 hud，这里只管「当前是谁在激活」。
 * 卡片链接、canvas 点击、图例点击、右侧课程点击、Esc 全部从这一个口子进出。
 */
function setMode(next: ViewMode, id: number, members: readonly number[] | null = null) {
  mode = next
  modeId = next === 'none' ? -1 : id
  roles = next === 'node' ? rolesOf(g, id, NODE_COURSES, COURSE_MEMBERS) : null
  view.setSelected(next === 'node' ? id : -1)
  view.setView(next, modeId, roles, members)
  panel.setActiveDisc(next === 'disc' ? id : -1)
  // ★ 左栏：只由"选了什么"决定；'set'（右侧选课）**完全不动左栏** —— 这就是"只改一侧"的落点
  if (next === 'node') panel.showNode(id, roles)
  else if (next === 'disc') panel.showDiscCourses(id)
  else if (next === 'course') panel.showCourseNodes(id)
  else if (next !== 'set') panel.showLegend()
  // 右栏卡片：'set' 时换成这门课（双状态里右上角画 → ，纯右1/右2 画 ✕）
  if (next === 'set') {
    cardMi = id
    detail.showMini(id, layoutMode === 'both')
  }
  // ★ 高亮的始终是"卡片里那门课"（cardMi）—— 左侧换个知识点不应该把右侧的选课清掉
  hud.setActive(cardMi)
  // 选中知识点时，如果右栏正处在"纯右1/右2"（左栏被折起），要让左栏露出来 → 升到双状态
  if (next === 'node' && layoutMode === 'docked') setLayout('both')
  // 状态一变，指针下那个节点可能刚变成「不可交互」→ 先收掉 tooltip，等下一次 pointermove 再决定
  hovered = -1
  tooltip.classList.add('hidden')
}

/** 清掉高亮（节点恢复半透明、全部可交互）—— **不动布局、不动两侧的内容状态** */
function clearAll() {
  setMode('none', -1)
}

// ── 交互 ──
const canvas = view.renderer.domElement

canvas.addEventListener('pointermove', e => {
  // ★ 触摸屏/笔没有真正的悬停：不弹 tooltip（否则 tap 时会先闪一下），
  //   也不改光标；点击依旧走下面的 click 逻辑弹卡片。
  if (e.pointerType !== 'mouse') {
    if (hovered !== -1) {
      hovered = -1
      tooltip.classList.add('hidden')
    }
    return
  }
  // ★ 穿透灰色节点：灰色是**失效状态**，不当遮挡物 —— 被灰点挡住的亮点照样能悬浮到
  const i = view.pick(e.clientX, e.clientY, true)
  canvas.style.cursor = i >= 0 ? 'pointer' : 'default'
  if (i !== hovered) {
    hovered = i
    if (i >= 0) {
      const n = NODES[i]
      const label = ROLE_LABEL[roles ? roles[i] : 0]
      const badge = label ? `<span class="role">${label}</span>` : ''
      tooltip.innerHTML = `${n.name}<span class="en">${n.nameEn}</span>${badge}`
      tooltip.classList.remove('hidden')
    } else {
      tooltip.classList.add('hidden')
    }
  }
  if (i >= 0) {
    tooltip.style.left = `${e.clientX + 14}px`
    tooltip.style.top = `${e.clientY + 14}px`
  }
})

// ⚠ 拖动旋转后松左键，浏览器仍会补发一次 `click` → 会"顺手"选中一个点。
// 用按下/抬起的位移阈值区分「点击」与「拖动」：位移超过 5px 就当成拖动，不选中。
let downX = 0
let downY = 0
let downBtn = -1
canvas.addEventListener('pointerdown', e => {
  downX = e.clientX
  downY = e.clientY
  downBtn = e.button
})

canvas.addEventListener('click', e => {
  if (downBtn !== 0) return
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return // 拖动不算单击
  // 个人页面是"盖在侧栏之上"的面板：点空白处等于关掉它（与 Esc 一致）
  if (layoutMode === 'user') return setLayout(layoutBeforeUser)
  // ★ 穿透灰色节点：点到灰点等于点到空白
  const i = view.pick(e.clientX, e.clientY, true)
  if (i >= 0) return setMode('node', i)
  blankAction()
})

// ★ 右一课程列表的容器现在会接到指针（见 CSS 里 #hud .hudScroll 的 pointer-events:auto）——
//   换来的好处是"卡片之间的缝"与"列表下方的空白"都走**原生滚动**，和卡片上手感一致。
//   代价是那些地方不再漏到画布，所以在这里把空白点击的语义补回来。
document.querySelector('#hud .hudScroll')?.addEventListener('click', e => {
  if ((e.target as HTMLElement).closest('.course')) return // 点卡片是选课，不是空白
  blankAction()
})

window.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  // Esc 与"点空白"同义：**只折叠/展开两栏，不清内容**（想回根目录点状态条里的「类别」）
  blankAction()
})

window.addEventListener('resize', () => view.resize(app.clientWidth, app.clientHeight))

// 启动即进入「全局默认状态」——顺便把 View 的初始状态走一遍统一入口
// （否则 View 构造时只设了颜色/alpha，默认态该开的 depthWrite 等不会生效）
setMode('none', -1)

function tick() {
  view.render()
  requestAnimationFrame(tick)
}
tick()

// 控制台自检 + 调试钩子
let maxDepth = 0
let maxSubtree = 0
for (let i = 0; i < g.n; i++) {
  if (g.depth[i] > maxDepth) maxDepth = g.depth[i]
  if (g.subtreeSize[i] > maxSubtree) maxSubtree = g.subtreeSize[i]
}
console.log(
  `[知识树] 知识点 ${g.n} · 树根 ${g.roots.length} 个 · 最大深度 ${maxDepth} · 最大子树 ${maxSubtree}`,
)
;(window as unknown as Record<string, unknown>).__tree = {
  g,
  pos,
  view,
  setMode,
  clearAll,
  returnToRoot,
  openCourse,
  blankAction,
  panel,
  hud,
  detail,
  miniCourses: MINI_COURSES,
  getLayout: () => ({
    layout: layoutMode,
    layoutBeforeFold,
    layoutBeforeUser,
    bodyClass: document.body.className,
  }),
  setLayout,
  getMode: () => ({ mode, modeId, lit: view.isInteractable }),
}
