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
  /** 换一门课的内容（状态没变时也调用 —— 没有重建动画，只是换文字） */
  showMini(mi: number): void
}

export function createDetail(hooks: DetailHooks): DetailPanel {
  const el = document.getElementById('detail')!
  el.addEventListener('click', e => {
    const t = e.target as HTMLElement
    if (t.closest('.close')) return hooks.onClose()
    const link = t.closest<HTMLElement>('.link')
    if (link?.dataset.node !== undefined) hooks.onSelectNode(Number(link.dataset.node))
  })
  return {
    showMini(mi) {
      el.innerHTML = miniCourseCardHtml(mi)
      el.scrollTop = 0
    },
  }
}
