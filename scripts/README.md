# scripts/

## 构建链上的（`npm run` 会用到）

| 文件 | 用途 | 什么时候跑 |
|---|---|---|
| `seed-kb.mjs` | 把 `data/*.json` 烘成 `public/kb/**`（给 AI 读的静态镜像） | 改了 `data/*.json` 或 `data/site-kb.json` → `npm run kb` |
| `precompute-layout.ts` | 预计算三维坐标 → `public/layout.json` | `npm run build` 自动跑；单独跑 `npm run precompute` |
| `dev-chat-mock.mjs` | `npm run dev` 下的 `/chat` SSE 假流（Vite 插件） | 自动，别手动跑 |
| `validate.mjs` | 数据校验（`npm run validate` / `audit` / `check`） | 改完 `data/*.json` |

## 数据治理工具（手动，按需）

| 文件 | 用途 |
|---|---|
| `seed-curriculum.mjs` | 从原始大纲生成**初始**骨架（只在重建数据时用） |
| `granularity.mjs` / `granularity-rules.mjs` | 粒度体检：哪些节点过粗 / 过细 |
| `structure-audit.mjs` / `link-audit.mjs` / `course-audit.mjs` / `anchor-audit.mjs` / `chain-report.mjs` | 结构 / 关系 / 课程 / 锚点 / 链路审计 |
| `graph-edit.mjs` / `add-edges.mjs` / `demote-edges.mjs` / `restore-edges.mjs` / `reanchor-roots.mjs` | 关系图的批量编辑 |
| `normalize-disciplines.mjs` / `flatten-history.mjs` | 字段规范化 / 历史扁平化 |
| `height-sim.mjs` / `depth-diff.ts` | 高度模拟 / 深度对比实验 |

## `archive/`（一次性脚本，已完成使命）

早期分批生成 / 修补文案的**一次性**脚本（`gen_desc_*`、`desc2_*`、`_*.mjs` 等，共 77 个，
从未入库）。不是构建链的一部分，也不被任何代码 import；留着只为可追溯。

**不要再往里加东西**：新的数据加工请写成带 `npm run` 入口的正式脚本，放到上一层。
