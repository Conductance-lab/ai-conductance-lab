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
  // 唯一的"返回最外层根目录"入口：点顶部状态条里的「类别」（门类名）—— 只动左栏，右侧不动
  onSelectCat: () => leftToRoot(),
  // 知识点详情里的「推荐课程」→ 选中该课 + 右栏换成它的详情（场景 B 的排布），左栏保持展开
  onSelectMini: mi => openCourse(mi),
})
panel.paintLogo(view.deckHex)

// ── 右上角「用户 + 课」卡片（用户状态 / 发现·我的 / 课程清单 全在 hud.ts 里）──
const hud = createHud({
  // ★ 场景 A：在右 1 清单里点课 → 右 2 从清单底下滑出来，**同时把左 1 折叠**
  onSelectMini: mi => {
    selectMini(mi)
    sceneA()
  },
  // 「立即开始学习」：POC 里最接近"开始学"的动作就是把该课的知识点在树里点亮
  // （真接上学习页时，把这里换成跳转即可）
  onStart: mi => {
    console.info(`[课] 开始学习：${MINI_COURSES[mi].name}`)
    openCourse(mi)
  },
  // 点右上角徒标（头像 / 昵称 / 点·元）→ 进/退「个人页面」大栏
  onToggleUser: () => setUser(!userOpen),
  // ★ 手动切页签（发现课程 / 我的课程）＝ "我要看清单"：
  //   只需把排布从 detail 退回 pair（详情卡滑回清单左边），**不清选课、不动左栏**。
  //   以前这里是 closeCard()（会清掉选课 + 关掉详情），点个页签代价太大，容易让人觉得"乱了"。
  onTabChange: () => showList(),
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

/**
 * ★ 场景 A：右栏清单里点课（或点它封面上的按钮）——
 *   ① 详情卡滑到"清单左边"（rightStack = 'pair'）
 *   ② **把左 1 折叠**（用户明确要求：右 2 出现时左栏让位）
 *   ⚠ 即使原本左栏就没开，折叠也是幂等的（不会产生额外动画）。
 */
function sceneA(): void {
  showDetail('pair')
  leftOpen = false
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
    sceneC()
  },
})

