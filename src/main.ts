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
  // 图例只在「全局默认态」显示，所以点 chip 永远是「新选一个专业类」
  onSelectDisc: di => setMode('disc', di),
  onSelectCourse: ci => setMode('course', ci),
  onSelectNode: i => setMode('node', i),
  // 点状态条里的「类别」（门类名）→ 退回总目录（图例）重新选
  onSelectCat: () => clearAll(),
})
// ⚠ 侧栏里的空白点击**什么都不做**（详见 panel.ts 里事件委托那段的说明）：
//   取消高亮请点三维视图的空白处 / Esc。
panel.paintLogo(view.deckHex)

// ── 右上角「用户 + 课」卡片（用户状态 / 推荐·我的 / 课程列表 全在 hud.ts 里）──
// 点一门课 → 用 'set' 模式把这门课点名的知识点在树里高亮（不走骨架里的大课程归属）；
// 再点同一门 = 取消。
const hud = createHud({
  onSelectMini: mi => selectMini(mi),
  // 「立即开始学习」：POC 里最接近"开始学"的动作就是把该课的知识点在树里点亮
  // （真接上学习页时，把这里换成跳转即可）
  onStart: mi => {
    console.info(`[课] 开始学习：${MINI_COURSES[mi].name}`)
    selectMini(mi)
  },
  // 点右上角徒标（头像 / 昵称 / 点·元）→ 进/退「个人页面」大栏
  onToggleUser: () => setLayout(layoutMode === 'user' ? layoutBeforeUser : 'user'),
})
// 搜索圆钮的色环：与 Logo 字母共用底盘七色（顺序也一致）
hud.paintSearchRing(view.deckHex)
/** 选中一门课：已经在高亮同一门时再点 = 取消 */
function selectMini(mi: number) {
  if (mode === 'set' && modeId === mi) clearAll()
  else setMode('set', mi, MINI_MEMBERS[mi])
}

// ── 个人页面（大栏）：内容在 user.ts 里 ──
createUserPage({ onClose: () => setLayout(layoutBeforeUser) })

// ── 右二（第二级）：从右一底下向左滑出来的课程详情。滑动全在 CSS（body.is-docked）──
const detail = createDetail({
  onSelectNode: i => setMode('node', i),
  onClose: () => clearAll(),
})

/**
 * ★ 布局状态机（与高亮状态正交，只管"哪几栏显示、在哪里"）。
 *   split  ：默认 —— 左一（Logo 下的图例/卡片）+ 右一（课程列表）
 *   docked ：**只在右一里点选课程**时进入 —— 左一向左滑出窗口，右二从右一底下向左滑出
 *            （右一本身不动）
 *   rightout：**在左栏点类别 / 在图中点知识点 / 进“所属标准课程”态**时进入 ——
            右一向**右**滑出窗口（与左一滑出窗口完全同一套节奏与距离），只留右上徒标；
            左一仍然在场（它正显示着对应的卡片）
 *   folded ：默认态（未选任何内容）下点空白 —— 左右两栏一起收起，只留左上 Logo 与右上徒标
 *   user   ：点右上徒标 —— 右大栏展开（宽度 = 右一 + 右二），里面是个人页面
 *   ★ 规则：再点其它课程不变布局（也没有动画）；点空白 / Esc / 取消选中 → 回 split。
 */
let layoutMode: 'split' | 'docked' | 'user' | 'folded' | 'rightout' = 'split'
/** 进"个人页面"前是哪一种，退出来回到它 */
let layoutBeforeUser: 'split' | 'docked' = 'split'

