# 知识库 API（面向 AI 的取数口）

> 一句话：**把整棵知识树烘成一组 JSON，用一套固定的 URL 交给 AI 读取；AI 每真正取一次数据，KV 里的 `ai_fetch_count` 就 +1。**

---

## 1. 为什么这么设计

| 需求 | 做法 |
| --- | --- |
| AI 要有"目录"，不能自己编课程名 | `/api/kb` 返回**总索引**（12 门类 / 92 学科 / 178 课程 / 2949 知识点） |
| AI 要能顺着关系往下走 | 每个对象里都带 `links`，指向下一层，AI 只要跟着 `links` 抓就行 |
| 不能一次吐 2.7 MB | 索引只放"名字 + id + 数量"，正文按 **disc / course / node** 分片取 |
| 一个知识点的正文太大 | 2949 个知识点分成 **12 个分片**（每片 ≤250），索引里有 `nodeShard` 映射表 |
| 要能关键词直达 | `/api/kb?q=` 子串检索课程 + 知识点，结果直接带 `link` |
| 要知道被 AI 访问了多少次 | 每次成功取数 → `page_analytics` KV 里 `ai_fetch_count` +1 |

数据源是仓库里的 `data/*.json`（`disciplines` / `courses` / `nodes` / `edges`），**构建期**烘出静态镜像，运行期只读。

---

## 2. 架构

```mermaid
flowchart LR
  A["data/disciplines.json<br/>courses.json / nodes.json / edges.json"]
  B["scripts/seed-kb.mjs<br/>npm run kb"]
  C["public/kb/**<br/>静态镜像 2.7MB"]
  D["EdgeOne KV 绑定 kb<br/>kb:index / kb:disc:* / kb:course:* / kb:node-shard:* / kb:search"]
  E["GET /api/kb<br/>functions/api/kb.js"]
  F["AI / Agent"]
  G["EdgeOne KV 绑定 page_analytics<br/>ai_fetch_count"]

  A --> B --> C
  C -. seed 时可选写入 .-> D
  C --> E
  D --> E
  E -->|"取数成功 +1"| G
  E --> F
  F -->|"顺着 links 继续取"| E
```

**读路径**：先 KV（`kb:*`），KV 没有或报错 → 回落到同域静态文件 `/kb/*.json`。
所以**没配 KV 也能用**，配了 KV 只是更快、且能脱离静态站点更新。

---

## 3. 存储结构

### 3.1 KV 命名空间 `kb`（知识库内容）

| 键 | 值 | 大小 |
| --- | --- | --- |
| `kb:index` | 总索引对象 | 76.5 KB |
| `kb:site` | 站点说明（这是什么 / 怎么用 / FAQ） | 1.3 KB |
| `kb:search` | 检索表 `[[id, name, nameEn, kind], …]` | 203.8 KB |
| `kb:disc:<学科代码>` | 学科对象，如 `kb:disc:0807` | ~1 KB |
| `kb:course:<课程 id>` | 课程对象，如 `kb:course:mcu` | ~10 KB |
| `kb:node-shard:<0..11>` | 知识点分片（数组，≤250 项） | ~300 KB |

静态回退路径与键名一一对应：`/kb/index.json`、`/kb/site.json`、`/kb/search.json`、`/kb/disc/<id>.json`、`/kb/course/<id>.json`、`/kb/node/<n>.json`。

> 值一律存**字符串**（`JSON.stringify`），读的时候 `JSON.parse`。这是 docs 项目里 KV 的既有用法，保持一致。

### 3.2 KV 命名空间 `page_analytics`（计数）

| 键 | 含义 |
| --- | --- |
| `ai_fetch_count` | AI 累计访问知识库次数（**扁平数字字符串**，如 `"1239"`） |
| `docs_view_count` | （docs 项目在用，同一个 namespace，互不干扰） |

读 → `Number(await store.get(key)) || 0` → `await store.put(key, String(next))`。

> ⚠ 读-改-写**不是原子**的。这是个展示用计数，高并发下偶尔少记一两次可以接受；不要把它当计费数据。
> ⚠ `?stats=1` **只读不自增** —— 否则首页每刷新一次就把自己刷高 1。

---

## 4. 接口

