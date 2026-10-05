// 装配层（组合根）：构图 → 取坐标 → 起渲染 → 把「三维 / 侧栏」接起来。
//
// ★ 这个文件**故意保持很薄**，只有四件事：
//     ① 造数据与三维视图（graph / layout / relax / scene）
//     ② 造侧栏（全部逻辑在 sidebar.ts，这里只调 createSidebar）
//     ③ 画布与键盘的原始输入（悬停提示、点节点、点空白、Esc）
//     ④ 页面级杂项（滚轮防误触、顶部搜索钮、窗口 resize、调试钩子）
//   ⇒ **侧栏的任何行为都不要写在这里**：去改 sidebar.ts（它有完整的状态机说明）。
import './style.css'
import { DATA_SIGNATURE, DISC_HEX, NODES } from './data'
import { buildGraph, type Graph } from './graph'
import { layout, snapRootsToCircle, type LayoutMeta } from './layout'
import { MINI_COURSES } from './mini-courses'
import { ROLE_LABEL } from './panel'
import { relax } from './relax'
import { View } from './scene'
import { createSidebar } from './sidebar'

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

// 悬停工具提示（唯一的三维提示 UI；侧栏的 UI 全在各自的模块里）
const tooltip = document.getElementById('tooltip')!
let hovered = -1

// ── 侧栏：左栏（panel）+ 右栏（hud）+ 详情卡 + 个人页 + 状态机，全在 sidebar.ts ──
// 聚焦变化时收掉工具提示：指针下那个节点可能刚变成「不可交互」，等下次 pointermove 再决定。
const sb = createSidebar(g, view, () => {
  hovered = -1
  tooltip.classList.add('hidden')
})
// ★ 取景锚点在渲染循环的首帧才定（见 tick 里的说明），这里不要提前 reframe：
//   创建侧栏那一刻量到的自由带还不可靠。

// ── 画布输入 ──
const canvas = view.renderer.domElement

canvas.addEventListener('pointermove', e => {
  // ★ 触摸屏/笔没有真正的悬停：不弹 tooltip（否则 tap 时会先闪一下），也不改光标；
  //   点击依旧走下面的 click 逻辑（那不是悬停，是"选中"）。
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
      // 角色徽标（选中/前置/下游/同课程/关联）由侧栏当前聚焦算出的 roles 决定
      const label = ROLE_LABEL[sb.roles ? sb.roles[i] : 0]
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
  // ★ 穿透灰色节点：点到灰点等于点到空白
  const i = view.pick(e.clientX, e.clientY, true)
  if (i >= 0) return sb.nodeFromCanvas(i)
  sb.blank()
})

window.addEventListener('keydown', e => {
  // Esc 与"点空白"完全同义：折叠 ⇄ 展开（个人页开着时 = 关掉它）
  if (e.key === 'Escape') sb.blank()
})

window.addEventListener('resize', () => view.resize(app.clientWidth, app.clientHeight))

// ── 页面级杂项 ──
/**
 * ★ 滚轮防误触：三维视图的滚轮监听挂在 canvas 上，而侧栏是一块块浮着的小卡片，
 *   **卡片之间的缝隙**是空的（pointer-events:none）→ 滚轮落进去会直接命中 canvas，
 *   背景就跟着缩放，很恼人。这里在**捕获阶段**（比 canvas 的监听更早）先拦一道：
 *   指针落在侧栏那条带里就 `stopPropagation()`。
 *   ⚠ 只 stopPropagation、**绝不 preventDefault** —— 默认动作还在，所以那一栏自己的
 *     原生滚动照旧（这也正是"在卡片上滚动只滚列表"的实现方式）。
 *   ⚠ 判据用**内容块**的矩形而不是容器：折叠/隐藏时它们会瞬间失格，
 *     那块让出来的地方应该还给三维视图。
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
    if (overSidebarBand(e.clientX, e.clientY)) e.stopPropagation()
  },
  { capture: true },
)

/**
 * 顶部正中的搜索钮：POC 未接后端 —— 但**不能默默无响应**
 * （用户反馈过"部分元素可点击但无响应"），所以给一个可见的轻提示。
 * 真接上搜索时，把 toast 换成打开搜索浮层即可。
 */
