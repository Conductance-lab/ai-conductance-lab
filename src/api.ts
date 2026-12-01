/**
 * 后端地址：线上部署到 EdgeOne 时全部同域（留空即可）。
 * 本地 `npm run dev` 由 scripts/dev-chat-mock.mjs 在 Vite 里模拟 /chat；
 * 想直连线上，设 `VITE_API_BASE=https://<你的域名>`（或单独用 `VITE_CHAT_URL` 指聊天接口）。
 *
 * 知识库由 EdgeOne API 提供纯 JSON；本地开发也使用同一路径。
 */
const env = ((import.meta as any).env ?? {}) as Record<string, string | undefined>

export const API_BASE: string = (env.VITE_API_BASE ?? '').replace(/\/+$/, '')

/** 聊天（SSE 流式回答） */
export const CHAT_URL: string = env.VITE_CHAT_URL || `${API_BASE}/chat`
export const KB_URL: string = `${API_BASE}/api/kb`
