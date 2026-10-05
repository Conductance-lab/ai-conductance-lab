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
  // 左栏的三级导航：点什么都**只改左侧** —— 右侧（清单/详情卡）与两侧的开合都不动（用户要求）
  onSelectDisc: di => setMode('disc', di),
  onSelectCourse: ci => setMode('course', ci),
  onSelectNode: i => setMode('node', i),
  // 唯一的"返回最外层根目录"入口：点顶部状态条里的「类别」（门类名）
  onSelectCat: () => returnToRoot(),
  // 知识点详情里的「推荐课程」→ 选中该课 + 右栏换成它的详情（场景 B 的排布），左栏保持展开
  onSelectMini: mi => openCourse(mi),
})
panel.paintLogo(view.deckHex)

// ── 右上角「用户 + 课」卡片（用户状态 / 发现·我的 / 课程清单 全在 hud.ts 里）──
const hud = createHud({
  // ★ 场景 A：在右 1 清单里点课 → 右 2 从清单底下滑出来，**同时把左 1 折叠**
  onSelectMini: mi => {
    selectMini(mi)
    showDetail('pair')
  },
  // 「立即开始学习」：POC 里最接近"开始学"的动作就是把该课的知识点在树里点亮
  // （真接上学习页时，把这里换成跳转即可）
  onStart: mi => {
    console.info(`[课] 开始学习：${MINI_COURSES[mi].name}`)
    openCourse(mi)
  },
  // 点右上角徒标（头像 / 昵称 / 点·元）→ 进/退「个人页面」大栏
  onToggleUser: () => setUser(!userOpen),
  // 手动切页签 = 想看清单了 → 只把详情卡收起来（**只动右栏**，左栏开合与内容不变）
  onTabChange: () => closeCard(),
})
// 顶部正中搜索钮的色环：与 Logo 字母共用底盘七色（顺序也一致）
hud.paintSearchRing(view.deckHex)

/**
 * 选中一门「独立的课」：树里点亮它的知识点 + 右栏卡片换成它。
 * ★ 不再"再点一次就取消" —— 按新规则，只有主动点「类别」/点空白才回根目录，其它操作都不清状态。
 */
function selectMini(mi: number) {
  // 先切页签（重建列表），再选中 —— 这样 setActive 里的"滚进视野"才找得到那张卡
  hud.setTab(MINI_COURSES[mi].recommended ? 'rec' : 'mine')
  setMode('set', mi, MINI_MEMBERS[mi])
}

/**
 * 选中一门课、并让它在右栏**占住右 1 位**（场景 B 的排布），同时展开左栏。
 * ★ 点 7：卡片此时实质上是 U2 组件，但"真实右 1"清单里选中的仍是这门课
 *   （所以上面 selectMini 里要 setTab + setActive）。
 */
function openCourse(mi: number) {
  selectMini(mi)
  showDetail('detail')
  leftOpen = true
  applyLayout()
}

// ── 个人页面（大栏）：内容在 user.ts 里 ──
createUserPage({ onClose: () => setUser(false) })

// ── 课程详情卡（#detail，即"右 2"）。滑动全在 CSS（body.is-pair / body.is-detail）──
//   is-pair  ：它从清单底下向左滑出来，停在清单左边（场景 A）
//   is-detail：它滑到右 1 的位置（清单已向右滑出）（场景 B/C 的双状态）
const detail = createDetail({
  // ★ 场景 B：在右 2 里点知识点 → 左栏滑出 + 右栏整体向右（详情卡站到右 1 的位置）
  onSelectNode: i => {
    setMode('node', i)
    openLeft()
  },
  onClose: () => {
    // → = 从详情回到"右 1 右 2"，并把左 1 再次折叠（场景 C）；✕ = 只关掉这张详情卡
    if (rightStack === 'detail') {
      rightStack = 'pair'
      leftOpen = false
      applyLayout()
    } else closeCard()
  },
})

