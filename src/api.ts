/**
 * 后端地址：线上部署到 EdgeOne 时全部同域（留空即可）。
 * 本地 `npm run dev` 由 scripts/dev-chat-mock.mjs 在 Vite 里模拟 /chat；
 * 想直连线上，设 `VITE_API_BASE=https://<你的域名>`（或单独用 `VITE_CHAT_URL` 指聊天接口）。
 *
 * ★ 知识库没有“接口”：它就是一包静态 JSON（/kb/**，由 scripts/seed-kb.mjs 烘），
 *   所以这里不再有 kbUrl —— 任何 AI 直接读 `https://<域名>/kb/index.json` 即可。
 */
const env = ((import.meta as any).env ?? {}) as Record<string, string | undefined>

export const API_BASE: string = (env.VITE_API_BASE ?? '').replace(/\/+$/, '')

/** 聊天（SSE 流式回答） */
export const CHAT_URL: string = env.VITE_CHAT_URL || `${API_BASE}/chat`
