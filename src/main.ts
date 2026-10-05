// 装配层：构图 → 布局 → 松弛 → 渲染；以及图例 / tooltip / 卡片 / 交互。
import './style.css'
import {
  COURSE_MEMBERS,
  COURSES,
  DATA_SIGNATURE,
  DISC_HEX,
  DISCIPLINES,
  GROUPS,
  NODE_COURSES,
  NODE_DISC,
  NODE_DISCS,
  NODES,
  disciplineNameOf,
} from './data'
import { buildGraph, rolesOf, R_COURSE, R_DOWN, R_RELATED, R_SELF, R_UP, type Graph } from './graph'
import { layout, snapRootsToCircle, type LayoutMeta } from './layout'
import { relax } from './relax'
import { View, type ViewMode } from './scene'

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

// ── 图例 ──（只列"实际用到的学科"：骨架有 92 个专业类，未收录的不占版面）
const usedDisc = new Set<number>()
for (let i = 0; i < g.n; i++) for (const di of NODE_DISCS[i]) usedDisc.add(di)
const groupBlocks = GROUPS.map(grp => {
  const chips = DISCIPLINES.map((d, i) => ({ d, i }))
    .filter(({ d, i }) => d.group === grp.code && usedDisc.has(i))
    .map(
      ({ d, i }) =>
        `<span class="chip clickable" data-disc="${i}"><i style="background:${DISC_HEX[i]}"></i>${d.name}</span>`,
    )
    .join('')
  return chips ? `<div class="g"><span class="gname">${grp.name}</span><span class="chips">${chips}</span></div>` : ''
}).join('')
const legendBox = document.getElementById('legend')!
legendBox.innerHTML =
  `<div class="legendbox" id="legendBox">` +
  `<div class="lhead" id="legendToggle">图例<span id="legendArrow">▾</span></div>` +
  `<div class="legendbody">` +
  groupBlocks +
  `</div></div>`
const legendEl = document.getElementById('legendBox')!
document.getElementById('legendToggle')!.addEventListener('click', () => {
  legendEl.classList.toggle('collapsed')
  document.getElementById('legendArrow')!.textContent = legendEl.classList.contains('collapsed') ? '▸' : '▾'
})

// ── 侧栏（左上角卡片式浮层）──
// Logo：七个字母用七个根方向的颜色，但**不按底盘顺序** —— 按"相邻两字母视觉差异最大"重排
// （即"错位"），每个颜色再掺 22% 白，大字不那么刺眼。
// LOGO_ORDER 是 deckHex 的下标排列：社会黄绿 / 几何品红 / 生命翠绿 / 艺术红 / 数字蓝 / 语言黄 / 物质紫。
// 依据：redmean RGB 距离取全排列最优（7! 穷举）——相邻最小距离 106（原顺序）→ 328，
// 且六个相邻距离落在 328~369 很均匀（掺白 22% 后测量）。改调色板后重跑这个口径即可。
const LOGO_ORDER = [0, 3, 5, 6, 2, 1, 4]
const LOGO_WHITE = 0.22
function lighten(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const to = (v: number) => Math.round(v + (255 - v) * LOGO_WHITE).toString(16).padStart(2, '0')
  return `#${to((n >> 16) & 255)}${to((n >> 8) & 255)}${to(n & 255)}`
}
const sideEl = document.getElementById('side')!
const logoLetters = document.querySelectorAll<HTMLElement>('#logo .l1 i')
LOGO_ORDER.forEach((src, k) => {
  const el = logoLetters[k]
  const hex = view.deckHex[src]
  if (el && hex) el.style.color = lighten(hex)
})
// 折叠：把内容区收掉，Logo（与这个按钮）留在左上角
const sideToggle = document.getElementById('sideToggle') as HTMLButtonElement
sideToggle.addEventListener('click', () => {
  const collapsed = sideEl.classList.toggle('collapsed')
  const tip = collapsed ? '展开面板' : '折叠面板'
  sideToggle.textContent = collapsed ? '▶' : '◀'
  sideToggle.title = tip
  sideToggle.setAttribute('aria-label', tip)
})

