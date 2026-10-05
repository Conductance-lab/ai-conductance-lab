// 右二面板（#detail）：在「右一右二」状态下，从右一底下向左滑出来的第二级。
// ★ 它只装一样东西：**某一门「独立的课」的详情卡**（与左栏那张同源 —— panel.ts 的
//   miniCourseCardHtml，CSS 也是 `#card, #detail` 成对写的）。
// 显隐/滑动**全在 CSS 里**（靠 body.is-docked），这里只负责填内容和转发点击，
// 所以 main.ts 不需要管"什么时候动、动多久"。
import { miniCourseCardHtml } from './panel'

export type DetailHooks = {
  /** 点卡片里的知识点（与左栏卡片一致：切到该节点的聚焦视图） */
  onSelectNode(i: number): void
  /** 点 ✕ */
  onClose(): void
}

export type DetailPanel = {
  /**
   * 换一门课的内容（状态没变时也调用 —— 没有重建动画，只是换文字）。
   * back = true 时右上角是**向右箭头**（双状态里代表"折起左侧、回到纯右1/右2"）。
   */
  showMini(mi: number, back?: boolean): void
  /** 只换右上角的 ✕ / →（布局切换时用，**不重画整张卡**，否则滚动位置会丢） */
  setBack(back: boolean): void
}

export function createDetail(hooks: DetailHooks): DetailPanel {
  const el = document.getElementById('detail')!

  /**
   * ★ 右二的高度关系（用户要求）：**不要跟整栏一样高**，而是从属于课程列表 ——
   *   上边缘对齐「课程列表的第一张卡」（即两个胶囊的下边缘再往下一条缝），
   *   下边缘与右栏一致。这样一眼就能看出它是列表的第二级，而不是与右一平级的整栏。
   *   右侧栏内部尺寸会随内容变（徽标高度、胶囊高度），所以不写死 105px，实测一次对齐。
   */
  function alignTop(): void {
    const list = document.querySelector<HTMLElement>('#hud .hudScroll')
    if (!list) return
    const r = list.getBoundingClientRect()
    if (r.height > 0) el.style.top = `${Math.round(r.top)}px`
  }
  alignTop()
  window.addEventListener('resize', alignTop)

  el.addEventListener('click', e => {
    const t = e.target as HTMLElement
    if (t.closest('.close')) return hooks.onClose()
    const link = t.closest<HTMLElement>('.link')
    if (link?.dataset.node !== undefined) hooks.onSelectNode(Number(link.dataset.node))
  })
  return {
    showMini(mi, back = false) {
      el.innerHTML = miniCourseCardHtml(mi, back)
      el.scrollTop = 0
      alignTop()
    },
    setBack(back) {
      const c = el.querySelector<HTMLElement>('.close')
      if (!c) return
      c.textContent = back ? '→' : '✕'
      c.title = back ? '返回（折起左侧）' : '关闭'
    },
  }
}
