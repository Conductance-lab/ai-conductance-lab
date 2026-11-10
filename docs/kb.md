# 知识库：一包静态 JSON（没有 API）

> 一句话：**把整棵知识树烘成一组静态 JSON 放在站点根下的 `/kb/`，把「AICLASS.CENTER」这个名字交给任何 AI，它自己读完就能加载全部能力。**
>
> 这张页面**没有** `/api` 路由、没有函数、没有鉴权、没有密钥 —— 只有文件。

---

## 1. 为什么这么设计

| 需求 | 做法 |
| --- | --- |
| 门槛尽可能低 | 静态文件，一个 GET 就能拿；不需要注册、SDK 或接口文档 |
| AI 要有"目录"，不能自己编课程名 | `/kb/index.json` 返回**总索引**（12 门类 / 92 学科 / 178 课程 / 2949 知识点）+ 规模统计 |
| AI 要能顺着关系往下走 | 每个对象里都带 `links`，指向下一层文件，跟着 `links` 抓就行 |
| 不能一次吐 2.7 MB | 索引只放"名字 + id + 数量"；正文按 **disc / course / node** 分文件 |
| 一个知识点的正文太大 | 2949 个知识点分成 **12 个分片**（每片 ≤250），索引里有 `nodeShard` 映射表 |
| 要能关键词直达 | `/kb/search.json` 是 `[id, 名称, 英文名, 类型]` 的平表，子串匹配即可 |
| 要知道被 AI 访问了多少次 | 站内聊天每次成功读库会在 KV `page_analytics/ai_fetch_count` +1（外部 AI 读静态文件不计数） |

数据源是仓库里的 `data/*.json`（`disciplines` / `courses` / `nodes` / `edges`），**构建期**烘出静态镜像，运行期只读。

---

## 2. 架构

```mermaid
flowchart LR
  A["data/disciplines.json<br/>courses.json / nodes.json / edges.json"]
  B["scripts/seed-kb.mjs<br/>npm run kb"]
  C["public/kb/**<br/>静态镜像 ≈2.7MB"]
  D["EdgeOne KV 绑定 kb<br/>kb:index / kb:site / kb:disc:* / kb:course:* / kb:node-shard:* / kb:search"]
  F["外部 AI / Agent"]
  G["站内助手 agents/chat<br/>/chat"]

  A --> B --> C
  C -. 可选写入 .-> D
  C -->|"GET /kb/*.json"| F
  D --> G
  C --> G
  F -->|"顺着 links 继续取"| C
```

- **对外**：只有 `public/kb/**` 这些文件，随站点一起部署，CDN 直接伺服。
- **对内**：站内助手（`agents/chat`）也读同一份数据（先 KV 再静态），把「紧凑目录」塞进 system prompt，避免它编造课程名。

---

## 3. 文件清单

| 路径 | 内容 | 大小 |
| --- | --- | --- |
| `/kb/index.json` | 总索引：`counts` / `files` / `groups` / `courses` / `nodeShard` | ~76 KB |
| `/kb/site.json` | 站点说明（这是什么 / 怎么用 / FAQ / 助手职责边界） | ~2 KB |
| `/kb/search.json` | 检索表 `[[id, 名称, 英文名, 'course'\|'node'], …]` | ~204 KB |
| `/kb/disc/<学科代码>.json` | 学科对象，如 `0807.json` | ~1 KB |
| `/kb/course/<课程id>.json` | 课程对象（含教学路线 `outline`） | ~5–18 KB |
| `/kb/node/<0..11>.json` | 知识点分片（数组，≤250 项，含前置/延伸/关联） | ~300 KB |

### 3.1 KV 命名空间 `kb`（可选，只是加速）

| 键 | 值 |
| --- | --- |
| `kb:index` | 总索引对象 |
| `kb:site` | 站点说明 |
| `kb:search` | 检索表 |
| `kb:disc:<学科代码>` | 学科对象 |
| `kb:course:<课程id>` | 课程对象 |
| `kb:node-shard:<0..11>` | 知识点分片 |

没绑 KV 也能用（回落到静态文件）；绑了只是读得更快。

---

## 4. 取数流程（外部 AI 照这个走）