/**
 * ★★★ 两侧栏布局模型 —— 全项目**唯一**决定"哪一栏在哪儿、收起还是展开"的地方。
 *
 * ── 三个开关（这就是全部状态）────────────────────────────────
 *   leftOpen  左栏展开？        默认 **false（收起）**
 *   rightOpen 右栏展示？        默认 **true（打开）**
 *   rightStack 右栏的三种排布：
 *      'list'   只有课程清单                     ← 默认，= 用户口中的"右 1"
 *      'pair'   清单 + 课程详情卡并列（卡在清单左边）  ← 场景 A 结束后的样子
 *      'detail' 详情卡占**右 1 的位置**，真实清单向右滑出 ← 场景 B / C 的双状态
 *   另：cardMi（详情卡里是哪门课，-1 = 没卡）、userOpen（个人页大栏）
 *   ★ 两侧的**内容状态**不在这里：左栏在哪一级存在 panel.ts，右栏的页签/选中存在 hud.ts。
 *     开合与内容**完全解耦** —— 收起只是滑出窗口，内容一律保留（用户要求）。
 *
 * ── applyLayout()：把上面几个开关写成 body 类（CSS 负责所有位移/淡入淡出）──
 *   is-left / is-right / is-pair / is-detail / is-folded / is-user
 *   个人页一开，两层栏就按"收起"算（不再单独用 is-user 去盖它们，省得优先级打架）。
 *
 * ── 两条铁则 ─────────────────────────────────────────────
 *   ① 只动一侧时另一侧不动：左栏的点选只调 setMode（不碰布局）；右栏的点选只改上面三个开关。
 *   ② 折叠 ≠ 清空：任何开合动作都不动 panel / hud 的内容，也不动三维高亮。
 *      只有"左栏回根目录"（点空白第一步 / 点状态条的「类别」）才回根目录，
 *      而且**它也不动右侧栏**（用户明确要求：右栏开着课程就保持课程）。
 *
 * ── 点击地图（谁负责什么）─────────────────────────────────
 *   3D 画布空白       → blankAction()          （阶梯：左栏回根目录 → 全部折叠 → 全部展开）
 *   3D 画布上的节点   → setMode('node') + openLeft()      （点 4：左栏要展开显示它）
 *   左栏：图例/课程/知识点 → setMode(...)         （**只动左栏**，右侧与开合都不变）
 *   左栏：推荐课程 chip    → openCourse(mi)      （场景 B 的排布 + 左栏保持展开）
 *   左栏：状态条「类别」    → leftToRoot()        （回最外层根目录；右侧栏不动）
 *   右栏：课卡            → selectMini + showDetail('pair')（场景 A：右 2 滑出 + 左 1 折叠）
 *   右栏：课卡上的按钮      → 加入（纯前端状态）/ 立即开始学习 → openCourse
 *   右栏：页签            → 只切批次 + showList() （把清单叫回来，不清选课）
 *   右栏：卡里知识点        → setMode('node') + openLeft()（场景 B）
 *   右栏：卡右上角图标       → detail.onClose：在 detail 时回 pair 并折叠左 1（场景 C）；否则关掉卡
 *   右栏：列表里的空白      → blankAction()      （和画布空白同一个语义，见下）
 *   两侧边缘把手          → openLeft/closeLeft、toggleRight（**只开合，不动内容**）
 *   右上徽标              → setUser(!userOpen)
 *   顶部搜索钮            → 未接后端，给一个 toast 可见回应
 *
 * ── "空白"到底指哪儿（重要）───────────────────────────────
 *   · 画布空白、以及**右栏卡片之间的缝 / 列表下方空白 / 页签与列表之间那条缝** → blankAction()
 *     （后者本来就漏不下去，见 #hudBody 的 pointer-events:auto）
 *   · 左栏面板内部的空白 → **什么都不做**（用户明确要求：左栏是浮在画布上的卡片，
 *     缝隙很大，误点就"退一级"体验很差）。panel.ts 的点击委托里**没有** fallback 分支。
 *   · 详情卡内部的空白 → 无操作（它是一块实体面板，和左栏同性）。
 *   ⚠ **绝不要**再让任何"看起来是装饰"的大盒子默认 pointer-events:auto —— #hint 就是这样
 *     静默吃掉过画布底部一整条（547×58）的点击，表现为"点空白不折叠、点有的东西没反应"。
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
  // ★ 排布类（is-pair / is-detail）**只由 rightStack 决定**，不随 rightOpen 一起消失：
  //   右栏收起时如果把它摘掉，`#hud .hudScroll` 那条"清单滑出屏外"的规则会一起失效
  //   → 卡片会先跳回原位再跟着容器折出去（用户报的"折叠时课程列表闪一下"）。
  //   现在收起只是让 #hudBody / #detail 各自滑出窗口，清单保持"一直在屏外"。
  c.toggle('is-pair', rightStack === 'pair')
  c.toggle('is-detail', rightStack === 'detail')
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

/** 只负责"把详情卡摆到哪种排布"（不碰左栏）—— 场景 A / B / C 的差异都写在调用处 */
function showDetail(stack: 'pair' | 'detail'): void {
  if (cardMi < 0) return // 没有选中任何课，没东西可展示
  rightOpen = true
  rightStack = stack
  applyLayout()
}

/**
 * ★ 场景 C：从课程详情返回 —— 点卡片右上角的 →
 *   ① 回到"右 1（清单）+ 右 2（详情卡）"的并列排布
 *   ② **再次把左 1 折叠**（与场景 A 对偶）
 * 如果当前不在 detail 排布（即图标是 ✕），那就只是关掉这张卡（左栏完全不动）。
 */
function sceneC(): void {
  if (rightStack === 'detail') {
    rightStack = cardMi >= 0 ? 'pair' : 'list'
    leftOpen = false
  } else {
    closeCard()
    return
  }
  applyLayout()
}