所有接口都是 `GET`，返回 `{ ok: true, ... }` 或 `{ ok: false, error }`，带 `Access-Control-Allow-Origin: *` 和 `cache-control: no-store`。

| 请求 | 说明 |
| --- | --- |
| `GET /api/kb` | 总索引 |
| `GET /api/kb?about=1` | **站点说明**：这是什么、怎么用、FAQ（AI 的“最短上下文”） |
| `GET /api/kb?kind=disc&id=0807` | 学科：课程清单 + 数量 |
| `GET /api/kb?kind=course&id=mcu` | 课程：知识点 + **教学路线 `outline`** |
| `GET /api/kb?kind=node&id=<nodeId>` | 知识点：前置 / 延伸 / 关联 / 所属课程 |
| `GET /api/kb?q=单片机` | 检索（≤40 条，每条带 `link`） |
| `GET /api/kb?stats=1` | 只读：当前 `ai_fetch_count` |

### 4.1 总索引

```json
{
  "ok": true,
  "data": {
    "kind": "index",
    "schema": "aiclass-kb/1",
    "site": "AICLASS.CENTER",
    "about": "人类知识树：学科 → 课程 → 知识点三层…",
    "counts": { "groups": 12, "disciplines": 92, "courses": 178, "nodes": 2949 },
    "endpoints": {
      "index": "/api/kb",
      "about": "/api/kb?about=1",
      "disc": "/api/kb?kind=disc&id=<学科代码>",
      "course": "/api/kb?kind=course&id=<课程 id>",
      "node": "/api/kb?kind=node&id=<知识点 id>",
      "search": "/api/kb?q=<关键词>",
      "stats": "/api/kb?stats=1"
    },
    "groups": [
      { "code": "01", "name": "哲学", "disciplines": [{ "id": "0101", "name": "哲学类" }] }
    ],
    "courses": [
      { "id": "math_primary", "name": "小学数学", "stage": "primary",
        "disciplines": [{ "id": "0701", "name": "数学类" }], "nodes": 40 }
    ],
    "nodeShard": { "<nodeId>": 0 }
  }
}
```

`endpoints` 这段是**给 AI 看的说明书**：它拿到索引就知道下一步该拼什么 URL。

### 4.2 课程（含教学路线）

```json
{
  "ok": true,
  "data": {
    "kind": "course",
    "id": "mcu",
    "name": "微机原理与接口技术",
    "outline": [
      { "stage": 0, "nodes": [{ "id": "cpu_basic", "name": "CPU 结构" }] },
      { "stage": 1, "nodes": [{ "id": "bus_timing", "name": "总线时序" }] }
    ],
    "nodes": [
      {
        "id": "bus_timing",
        "name": "总线时序",
        "desc": "……",
        "pre": [{ "id": "cpu_basic", "name": "CPU 结构" }],
        "next": [],
        "links": { "self": "/api/kb?kind=node&id=bus_timing" }
      }
    ],
    "links": { "disc": "/api/kb?kind=disc&id=0807" }
  }
}
```

`outline` 是按**课程内部前置依赖**做的拓扑分层：stage 0 = 没有课内前置，stage 1 = 依赖 stage 0 …… 这就是"这门课该按什么顺序讲"。

### 4.3 知识点

```json
{
  "ok": true,
  "data": {
    "kind": "node",
    "id": "bus_timing",
    "name": "总线时序",
    "nameEn": "",
    "desc": "……",
    "pre":  [{ "id": "...", "name": "..." }],
    "next": [{ "id": "...", "name": "..." }],
    "rel":  [{ "id": "...", "name": "..." }],
    "courses": [{ "id": "mcu", "name": "微机原理与接口技术" }],
    "links": { "self": "/api/kb?kind=node&id=bus_timing" }
  }
}
```

查找时先 `index.nodeShard[id]` 拿分片号，再取 `kb:node-shard:<n>` 在里面找 —— 两跳，避免每次扫 2949 条。

### 4.4 检索

```json
{
  "ok": true,
  "query": "单片机",
  "count": 6,
  "hits": [
    { "kind": "course", "id": "mcu_stm32", "name": "STM32 单片机原理",
      "nameEn": "", "link": "/api/kb?kind=course&id=mcu_stm32" }
  ]
}
```

### 4.5 站点说明（`?about=1`）

