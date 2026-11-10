// 开屏欢迎层的编排（与 index.html 内联脚本、View 的 beginIntro/endIntro 三方配合）。
//
// ── 一枚环，从头到尾 ────────────────────────────────────────────────
//   ① 首帧 ~ JS 包到达：只有 index.html 里的 SVG 七色环（进度 = 真实下载）+ 文字。
//   ② 场景建好：3D 已经在背后用**开屏状态**渲染（相机正俯视、底盘收成同尺寸的等宽细环、
//      其余全透明）—— 与 SVG 环逐像素同形。环走满后 SVG 与深色底一起淡掉，
//      屏幕上的环从此就是 3D 底盘本身（交接看不出来）；星空随之淡入。
//   ③ 退出条件：加载完成，并且文字全部出现后再停留 1 秒（或环满后用户点一下 / 按键）。
//      退出 = View.endIntro：相机从俯视倒向全览机位，同一个网格展开成正式底盘，
//      树 / 文字 / 地面 / 界面控件依次浮现。
//   ⚠ 本文件不碰相机与输入：那些全在 View 里，且只在 introOn 期间生效。
import type { View } from './scene'
import { INTRO_STARS } from './scene'

type WelcomeApi = {
  report(p: number): void
  setColors(c: string[]): void
  /** 欢迎环的外沿像素半径（3D 开屏机位据此解距离） */
  ringPx(): number
  /** 环走满（进度到 1 且画到 1） */
  full: Promise<void>
  /** 内联脚本起跑的时刻（performance.now 时基） */
  T0: number
  /** 文字全部播完的时刻（相对 T0，ms） */
  textEndMs: number
  /** 用户在环满后点了 / 按了键 */
  skipped(): boolean
  reduced: boolean
}

const api = (): WelcomeApi | undefined => (window as unknown as { __welcome?: WelcomeApi }).__welcome

/** 文字全部出现后再停留多久才进场（用户要求：1 秒） */
const TEXT_HOLD_MS = 1000
/** 进场（相机倒下 + 底盘展开）时长，秒 */
const EXIT_S = 2.6
/** 界面控件逐个淡入的 class 保留多久（style.css 的 body.revealing） */
const REVEAL_MS = 3400

export function welcomeReport(p: number): void {
  api()?.report(p)
}

export function welcomeColors(colors: string[]): void {
  if (colors.length) api()?.setColors(colors)
}

/** 开屏机位要对齐的环像素半径；没有欢迎层时返回 0（= 不进开屏状态） */
export function welcomeRingPx(): number {
  return api()?.ringPx() ?? 0
}

let started = false

/**
 * 场景首帧画出后调用。onExit 在镜头开始倒下的那一刻同步调用
 * （main.ts 借它把取景锚点从"开屏全屏"切回"侧栏自由带"，endIntro 要按它解全览机位）。
 */
export async function runWelcome(view: View, onExit: () => void): Promise<void> {
  if (started) return
  started = true
  const w = api()
  const root = document.getElementById('welcome')
  const body = document.body
  if (!w || !root) {
    body.classList.remove('welcoming')
    root?.remove()
    onExit()
    view.endIntro(0.001)
    return
  }

  await w.full
  // ② 交接：SVG 环与深色底淡掉，露出背后同形的 3D 环；星空淡入
  root.classList.add('handoff')
  view.introStarsTo(INTRO_STARS, 1.6)

  // ③ 等文字全部出现（textEndMs = 最后一个字的动画播完）后再停 1 秒；或用户跳过
  await new Promise<void>(resolve => {
    const check = () => {
      const t = performance.now() - w.T0
      if (w.skipped() || t >= w.textEndMs + TEXT_HOLD_MS) resolve()
      else requestAnimationFrame(check)
    }
    check()
  })

  root.classList.add('leaving')
  body.classList.remove('welcoming')
  body.classList.add('revealing')
  setTimeout(() => body.classList.remove('revealing'), REVEAL_MS)
  onExit()
  view.endIntro(w.reduced ? 0.6 : EXIT_S)
  setTimeout(() => root.remove(), 1800)
}