// ── 状态 ──
const tooltip = document.getElementById('tooltip')!
const card = document.getElementById('card')!
let hovered = -1
/** ★ 唯一的交互状态：三种高亮互斥（与 View.mode 同步），同一时间只有一种生效 */
let mode: ViewMode = 'none'
let modeId = -1
let roles: Uint8Array | null = null

const ROLE_LABEL: Record<number, string> = {
  [R_SELF]: '选中',
  [R_UP]: '前置',
  [R_DOWN]: '下游',
  [R_COURSE]: '同课程',
  [R_RELATED]: '关联',
}

function showCard(i: number) {
  const n = NODES[i]
  const discs = n.disciplines.map(disciplineNameOf).join(' / ')
  const courses = NODE_COURSES[i]
    .map(ci => `<span class="link" data-course="${ci}">${COURSES[ci].name}</span>`)
    .join(' · ')
  const members = new Set<number>()
  for (const c of NODE_COURSES[i]) for (const m of COURSE_MEMBERS[c]) members.add(m)
  members.delete(i)
  let up = 0
  if (roles) for (let k = 0; k < roles.length; k++) if (roles[k] === R_UP) up++

  card.classList.remove('hidden')
  card.innerHTML = `
    <span class="close" id="cardClose">✕</span>
    <h2>${n.name}</h2>
    <div class="en">${n.nameEn}</div>
    <div class="tags">${n.tags.map(t => `<span class="tag">${t}</span>`).join('')}</div>
    <div class="row">学科：${discs}</div>
    <div class="row">所属课程：${courses}</div>
    <div class="counts">
      同课程知识点：<b>${members.size}</b> 个<br/>
      前置：<b>${up}</b> 个<br/>
      下游：<b>${g.closure[i]}</b> 个
    </div>
    <div class="note">点课程名可看该课程内部</div>
  `
  document.getElementById('cardClose')!.onclick = clearAll
}

const STAGE_CN: Record<string, string> = {
  primary: '小学',
  middle: '初中',
  high_school: '高中',
  undergrad: '本科',
}

