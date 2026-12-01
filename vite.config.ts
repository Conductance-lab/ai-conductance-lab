import { defineConfig, type Plugin } from 'vite'
import { devChatMock } from './scripts/dev-chat-mock.mjs'

/**
 * ★ 把构建出来的主样式表**内联进 HTML**，去掉那个 `<link rel="stylesheet">`。
 *
 *   外链样式表是**渲染阻塞**的：浏览器要等它下载完并解析完，才肯画第一帧 ——
 *   可开屏的七色环和文字全靠 index.html 里的内联样式，本来早就该画出来了。
 *   少这一个请求，首绘就从"HTML + 一次额外 RTT"提前到"HTML 解析完"那一刻，
 *   也就是用户说的"白屏/空屏很久"少掉一大块。
 *
 *   代价：HTML 变大约 7KB（gzip 后），且样式不再单独缓存。
 *   HTML 本来就不缓存（每次部署都变），样式表又没改过（没有 url() 引用），所以这个交换很划算。
 */
function inlineCss(): Plugin {
  return {
    name: 'inline-css',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle
        if (!bundle) return html
        return html.replace(/<link\s+rel="stylesheet"([^>]*?)href="([^"]+)"([^>]*?)>/g, (tag, pre, href, post) => {
          // href 形如 `./assets/index-xxxx.css`（base: './'），bundle 的键是 `assets/index-xxxx.css`
          const key = href.replace(/^\.?\//, '')
          const chunk = bundle[key]
          if (!chunk || !('source' in chunk)) return tag
          const css = typeof chunk.source === 'string' ? chunk.source : new TextDecoder().decode(chunk.source)
          if (css.includes('</style')) return tag // 万一样式里真出现闭合标签，就老老实实外链
          delete bundle[key] // 已经内联，不再需要这个文件
          return `<style>${css}</style>`
        })
      },
    },
  }
}

export default defineConfig({
  base: '/',
  server: { port: 5173 },
  plugins: [
    // 只在 dev 生效：拦 POST /chat 回一段 SSE 假流（线上是 EdgeOne 的 AI Agent）
    devChatMock(),
    {
      name: 'dev-site-routes',
      apply: 'serve',
      configureServer(server) {
        const counter = new Map()
        const kv = {
          get: async (key) => counter.get(key) ?? null,
          put: async (key, value) => counter.set(key, value),
        }
        server.middlewares.use(async (req, res, next) => {
          const requestHeaders = new Headers()
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') requestHeaders.set(key, value)
            else if (Array.isArray(value)) requestHeaders.set(key, value.join(', '))
          }
          const incoming = new Request(`http://${req.headers.host || 'localhost'}${req.url || '/'}`, {
            method: req.method,
            headers: requestHeaders,
          })
          const { siteRoute, HUMAN_PATH } = await import('./shared/routes.mjs')
          const action = siteRoute(incoming, true, 'local-development-only')
          if (action === 'redirect') {
            res.statusCode = 302
            res.setHeader('Location', HUMAN_PATH)
            res.setHeader('Cache-Control', 'no-store')
            return res.end()
          }
          if ((req.url || '').split('?')[0] === '/api/kb') {
            const handlers = await import('./edge-functions/api/kb.js')
            const body = []
            for await (const chunk of req) body.push(chunk)
            const request = new Request(incoming.url, {
              method: req.method,
              headers: requestHeaders,
              body: body.length ? Buffer.concat(body) : undefined,
            })
            const handler = req.method === 'OPTIONS'
              ? handlers.onRequestOptions
              : req.method === 'HEAD'
                ? handlers.onRequestHead
                : req.method === 'POST'
                  ? handlers.onRequestPost
                  : handlers.onRequestGet
            const response = await handler({
              request,
              env: { aiclass: kv, KB_INTERNAL_TOKEN: 'local-development-only' },
            })
            res.writeHead(response.status, Object.fromEntries(response.headers))
            res.end(Buffer.from(await response.arrayBuffer()))
            return
          }
          if (action === 'pass') return next()
          req.url = '/index.html'
          next()
        })
      },
    },
    inlineCss(),
  ],
  build: {
    // main.ts 用了顶层 await 加载构建期预计算的布局坐标（public/layout.json）。
    // Vite 默认的 target（es2020/chrome87…）不支持 TLA，会直接构建失败。
    // 本项目是 three.js + WebGL2 应用，本来就只有现代浏览器能跑，故提到 es2022。
    target: 'es2022',
    rollupOptions: {
      output: {
        /**
         * ★ 手动分包：把 three.js 和数据分开。
         *   · three 几乎不随内容更新 → 单独成块后浏览器 / CDN 能长期命中缓存；
         *   · data（学科 / 课程 / 知识点 JSON）改一次就变 → 只有它换 hash。
         *   不这么做的话两者会挤在同一个 2MB 的块里，改一条文案全员重下。
         */
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three'
          if (id.includes('/data/') && id.endsWith('.json')) return 'kb-data'
          return undefined
        },
      },
    },
  },
})
