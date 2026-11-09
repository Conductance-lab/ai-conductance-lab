import { readFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * 本地开发用的 `/chat` 与 `/api/kb` 模拟中间件（只在 `npm run dev` 生效，build 会跳过）。
 *
 * /chat  —— 线上是 EdgeOne Pages 的 AI Agent（agents/chat/index.ts），Vite dev server 里没有函数运行时。
 *           docs-conductance-lab 用的是同一招：挂一个中间件回 **SSE 假流**，
 *           让前端的流式解析、打字效果、错误分支都能在本地验证。
 * /api/kb —— 线上是 functions/api/kb.js；本地直接读 public/kb/** 镜像（scripts/seed-kb.mjs 烘的），
 *           并在进程内维护"AI 访问次数"，方便验证"每次取数 +1"这条链路。
 *
 * ⚠ 这不是"本地假回答"的产品逻辑（那套已经按要求删干净了）——
 *   它只在开发环境存在，且回复内容明确标注是 mock。
 *   想连真接口：设置 VITE_CHAT_URL=<线上域名>/chat，前端就不走这里了。
 *
 * @returns {import('vite').Plugin}
 */
const fs = { readFile }

export function devChatMock() {
  return {
    name: 'dev-chat-mock',
    apply: 'serve',
    configureServer(server) {
      // ── /api/kb：本地镜像版知识库读取口（线上是 functions/api/kb.js）──
      // 直接读 public/kb/**（scripts/seed-kb.mjs 烘出来的），并维护一个进程内的访问计数，
      // 这样首页的"AI 访问"和 AI 取数链路在本地都能跑通。
      let aiFetch = 0
      const kbRoot = path.join(process.cwd(), 'public', 'kb')
      const readKb = async (rel) => {
        try {
          return JSON.parse(await fs.readFile(path.join(kbRoot, rel), 'utf8'))
        } catch {
          return null
        }
      }
      const sendJson = (res, body, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=UTF-8', 'Access-Control-Allow-Origin': '*' })
        res.end(JSON.stringify(body))
      }

      server.middlewares.use('/api/kb', async (req, res) => {
        const url = new URL(req.url, 'http://localhost')
        const q = url.searchParams
        if (q.get('stats') === '1') return sendJson(res, { ok: true, data: { ai_fetch_count: aiFetch } })

        if (q.get('about') === '1') {
          const site = await readKb('site.json')
          if (!site) return sendJson(res, { ok: false, error: 'run `npm run kb` first' }, 503)
          aiFetch++
          return sendJson(res, { ok: true, data: site })
        }

        const kind = (q.get('kind') || '').trim()
        const id = (q.get('id') || '').trim()
        const keyword = (q.get('q') || '').trim()

        if (keyword) {
          const table = await readKb('search.json')
          if (!table) return sendJson(res, { ok: false, error: 'run `npm run kb` first' }, 503)
          const k = keyword.toLowerCase()
          const hits = table
            .filter(([nid, name, nameEn]) =>
              String(name).toLowerCase().includes(k) || String(nameEn).toLowerCase().includes(k) || String(nid).toLowerCase().includes(k),
            )
            .slice(0, 40)
            .map(([nid, name, nameEn, type]) => ({ kind: type, id: nid, name, nameEn, link: `/api/kb?kind=${type}&id=${nid}` }))
          aiFetch++
          return sendJson(res, { ok: true, query: keyword, count: hits.length, hits })
        }

        if (!kind) {
          const index = await readKb('index.json')
          if (!index) return sendJson(res, { ok: false, error: 'run `npm run kb` first' }, 503)
          aiFetch++
          return sendJson(res, { ok: true, data: index })
        }

        if (kind === 'disc' || kind === 'course') {
          const data = await readKb(`${kind}/${id}.json`)
          if (!data) return sendJson(res, { ok: false, error: `unknown ${kind}: ${id}` }, 404)
          aiFetch++
          return sendJson(res, { ok: true, data })
        }

        if (kind === 'node') {
          const index = await readKb('index.json')
          const shardNo = index?.nodeShard?.[id]
          if (shardNo === undefined) return sendJson(res, { ok: false, error: `unknown node: ${id}` }, 404)
          const shard = await readKb(`node/${shardNo}.json`)
          const node = shard?.find((n) => n.id === id)
          if (!node) return sendJson(res, { ok: false, error: 'node not in shard' }, 500)
          aiFetch++
          return sendJson(res, { ok: true, data: { kind: 'node', ...node, links: { self: `/api/kb?kind=node&id=${id}` } } })
        }

        return sendJson(res, { ok: false, error: `unknown kind: ${kind}` }, 400)
      })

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
          try {
            const parsed = JSON.parse(body || '{}')
            message = typeof parsed.message === 'string' ? parsed.message : ''
            ctxTitle = parsed.pageContext?.title || ''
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
            (ctxTitle ? `当前上下文：${ctxTitle}\n` : '') +
            `\n数据链路是通的：前端 POST /chat → SSE text_delta 增量，逐字显示正常。\n` +
            `部署到 EdgeOne 后，这里会换成网关（AI_GATEWAY_BASE_URL / AI_GATEWAY_API_KEY）返回的真实回答。`

          // 与线上 agents/chat 一致：每回答一次就算一次「AI 访问」
          aiFetch++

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