```mermaid
sequenceDiagram
  participant U as 用户
  participant AI as 外部 AI
  participant KB as /kb/*.json

  U->>AI: 去读 AICLASS.CENTER
  AI->>KB: GET /kb/index.json
  KB-->>AI: counts + files + nodeShard
  AI->>KB: GET /kb/course/mcu.json（按 links 或索引里的 id）
  KB-->>AI: 知识点清单 + outline（教学路线）
  AI->>KB: GET /kb/node/3.json（按 nodeShard 找到分片）
  KB-->>AI: 该分片数组，按 id 找到目标知识点
  AI-->>U: 排好的学习路线 / 概念讲解
```

**四条规则**

1. 入口只有一个：`/kb/index.json`；
2. 只跟着 `links` 走，不要猜路径；
3. 知识点是**分片数组**：先查 `index.json` 的 `nodeShard[id]` 得到分片号，再在该数组里按 `id` 找；
4. 全部只读、无鉴权、无参数校验，出错只有 404。

---

## 5. 数据结构

### 5.1 `index.json`

```jsonc
{
  "kind": "index",
  "schema": "aiclass-kb/1",
  "site": "AICLASS.CENTER",
  "about": "人类知识树：学科 → 课程 → 知识点三层…把 AICLASS.CENTER 交给你的 AI 即可加载全部能力…",
  "counts": { "groups": 12, "disciplines": 92, "courses": 178, "nodes": 2949 },
  "files": {
    "index": "/kb/index.json",
    "about": "/kb/site.json",
    "search": "/kb/search.json",
    "disc": "/kb/disc/<学科代码>.json",
    "course": "/kb/course/<课程id>.json",
    "node": "/kb/node/<分片号>.json"
  },
  "groups": [ { "code": "01", "name": "哲学", "disciplines": [ { "id": "0101", "name": "哲学类" } ] } ],
  "courses": [ { "id": "mcu", "name": "单片机原理", "stage": "本科", "disciplines": [...], "nodes": 27 } ],
  "nodeShard": { "bus_timing": 3, "...": 0 }
}
```

### 5.2 `course/<id>.json`

```jsonc
{
  "kind": "course",
  "id": "mcu",
  "name": "单片机原理",
  "desc": "…",
  "disciplines": [ { "id": "0807", "name": "电子信息类" } ],
  "prereqCourses": [ { "id": "cs_programming", "name": "程序设计基础" } ],
  "counts": { "nodes": 27 },
  "outline": [ { "stage": 0, "nodes": ["bus_timing", "mcu_gpio"] } ],
  "nodes": [ { "id": "bus_timing", "name": "总线时序", "desc": "…", "pre": [...], "next": [...] } ],
  "links": {
    "self": "/kb/course/mcu.json",
    "disc": ["/kb/disc/0807.json"],
    "node": ["/kb/node/3.json"]
  }
}
```

### 5.3 `node/<n>.json`

数组，每项：

```jsonc
{
  "id": "bus_timing",
  "name": "总线时序",
  "nameEn": "Bus Timing",
  "desc": "…",
  "disciplines": [ { "id": "0807", "name": "电子信息类" } ],
  "courses": [ { "id": "mcu", "name": "单片机原理" } ],
  "tags": ["硬件"],
  "pre": [ { "id": "...", "name": "..." } ],
  "next": [ ... ],
  "rel": [ ... ]
}
```

### 5.4 `disc/<code>.json`

```jsonc
{
  "kind": "disc", "id": "0807", "name": "电子信息类", "group": "工学",
  "counts": { "courses": 3, "nodes": 120 },
  "courses": [ { "id": "mcu", "name": "单片机原理", "stage": "本科", "nodes": 27 } ],
  "links": { "self": "/kb/disc/0807.json", "index": "/kb/index.json" }
}
```

---

## 6. 构建与更新

```bash
npm run kb          # data/*.json → public/kb/**
npm run build       # 顺带把 public/kb 拷进 dist
```

> `npm run kb` **不在** `npm run build` 里自动跑：只有改了 `data/*.json` 或 `data/site-kb.json` 才需要手动重烘一次。
> 想让某个外部 AI 看到最新内容，重新部署即可（文件会随之更新）。

---

## 7. 明确不做的事

- **不做** `/api/kb` 之类的服务端路由：静态文件已经够用，少一层就少一处故障。
- **不做** 分页参数、鉴权、限流：内容是公开知识，分片本身就是分页。
- **不做** GraphQL / RPC：AI 读平 JSON 的可靠性最高。
- **不做** 站内助手的"知识问答"：见 `data/site-kb.json` 的 `assistant` —— 站内只讲概况与用法，深入推理交给外部 AI。