/**
 * ★ 两侧栏的布局模型（用户要求：显示状态各自独立、持久保存，折叠不动内容）。
 *
 *   leftOpen  ：左栏展开？（**默认收起**）—— 收起 = 内容块滑出窗口左侧，Logo 与左把手留在原地
 *   rightOpen ：右栏展示？（**默认打开**）—— 收起 = 整块向右滑出窗口
 *   rightStack：右栏三种排布（只影响"清单 ↔ 详情卡"怎么摆）
 *     · list   只有清单（默认）= 右 1
 *     · pair   清单 + 详情并列 —— 场景 A（点课 → 右 2 滑出，同时左 1 折叠）
 *     · detail 详情卡占**右 1 位**、清单向右滑出 —— 场景 B/C 的双状态
 *   cardMi    ：详情卡里装的是哪门课（-1 = 没卡）。与"三维在聚焦什么"解耦，见 setMode
 *   userOpen  ：个人页面大栏
 *
 * ★ 两条铁则：
 *   ① 只动一侧时另一侧不动：左栏的点选只动 panel，右栏的点选只动 hud，两边互不干涉
 *   ② 折叠 ≠ 清空：任何开合动作都保留两侧各自的内容状态（层级 / 页签 / 选中 / 滚动位置）；
 *      只有"取消选择"（点空白第一步、点状态条的「类别」）才回到根目录。
 */
let leftOpen = false
let rightOpen = true
let rightStack: 'list' | 'pair' | 'detail' = 'list'
let cardMi = -1
let userOpen = false
/** "一键全部折叠"之前两侧各是什么状态（再点一次原样恢复） */
let beforeAll = { left: false, right: true }

/** 把上面几个开关写成 body 类 —— 两侧的显隐/位移**全由 CSS 过渡驱动**，这里不碰 display */
function applyLayout(): void {
  const c = document.body.classList
  const l = leftOpen && !userOpen
  const r = rightOpen && !userOpen
  c.toggle('is-left', l)
  c.toggle('is-right', r)
  c.toggle('is-pair', r && rightStack === 'pair')
  c.toggle('is-detail', r && rightStack === 'detail')
  c.toggle('is-folded', !l && !r && !userOpen)
  c.toggle('is-user', userOpen)
  // 详情卡右上角：占着右 1 位（场景 B/C）时是 → ，其余是 ✕
  if (cardMi >= 0) detail.setBack(rightStack === 'detail')
}

/** 展开左栏（3D 图里点节点 / 点左侧把手）—— 若右栏有详情卡，同时切到场景 B 的排布 */
function openLeft(): void {
  leftOpen = true
  if (cardMi >= 0 && rightStack === 'pair') rightStack = 'detail'
  applyLayout()
}

/** 收起左栏（内容全部保留）—— 若正处在"详情占右 1 位"，同步回到"右 1 右 2"（与场景 C 对偶） */
function closeLeft(): void {
  leftOpen = false
  if (rightStack === 'detail') rightStack = cardMi >= 0 ? 'pair' : 'list'
  applyLayout()
}

/** 右栏整体开合 */
function toggleRight(): void {
  rightOpen = !rightOpen
  applyLayout()
}

/** 个人页大栏（它盖住右半边，所以两层栏与两个把手都先临时收起，退出时原样恢复） */
function setUser(on: boolean): void {
  userOpen = on
  applyLayout()
}

