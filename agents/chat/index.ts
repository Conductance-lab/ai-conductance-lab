/**
 * 后端：EdgeOne Pages 的 AI Agent（deepagents framework）。
 *   · 目录约定：`agents/<路由名>/index.ts` → POST `/<路由名>`；
 *   · 环境变量（都在 EdgeOne 控制台配好，前端不接触 Key）：
 *       AI_GATEWAY_BASE_URL / AI_GATEWAY_API_KEY / AI_GATEWAY_MODEL / SYSTEM_PROMPT
 *   · 与 docs-conductance-lab 用的是**同一套中转方案与同一个网关密钥**，
 *     所以这里的日志前缀、SSE 事件名（text_delta / ping / error_message / [DONE]）
 *     都与那边保持一致 —— 前端只认这套协议。
 */
import { createLogger, sseEvent, createSSEResponse, corsResponse, streamChat } from '../_shared'
import type { ChatMessage } from '../_shared'
import { resolveModelName } from '../_model'
import { buildCatalog, buildSiteBrief, bumpAiFetch, loadKb } from '../_kb'

const logger = createLogger('aiclass-chat')

/** 保留最近多少轮消息（user+assistant） */
const MAX_HISTORY = 20

/**
 * 会话历史放在进程内存里（与 docs 项目一致）。
 * EdgeOne 会把同一个 conversation_id 的请求路由到同一个 worker 实例，
 * 所以内存足够串起一轮对话；换实例就相当于重新开始。
 */
const _history = new Map<string, ChatMessage[]>()

type PageContext = { title?: string; content?: string }

/**
 * 系统提示词：讲清"这是什么、怎么用、知识范围"。
 * 线上可以用环境变量 SYSTEM_PROMPT 覆盖（与 docs 项目同一个开关名）。
 */
function buildSystemPrompt(
  env: Record<string, string | undefined>,
  pageContext?: PageContext,
  catalog?: string,
  siteBrief?: string,
): string {
  let prompt =
    env.SYSTEM_PROMPT ||
    [
      '你是 AICLASS.CENTER 的 AI 助教。AICLASS.CENTER 是一座面向 AI 教学而构建的人类知识树：',
      '学科 → 课程 → 知识点三层，用前置、延伸、关联把这些节点连成一张可被机器读取的关系网。',
      '你的任务：帮访问者找到该学什么、按什么顺序学、某个知识点在整棵树里的位置。',
      '要求：用中文回答；语言简洁准确，适合初学者；能落到具体学科 / 课程 / 知识点名称上；',
      '如果用户问的是如何使用本站，直接说明"把 AICLASS.CENTER 交给你的 AI 即可开始学习"。',
    ].join('')

  // ① 站点说明（这是什么 / 怎么用 / 常见问答）—— 回答“这网站能干什么”时的依据
  if (siteBrief) {
    prompt += '\n\n---\n## 本站知识库（AICLASS.CENTER 自身）\n' + siteBrief
  }

  // ② 真实目录（防止模型编造课程名）
  if (catalog) {
    prompt +=
      '\n\n---\n## 知识库目录（真实存在的内容，只可引用这里出现的名称）\n' +
      catalog +
      '\n\n需要某个课程/知识点的具体内容时，可按索引里给出的接口取：' +
      '`/api/kb?kind=course&id=<课程id>`、`/api/kb?kind=node&id=<知识点id>`、`/api/kb?q=<关键词>`。'
  } else {
    prompt += '\n\n（知识库目录暂时不可用；不确定的课程名不要编造，改为引导用户去左侧目录查看。）'
  }

  if (pageContext && (pageContext.title || pageContext.content)) {
    prompt += '\n\n---\n## 用户当前正在看的内容\n'
    if (pageContext.title) prompt += `**标题:** ${pageContext.title}\n`
    if (pageContext.content) prompt += `**内容:**\n${pageContext.content.slice(0, 6000)}\n`
    prompt += '\n请优先结合上面这段上下文回答；它描述的就是用户此刻在页面上选中的那块知识。'
  }

  return prompt
}

export async function onRequest(context: any) {
  if (context.request.method === 'OPTIONS') return corsResponse()

  const env: Record<string, string | undefined> = context.env ?? process.env ?? {}
  const body = context.request.body ?? {}
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  const pageContext: PageContext | undefined = body.pageContext

  if (!message) return corsResponse({ error: "'message' is required" }, 400)

  const signal: AbortSignal | undefined = context.request.signal
  const conversationId: string = body.conversation_id || context.conversation_id || ''
  const model = resolveModelName(env)
  const baseURL = env.AI_GATEWAY_BASE_URL || ''
  const apiKey = env.AI_GATEWAY_API_KEY || ''

  // ★ 先读知识库：① 站点说明 + 真实目录塞进 system prompt；② 给「AI 访问次数」KV 计数 +1
  const origin: string = new URL(context.request.url).origin
  const [kbIndex, siteDoc] = await Promise.all([
    loadKb(env, origin, 'kb:index', '/kb/index.json'),
    loadKb(env, origin, 'kb:site', '/kb/site.json'),
  ])
  const catalog = buildCatalog(kbIndex)
  const siteBrief = buildSiteBrief(siteDoc)
  if (kbIndex || siteDoc) await bumpAiFetch(env)

  const systemPrompt = buildSystemPrompt(env, pageContext, catalog, siteBrief)

  if (!_history.has(conversationId)) _history.set(conversationId, [])
  const history = _history.get(conversationId)!
  history.push({ role: 'user', content: message })
  while (history.length > MAX_HISTORY) history.shift()

  logger.log(`[request] cid=${conversationId}, model=${model}, msg="${message.slice(0, 80)}"`)

  async function* generate(sig?: AbortSignal): AsyncGenerator<string> {
    let lastPing = Date.now()
    try {
      // ★ 配置缺失时给一句人话，而不是让 fetch('' + '/chat/completions') 报 "Failed to fetch"
      if (!baseURL || !apiKey) {
        throw new Error(
          'AI 网关未配置：请在 EdgeOne 项目的环境变量里设置 AI_GATEWAY_BASE_URL / AI_GATEWAY_API_KEY' +
            '（另可选 AI_GATEWAY_MODEL，默认 zai/glm-4-flash-250414）',
        )
      }
      const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt }, ...history]
      let assistantText = ''

      for await (const delta of streamChat(baseURL, apiKey, model, messages, undefined, sig)) {
        // 每 5s 发一次心跳，避免网关把长回答的空档判定成断连
        if (Date.now() - lastPing > 5000) {
          yield sseEvent({ type: 'ping', ts: Date.now() })
          lastPing = Date.now()
        }
        if (delta.type === 'text' && delta.text) {
          assistantText += delta.text
          yield sseEvent({ type: 'text_delta', delta: delta.text })
        }
      }

      if (assistantText) {
        history.push({ role: 'assistant', content: assistantText })
        while (history.length > MAX_HISTORY) history.shift()
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || sig?.aborted) {
        // 客户端主动断开：什么都不做
      } else {
        logger.error('[stream] error:', err?.message || err)
        yield sseEvent({ type: 'error_message', content: err?.message || 'An error occurred' })
      }
    }
    yield 'data: [DONE]\n\n'
  }

  return createSSEResponse(generate, signal)
}
