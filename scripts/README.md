# scripts/

## 留在这一层的（仍在用）

| 文件 | 用途 | 什么时候跑 |
|---|---|---|
| `seed-kb.mjs` | 把 `data/*.json` 烘成 `public/kb/**`（给 AI 读的静态镜像） | 改了 `data/*.json` 或 `data/site-kb.json` → `npm run kb` |
| `precompute-layout.ts` | 预计算三维坐标 → `public/layout.json`（体积/耗时最大的一步） | `npm run build` 会自动跑；单独跑 `npm run precompute` |
| `seed-curriculum.mjs` | 从原始大纲生成**初始**课程 / 知识点骨架 | 只在重建数据时用，日常不动 |
| `validate.mjs` | 数据校验（`npm run validate` / `npm run audit`） | 改完 `data/*.json` |
| `granularity.mjs` | 粒度体检（哪些节点过粗/过细） | 数据治理时 |
| `dev-chat-mock.mjs` | `npm run dev` 下的 `/chat` SSE 假流（Vite 插件） | 自动，别手动跑 |

## `archive/`（一次性脚本，已完成使命）

早期分批生成 / 修补文案、迁移字段、审计关系的**一次性**脚本（`gen_desc_*`、`desc2_*`、
`*-audit*`、`_*.mjs` 等，共 92 个）。

它们不是构建链的一部分，也不被任何代码 import；留着只为可追溯（想复现某次批量改写时翻得到）。
**不要再往里加东西**：新的数据加工请写成带 `npm run` 入口的正式脚本，放到上一层。
