import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: { port: 5173 },
  build: {
    // main.ts 用了顶层 await 加载构建期预计算的布局坐标（public/layout.json）。
    // Vite 默认的 target（es2020/chrome87…）不支持 TLA，会直接构建失败。
    // 本项目是 three.js + WebGL2 应用，本来就只有现代浏览器能跑，故提到 es2022。
    target: 'es2022',
  },
})
