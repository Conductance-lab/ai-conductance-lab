// 用户域：演示账号数据 + 「个人页面」大栏。
// ★ 与 hud.ts 的分工：hud.ts 只画右上角那个**徽标**（账号小条）与课程侧栏；
//   这里拥有**用户数据本身**（昵称 / 点数 / 词元）和点开徽标后进入的**个人页面**。
//   hud.ts 反而要 import 这里的数据，别把 DEMO_USER 再写一份回去。
//
// 个人页面的宽度有讲究：它**正好覆盖**「右一栏 + 右二栏」（课程列表 320 + 间距 10 + 详情 300 = 630），
// 右边缘与右一栏对齐 —— 所以打开它时不会看到两个错位的卡片（见 style.css 里 #user 的说明）。
import { formatPeople, formatTokens, MINI_COURSES } from './mini-courses'

/** 演示账号（纯前端 mock，没有后端） */
export const DEMO_USER = {
  name: '陈知行',
  email: 'chenzhixing@example.com',
  /** 已学知识点 → 徽标上显示「N 点」 */
  learned: 486,
  /** 已消耗词元 → 徽标上显示「N 元」 */
  tokens: 12_800_000,
}

/**
 * 头像：渐变底 + AI 感的四角星芒（内联 SVG，不引资源）。
 * id 必须每处不同 —— 两个 SVG 用同一个 gradient id 时，url(#id) 只会命中第一个。
 */
export function avatarSvg(id: string): string {
  return `<svg viewBox="0 0 44 44" aria-hidden="true">
  <defs>
    <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5eead4"/>
      <stop offset=".55" stop-color="#60a5fa"/>
      <stop offset="1" stop-color="#a78bfa"/>
    </linearGradient>
  </defs>
  <circle cx="22" cy="22" r="21" fill="none" stroke="url(#${id})" stroke-width="2"/>
  <circle cx="22" cy="22" r="16.5" fill="rgba(10,16,30,.85)"/>
  <path d="M22 11.5c.9 4.6 2.9 6.6 7.5 7.5-4.6.9-6.6 2.9-7.5 7.5-.9-4.6-2.9-6.6-7.5-7.5 4.6-.9 6.6-2.9 7.5-7.5z" fill="url(#${id})"/>
  <circle cx="30.5" cy="31" r="2.1" fill="#5eead4"/>
</svg>`
}

/** 徽标上的账号小头像（hud.ts 用） */
export const AVATAR = avatarSvg('hudAv')

export type UserHooks = {
  /** 右上角 ✕ / 里面的"关闭" —— 退出个人页面 */
  onClose(): void
}

export type UserPage = {
  setVisible(visible: boolean): void
}

/** 个人页面里的一行：左边标题、右边值，可选开关或按钮 */
type Row =
  | { k: string; v: string; btn?: string }
  | { k: string; sw: boolean; desc?: string }

const SECTIONS: { title: string; rows: Row[] }[] = [
  {
    title: '账号',
    rows: [
      { k: '邮箱', v: DEMO_USER.email, btn: '修改' },
      { k: '密码', v: '••••••••', btn: '修改' },
      { k: '登录设备', v: '2 台', btn: '管理' },
    ],
  },
  {
    title: '学习偏好',
    rows: [
      { k: '界面语言', v: '简体中文', btn: '切换' },
      { k: '难度基准', v: '本科 · 工科', btn: '调整' },
      { k: '自动播放下一节', sw: true },
      { k: '知识点卡片默认展开', sw: false },
    ],
  },
  {
    title: '通知',
    rows: [
      { k: '学习提醒', sw: true },
      { k: '课程更新通知', sw: false },
      { k: '每周学习报告', sw: true },
    ],
  },
  {
    title: '数据与隐私',
    rows: [
      { k: '学习记录', v: '仅自己可见', btn: '导出' },
      { k: '词元用量明细', v: '保留 12 个月', btn: '查看' },
      { k: '本地缓存', v: '占用 3.2 MB', btn: '清除' },
    ],
  },
]

export function createUserPage(hooks: UserHooks): UserPage {
  const el = document.getElementById('user')!
  const tk = formatTokens(DEMO_USER.tokens)
  const enrolled = MINI_COURSES.filter(c => c.enrolled).length

  const row = (r: Row) =>
    'sw' in r
      ? `<div class="urow"><span class="uk">${r.k}</span>
           <span class="uswitch${r.sw ? ' on' : ''}" role="switch" aria-checked="${r.sw}" tabindex="0"></span></div>`
      : `<div class="urow"><span class="uk">${r.k}</span><span class="uv">${r.v}</span>
           ${r.btn ? `<button type="button" class="ubtn">${r.btn}</button>` : ''}</div>`

  el.innerHTML = `
    <header class="uhead">
      <span class="uavatar">${avatarSvg('userAv')}</span>
      <div class="uwho">
        <h2>${DEMO_USER.name}</h2>
        <div class="usub"><b>${DEMO_USER.learned}</b> 点 · <b>${tk.v}${tk.u}</b> 元 · 在学 <b>${enrolled}</b> 门</div>
      </div>
      <button type="button" class="uedit">编辑资料</button>
      <span class="uclose" role="button" tabindex="0" title="关闭">✕</span>
    </header>
    <div class="ugrid">
      ${SECTIONS.map(
        s => `<section class="ublock"><h3>${s.title}</h3>${s.rows.map(row).join('')}</section>`,
      ).join('')}
    </div>
    <footer class="ufoot">
      <button type="button" class="udanger">退出登录</button>
      <span class="uver">AICLASS.CENTER · POC 演示账号，数据均为本地假数据</span>
    </footer>
  `

  // 开关：真的能拨（纯前端状态），别的按钮只落一行日志 —— 没有后端
  const flip = (sw: HTMLElement) => {
    const on = !sw.classList.contains('on')
    sw.classList.toggle('on', on)
    sw.setAttribute('aria-checked', String(on))
  }
  el.addEventListener('click', e => {
    const t = e.target as HTMLElement
    if (t.closest('.uclose')) return hooks.onClose()
    const sw = t.closest<HTMLElement>('.uswitch')
    if (sw) return flip(sw)
    const btn = t.closest<HTMLElement>('.ubtn, .uedit, .udanger')
    if (btn) console.info(`[用户页] 点击：${btn.textContent?.trim()}（POC 未接后端）`)
  })
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const t = e.target as HTMLElement
    if (t.closest('.uclose')) {
      e.preventDefault()
      hooks.onClose()
    } else if (t.closest('.uswitch')) {
      e.preventDefault()
      flip(t.closest<HTMLElement>('.uswitch')!)
    }
  })

  return {
    setVisible(visible) {
      el.classList.toggle('hidden', !visible)
    },
  }
}

/** 个人页面底部那行小字用的信息（预留给后续「用户数据面板」复用） */
export const USER_STATS = {
  learned: DEMO_USER.learned,
  tokens: formatTokens(DEMO_USER.tokens),
  learners: formatPeople(MINI_COURSES.reduce((s, c) => s + c.learners, 0)),
}