/** 把课程清单叫回视野（从 detail 退回 pair）；
 *  已经在 list/pair 就什么也不做。**绝不清选课、绝不动左栏**。 */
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
 * 点"空白" / Esc（三级语义）：
 *   ① **左栏不在顶层** → 只把**左栏**退回根目录（图例）；
 *      ★★ 右侧栏**一律不动**（用户明确要求：右栏开着课程就保持课程状态，
 *         连选课高亮与详情卡都不变）
 *   ② 左栏已在顶层 → **一键全部折叠**（两侧一起收起）
 *   ③ 再点一次 → **全部展开**（回到折叠前两侧各自的开合）
 * ⚠ 每一步都不清空两侧的**内容**状态（层级 / 页签 / 选中 / 滚动位置都保留）。
 */
function blankAction(): void {
  if (userOpen) return setUser(false)
  // ① 左栏不在最外层（第 0 层类别图例）→ 只把它退回顶层。
  //    ⚠ 判据用 panel.atRoot()，**不能**用 mode：mode === 'set'（右栏开了课程）时，
  //      左栏可能还停在某一级 —— 那种情况下也得先把左栏退回顶层。
  if (!panel.atRoot()) return leftToRoot()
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

/**
 * 左栏退回**根目录**（图例）。也是状态条里「类别」那一格的行为。
 * ★ 只动左栏：右侧栏的排布、选课（cardMi）与详情卡**一律不动**（用户明确要求）。
 * ★ "退回到顶层"要看得见，所以顺手展开左栏（它本来就开着时无感）。
 */
function leftToRoot(): void {
  if (mode === 'disc' || mode === 'course' || mode === 'node') {
    // 左栏自己的三种聚焦状态 → 清除（这也会把节点聚焦的三维高亮一起收掉）
    setMode('none', -1)
  } else {
    // mode === 'set'（三维在亮的是"右栏那门课"）—— 不能动 mode，
    // 否则右侧的选课高亮会被清掉；所以只把左栏的内容退回顶层。
    panel.showLegend()
    panel.setActiveDisc(-1)
  }
  leftOpen = true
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
  // ★ 只有**知识点（node）**需要这条短路：用户要求"第三级里点已选中的那一个不再重放
  //   .nd 展开动画"。而 'set'（右栏选课）**绝不能**短路 —— 关掉详情卡后 mode 仍是 'set'，
  //   再点同一门课必须能重新把卡片弹出来（否则就是"点了没反应"）。
  //   ⚠ 布局升级（展开左栏）由调用方 openLeft() 负责，不靠这里。
  if (next === 'node' && next === mode && id === modeId) return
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

// ★ 右栏这几块是**接指针**的（见 CSS：#hudBody / #hud .hudScroll 都是 pointer-events:auto），
//   换来的好处是"卡片之间的缝"与"列表下方的空白"都走**原生滚动**，和卡片上手的感一致。
//   代价是那些地方不再漏到画布 —— 所以在这里把"空白点击"的语义补回来（与画布空白同一个语义）。
//   ⚠ 挂在 #hudBody 整体上（不是 .hudScroll）：这样页签与列表之间那条 10px 缝也算空白，
//     不会出现"两块面板之间那一小条点了没反应"。
//   ⚠ 卡片、页签、徽标都是可点控件，在这里一律放过（它们自己有自己的处理器）。
document.getElementById('hudBody')?.addEventListener('click', e => {
  const el = e.target as HTMLElement
  if (el.closest('.course, .tab, .ubadge, .cbtns')) return
  blankAction()
})

window.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  // Esc 与"点空白"完全同义：①左栏回根目录 ②全部折叠 ③全部展开（阶梯式）
  blankAction()
})

// ★ 两侧统一的折叠把手（见 index.html 的 #railL / #railR）：
//   左侧 —— 展开 / 收起（收起时若在"详情占右1位"，会同步回到"右1右2"，见 closeLeft）
//   右侧 —— 只开合右栏，左栏与内容全部不动
//   ⚠ 它们**不属于任何一栏**（常驻控件），所以直接挂在这里，不经过 panel / hud。
document.getElementById('railL')?.addEventListener('click', () => (leftOpen ? closeLeft() : openLeft()))
document.getElementById('railR')?.addEventListener('click', toggleRight)

// ── 顶部正中的搜索钮：POC 未接后端 ──
// ★ 但**不能默默无响应**（用户反馈过"部分元素可点击但无响应"）：这里给一个可见的轻提示。
//   真接上搜索时，把 toast 换成打开搜索浮层即可。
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
  leftToRoot,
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
