/**
 * ★ 站点图标（favicon）= 站内七色环本身。
 *
 * 为什么要在运行时**用同一组颜色现画**，而不是往 public/ 里放一个写死顺序的 svg：
 *   页面上三处七色环（底部星芒 / 顶部搜索钮 / 提问条确定钮）的颜色顺序来自
 *   `--ring`（由 `paintThemeColors` 从底盘七个根色注入）。那个顺序是**数据与布局决定的**，
 *   一旦数据变了、写死在 svg 里的顺序就对不上了 —— 之前的做法就是硬编码，两次都漂了。
 *   所以这里只保留一份来源：`paintThemeColors(colors)` 拿到 colors 后同时做两件事 ——
 *   写 `--ring`，并把 favicon 重画成同一个序列。以后无论顺序怎么变，两者永远一致。
 *
 * 画法：SVG 没有 conic-gradient，用 7 段 stroke-dasharray 圆弧拼一圈。
 *
 * ⚠★ 起始角必须与 CSS **一模一样**：页面里三处环都是
 *     `conic-gradient(from -90deg, var(--ring))`
 *   —— `from -90deg` 的起点是**钟面 9 点方向**（不是 12 点，0deg 才是 12 点）。
 *   SVG 的 <circle> 路径从 3 点方向顺时针走，所以这里要 `rotate(180)` 把它搬到 9 点。
 *   之前写的是 `rotate(-90)`（起点搬到 12 点），于是图标整体比页面里的环偏了 90°，
 *   看上去就是“顺序不一样”。改 CSS 的 `from` 时，这个 180 要跟着改（180 = -from）。
 *
 * ⚠ `public/favicon.svg` 仍然保留：给**不执行 JS** 的抓取器 / 首帧兜底用（顺序是烘出来的快照）。
 */
const R = 42
const STROKE = 13
const C = 2 * Math.PI * R

/** 把 7 个颜色画成一张环状 SVG（data URI），并挂到 link[rel=icon] 上 */
export function paintFavicon(colors: string[]): void {
  if (!colors.length) return
  const n = colors.length
  const seg = C / n
  const arcs = colors
    .map(
      (c, i) =>
        `<circle cx="50" cy="50" r="${R}" stroke="${c}" stroke-dasharray="${seg.toFixed(4)} ${(C - seg).toFixed(4)}" stroke-dashoffset="${(-i * seg).toFixed(4)}"/>`,
    )
    .join('')
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">` +
    // ★ 不画底色圆：图标中间（环心）与四角都保持**透明**，让标签页/系统的背景透上来。
    //   以前铺了一个 #0a1220 的实心圆，结果深色模式下看不出环、浅色模式下变成一块黑饼。
    `<g transform="rotate(180 50 50)" fill="none" stroke-width="${STROKE}">${arcs}</g>` +
    `</svg>`

  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) {
    link = document.createElement('link')
    link.rel = 'icon'
    document.head.appendChild(link)
  }
  link.type = 'image/svg+xml'
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`
}
