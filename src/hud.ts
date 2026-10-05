// 右上角「用户 + 课」悬浮卡片。
// ★ 与 panel.ts 同样的约定：**唯一**知道右侧 DOM 的地方，main.ts 只通过 createHud() 的 API 驱动。
//   面板本身没有任何三维/数据逻辑，课程 → 知识点的映射也在 mini-courses.ts 里算好。
//
// ★ 结构：**没有整块大面板** —— 容器 #hud 是透明且 pointer-events:none 的，
//   可见的是三个各自独立的模糊块：
//   ① 用户卡（头像 / 用户名 / 三个计数：已学知识点 · 已使用词元 · 连续学习天数）
//   ② 两个入口胶囊（推荐课程 / 我的课程）—— 决定下面列表显示哪一批
//   ③ 课程列表（每门课一张卡：封面矢量图 / 名称 / 出品方 / 知识点数 / 多少人学过），
//      列表容器不可见且没有滚动条，卡片自己上下“虚滑”（scroll-snap 落位）
import { formatPeople, formatTokens, MINI_COURSES, MINI_MEMBERS, coverSvg } from './mini-courses'

export type HudHooks = {
  /** 点课程卡（"同一门再点一次 = 取消高亮"由调用方判断） */
  onSelectMini(mi: number): void
}

export type Hud = {
  /** 同步高亮态：mi = 当前在树里高亮的课（-1 = 无）。只改 class，不重建 DOM（否则列表滚动位置会丢） */
  setActive(mi: number): void
}

// ── 演示账号数据（纯前端 mock，没有后端）──
// ★ 「已学知识点」不配总数：人类学不完 2949 个知识点，报总数只会让人放弃。
const DEMO_USER = {
  name: '陈知行',
  level: 'Lv.7 · 探索者',
  /** 已学习知识点（按**知识点**算，不是课程数） */
  learned: 486,
  /** 已使用词元（formatTokens 自动选 K/M/G/T/P） */
  tokens: 12_800_000,
  /** 连续学习天数 */
  streak: 12,
}

/** 头像：渐变底 + AI 感的四角星芒（内联 SVG，不引资源） */
const AVATAR = `<svg viewBox="0 0 44 44" aria-hidden="true">
  <defs>
    <linearGradient id="hudAv" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5eead4"/>
      <stop offset=".55" stop-color="#60a5fa"/>
      <stop offset="1" stop-color="#a78bfa"/>
    </linearGradient>
  </defs>
  <circle cx="22" cy="22" r="21" fill="none" stroke="url(#hudAv)" stroke-width="2"/>
  <circle cx="22" cy="22" r="16.5" fill="rgba(10,16,30,.85)"/>
  <path d="M22 11.5c.9 4.6 2.9 6.6 7.5 7.5-4.6.9-6.6 2.9-7.5 7.5-.9-4.6-2.9-6.6-7.5-7.5 4.6-.9 6.6-2.9 7.5-7.5z" fill="url(#hudAv)"/>
  <circle cx="30.5" cy="31" r="2.1" fill="#5eead4"/>
</svg>`

export function createHud(hooks: HudHooks): Hud {
  const hud = document.getElementById('hud')!
  const tk = formatTokens(DEMO_USER.tokens)

  let tab: 'rec' | 'mine' = 'rec'
  let active = -1

  const nRec = MINI_COURSES.filter(c => c.recommended).length
  const nMine = MINI_COURSES.filter(c => c.enrolled).length

  const card = (c: (typeof MINI_COURSES)[number], mi: number) => {
    const kn = MINI_MEMBERS[mi].length
    return `<div class="course${mi === active ? ' active' : ''}" role="button" tabindex="0" data-mi="${mi}">
      <div class="coverWrap">${coverSvg(c)}<span class="badge">${c.badge}</span><span class="hi">树中已高亮</span></div>
      <div class="cbody">
        <h4>${c.name}</h4>
        <div class="prov">${c.provider} 出品</div>
        <div class="nums">
          <span class="n"><b>${kn}</b> 个知识点</span>
          <span class="dot">·</span>
          <span class="n"><b>${formatPeople(c.learners)}</b> 人学过</span>
        </div>
        <div class="blurb">${c.blurb}</div>
      </div>
    </div>`
  }

  const paintList = () => {
    const items = MINI_COURSES.map((c, mi) => ({ c, mi })).filter(({ c }) =>
      tab === 'rec' ? c.recommended : c.enrolled,
    )
    listEl.innerHTML = items.length
      ? items.map(({ c, mi }) => card(c, mi)).join('')
      : `<div class="hudEmpty">这一批还没有课</div>`
    listEl.scrollTop = 0 // 换了一批课，回到开头再滑
  }

  // ⚠ 用函数包一层：直接在模板里写 `tab === 'mine'` 会被 TS 的控制流收窄判成"恒假"
  //   （声明后到此处还没有赋值，它认为 tab 一直是初始值 'rec'）
  const on = (t: 'rec' | 'mine') => (tab === t ? ' active' : '')

  hud.innerHTML = `
    <div class="hudUser">
      <div class="urow">
        <span class="avatar">${AVATAR}</span>
        <div class="who">
          <div class="name">${DEMO_USER.name}</div>
          <div class="lv">${DEMO_USER.level}</div>
        </div>
      </div>
      <div class="counters">
        <div class="ct"><b>${DEMO_USER.learned}</b><span>已学知识点</span></div>
        <div class="ct"><b>${tk.v}<i>${tk.u}</i></b><span>已使用词元</span></div>
        <div class="ct"><b>${DEMO_USER.streak}</b><span>连续学习天数</span></div>
      </div>
    </div>
    <div class="hudTabs">
      <button type="button" class="tab${on('rec')}" data-tab="rec">推荐课程<i>${nRec}</i></button>
      <button type="button" class="tab${on('mine')}" data-tab="mine">我的课程<i>${nMine}</i></button>
    </div>
    <div class="hudScroll"></div>
  `
  const listEl = hud.querySelector<HTMLElement>('.hudScroll')!
  paintList()

  hud.addEventListener('click', e => {
    const el = e.target as HTMLElement
    const t = el.closest<HTMLElement>('.tab')
    if (t) {
      tab = t.dataset.tab === 'mine' ? 'mine' : 'rec'
      for (const b of hud.querySelectorAll<HTMLElement>('.tab')) b.classList.toggle('active', b === t)
      paintList()
      return
    }
    const c = el.closest<HTMLElement>('.course')
    if (c) hooks.onSelectMini(Number(c.dataset.mi))
  })

  // 卡片是 div[role=button]：回车 / 空格也要能激活
  hud.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const c = (e.target as HTMLElement).closest<HTMLElement>('.course')
    if (!c) return
    e.preventDefault()
    hooks.onSelectMini(Number(c.dataset.mi))
  })

  return {
    setActive(mi) {
      if (mi === active) return
      active = mi
      for (const el of hud.querySelectorAll<HTMLElement>('.course')) {
        el.classList.toggle('active', Number(el.dataset.mi) === mi)
      }
    },
  }
}