const toastEl = document.getElementById('toast')!
let toastTimer = 0
function toast(msg: string): void {
  toastEl.textContent = msg
  toastEl.classList.add('on')
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toastEl.classList.remove('on'), 1800)
}
document.getElementById('searchTop')?.addEventListener('click', () => {
  console.info('[课] 搜索（POC 未接后端）')
  toast('搜索功能未接入（POC 演示）')
})

// ── 渲染循环 ──
// 开局取景：侧栏挂上 DOM 时自带入场动画（右栏从屏幕外滑进来，实测 left 1279→931 要走
// ~300ms），那期间量到的"自由带"是错的（滑进来的前几帧侧栏整个在画布外，会算成整幅 1247，
// 于是取景会明显偏近）。所以开局**每帧**都重算取景目标并交给阻尼缓动，等布局真正定下来
// （CSS 过渡跑完 + 锚点连着几帧不动）再瞬时收一次尾 —— 全程没有跳变。
let settle = 0
let bootFrames = 0
let booted = false
let prevBand = { offsetX: NaN, spanW: NaN }
function tick(): void {
  // 侧栏感知的取景锚点：侧栏滑动过程中几何一直在变，每帧读一次交给 View ——
  // View 只用它做 setViewOffset（平移画面），相机本身一点不动（见 scene.ts 的 setFrameAnchor）。
  const band = sb.anchor(app.clientWidth, app.clientHeight)
  view.setFrameAnchor(band)
  if (!booted) {
    bootFrames++
    const same = Math.abs(band.spanW - prevBand.spanW) < 0.5 && Math.abs(band.offsetX - prevBand.offsetX) < 0.5
    settle = same ? settle + 1 : 0
    prevBand = { offsetX: band.offsetX, spanW: band.spanW }
    const quiet = document.getAnimations().every(a => a.playState !== 'running')
    if ((settle >= 3 && quiet) || bootFrames > 120) {
      booted = true
      view.reframe() // 瞬时收尾（此前一直在缓动，这一步看不出来）
    } else {
      view.reframe(false)
    }
  }
  view.render()
  requestAnimationFrame(tick)
}
tick()

// ── 控制台自检 + 调试钩子 ──
// ⚠ 这里的入口只给"人 / 自动化自检"用，业务代码一律走 sidebar.ts 的高层 API。
let maxDepth = 0
let maxSubtree = 0
for (let i = 0; i < g.n; i++) {
  if (g.depth[i] > maxDepth) maxDepth = g.depth[i]
  if (g.subtreeSize[i] > maxSubtree) maxSubtree = g.subtreeSize[i]
}
console.log(
  `[知识树] 知识点 ${g.n} · 树根 ${g.roots.length} 个 · 最大深度 ${maxDepth} · 最大子树 ${maxSubtree}`,
)
console.info(
  `[课] 示例课程 ${MINI_COURSES.length} 门：`,
  MINI_COURSES.map(c => `${c.name}(${c.nodes.length} 知识点)`).join(' / '),
)
;(window as unknown as Record<string, unknown>).__tree = {
  g,
  pos,
  view,
  sidebar: sb,
  panel: sb.panel,
  hud: sb.hud,
  detail: sb.detail,
  miniCourses: MINI_COURSES,
  /** 侧栏状态快照（= sidebar.state()） */
  getLayout: () => sb.state(),
  getMode: () => ({ mode: sb.mode, modeId: sb.modeId }),
  /** 被点亮的节点数（= 可交互集合大小）；全局默认态 = 全部 g.n */
  litCount: () => {
    let n = 0
    for (let i = 0; i < g.n; i++) if (view.isInteractable(i)) n++
    return n
  },
  /** 自检用的手势入口 */
  blank: () => sb.blank(),
  nodeFromCanvas: (i: number) => sb.nodeFromCanvas(i),
}