/** 图例分类卡片：点某个专业类时弹出 */
function showDiscCard(di: number) {
  const d = DISCIPLINES[di]
  const grp = GROUPS.find(x => x.code === d.group)
  const members: number[] = []
  // ★ 用**全部 disciplines**：66 个节点同时属于两个专业类（K12 艺术 = 音乐+美术）
  for (let i = 0; i < g.n; i++) if (NODE_DISCS[i].includes(di)) members.push(i)
  // 该类落在哪些课程里，按点数降序
  const byCourse = new Map<number, number>()
  for (const i of members) for (const c of NODE_COURSES[i]) byCourse.set(c, (byCourse.get(c) ?? 0) + 1)
  const top = [...byCourse.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
  card.classList.remove('hidden')
  card.innerHTML = `
    <span class="close" id="cardClose">✕</span>
    <h2><span class="swatch" style="background:${DISC_HEX[di]}"></span>${d.name}</h2>
    <div class="en">${grp ? grp.name : ''}</div>
    <div class="counts">
      知识点：<b>${members.length}</b> 个<br/>
      分布在 <b>${byCourse.size}</b> 门课程里
    </div>
    <div class="ltitle">主要课程（可点击）</div>
    <div class="tags">${top
      .map(([c, n]) => `<span class="tag link" data-course="${c}">${COURSES[c].name} · ${n}</span>`)
      .join('')}</div>
    <div class="note">再点一次图例可取消高亮</div>
  `
  document.getElementById('cardClose')!.onclick = clearAll
}

/** 课程卡片：展示课程内部情况（知识点清单可点击跳转） */
function showCourseCard(ci: number) {
  const c = COURSES[ci]
  const members = COURSE_MEMBERS[ci]
  const byDisc = new Map<number, number>()
  let dmin = Infinity
  let dmax = -1
  for (const i of members) {
    for (const di of NODE_DISCS[i]) byDisc.set(di, (byDisc.get(di) ?? 0) + 1)
    if (g.depth[i] < dmin) dmin = g.depth[i]
    if (g.depth[i] > dmax) dmax = g.depth[i]
  }
  const topDisc = [...byDisc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
  card.classList.remove('hidden')
  card.innerHTML = `
    <span class="close" id="cardClose">✕</span>
    <h2>${c.name}</h2>
    <div class="en">${(STAGE_CN[c.stage] ?? c.stage) + ' · ' + c.id}</div>
    <div class="counts">
      知识点：<b>${members.length}</b> 个<br/>
      深度范围：<b>d${dmin} ~ d${dmax}</b><br/>
      跨越 <b>${byDisc.size}</b> 个专业类
    </div>
    <div class="ltitle">涉及的专业类</div>
    <div class="tags">${topDisc
      .map(([di, n]) => `<span class="tag"><i class="sw" style="background:${DISC_HEX[di]}"></i>${DISCIPLINES[di].name} · ${n}</span>`)
      .join('')}</div>
    <div class="ltitle">课程内知识点（可点击）</div>
    <div class="tags">${members
      .map(i => `<span class="tag link" data-node="${i}">${NODES[i].name}</span>`)
      .join('')}</div>
    <div class="note">已高亮本课程的节点与连线（显示逻辑同图例分类）</div>
  `
  document.getElementById('cardClose')!.onclick = clearAll
}

/**
 * ★ 唯一的状态切换入口。三种高亮（节点 / 图例分类 / 课程）**互斥**：
 * 高亮怎么画交给 View.setView（它一个函数就把节点色/透明、底盘、连线全定了），
 * 这里只负责「当前是谁在激活 + 显示哪张卡片 + 图例 chip 亮不亮」。
 * 卡片链接、canvas 点击、图例点击、Esc 全部从这一个口子进出，
 * 所以不会再出现"切到另一种模式时漏清上一种模式"的状态。
 */
function setMode(next: ViewMode, id: number) {
  mode = next
  modeId = next === 'none' ? -1 : id
  roles = next === 'node' ? rolesOf(g, id, NODE_COURSES, COURSE_MEMBERS) : null
  view.setSelected(next === 'node' ? id : -1)
  view.setView(next, modeId, roles)
  const inDisc = next === 'disc'
  for (const el of legendEl.querySelectorAll('.chip')) {
    el.classList.toggle('active', inDisc && Number((el as HTMLElement).dataset.disc) === id)
  }
  // 图例与卡片**同时只显示一个**：全局默认（无选择）显示图例；一旦选中，图例让位给卡片
  legendBox.classList.toggle('hidden', next !== 'none')
  if (next === 'node') showCard(id)
  else if (next === 'disc') showDiscCard(id)
  else if (next === 'course') showCourseCard(id)
  else card.classList.add('hidden')
  // 状态一变，指针下那个节点可能刚变成「不可交互」→ 先收掉 tooltip，等下一次 pointermove 再决定
  hovered = -1
  tooltip.classList.add('hidden')
}

/** 退回全局默认状态（所有节点恢复半透明、全部可交互） */
function clearAll() {
  setMode('none', -1)
}

// 卡片里的「课程名 / 知识点」链接：事件委托
card.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('.link') as HTMLElement | null
  if (!el) return
  if (el.dataset.course !== undefined) setMode('course', Number(el.dataset.course))
  else if (el.dataset.node !== undefined) setMode('node', Number(el.dataset.node))
})

legendEl.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('.chip') as HTMLElement | null
  if (!el || el.dataset.disc === undefined) return
  const di = Number(el.dataset.disc)
  // 再点同一个 chip = 取消高亮；点别的 chip 直接从任何模式切过来（互斥）
  if (mode === 'disc' && modeId === di) clearAll()
  else setMode('disc', di)
})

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
      const role = roles ? roles[i] : 0
      const label = ROLE_LABEL[role]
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
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return
  // ★ 穿透灰色节点：点到灰点等于点到空白，直接退回全局默认状态
  const i = view.pick(e.clientX, e.clientY, true)
  if (i >= 0) setMode('node', i)
  else clearAll()
})

window.addEventListener('keydown', e => {
  if (e.key === 'Escape') clearAll()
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
  getMode: () => ({ mode, modeId, lit: view.isInteractable }),
}