/** 把详情卡摆到指定排布（场景 A 的 'pair' / 场景 B、7 的 'detail'）；`openLeft` 另调 */
function showDetail(stack: 'pair' | 'detail'): void {
  if (cardMi < 0) return // 没有选中任何课，没东西可展示
  rightOpen = true
  rightStack = stack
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
 * 点"空白" / Esc（用户要求的三级语义）：
 *   ① 有选择（三维高亮或详情卡）→ **取消选择**：高亮清掉、详情卡收起，左栏退回顶层图例
 *   ② 已经是默认态 → **一键全部折叠**（两侧一起收起）
 *   ③ 再点一次 → **全部展开**（回到折叠前两侧各自的开合）
 * ⚠ 每一步都不清空两侧的内容状态（层级/页签/滚动位置都保留）。
 */
function blankAction(): void {
  if (userOpen) return setUser(false)
  if (mode !== 'none' || cardMi >= 0) return returnToRoot() // ① 取消选择
  if (leftOpen || rightOpen) {
    beforeAll = { left: leftOpen, right: rightOpen } // ② 一键全部折叠
    leftOpen = false
    rightOpen = false
  } else {
    leftOpen = beforeAll.left // ③ 全部展开
    rightOpen = beforeAll.right
  }
  applyLayout()
}

/** 回到最外层根目录（点空白第一步、或点状态条里的「类别」）：清选择 + 左栏显示顶层图例 */
function returnToRoot(): void {
  setMode('none', -1)
  cardMi = -1
  rightStack = 'list'
  hud.setActive(-1)
  leftOpen = true // "左侧栏退回到顶层" —— 要看得见图例，所以这一步是展开着的
  applyLayout()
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
const BAND = ['#panelBody', '#hudBody', '#detail', '#user', '#railL', '#railR']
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
  // ★ 同一个东西再点一次：**什么都不做**。
  //   尤其是第三级知识点 —— 用户明确要求"已选中该知识点时再点不再执行动画"（原来会重建
  //   列表、重放 .nd 的展开动画）。
  //   ⚠ 这里的短路只跳过"重画"，布局升级（展开左栏）由调用方（openLeft）负责。
  if (next !== 'none' && next === mode && id === modeId) return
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
  // 右栏卡片：'set' 时换成这门课（详情占右1位时右上角画 → ，其它排布画 ✕）
  if (next === 'set') {
    cardMi = id
    detail.showMini(id, rightStack === 'detail')
  }
  // ★ 高亮的始终是"卡片里那门课"（cardMi）—— 左侧换个知识点不应该把右侧的选课清掉
  hud.setActive(cardMi)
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
  if (userOpen) return setUser(false)
  // ★ 穿透灰色节点：点到灰点等于点到空白
  const i = view.pick(e.clientX, e.clientY, true)
  if (i >= 0) {
    // 点 4：在 3D 图里点节点 → **左侧栏要展开**（显示知识点），右侧不受影响
    setMode('node', i)
    openLeft()
    return
  }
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
  // Esc 与"点空白"完全同义：①取消选择 ②全部折叠 ③全部展开（阶梯式）
  blankAction()
})

// ★ 两侧统一的折叠把手（见 index.html 的 #railL / #railR）：
//   左侧——展开 / 收起（收起时若在"详情占右1位"，会同步回到"右1右2"，见 closeLeft）
//   右侧——只开合右栏，左栏与内容全部不动
//   ⚠ 它们**不属于任何一栏**（常驻控件），所以直接挂在这里，不经过 panel / hud。
document.getElementById('railL')?.addEventListener('click', () => (leftOpen ? closeLeft() : openLeft()))
document.getElementById('railR')?.addEventListener('click', toggleRight)

window.addEventListener('resize', () => view.resize(app.clientWidth, app.clientHeight))

// 启动即进入「用户要求的默认状态」：**左栏折叠、右栏打开**（内容状态此时是空/图例）
// （同时把 View 的初始状态走一遍统一入口 —— 否则 View 构造时只设了颜色/alpha，
//   默认态该开的 depthWrite 等不会生效）
setMode('none', -1)
applyLayout()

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
  openLeft,
  closeLeft,
  applyLayout,
  toggleRight,
  panel,
  hud,
  detail,
  miniCourses: MINI_COURSES,
  getLayout: () => ({
    leftOpen,
    rightOpen,
    rightStack,
    cardMi,
    userOpen,
    beforeAll: { ...beforeAll },
    bodyClass: document.body.className,
  }),
  getMode: () => ({ mode, modeId, lit: view.isInteractable }),
}
