/**
 * 本地开发用的 `/chat` 模拟中间件（只在 `npm run dev` 生效，build 会跳过）。
 *
 * /chat  —— 线上是 EdgeOne Pages 的 AI Agent（agents/chat/index.ts），Vite dev server 里没有函数运行时。
 *           这里挂一个中间件回 **SSE 假流**，让前端的流式解析、打字效果、错误分支都能在本地验证。
 *
 * 知识库没有本地模拟：`public/kb/**` 是**静态文件**，Vite 直接把 public 目录当根目录伺服，
 * 所以 `/kb/index.json`、`/kb/course/<id>.json` 这些路径在 dev 下和线上完全一致 ——
 * 这也正是"把站点交给 AI 就能用"的那套取数方式（见 docs/kb.md）。
 *
 * ⚠ 这不是"本地假回答"的产品逻辑（那套已经按要求删干净了）——
 *   它只在开发环境存在，且回复内容明确标注是 mock。
 *   想连真接口：设置 VITE_CHAT_URL=<线上域名>/chat，前端就不走这里了。
 *
 * @returns {import('vite').Plugin}
 */
export function devChatMock() {
  return {
    name: 'dev-chat-mock',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/chat', (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'Method Not Allowed' }))
          return
        }

        let body = ''
        req.on('data', (c) => (body += c.toString()))
        req.on('end', () => {
          let message = ''
          let ctxTitle = ''
          let site = ''
          try {
            const parsed = JSON.parse(body || '{}')
            message = typeof parsed.message === 'string' ? parsed.message : ''
            ctxTitle = parsed.pageContext?.title || ''
            site = parsed.siteContext?.site || ''
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Invalid JSON body' }))
            return
          }
          if (!message) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: "'message' is required" }))
            return
          }

          const reply =
            `（本地 mock · 线上由 EdgeOne AI Agent 回答）\n` +
            `收到问题：「${message}」\n` +
            (site ? `站点上下文：${site}\n` : '') +
            (ctxTitle ? `当前上下文：${ctxTitle}\n` : '') +
            `\n数据链路是通的：前端 POST /chat → SSE text_delta 增量，逐字显示正常。\n` +
            `部署到 EdgeOne 后，这里会换成网关（AI_GATEWAY_BASE_URL / AI_GATEWAY_API_KEY）返回的真实回答。`

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
            'Access-Control-Allow-Origin': '*',
          })

          // 分小片发，模拟真实模型的打字节奏（每片 8 个字左右）
          let pos = 0
          const tick = () => {
            if (pos >= reply.length) {
              res.write('data: [DONE]\n\n')
              res.end()
              return
            }
            const end = Math.min(pos + 8, reply.length)
            res.write(`data: ${JSON.stringify({ type: 'text_delta', delta: reply.slice(pos, end) })}\n\n`)
            pos = end
            setTimeout(tick, 24)
          }
          tick()
        })
      })
    },
  }
}
