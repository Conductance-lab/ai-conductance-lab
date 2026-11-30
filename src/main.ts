// 装配层（组合根）：构图 → 取坐标 → 起渲染 → 把「三维 / 侧栏」接起来。
//
// ★ 这个文件**故意保持很薄**，只有四件事：
//     ① 造数据与三维视图（graph / layout / relax / scene）
//     ② 造侧栏（全部逻辑在 sidebar.ts，这里只调 createSidebar）
//     ③ 画布与键盘的原始输入（悬停提示、点节点、点空白、Esc）
//     ④ 页面级杂项（滚轮防误触、顶部搜索钮、窗口 resize、调试钩子）
//   ⇒ **侧栏的任何行为都不要写在这里**：去改 sidebar.ts（它有完整的状态机说明）。
import './style.css'
import './portrait.css' // 竖屏模式（body.is-portrait）那一套骨架，单独成文件便于比对横屏规则
import { DATA_SIGNATURE, DISC_HEX, discIndex } from './data'
import { buildGraph, type Graph } from './graph'
import { layout, snapRootsToCircle, type LayoutMeta } from './layout'
import { View } from './scene'
import { createSidebar } from './sidebar'
import { runWelcome, welcomeColors, welcomeReport, welcomeRingPx } from './welcome'

/** 按字节读完响应体并报告进度（0..1；拿不到 content-length 时只在结束时报 1） */
async function readWithProgress(res: Response, onProgress: (f: number) => void): Promise<string> {
  const total = Number(res.headers.get('content-length')) || 0
  if (!total || !res.body) return res.text()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    got += value.length
    onProgress(Math.min(1, got / total)) // 压缩传输时 got 可能超过 content-length，夹到 1
  }
  const buf = new Uint8Array(got)
  let o = 0
  for (const c of chunks) {
    buf.set(c, o)
    o += c.length
  }
  return new TextDecoder().decode(buf)
}

