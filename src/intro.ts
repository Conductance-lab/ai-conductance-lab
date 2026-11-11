// 右栏 = 「当前聚焦对象的介绍」。
//
// ★ 与左栏的关系：**同一份 focus、同一套开合**。
//   左栏（panel.ts）是"目录"（学科 → 课程 → 知识点 三级导航），
//   右栏（本文件）是"这一块的说明"（学科介绍 / 课程介绍 / 知识点介绍）。
//   两边永远同开同合、同时指向同一个对象 —— 所以这里**不保存任何状态**，
//   只提供 `show(focus)` 一个渲染入口，状态机在 sidebar.ts。
//
// ★ focus === null（总图例页、什么都没选）→ 显示 AICLASS CENTER 的品牌介绍。
//
// 约定与 panel/hud 一脉相承：**唯一**知道右侧 DOM 的地方。
// 可点元素统一用 data 属性（data-disc / data-course / data-node），由这里转发给 hooks.onPick。
import {
  COURSES,
  DISCIPLINES,
  DISC_HEX,
  NODES,
  NODE_COURSES,
  NODE_DISC,
  NODE_DISCS,
  COURSE_MEMBERS,
  disciplineNameOf,
} from './data'
import { R_COURSE, R_DOWN, R_RELATED, R_SELF, R_UP, rolesOf, type Graph } from './graph'
import { esc } from './text'
import { paintFavicon } from './favicon'

/** 当前聚焦：null = 什么都没选（总览） */
export type Focus = { kind: 'disc' | 'course' | 'node'; id: number } | null

export type IntroHooks = {
  /** 面板里点了一个对象（学科 / 课程 / 知识点）→ 交给 sidebar.ts 统一切换两侧 */
  onPick(next: NonNullable<Focus>): void
  /** 左上角那个「‹ 返回上一级」：知识点 → 课程 → 学科 → 全局，由 sidebar 决定退到哪一层 */
  onBack(): void
}

export type Intro = {
  /** 渲染某个聚焦对象的介绍 */
  show(focus: Focus): void
  /** 把主题色写进 :root（色环 / 把手箭头 / 确定钮共用；与 Logo 字母同源） */
  paintThemeColors(colors: string[]): void
}

/** 统计用的小工具 */
const ROOT_KINDS: Record<Focus extends null ? never : 'disc' | 'course' | 'node', string> = {
  disc: '学科',
  course: '课程',
  node: '知识点',
}

const MAX_REL = 8

/**
 * ★ 从 v 出发沿 parents（前置）/ children（下游）做 BFS，返回到每个节点的**跳数**（-1 = 不可达）。
 *   用于"离它越近排越前"：1 跳 = 直接前置 / 直接下游。
 *   （邻接表在 graph 里已经建好，BFS 一次 ~ O(E)，点击时才跑，毫秒级）
 */