“这个网站是什么、怎么用、都有什么” 的**最短上下文**，源码是手写的 `data/site-kb.json`，
`npm run kb` 时把统计数填进去生成 `public/kb/site.json`：

```json
{
  "ok": true,
  "data": {
    "name": "AICLASS.CENTER",
    "tagline": "一座为 AI 教学而构建的知识世界。",
    "summary": "……",
    "layers": [{ "name": "学科", "desc": "…" }, { "name": "课程", "desc": "…" }, { "name": "知识点", "desc": "…" }],
    "relations": { "前置": "…", "延伸": "…", "关联": "…" },
    "howToUse": ["…"],
    "faq": [{ "q": "如何使用这个知识库？", "a": "…" }, { "q": "这里都有哪些内容？", "a": "…" }],
    "notes": ["回答时优先引用真实存在的名称，不要编造"],
    "counts": { "groups": 12, "disciplines": 92, "courses": 178, "nodes": 2949 }
  }
}
```

`agents/_kb.ts` 的 `buildSiteBrief()` 把这份文档拼成 system prompt 的“本站知识库”一节，
所以本地 `/chat` 助教能直接回答那两个默认问题，而不是泛泛而谈。

---

## 5. AI 的取数流程

```mermaid
sequenceDiagram
  participant AI
  participant KB as /api/kb
  AI->>KB: GET /api/kb
  KB-->>AI: 索引（counts + groups + courses + endpoints）
  Note over AI: 从索引里找出候选学科/课程
  AI->>KB: GET /api/kb?kind=course&id=mcu
  KB-->>AI: 课程 + outline + 节点清单
  AI->>KB: GET /api/kb?kind=node&id=bus_timing
  KB-->>AI: 前置 / 延伸 / 关联
  Note over AI: 沿 links 继续，或换 ?q= 直接搜
```

推荐的三条路径：

1. **"我想学 X"** → 索引 → 匹配课程 → `kind=course` → 读 `outline` 给出学习顺序。
2. **"X 是什么 / 为什么先学它"** → `?q=X` → 命中 `link` → `kind=node` → 看 `pre` / `next`。
3. **"这里都有什么"** → 索引的 `groups` + `counts` 直接回答，不必再取数。
4. **"这是什么东西 / 怎么用"** → `?about=1`（站点说明：定位 / 三层结构 / 怎么用 / FAQ）。

**计数规则**：上面每一次成功的取数（索引、about、disc、course、node、search）+1；`?stats=1` 不算。
当 `/chat` 的 AI 助教也读了一次知识库（把站点说明 + 目录塞进 system prompt），同样 +1 —— 见 `agents/_kb.ts` 的 `bumpAiFetch()`。

---

## 6. 生成与部署

```bash
npm run kb     # 读 data/*.json → 写 public/kb/**
npm run build  # 内含 kb 之前需先手动跑一次；public/kb 会随 dist 一起发布
```

产物：

```
public/kb/
  index.json          76.5 KB
  site.json            1.3 KB
  search.json        203.8 KB
  disc/               92 个
  course/            178 个
  node/               12 个分片
  ───────────────────────────
  合计                2.72 MB
```

**要不要写进 KV？** 两种都行：

- **不写**：`/api/kb` 走同域静态回退，零运维，随构建更新。
- **写**：`kb:index` / `kb:search` / `kb:disc:*` / `kb:course:*` / `kb:node-shard:*`，读得更快，且改数据不用重新部署。

EdgeOne 控制台需要绑两个 KV：`kb`（知识库内容）与 `page_analytics`（计数）。

---

## 7. 与 docs-conductance-lab 保持一致的地方

| 项 | 取值 |
| --- | --- |
| KV bind 的获取方式 | 先 `env.<name>`，再 `eval(<name>)` 全局兜底 |
| KV 值的形态 | 扁平字符串，`Number(...) || 0` 兜底 |
| 计数写法 | `get` → `+1` → `put(String(next))`，失败吞掉不影响主流程 |
| 函数形态 | `functions/<path>.js` 导出 `onRequestGet/Post/Options` |
| AI 中转 | `AI_GATEWAY_BASE_URL` / `AI_GATEWAY_API_KEY` / `AI_GATEWAY_MODEL`，SSE 协议 `text_delta` / `ping` / `error_message` / `[DONE]` |