function setLayout(next: 'split' | 'docked' | 'user' | 'folded' | 'rightout') {
  if (next === layoutMode) return // 同一种就不做事（也就不会重复触发动画）
  if (next === 'user') layoutBeforeUser = layoutMode === 'docked' ? 'docked' : 'split'
  layoutMode = next
  const b = document.body.classList
  b.toggle('is-docked', next === 'docked')
  b.toggle('is-right-out', next === 'rightout')
  b.toggle('is-user', next === 'user')
  b.toggle('is-folded', next === 'folded')
  // ★ 各个栏的显隐**全由 CSS 过渡驱动**（body 类 + #panelBody/#hudBody/#detail/#user 的
  //   opacity/visibility/transform），这里不再调 display 类的 API —— 否则会硬切、闪一下。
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

/** 点是否落在某元素的矩形内（与 overSidebarBand 同一口径） */
function inRect(el: Element | null, x: number, y: number): boolean {
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}

/**
 * ★ 卡片之间的**缝隙**是 pointer-events:none 的空洞：滚轮落进去时命中的是 canvas，
 *   浏览器的原生滚动找不到可滚元素 → 列表滚不动（三维视图虽然被上面的守卫挡住了，
 *   但用户看到的就是"这一栏滚不了"）。
 *   这里返回这一栏**应该滚动**的那个容器，由调用方把滚动量手动转交给它。
 *   返回 null = 命中元素本身就在滚动容器里（原生滚动会正常生效，不用管）。
 */
function gapScrollerAt(x: number, y: number): HTMLElement | null {
  const hit = document.elementFromPoint(x, y)
  // 左一：三屏里当前可见的那一屏（--i 就是当前层），顶部状态条那条窄带也算左一
  if (inRect(document.getElementById('panelBody'), x, y) && !hit?.closest('.screen')) {
    const track = document.getElementById('navTrack')
    const screens = [...document.querySelectorAll<HTMLElement>('#navTrack .screen')]
    const k = Number(track ? getComputedStyle(track).getPropertyValue('--i') : 0) || 0
    return screens[k] ?? screens[0] ?? null
  }
  // 右一：课程列表（卡片之间、胶囊上、列表现方以外的空白都转给它）
  if (inRect(document.getElementById('hudBody'), x, y) && !hit?.closest('.hudScroll')) {
    return document.querySelector<HTMLElement>('#hud .hudScroll')
  }
  return null
}

window.addEventListener(
  'wheel',
  e => {
    if (!overSidebarBand(e.clientX, e.clientY)) return
    // 捕获阶段拦在 scene 的监听之前：侧栏那条带上的滚轮一律不缩三维视图
    e.stopPropagation()
    // 缝隙里没有可滚的原生目标 → 手动把这一滚转交给列表
    const sc = gapScrollerAt(e.clientX, e.clientY)
    if (!sc) return // 命中就在滚动容器里：默认动作还在，原生滚动照旧
    e.preventDefault()
    // deltaMode=1 是按"行"给的自增量（Firefox），换算成像素
    const d = e.deltaMode === 1 ? e.deltaY * 24 : e.deltaY
    // ★ 手感必须与"在卡片/行上滚"一致，而原生行为分两种（实测）：
    //   · 带 scroll-snap 的（右一课程列表 = 强制 snap）：**带动画** —— 0→120→119→117→115，约 150ms
    //   · 不带 snap 的（左一三屏）：**直接到位** —— 0→180，一帧完成
    //   所以这里按同一个判据分派，而不是一律 smooth（那样左一反而变慢、又和不带 snap 的原生不一样）
    const snapping = getComputedStyle(sc).scrollSnapType !== 'none'
    if (snapping) sc.scrollBy({ top: d, behavior: 'smooth' })
    else sc.scrollTop += d
  },
  // ⚠ passive:false 必须显式写：window 上的 wheel 默认被当成 passive，
  //   那样 preventDefault() 会被忽略并抛 "Unable to preventDefault inside passive event listener"
  { capture: true, passive: false },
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
  // ★ 左栏是**三级导航**（类别 → 课程 → 知识点），每一级换一层；
  //   滑到哪一层由这一句决定（面板内部平移，不带动页面）。'set' 时左栏已滑出窗口，
  //   所以只把卡片放到右二（#detail）里。
  if (next === 'node') panel.showNode(id, roles)
  else if (next === 'disc') panel.showDiscCourses(id)
  else if (next === 'course') panel.showCourseNodes(id)
  else if (next === 'set') detail.showMini(id) // 右二装这张卡（与右一列表同一门课）
  else panel.showLegend()
  hud.setActive(next === 'set' ? id : -1)
  // ★ 布局：在右一里点选课程 → 左一向左滑出（docked）；
  //   在左栏点类别 / 在图中点知识点 / 进标准课程态 → 右一向右滑出（rightout）；
  //   其它（取消选中）→ 回双栏。在个人页面里不改布局（退出来时再回到进去前的样子）。
  if (layoutMode !== 'user') setLayout(next === 'set' ? 'docked' : next === 'none' ? 'split' : 'rightout')
  // 状态一变，指针下那个节点可能刚变成「不可交互」→ 先收掉 tooltip，等下一次 pointermove 再决定
  hovered = -1
  tooltip.classList.add('hidden')
}

/** 退回全局默认状态（所有节点恢复半透明、全部可交互） */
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

/** 点"空白"的统一动作：有选中就取消选中（左栏随之退回整体图例）；
 *  本来就什么都没选（默认态）→ 折叠 / 展开左右两栏（只留左上 Logo 与右上徽标）。 */
function blankAction(): void {
  if (mode !== 'none') clearAll()
  else setLayout(layoutMode === 'folded' ? 'split' : 'folded')
}

// ★ 右一课程列表的容器现在会接到指针（见 CSS 里 #hud .hudScroll 的 pointer-events:auto）——
//   换来的好处是"卡片之间的缝"与"列表下方的空白"都走**原生滚动**，和卡片上手感一致。
//   代价是那些地方不再漏到画布，所以在这里把空白点击的语义补回来。
document.querySelector('#hud .hudScroll')?.addEventListener('click', e => {
  if ((e.target as HTMLElement).closest('.course')) return // 点卡片是选课，不是空白
  blankAction()
})

window.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  // 个人页面优先关掉（它盖在侧栏之上），否则再取消高亮
  if (layoutMode === 'user') setLayout(layoutBeforeUser)
  else clearAll()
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
  panel,
  hud,
  detail,
  miniCourses: MINI_COURSES,
  getLayout: () => ({ layout: layoutMode, layoutBeforeUser, bodyClass: document.body.className }),
  setLayout,
  getMode: () => ({ mode, modeId, lit: view.isInteractable }),
}