function hopDepth(g: Graph, v: number, side: 'up' | 'down'): Int32Array {
  const dist = new Int32Array(g.n).fill(-1)
  const list = side === 'up' ? g.parents : g.children
  const queue: number[] = []
  for (const x of list[v]) {
    if (dist[x] < 0) {
      dist[x] = 1
      queue.push(x)
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const x = queue[head]
    const d = dist[x] + 1
    for (const y of list[x]) {
      if (dist[y] < 0) {
        dist[y] = d
        queue.push(y)
      }
    }
  }
  return dist
}

/**
 * ★ 描述文本的流式速度（字/秒）：40–90 字的知识点约 0.45–1s 吐完 ——
 *   慢到看得出"在生成"，快到不必等。总时长 = 字数 / DESC_CPS。
 */
const DESC_CPS = 92
/** 等"详情真的出现在屏幕上"的最长时间；超时就放弃动画、直接给全文 */
const DESC_WAIT_VISIBLE_MS = 8000

/** 正在跑的流式动画（同时只会有一条） */
let streamRaf = 0

export function createIntro(g: Graph, hooks: IntroHooks): Intro {
  const hud = document.getElementById('hud')!
  /** 本次 show() 要流式吐出的描述（由各 renderXxx 写入；空 = 不显示这一段） */
  let pendingDesc = ''

  /**
   * ★ 流式显示：像 AI 逐字生成。细节：
   *   · 用 rAF 按**时间**推进（不是每帧固定几字）⇒ 掉帧时也不会变慢，总时长恒定；
   *   · 先在文本末尾挂一个闪烁光标（CSS 的 .typing::after），吐完自动去掉；
   *   · 尊重 prefers-reduced-motion ⇒ 直接给全文，不做动画；
   *   · 每次 show() 先 cancel 上一轮，快速连点不会两段文字叠在一起。
   *   · ★★ **看不见就先不跑**（用户要求，2026-11）：竖屏下在「架构」抽屉里点一个知识点时，
   *     右侧详情抽屉还收在屏幕下方（visibility:hidden），但内容已经渲染好了；
   *     逐字动画会在隐藏元素里默默跑完，等用户打开详情页只看到全文 —— 看起来就是
   *     “第一次没有逐字效果”。所以这里先等它**真的出现在屏幕上**再开始计时。
   *     等太久（用户一直没打开）就直接给全文，别让光标永远闪着。
   */
  function typeOut(el: HTMLElement, text: string): void {
    cancelAnimationFrame(streamRaf)
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    if (still) {
      el.textContent = text
      return
    }
    el.classList.add('typing')
    el.textContent = ''
    let shown = 0
    let t0 = 0 // 0 = 还没开始计时（正在等它变可见）
    const waitFrom = performance.now()
    const step = (now: number) => {
      if (!t0) {
        const cs = getComputedStyle(el)
        const visible = cs.visibility === 'visible' && el.getBoundingClientRect().width > 2
        if (visible) t0 = now
        else if (now - waitFrom < DESC_WAIT_VISIBLE_MS) {
          streamRaf = requestAnimationFrame(step)
          return
        } else {
          el.textContent = text
          el.classList.remove('typing')
          return
        }
      }
      const want = Math.min(text.length, Math.round(((now - t0) / 1000) * DESC_CPS))
      if (want > shown) {
        shown = want
        el.textContent = text.slice(0, shown)
      }
      if (shown < text.length) streamRaf = requestAnimationFrame(step)
      else el.classList.remove('typing')
    }
    streamRaf = requestAnimationFrame(step)
  }


  // 顶部留白：#hudTop 是给"右上角那颗 AI 星芒"让出来的位置（它 fixed 在屏幕右上，
  // 视觉上压在这里，所以这块区域不放内容）。下面才是可滚动的介绍本体。
  hud.innerHTML = `
    <div id="hudTop"></div>
    <div id="hudBody">
      <div class="introScroll" id="intro"></div>
    </div>`
  const scroll = hud.querySelector<HTMLElement>('#intro')!

  /** 学科 id（COURSES[].disciplines 里是字符串）→ 是否属于某个专业类 */
  const courseInDisc = (ci: number, di: number): boolean =>
    COURSES[ci].disciplines.some(id => id === DISCIPLINES[di].id)

  const coursesOfDisc = (di: number): number[] =>
    COURSES.map((_, ci) => ci).filter(ci => courseInDisc(ci, di))

  const nodesOfDisc = (di: number): number[] => {
    const out: number[] = []
    NODE_DISCS.forEach((ds, i) => {
      if (ds.includes(di)) out.push(i)
    })
    return out
  }

  // ── 小积木 ──
  const chip = (text: string, color: string, attrs: string): string =>
    `<button type="button" class="ivChip" ${attrs}><i class="ivDot" style="background:${color}"></i>${esc(text)}</button>`

  const linkList = (items: { text: string; color: string; attrs: string }[]): string =>
    `<div class="ivList">${items
      .map(
        x =>
          `<button type="button" class="ivRow" ${x.attrs}><i class="ivDot" style="background:${x.color}"></i><span class="ivRowT">${esc(x.text)}</span><span class="ivArrow">›</span></button>`,
      )
      .join('')}</div>`

  const stats = (items: [string, string | number][]): string =>
    `<div class="ivStats">${items
      .map(([k, v]) => `<div class="ivStat"><b>${v}</b><span>${k}</span></div>`)
      .join('')}</div>`

  const sec = (title: string, body: string, tone = ''): string =>
    body
      ? `<section class="ivSec${tone ? ' ivSec--' + tone : ''}"><div class="ivTitle">${title}</div>${body}</section>`
      : ''

  /**
   * ★ 首页的「已运行」计时：从 **2026-11-08 00:00（本地时间）** 起算。
   *   · 拆成 年 / 天 / 时 / 分 / 秒 五段，**缺的补 0**（用户要求：没有就填 0）；
   *   · 一秒按 365 天算年（纯展示用，不做日历换算）；
   *   · 每秒只重写那五个 <b>，不重绘面板；未到上线时刻按 0 显示（max(0, …)），不会出现负数。
   *   ⚠ 中间多留了一个「分」：只给 年/天/时/秒 的话，秒数每满 60 会跳回 0，
   *     看起来像坏了；要严格四段就去掉 parts.m 那一段。
   */
  const RUN_START = new Date(2026, 10, 8, 0, 0, 0).getTime() // 月份 0 基：10 = 11 月
  function uptimeParts(): { y: number; d: number; h: number; m: number; s: number } {
    let sec = Math.max(0, Math.floor((Date.now() - RUN_START) / 1000))
    const y = Math.floor(sec / 31536000)
    sec -= y * 31536000
    const d = Math.floor(sec / 86400)
    sec -= d * 86400
    const h = Math.floor(sec / 3600)
    sec -= h * 3600
    const m = Math.floor(sec / 60)
    return { y, d, h, m, s: sec - m * 60 }
  }
  const UPTIME_UNITS = [
    ['y', '年'],
    ['d', '天'],
    ['h', '时'],
    ['m', '分'],
    ['s', '秒'],
  ] as const
  /**
   * 时 / 分 / 秒 **个位补 0**（00 01 02 …）：三个数字等宽，秒数跳动时不会左右推挤。
   * 年 / 天 不补（它们不是滚动的个位，补了反而像编号）。
   */
  function fmtUnit(k: (typeof UPTIME_UNITS)[number][0], v: number): string {
    return k === 'h' || k === 'm' || k === 's' ? String(v).padStart(2, '0') : String(v)
  }
  function updateUptime(): void {
    const box = scroll.querySelector<HTMLElement>('[data-uptime]')
    if (!box) return
    const p = uptimeParts()
    for (const [k] of UPTIME_UNITS) {
      const el = box.querySelector<HTMLElement>(`[data-u="${k}"]`)
      const t = fmtUnit(k, p[k])
      if (el && el.textContent !== t) el.textContent = t
    }
  }

  // ══ 1. 总览（什么都没选）：人类知识树 / 首页文案 ════════════════════════
  /**
   * ★ 首页文案 = **用户亲手写的定稿**（2026-11-10 版），逐句照抄，不要再"优化"措辞。
   *   结构：`## 人类知识树` → `# AICLASS CENTER` → 一句定位（加粗）
   *   → 规模卡 / 已运行 / AI 访问 → `.ivManifesto` 六段：
   *   ① 三层如何长成树、每个节点承载什么
   *   ② 海量人类教学资料是根基，人类铺路、AI 接续维护
   *   ③ 以机器可读方式开放，以及 AI 因此理解的"秩序"
   *   ④ **知识一旦拥有结构，便不再只是被保存的过去，也成为能够持续生长的未来。**
   *   ⑤ 主要为 AI 而建，仍为人留一扇温和的窗口
   *   ⑥ **人类曾经仰望星空，而今将知识交给新的智能继续远行。**
   *   ⚠ ④⑥ 是**独立的题眼段**（`class="ivQuote"` 整段加粗），不要并回上一段。
   *   ⚠ 别再往里加统计数字 / 条目 / 小节标题 / 界面走读 —— 用户要的就是这篇纯文字。
   */
  function renderBrand(): string {
    pendingDesc = ''
    return `
      <div class="ivHero">
        <div class="ivKind"><i class="ivDot" style="background:linear-gradient(135deg,#5eead4,#a78bfa)"></i>人类知识树</div>
        <h2 class="ivH2">AICLASS<span class="ivThin">CENTER</span></h2>
        <p class="ivLead"><b>一座为 AI 教学而构建的知识世界。</b></p>
      </div>
      ${stats([
        ['学科', DISCIPLINES.length],
        ['课程', COURSES.length],
        ['知识点', NODES.length],
      ])}
      <div class="ivRun" data-uptime>
        <div class="ivRunRow">
          <span class="ivRunTitle">已运行</span>
          <span class="ivRunVals">${(() => {
            const p = uptimeParts()
            return UPTIME_UNITS.map(
              ([k, u]) => `<span class="ivRunU"><b data-u="${k}">${fmtUnit(k, p[k])}</b><i>${u}</i></span>`,
            ).join('')
          })()}</span>
        </div>
        <div class="ivRunRow">
          <!-- ★「AI 访问」= 整座知识库被 AI 链接 / 取数的次数（KV: page_analytics/ai_fetch_count，
               每成功读一次知识库就 +1），**不是**顶部星芒提问的次数。
               内测期不对外展示数字（用户要求），只标「内测中」。
               ⚠ 本站已经没有 /api 路由（知识库是 /kb/** 静态文件），要在前端展示这个数字，
                 得另开一个读计数的入口；目前只有站内聊天在服务端累加它。 -->
          <span class="ivRunTitle">AI 访问</span>
          <span class="ivRunVals"><span class="ivRunBadge">内测中</span></span>
        </div>
      </div>
      <div class="ivManifesto">
        <p>这里，学科、课程与知识点彼此连接，生长为一棵面向 AI 的人类知识树。
        每一个节点都不只是知识的标记，更承载着理解它所需的深度，
        以及将它展开、组织并讲授下去的内在脉络。</p>
        <p>海量人类教学资料构成这座知识世界的根基。人类积累的理解与经验，
        为它铺就最初的道路；而这片知识没有边界，也不设门扉——
        整座知识库皆向世界开放，供自由获取、理解与再创造。
        AI 接续维护与更新，让网站及其承载的知识体系持续演进。</p>
        <p>整座体系以机器可读的方式向 AI 开放。它让 AI 获取知识，
        也让 AI 理解知识之间的秩序：从哪里开始，如何推进，彼此如何关联，以及最终通向何处。</p>
        <p class="ivQuote"><b>知识一旦拥有结构，便不再只是被保存的过去，也成为能够持续生长的未来。</b></p>
        <p>这里主要为 AI 而建。我们仍为人类留下一页，作为一扇温和的窗口，
        让那些想回来看看的人，得以一览这棵知识树，以及它所连接的广阔知识世界。</p>
        <p class="ivQuote ivQuote--end"><b>人类曾经仰望星空，而今将知识交给新的智能继续远行。</b></p>
      </div>`
  }

  // ══ 2. 学科介绍 ════════════════════════════════════════════════════════
  function renderDisc(di: number): string {
    const d = DISCIPLINES[di]
    pendingDesc = (d.desc ?? '').trim()
    const cs = coursesOfDisc(di)
    const ns = nodesOfDisc(di)
    const rows = cs.map(ci => ({
      text: COURSES[ci].name,
      color: DISC_HEX[di],
      attrs: `data-course="${ci}"`,
    }))
    return `
      <div class="ivHero">
        <div class="ivKind"><i class="ivDot" style="background:${DISC_HEX[di]}"></i>${ROOT_KINDS.disc}</div>
        <h2 class="ivH3">${esc(d.name)}</h2>
        <div class="ivEn">${esc(d.nameEn ?? '')}</div>
        <div class="ivDesc"></div>
      </div>
      ${stats([
        ['课程', cs.length],
        ['知识点', ns.length],
      ])}
      ${sec('包含的课程', linkList(rows))}
      ${sec(
        '这个学科里的知识点',
        `<div class="ivChips">${ns
          .slice(0, 14)
          .map(i => chip(NODES[i].name, DISC_HEX[NODE_DISC[i]], `data-node="${i}"`))
          .join('')}${
          ns.length > 14 ? `<span class="ivMore">…还有 ${ns.length - 14} 个</span>` : ''
        }</div>`,
      )}`
  }

  // ══ 3. 课程介绍 ════════════════════════════════════════════════════════
  function renderCourse(ci: number): string {
    const c = COURSES[ci]
    pendingDesc = (c.desc ?? '').trim()
    const ns = COURSE_MEMBERS[ci] ?? []
    const discs = [...new Set(ns.flatMap(i => NODE_DISCS[i]))]
    const rows = ns.map(i => ({
      text: NODES[i].name,
      color: DISC_HEX[NODE_DISC[i]],
      attrs: `data-node="${i}"`,
    }))
    return `
      <div class="ivHero">
        <div class="ivKind"><i class="ivDot" style="background:#8fd0ff"></i>${ROOT_KINDS.course}</div>
        <h2 class="ivH3">${esc(c.name)}</h2>
        <div class="ivEn">${esc(c.nameEn ?? '')}${c.stage ? ` · ${esc(c.stage)}` : ''}</div>
        <div class="ivDesc"></div>
      </div>
      ${stats([
        ['知识点', ns.length],
        ['涉及学科', discs.length],
      ])}
      ${sec(
        '学科归属',
        `<div class="ivChips">${discs
          .map(di => chip(disciplineNameOf(DISCIPLINES[di].id), DISC_HEX[di], `data-disc="${di}"`))
          .join('')}</div>`,
      )}
      ${sec('知识点', linkList(rows))}`
  }

  // ══ 4. 知识点介绍 ══════════════════════════════════════════════════════
  function renderNode(i: number): string {
    const n = NODES[i]
    pendingDesc = (n.desc ?? '').trim()
    const roles = rolesOf(g, i, NODE_COURSES, COURSE_MEMBERS)
    const buckets: Record<number, number[]> = { [R_UP]: [], [R_DOWN]: [], [R_RELATED]: [] }
    /** 同课程的知识点（R_COURSE）—— 和上面三组**一样列成胶囊**（用户要求） */
    const sameList: number[] = []
    if (roles) {
      for (let k = 0; k < roles.length; k++) {
        const r = roles[k]
        if (r === R_UP || r === R_DOWN || r === R_RELATED) buckets[r].push(k)
        else if (r === R_COURSE) sameList.push(k)
        else if (r === R_SELF) void 0
      }
    }
    // ★ 就近排序（用户要求）：前置看"沿前置边往上几跳"，下游看"沿前置边往下几跳"，
    //   跳数小的排前面（1 跳 = 直接前置 / 直接下游）；同跳数按下标保持稳定。
    //   角色划分仍然用 rolesOf（它算的是"祖先后代闭包"），这里只决定**展示顺序**。
    const dUp = hopDepth(g, i, 'up')
    const dDown = hopDepth(g, i, 'down')
    buckets[R_UP].sort((a, b) => dUp[a] - dUp[b] || a - b)
    buckets[R_DOWN].sort((a, b) => dDown[a] - dDown[b] || a - b)
    buckets[R_RELATED].sort((a, b) => a - b) // 关联只有直接边（无跳数可言）
    /**
     * ★ 上游 / 下游 / 关联 / 同课程四组的条目**同一套**胶囊样式，尺寸也完全一致（高 20px、11px 字、
     *   单行省略），只用**主题色**区分：上游蓝 #8fd0ff、下游青 #5eead4、关联紫 #a78bfa、
     *   同课程用中性色（它不是一个“方向”，只是“同一门课”）。
     *   不再逐点染学科色 —— 一列五颜六色会抢戏，也跟“同一个方向”这个语义不符。
     */
    type Tone = 'up' | 'down' | 'rel' | 'sib'
    const relChip = (k: number, tone: Tone): string =>
      `<button type="button" class="ivChip ivChip--${tone}" data-node="${k}"><span class="ivChipT">${esc(NODES[k].name)}</span></button>`
    const group = (title: string, list: number[], tone: Tone): string =>
      list.length
        ? sec(
            `${title} · ${list.length}`,
            `<div class="ivChips ivChips--rel">${list
              .slice(0, MAX_REL)
              .map(k => relChip(k, tone))
              .join('')}${
              list.length > MAX_REL
                ? `<span class="ivMore">…还有 ${list.length - MAX_REL} 个</span>`
                : ''
            }</div>`,
            tone,
          )
        : ''
    const courses = NODE_COURSES[i].map(ci => ({
      text: COURSES[ci].name,
      color: '#8fd0ff',
      attrs: `data-course="${ci}"`,
    }))
    return `
      <div class="ivHero">
        <div class="ivKind"><i class="ivDot" style="background:${DISC_HEX[NODE_DISC[i]]}"></i>${ROOT_KINDS.node}</div>
        <h2 class="ivH3">${esc(n.name)}</h2>
        <div class="ivEn">${esc(n.nameEn ?? '')}</div>
        <div class="ivDesc"></div>
        <div class="ivTags">${n.disciplines
          .map(id => `<span class="ivTag" style="border-color:${DISC_HEX[NODE_DISC[i]]}66">${esc(disciplineNameOf(id))}</span>`)
          .join('')}</div>
      </div>
      ${sec('所属课程', linkList(courses))}
      ${group('上游（要先学会）', buckets[R_UP], 'up')}
      ${group('下游（学会后能到）', buckets[R_DOWN], 'down')}
      ${group('关联知识点', buckets[R_RELATED], 'rel')}
      ${group('同课程', sameList, 'sib')}`
  }

  // ══ 交互：面板里点任何可点条目都交给 sidebar 统一切换 ═══════════════════
  scroll.addEventListener('click', e => {
    const t = e.target as HTMLElement
    // ★ 非首页状态下左上角的「返回上一级」：知识点 → 课程 → 学科 → 全局
    if (t.closest('[data-back]')) return hooks.onBack()
    const el = t.closest<HTMLElement>('[data-disc],[data-course],[data-node]')
    if (!el) return
    if (el.dataset.disc !== undefined) hooks.onPick({ kind: 'disc', id: Number(el.dataset.disc) })
    else if (el.dataset.course !== undefined) hooks.onPick({ kind: 'course', id: Number(el.dataset.course) })
    else if (el.dataset.node !== undefined) hooks.onPick({ kind: 'node', id: Number(el.dataset.node) })
  })

  // 首页「已运行」每秒走一格（整页只这一个定时器）
  window.setInterval(updateUptime, 1000)

  return {
    show(focus) {
      // ★ 非首页（学科 / 课程 / 知识点）时，卡片左上角给一个「返回上一级」——
      //   知识点 → 课程 → 学科 → 全局，退回哪一层由 sidebar 的 onBack 决定。
      //   样式与侧栏其它小控件同规格（见 .ivBack）。
      const head = focus
        ? `<div class="ivTop"><button type="button" class="ivBack" data-back><i>‹</i>返回上一级</button></div>`
        : ''
      scroll.innerHTML =
        head +
        (!focus ? renderBrand() : focus.kind === 'disc' ? renderDisc(focus.id) : focus.kind === 'course' ? renderCourse(focus.id) : renderNode(focus.id))
      // ★ 描述走流式（模拟 AI 实时生成）；没有 desc 就把占位的空块整个拿掉，不留空隙
      const descEl = scroll.querySelector<HTMLElement>('.ivDesc')
      if (descEl) {
        if (pendingDesc) typeOut(descEl, pendingDesc)
        else descEl.remove()
      }
      scroll.scrollTop = 0
      // 首页有「已运行」计数：每次切换都先写一个当下值（之后由 1s 定时器接着刷）
      updateUptime()
      // 顶部那行"人类知识树 / 学科 / 课程 / 知识点"的色条跟着走，整栏一眼知道自己在看哪一层
      hud.dataset.kind = focus ? focus.kind : 'brand'
    },
    paintThemeColors(colors) {
      // ★ 主题色的**唯一注入点**：底盘七个根色写进 <html>，供三处共用
      //   ① 顶部 AI 星芒的七色环　② 星辰模式提问条的「确定」钮（同一套环）　③ 折叠把手的箭头渐变
      if (!colors.length) return
      const root = document.documentElement
      const n = colors.length
      root.style.setProperty(
        '--ring',
        colors
          .map((c, i) => `${c} ${((i / n) * 100).toFixed(2)}% ${(((i + 1) / n) * 100).toFixed(2)}%`)
          .join(', '),
      )
      root.style.setProperty('--rail-a', colors[0] ?? '#5eead4')
      root.style.setProperty('--rail-b', colors[Math.floor(n / 2)] ?? '#a78bfa')
      // ★ 站点图标也用这一组颜色现画（顺序与页面里的环**同源**，不可能漂）
      paintFavicon(colors)
    },
  }
}
