// 课程详情卡（右栏的第二级面板 #detail）。
//   · body.is-pair   → 从课程清单底下向左滑出，停在清单左边（场景 A）
//   · body.is-detail → 滑到**右 1 的位置**、真实课程清单向右滑出（场景 B / C 的双状态）
// 显隐/位移**全在 CSS**（靠 body 类），本模块只负责：填内容 + 转发两个点击 +
// 实测顶部对齐。所以 sidebar.ts 不需要管"什么时候动、动多久"。
// ★ 内容用的是 panel.ts 的 miniCourseCardHtml(mi, back)（全项目一份）：
//   唯一区别是右上角图标 —— back=false 是 ✕（关掉详情）、back=true 是 →（回到右 1 右 2）。
import { miniCourseCardHtml } from './panel'

export type DetailHooks = {
  /** 点卡里的知识点 —— sidebar.ts 会切到该知识点并展开左栏（场景 B） */
  onSelectNode(i: number): void
  /** 点右上角图标（✕ 关掉卡 / → 回到右 1 右 2，具体含义由 sidebar.ts 按当前排布决定） */
  onClose(): void
}

export type DetailPanel = {
  /**
   * 换一门课的内容（同一排布下换课只是换文字，没有重建动画）。
   * back = true 时右上角画成 →（占着右 1 位、可以"返回"回并列排布）。
   */
  showMini(mi: number, back?: boolean): void
  /** 只换右上角的 ✕ / →（布局变化时用，**不重画整张卡**，否则滚动位置与选中都丢了） */
  setBack(back: boolean): void
}

export function createDetail(hooks: DetailHooks): DetailPanel {
  const el = document.getElementById('detail')!

  /**
   * ★ 高度关系（用户要求）：**不与右栏等高**，而是从属于课程清单 ——
   *   上边缘对齐「课程列表的第一张卡」，下边缘与右栏一致。
   *   这样一眼就能看出它是列表的第二级，而不是与清单平级的整栏。
   *   右栏内部尺寸会随内容变（徽标 / 页签高度），所以不写死 top，实测一次对齐。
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
