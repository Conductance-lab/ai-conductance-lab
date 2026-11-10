/**
 * 文本 → HTML 的**唯一**转义入口。
 *
 * 站内所有面板都是"拼字符串塞 innerHTML"，所以每一个来自数据文件的名称、介绍
 * 都必须先过这里 —— 散在各文件里各写一份 `esc` 是重复代码，也是漏转义的温床。
 *
 * ⚠ 只做这三个替换：站点内容全部由作者录入，不含引号/斜杠的注入面；
 *   真要展示用户输入（AI 回复）也走这两个函数，`lines` 是它允许的唯一格式。
 */
export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 转义 + 换行变 `<br>`（AI 回复正文只支持这一种格式，够用且不会被注入） */
export const lines = (s: string): string => esc(s).replace(/\n/g, '<br>')
