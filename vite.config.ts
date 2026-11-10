import { defineConfig } from 'vite'
import { devChatMock } from './scripts/dev-chat-mock.mjs'

export default defineConfig({
  base: './',
  server: { port: 5173 },
  plugins: [
    // 只在 dev 生效：拦 POST /chat 回一段 SSE 假流（线上是 EdgeOne 的 AI Agent）
    devChatMock(),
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
