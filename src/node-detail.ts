// 左二面板（#nodeDetail）：点知识点时，从**左一底下**向右滑出来的第二级，
// 专门展示该知识点的相关内容（学科 / 所属课程 / 前置 / 下游 / 同课程 / 关联，都可点着切换）。
// ★ 完全仿照右二（detail.ts）：显隐与滑动**全在 CSS**（body.is-node-detail），
//   这里只负责填内容 + 转发点击，所以 main.ts 不需要管"什么时候动、动多久"。
import { COURSES, DISC_HEX, NODE_COURSES, NODE_DISC, NODES, disciplineNameOf } from './data'
import { R_COURSE, R_DOWN, R_RELATED, R_UP } from './graph'

export type NodeDetailHooks = {
  /** 点任一相关知识点（切到该节点的聚焦视图） */
  onSelectNode(i: number): void
  /** 点「所属课程」里的课程名 */
  onSelectCourse(ci: number): void
  /** 点 ✕（与 Esc 一致：取消选中） */
  onClose(): void
}

export type NodeDetail = {
  /** 换一个知识点的内容（状态没变时也调用 —— 没有重建动画，只是换文字） */
  showNode(i: number, roles: Uint8Array | null): void
}

/** 每一类相关项最多列这么多（其余用「…还有 N 个」带过，免得面板被几十个 chip 淹没） */
const MAX_REL = 24

export function createNodeDetail(hooks: NodeDetailHooks): NodeDetail {
  const el = document.getElementById('nodeDetail')!

  /**
   * ★ 左二的高度关系（用户要求）：**与左一那栏等高** —— 两者是并列的"同一级栏"，
   *   所以在实测量到 #panelBody（左一那张毛玻璃卡）的上边缘后对齐它，下边缘本来就一致。
   *   左一的头部（Logo）高度是变量，所以不写死。
   */
  function alignTop(): void {
    const pb = document.getElementById('panelBody')
    if (!pb) return
    const r = pb.getBoundingClientRect()
    if (r.height > 0) el.style.top = `${Math.round(r.top)}px`
  }
  alignTop()
  window.addEventListener('resize', alignTop)

  el.addEventListener('click', e => {
    const t = e.target as HTMLElement
    if (t.closest('.close')) return hooks.onClose()
    const c = t.closest<HTMLElement>('[data-course]')
    if (c) return hooks.onSelectCourse(Number(c.dataset.course))
    const n = t.closest<HTMLElement>('[data-node]')
    if (n) return hooks.onSelectNode(Number(n.dataset.node))
  })

  /** 一组可点的知识点 chip：色点用它的第一个专业类颜色（与左栏列表里的点一致） */
  function chips(list: number[]): string {
    const head = list
      .slice(0, MAX_REL)
      .map(
        i =>
          `<span class="tag link" data-node="${i}"><i class="sw" style="background:${DISC_HEX[NODE_DISC[i]]}"></i>${NODES[i].name}</span>`,
      )
    const rest = list.length - head.length
    if (rest > 0) head.push(`<span class="tag rest">…还有 ${rest} 个</span>`)
    return head.join('')
  }

  /** 一小节（带小标题 + 个数）；空组整节不画 */
  function section(title: string, list: number[]): string {
    if (!list.length) return ''
    return `<div class="ltitle">${title} · ${list.length}</div><div class="tags">${chips(list)}</div>`
  }

  return {
    showNode(i, roles) {
      const n = NODES[i]
      // roles 是"选中本点后每个节点的角色"（见 graph.ts 的 rolesOf），按它分组最省事
      const up: number[] = []
      const down: number[] = []
      const same: number[] = []
      const rel: number[] = []
      if (roles) {
        for (let k = 0; k < roles.length; k++) {
          const r = roles[k]
          if (r === R_UP) up.push(k)
          else if (r === R_DOWN) down.push(k)
          else if (r === R_COURSE) same.push(k)
          else if (r === R_RELATED) rel.push(k)
        }
      }
      const courses = NODE_COURSES[i]
        .map(ci => `<span class="tag link" data-course="${ci}">${COURSES[ci].name}</span>`)
        .join('')
      el.innerHTML = `
        <span class="close">✕</span>
        <h2>${n.name}</h2>
        <div class="en">${n.nameEn}</div>
        <div class="tags">${n.tags.map(t => `<span class="tag">${t}</span>`).join('')}</div>
        <div class="row">学科：${n.disciplines.map(disciplineNameOf).join(' / ')}</div>
        <div class="ltitle">所属课程</div>
        <div class="tags">${courses}</div>
        <div class="counts">
          前置：<b>${up.length}</b> 个 · 下游：<b>${down.length}</b> 个<br/>
          同课程：<b>${same.length}</b> 个${rel.length ? ` · 关联：<b>${rel.length}</b> 个` : ''}
        </div>
        ${section('前置（要先学会）', up)}
        ${section('下游（学会后能到）', down)}
        ${section('同课程知识点', same)}
        ${section('关联知识点', rel)}
        <div class="note">点任一知识点可切换 · 点 ✕ 或 Esc 取消</div>
      `
      el.scrollTop = 0
      alignTop()
    },
  }
}
