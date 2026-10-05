// 右上角「用户 + 课」悬浮卡片。
// ★ 与 panel.ts 同样的约定：**唯一**知道右侧 DOM 的地方，main.ts 只通过 createHud() 的 API 驱动。
//   面板本身没有任何三维/数据逻辑，课程 → 知识点的映射也在 mini-courses.ts 里算好。
//
// ★ 结构：**右上徽标不属于侧边栏** —— #hudTop（头像 / 昵称 / 点·元）与左上角 Logo 同性质，
//   全透明、常驻；从 #hudBody（发现课程 / 我的课程）开始往下才是侧边栏，
//   而侧边栏里也是一块块独立的模糊块：
//   ① #hudTop：头像在右，昵称 + 「N 点 · N 元」在左（点 = 知识点，元 = 消耗的词元）
//   ② #hudBody：顶部两个入口胶囊（发现课程 / 我的课程）—— 决定下面列表显示哪一批；
//      再往下是课卡列表（封面 4:3 / 名称 / 出品方 / 知识点数 / 多少人学过），
//      列表容器不可见且没有滚动条，卡片自己上下“虚滑”（scroll-snap 落位）
import { formatPeople, formatTokens, MINI_COURSES, MINI_MEMBERS, coverSvg } from './mini-courses'
import { AVATAR, DEMO_USER } from './user'

export type HudHooks = {
  /** 点课卡本体（场景 A：详情卡从清单底下滑出 + 折叠左栏，具体布局由 sidebar.ts 决定） */
  onSelectMini(mi: number): void
  /** 点封面上的「立即开始学习」 */
  onStart(mi: number): void
  /** 点右上徽标（头像 / 昵称 / 点·元）→ 切「个人页大栏」 */
  onToggleUser(): void
  /** 手动切了页签（发现课程 / 我的课程）—— 调用方据此把滑出去的清单叫回来 */
  onTabChange(): void
}

export type Hud = {
  /** 同步列表里"当前选中"的那张卡（-1 = 无）。★ 只切 class 不重建 DOM，否则滚动位置会丢 */
  setActive(mi: number): void
  /** 切到某一批课程（'rec' = 发现课程 / 'mine' = 我的课程）—— 选中一门课时要用它把卡露出来 */
  setTab(t: 'rec' | 'mine'): void
  /**
   * 页面顶部正中搜索圆钮的**色环**：传入底盘七个根色（View.deckHex，顺序 = 底盘扇区顺序），
   * 圆钮就围成一圈**七段分明的色环** —— 与 Logo 字母用同一套颜色、同一个顺序。
   * ⚠ 钮在 #searchTop（不属于任何一栏），但颜色与 Logo 同源，所以照样由这里注入。
   */
  /** 把主题色（底盘七个根色）写进 :root，供色环 / 把手箭头 / 确定钮共用（见实现） */
  paintThemeColors(colors: string[]): void
}

