// 课程详情卡（#detail）：
//   · body.is-pair   → 它从课程清单底下向左滑出来，停在清单左边（场景 A）
//   · body.is-detail → 它滑到**右 1 的位置**、真实课程清单向右滑出（场景 B / C 的双状态）
// 显隐/滑动**全在 CSS 里**，这里只负责填内容与转发点击，
// 所以 main.ts 不需要管"什么时候动、动多久"。
// ★ 卡片内容用的是 panel.ts 那个共用函数 miniCourseCardHtml(mi, back)：
//   唯一区别就是右上角图标 —— back=false 是 ✕（关掉详情）、back=true 是 →（回到右 1 / 右 2）。
import { miniCourseCardHtml } from './panel'

export type DetailHooks = {
  /** 点卡片里的知识点（左栏会随之展开显示这个知识点，见 main.ts 的 detail.onSelectNode） */
  onSelectNode(i: number): void
  /** 点右上角图标（✕ 关掉详情 / → 回到右 1 右 2，两种含义由 main.ts 按当前排布定） */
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