// ── 构图 → 取坐标 ──
// 坐标优先取自构建期烘好的 public/layout.json（`npm run precompute`）：
// relax 是唯一随规模线性增长的瓶颈，烘过之后首屏只做一次 fetch + Float32Array 还原。
// 指纹对不上（数据改过、没重跑预计算）或文件不存在时，自动退回现场计算。
async function obtainLayout(
  g: Graph,
  onProgress: (f: number) => void = () => {},
): Promise<{ pos: Float32Array; meta: LayoutMeta; baked: boolean }> {
  try {
    const res = await fetch('layout.json', { cache: 'no-cache' })
    if (res.ok) {
      const baked = JSON.parse(await readWithProgress(res, onProgress)) as { signature: number; n: number; pos: number[] }
      onProgress(1)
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
  // ★ 只有"没烘过 / 烘的不是这份数据"才会走到这里：relax 是唯一随规模线性增长的计算，
  //   所以它**不在主包里**——按需动态 import，正常首屏一个字节都不下载。
  const { relax } = await import('./relax')
  relax(pos, g)
  return { pos, meta, baked: false }
}

// ── 开屏欢迎层的进度上报 ──
// 欢迎层本体写在 index.html 里（首帧就画，不等任何 JS 包）；它自己按「JS 分块下载数」
// 推进前 60%。走到这里说明主包 + three + 知识库数据都已下载并执行完，从 62% 往后由这里接力。
welcomeReport(0.62)

const g = buildGraph()
welcomeReport(0.7)

const { pos, meta, baked } = await obtainLayout(g, f => welcomeReport(0.7 + 0.18 * f))
// 七个根强行摆回同一个圆（relax 的互斥会把它们推歪）
snapRootsToCircle(pos, g, meta)

const app = document.getElementById('app')!
const view = new View(app, g, pos, DISC_HEX, meta)
if (baked) console.info('[layout] 使用构建期预计算坐标 public/layout.json')
welcomeColors(view.deckHex) // 欢迎环的七色与底盘扇区同序同色（交接时逐段重合）
welcomeReport(0.94)

// ★ 全站不再有任何"悬浮后冒出浮窗"的东西（用户明确要求）：原来的三维悬停提示
//   （#tooltip + main.ts 里的 pointermove 逻辑）与所有 title 属性都已移除。
//   悬停只剩下**一个**反馈：可交互节点上的鼠标指针变 pointer。

// ── 侧栏：左栏（panel）+ 右栏（hud）+ 详情卡 + 个人页 + 状态机，全在 sidebar.ts ──
const sb = createSidebar(g, view)
// ★ 取景锚点在渲染循环的首帧才定（见 tick 里的说明），这里不要提前 reframe：
//   创建侧栏那一刻量到的自由带还不可靠。

// ── 开屏：3D 场景先以"只有一枚七色环"的状态出场（与欢迎层 SVG 环同位同大）──
// 放在 createSidebar 之后：侧栏初始化里的取景调用发生在开屏之前，不会去挪开屏机位。
const ringPx = welcomeRingPx()
let introActive = ringPx > 0
if (introActive) view.beginIntro(ringPx)

// ── 画布输入 ──
const canvas = view.renderer.domElement

canvas.addEventListener('pointermove', e => {
  // 触摸屏/笔没有真正的悬停：不改光标（点击依旧走下面的 click 逻辑）
  if (e.pointerType !== 'mouse') return
  // ★ 穿透灰色节点：灰色是**失效状态**，不当遮挡物 —— 被灰点挡住的亮点照样算可交互
  const i = view.pick(e.clientX, e.clientY, true)
  canvas.style.cursor = i >= 0 ? 'pointer' : 'default'
})

// ⚠ 拖动旋转后松左键，浏览器仍会补发一次 `click` → 会"顺手"选中一个点。
// 用按下/抬起的位移阈值区分「点击」与「拖动」：位移超过 5px 就当成拖动，不选中。
let downX = 0
let downY = 0
let downBtn = -1
let downType = ''
canvas.addEventListener('pointerdown', e => {
  downX = e.clientX
  downY = e.clientY
  downBtn = e.button
  downType = e.pointerType
})

/**
 * ★ 触屏双击放大（view.doubleTapZoom）：
 *   双击在浏览器里就是两次 click，所以「点空白 = 收起面板」必须**延后 250ms** 再执行，
 *   给第二下留出时间；一旦第二下落下来就撤销那次收起、改成缩放。
 *   鼠标不需要这个延迟 —— 它没有双击手势需求，保持即时响应。
 */
let blankTimer: number | null = null
let lastTapT = 0
let lastTapX = 0
let lastTapY = 0
const cancelBlank = () => {
  if (blankTimer !== null) {
    clearTimeout(blankTimer)
    blankTimer = null
  }
}

canvas.addEventListener('click', e => {
  if (downBtn !== 0) return
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return // 拖动不算单击
  // ★ 穿透灰色节点：点到灰点等于点到空白
  const i = view.pick(e.clientX, e.clientY, true)
  if (i >= 0) {
    cancelBlank() // 点到节点：不管上一拍是不是“半次双击”，都不再收起面板
    return sb.nodeFromCanvas(i)
  }
  // ── 空白处 ──
  if (downType !== 'touch') return sb.blank()
  const now = performance.now()
  const near = Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 30
  lastTapX = e.clientX
  lastTapY = e.clientY
  if (now - lastTapT < 320 && near) {
    lastTapT = 0 // 双击成立：不再等第三下
    cancelBlank()
    view.doubleTapZoom()
    return
  }
  lastTapT = now
  cancelBlank()
  blankTimer = window.setTimeout(() => {
    blankTimer = null
    sb.blank()
  }, 250)
})

window.addEventListener('keydown', e => {
  // Esc 与"点空白"完全同义：折叠 ⇄ 展开（个人页开着时 = 关掉它）
  // 开屏欢迎层还盖着时不响应（否则用户看不见的侧栏会在背后开合）
  if (document.body.classList.contains('welcoming')) return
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
const BAND = ['#panelBody', '#hudBody', '#railL', '#railR', '#askBar', '#askPanel']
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

// 右上角星芒 = 星辰模式开关（两侧折叠 + 镜头原地上升 + 顶部提问条展开，全在 sidebar.ts）
// ⚠ 原来这里还挂着一个「轻提示 toast」，只服务于"语音输入未接入"；语音按钮已按用户要求移除，
//   toast 也就没有其它调用点，一并删掉（#toast 元素与样式也删了）。
document.getElementById('searchTop')?.addEventListener('click', () => {
  sb.toggleAsk()
})

// ── 首屏默认落点 ──
/**
 * ★ 本站是电导实验室（Conductance Lab）旗下、内容重心在嵌入式 / 电子设计竞赛的子项目，
 *   所以**进来就落在「电子信息类」**，而不是停在空荡荡的总览（用户 2026-11-30 定）。
 *   改默认落点只改这一行（用专业类代码，别写下标 —— 数据重排后下标会变）。
 */
const DEFAULT_DISC_ID = '0807' // 电子信息类

/**
 * 开屏进场镜头落地后再聚焦：两个补间同时写相机就会打架（见 View.introFlying）。
 * 只在用户自己还没选任何东西时生效 —— 开屏那一下点击/按键跳过不该被覆盖。
 */
function focusDefault(): void {
  const wait = (): void => {
    if (view.introFlying) {
      requestAnimationFrame(wait)
      return
    }
    if (sb.state().focus) return // 用户已经自己选了
    sb.focus({ kind: 'disc', id: discIndex(DEFAULT_DISC_ID) })
  }
  requestAnimationFrame(wait)
}

// ── 渲染循环 ──
let bootFrames = 0
function tick(): void {
  // 侧栏感知的取景锚点：侧栏滑动过程中几何一直在变，每帧读一次交给 View ——
  // View 用它做 setViewOffset（平移的是**画面**，相机一动不动，而且本身也是缓入缓出）。
  // ★ 开屏期间锚点恒为"全屏、零偏移"：环必须正好落在屏幕中心（与欢迎层 SVG 环重合）；
  //   侧栏此时看不见，不该把画面推偏。进场那一刻（runWelcome 的 onExit）才切回侧栏自由带。
  view.setFrameAnchor(
    introActive
      ? { offsetX: 0, offsetY: 0, spanW: app.clientWidth, spanH: app.clientHeight }
      : sb.anchor(app.clientWidth, app.clientHeight),
  )
  if (bootFrames === 0) {
    // ★ 首帧就按**终态**取景：布局过渡在开局被 body.booting 全部关掉了（见 style.css），
    //   所以第一帧量到的自由带就是最终值 —— 不需要"缓动追着变"，也就没有开屏抖动。
    //   （开屏中它只更新取景参数、不动相机；真正的全览由 endIntro 在进场时解）
    view.reframe()
  }
  if (bootFrames === 2) {
    // ★ 放开过渡要等布局真正定稳（第 3 帧）再摘 body.booting：第 1 帧就摘的话，浏览器会
    //   把"插入时的初始样式"当成 before-change style，把课卡的 border/box-shadow/按钮 opacity
    //   补播一遍（实测开局有 6 条过渡在跑 = 一眼能看到的闪）。多等两帧它们就不会起来了。
    document.body.classList.remove('booting')
    // 3D 开屏状态已真正画出来了 —— 加载环走满，交接给 3D 环（见 welcome.ts）
    welcomeReport(1)
    void runWelcome(view, () => {
      introActive = false
      view.setFrameAnchor(sb.anchor(app.clientWidth, app.clientHeight))
    }).then(focusDefault)
  }
  bootFrames++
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
;(window as unknown as Record<string, unknown>).__tree = {
  g,
  pos,
  view,
  sidebar: sb,
  panel: sb.panel,
  intro: sb.intro,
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