export function createHud(hooks: HudHooks): Hud {
  const hud = document.getElementById('hud')!
  const tk = formatTokens(DEMO_USER.tokens)

  let tab: 'rec' | 'mine' = 'rec'
  let active = -1

  const nRec = MINI_COURSES.filter(c => c.recommended).length

  // 「加入我的课程」是**纯前端状态**（没有后端）：初始值从课程数据来，点一下就加进去，
  // 「我的课程」页签的列表与计数随之变化。
  const enrolled = new Set<number>(MINI_COURSES.map((c, i) => (c.enrolled ? i : -1)).filter(i => i >= 0))

  const card = (c: (typeof MINI_COURSES)[number], mi: number) => {
    const kn = MINI_MEMBERS[mi].length
    const has = enrolled.has(mi)
    // 横向小卡：左 4:3 封面（悬浮/选中才浮出两个按钮）+ 右文字。
    // ★ 卡片里**不放简介**、选中也**不改高度**（只加 .active 高亮）。
    //   简介只在右侧详情面板 / 左栏卡片那种“看详情”的地方出现。
    return `<div class="course${mi === active ? ' active' : ''}" role="button" tabindex="0" data-mi="${mi}">
      <div class="crow">
        <div class="coverWrap">
          ${coverSvg(c)}
          <div class="cbtns">
            <button type="button" class="cbtn add" data-mi="${mi}"${has ? ' disabled' : ''}>${has ? '已加入' : '加入我的课程'}</button>
            <button type="button" class="cbtn go" data-mi="${mi}">立即开始学习</button>
          </div>
        </div>
        <div class="cbody">
          <h4>${c.name}</h4>
          <div class="prov">${c.provider}</div>
          <div class="nums">
            <span class="n"><b>${kn}</b> 个知识点</span>
            <span class="dot">·</span>
            <span class="n"><b>${formatPeople(c.learners)}</b> 人学过</span>
          </div>
        </div>
      </div>
    </div>`
  }

  /** 页签上的数字（加入课程后要跟着变） */
  const mineCount = () => enrolled.size

  // ⚠ 用函数包一层：直接在模板里写 `tab === 'mine'` 会被 TS 的控制流收窄判成"恒假"
  //   （声明后到此处还没有赋值，它认为 tab 一直是初始值 'rec'）
  const on = (t: 'rec' | 'mine') => (tab === t ? ' active' : '')

  hud.innerHTML = `
    <div id="hudTop">
      <div class="ubadge" role="button" tabindex="0" title="个人主页">
        <div class="who">
          <div class="name">${DEMO_USER.name}</div>
          <div class="stat"><b>${DEMO_USER.learned}</b> 点<span class="sep">·</span><b>${tk.v}${tk.u}</b> 元</div>
        </div>
        <span class="avatar">${AVATAR}</span>
      </div>
    </div>
    <div id="hudBody">
      <div class="hudTabs">
        <button type="button" class="tab${on('rec')}" data-tab="rec">发现课程<i>${nRec}</i></button>
        <button type="button" class="tab${on('mine')}" data-tab="mine">我的课程<i>${mineCount()}</i></button>
      </div>
      <div class="hudScroll"></div>
    </div>
  `
  // ⚠ 列表容器必须在 paintList 之前取到（下面第一件事就是它）
  const listEl = hud.querySelector<HTMLElement>('.hudScroll')!

  /** 按当前页签重画整列课卡（切页签 / 加入课程后调） */
  const paintList = () => {
    const items = MINI_COURSES.map((c, mi) => ({ c, mi })).filter(({ mi }) =>
      tab === 'rec' ? MINI_COURSES[mi].recommended : enrolled.has(mi),
    )
    listEl.innerHTML = items.length
      ? items.map(({ c, mi }) => card(c, mi)).join('')
      : `<div class="hudEmpty">这一批还没有课</div>`
    listEl.scrollTop = 0 // 换了一批课，回到开头再滑
  }

  /** 切到某一批课程（页签点击、以及 sidebar.ts 选中一门课时要用它把卡露出来） */
  const setTab = (t: 'rec' | 'mine'): void => {
    if (t === tab) return
    tab = t
    for (const b of hud.querySelectorAll<HTMLElement>('.tab')) b.classList.toggle('active', b.dataset.tab === t)
    paintList()
  }

  paintList()

  hud.addEventListener('click', e => {
    const el = e.target as HTMLElement
    // ★ 右上徽标（与左上角 Logo 同性质）：点它进/退「个人页面」大栏。
    //   只认 .ubadge（内容真实宽度）—— 徽标行本身是右对齐的整条，别把空白也算成可点区
    if (el.closest('.ubadge')) return hooks.onToggleUser()
    const t = el.closest<HTMLElement>('.tab')
    if (t) {
      setTab(t.dataset.tab === 'mine' ? 'mine' : 'rec')
      hooks.onTabChange()
      return
    }
    // ★ 封面上的两个按钮：**只处理按钮自己的行为**，不再往下走卡片的高亮。
    //   按钮只在悬浮/选中时才可点（CSS 靠 pointer-events 开关，注意它**不参与过渡** 所以是即时的；
    //   不可以用 opacity 过渡值判断，那会有 160ms 的窗口期）。看不见时点上来一律当"点卡片"，
    //   否则触摸设备上会盲点到一个隐形按钮。
    const btn = el.closest<HTMLButtonElement>('.cbtn')
    const layer = btn?.parentElement as HTMLElement | null
    if (btn && layer && getComputedStyle(layer).pointerEvents === 'auto') {
      const mi = Number(btn.dataset.mi)
      if (btn.classList.contains('go')) hooks.onStart(mi)
      else if (!btn.disabled) {
        enrolled.add(mi)
        const badge = hud.querySelector<HTMLElement>('.tab[data-tab="mine"] i')
        if (badge) badge.textContent = String(mineCount())
        paintList()
      }
      return
    }
    // 点卡片本体 = 只高亮（不执行按钮的动作）
    const c = el.closest<HTMLElement>('.course')
    if (c) hooks.onSelectMini(Number(c.dataset.mi))
  })

  // 卡片是 div[role=button]：回车 / 空格也要能激活
  hud.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const t = e.target as HTMLElement
    if (t.closest('.ubadge')) {
      e.preventDefault()
      return hooks.onToggleUser()
    }
    const c = t.closest<HTMLElement>('.course')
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
      // 把选中的那张卡滚进视野（**自己算 scrollTop**：绝不能用 scrollIntoView，
      // 它会把所有可滚动祖先一起滚 —— 这个项目里踩过那个坑）
      const c = hud.querySelector<HTMLElement>(`.course[data-mi="${mi}"]`)
      if (!c) return // 当前这批课里没有它（比如它在「发现课程」而停在「我的课程」）
      const lr = listEl.getBoundingClientRect()
      const cr = c.getBoundingClientRect()
      const d = cr.top < lr.top ? cr.top - lr.top - 6 : cr.bottom > lr.bottom ? cr.bottom - lr.bottom + 6 : 0
      if (d) listEl.scrollTop += d
    },
    setTab,
    paintThemeColors(colors) {
      // ★ 主题色的**唯一注入点**：把底盘七个根色写进 <html>，供三处共用
      //   ① 顶部搜索钮的七色环　② 星辰模式提问条的「确定」钮（同一套环）
      //   ③ 两个折叠把手的箭头渐变。写 :root 而不是某个元素 ⇒ 三处一份来源。
      //   （搜索钮在页面顶部正中，不属于任何一栏，仍由这里注入，顺带避开 hud 那层 pointer-events:none。）
      if (!colors.length) return
      const root = document.documentElement
      const n = colors.length
      // 七个**硬边**扇区（跟底盘一样是分块的，不是渐变）：`色 起点% 终点%` 逐段拼给 conic-gradient
      root.style.setProperty(
        '--ring',
        colors
          .map((c, i) => `${c} ${((i / n) * 100).toFixed(2)}% ${(((i + 1) / n) * 100).toFixed(2)}%`)
          .join(', '),
      )
      // 把手箭头渐变：取色环上**正好相对**的两档（区分度最大，又同源）
      root.style.setProperty('--rail-a', colors[0] ?? '#5eead4')
      root.style.setProperty('--rail-b', colors[Math.floor(n / 2)] ?? '#a78bfa')
    },
  }
}
