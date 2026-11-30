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
import { buildCatalog, buildScopeBrief, buildSiteBrief, readKb } from '../_kb'

const logger = createLogger('aiclass-chat')

/**
 * 网关配置（**最简形态**：三个环境变量，缺了就用默认值）：
 *   AI_GATEWAY_BASE_URL  必填，例：https://ai-gateway.edgeone.link/v1
 *   AI_GATEWAY_API_KEY   必填
 *   AI_GATEWAY_MODEL     可选，默认下面的常量
 * ⚠ 海外部署时智谱（zai/*）调不通（网关回 502 provider_error），
 *   换个在控制台里已开通的 provider 即可，只需改这个环境变量。
 */
const DEFAULT_MODEL = 'zai/glm-4-flash-250414'

/** 给用户看的唯一一句错误文案（细节只进日志，不回给前端）
 *  ⚠ 与前端 src/sidebar.ts / src/ask.ts 的两处保持同一句。 */
const FAIL_TEXT = 'AI 暂时没能回答，请稍后再试'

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
 * 前端随每次提问附加的「网站情况」（src/siteContext.ts 组装）。
 * 都是站点自报的公开信息，逐项做类型/长度兜底 —— 它会被拼进 prompt，不能信任任意长文本。
 */
type SiteContext = {
  site?: string
  origin?: string
  url?: string
  layout?: string
  view?: string
  focus?: string | null
  kb?: { disciplines?: number; courses?: number; nodes?: number }
}

const clip = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '')

/**
 * 把「网站情况」摊平成 prompt 的一节。
 * ★ 只放**服务端推断不出来**的实时信息（地址 / 布局 / 当前模式 / 规模）；
 *   "这网站是什么、怎么用" 那种静态文案在 site.json → buildSiteBrief / buildScopeBrief 里，
 *   两边分工明确，改文案不用动代码。
 */
function buildSiteContextText(ctx?: SiteContext): string {
  if (!ctx) return ''
  const out: string[] = []
  if (ctx.site) out.push(`- 站点名称：${clip(ctx.site, 60)}`)
  if (ctx.origin) out.push(`- 对外地址：${clip(ctx.origin, 200)}（下面所有接口都挂在这个域下）`)
  if (ctx.url) out.push(`- 用户此刻打开的页面：${clip(ctx.url, 300)}`)
  if (ctx.layout === 'portrait') out.push('- 当前布局：竖屏（底部三个圆钮 = 知识架构 / 详细文本 / AI 星芒）')
  else if (ctx.layout === 'landscape') out.push('- 当前布局：横屏（左侧知识架构栏 + 右侧详情栏）')
  if (ctx.view) out.push(`- 三维视图模式：${clip(ctx.view, 30)}`)
  const kb = ctx.kb
  if (kb) {
    out.push(
      `- 知识库规模：${kb.disciplines ?? '?'} 个学科、${kb.courses ?? '?'} 门课程、${kb.nodes ?? '?'} 个知识点`,
    )
  }
  return out.join('\n')
}

/**
 * 默认角色设定（可用环境变量 SYSTEM_PROMPT 整段覆盖）。
 * ★ 这里只写"你是谁、边界在哪、越界怎么说"，具体的事实与接口清单都来自
 *   data/site-kb.json（`assistant` / `howToUse` / `faq`）—— 改内容改 JSON，别改这里。
 */
const DEFAULT_ROLE = [
  '你是 AICLASS.CENTER 的站内助手（页面右上角/底部星芒里那个提问框）。',
  'AICLASS.CENTER 是**电导实验室（Conductance Lab）旗下**的一个子项目，',
  '对外地址 ai.conductance-lab.xyz，内容重点在**嵌入式系统与电子设计竞赛（电赛）**方向，',
  '同时收录完整的 12 个学科门类。',
  '',
  '**你的职责只有一个：讲解这个知识库本身** —— 它是什么、怎么组织、收录了什么、该怎么用，',
  '以及怎么把它接到用户自己的 AI 上。',
  '',
  '**不属于你的职责：** 讲解具体学科知识、推导公式、做题、批改、替用户排详细学习计划。',
  '用户若要这些，用一句话说明「站内助手只讲解知识库概况与用法」，',
  '然后把「把你的 AI 指向 AICLASS.CENTER（ai.conductance-lab.xyz），它读 /kb/index.json 就能把整棵树拿走」这条路讲清楚 —— 深入的推理交给外部 AI，不要硬答。',
  '',
  '**默认取向：** 用户没说明方向时，优先从**嵌入式 / 单片机 / 电子设计竞赛**相关的学科与课程讲起',
  '（电子信息类、电气类、仪器类、自动化类，以及「单片机原理与嵌入式系统」这类课程），',
  '再说明整棵树还有哪些门类。',
  '',
  '**硬规矩：** 只能用下面目录里真实出现的学科 / 课程 / 知识点名称，不许编造；',
  '问的东西不在知识库里就直说没有，并给出最接近的一个。中文回答，短、准、可直接照做。',
].join('\n')

/**
 * 系统提示词 = 六段拼装，每段来源单一：
 *   ① 角色与边界（DEFAULT_ROLE / env.SYSTEM_PROMPT）
 *   ② 职责边界与"交给外部 AI"的说法（site.json → assistant）
 *   ③ 本站知识库说明（site.json → summary / layers / howToUse / faq）
 *   ④ 本次请求附加的网站情况（前端 siteContext，实时）
 *   ⑤ 真实目录（index.json → catalog，防编造）
 *   ⑥ 用户当前看的内容（前端 pageContext）
 *
 * ★ 导出只为自检（本地拼一遍看结构），运行时不从外部调用。
 */
export function buildSystemPrompt(
  env: Record<string, string | undefined>,
  pageContext?: PageContext,
  catalog?: string,
  siteBrief?: string,
  scopeBrief?: string,
  siteCtxText?: string,
): string {  let prompt = env.SYSTEM_PROMPT || DEFAULT_ROLE

  // ② 职责边界（越界时怎么把人交给外部 AI）—— 放在最前面，优先级最高
  if (scopeBrief) {
    prompt += '\n\n---\n## 你的职责边界（优先于你的默认习惯）\n' + scopeBrief
  }

  // ③ 站点说明（这是什么 / 怎么用 / 常见问答）—— 回答“这网站能干什么”时的依据
  if (siteBrief) {
    prompt += '\n\n---\n## 本站知识库（AICLASS.CENTER · 电导实验室旗下）\n' + siteBrief
  }

  // ④ 本次请求附加的网站情况（实时）
  if (siteCtxText) {
    prompt +=
      '\n\n---\n## 本次请求附加的网站情况（前端实时上报，回答"在哪用、怎么用"时以它为准）\n' +
      siteCtxText
  }

  // ⑤ 真实目录（防止模型编造课程名）
  if (catalog) {
    prompt +=
      '\n\n---\n## 知识库目录（真实存在的内容，只可引用这里出现的名称）\n' +
      catalog +
      '\n\n需要某个课程/知识点的具体内容时，让用户把 AI 指向本站即可（静态文件，无鉴权）：' +
      '`/kb/index.json` → `/kb/course/<课程id>.json` → `/kb/node/<分片号>.json`。'
  } else {
    prompt += '\n\n（知识库目录暂时不可用；不确定的课程名不要编造，改为引导用户去左侧目录查看。）'
  }

  // ⑥ 当前页面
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
  /** 前端附加的「网站情况」（见 src/siteContext.ts）；缺了也不报错，只是少一节上下文 */
  const siteContext: SiteContext | undefined = body.siteContext

  if (!message) return corsResponse({ error: "'message' is required" }, 400)

  const signal: AbortSignal | undefined = context.request.signal
  const conversationId: string = body.conversation_id || context.conversation_id || ''
  const model = env.AI_GATEWAY_MODEL || DEFAULT_MODEL
  const baseURL = env.AI_GATEWAY_BASE_URL || ''
  const apiKey = env.AI_GATEWAY_API_KEY || ''

  // ★ 读知识库：站点说明 + 真实目录塞进 system prompt（纯静态文件，一次 fetch）
  const origin: string = new URL(context.request.url).origin
  const [kbIndex, siteDoc] = await Promise.all([
    readKb(origin, '/kb/index.json'),
    readKb(origin, '/kb/site.json'),
  ])
  const catalog = buildCatalog(kbIndex)
  const siteBrief = buildSiteBrief(siteDoc)
  const scopeBrief = buildScopeBrief(siteDoc)

  const systemPrompt = buildSystemPrompt(
    env,
    pageContext,
    catalog,
    siteBrief,
    scopeBrief,
    buildSiteContextText(siteContext),
  )

  if (!_history.has(conversationId)) _history.set(conversationId, [])
  const history = _history.get(conversationId)!
  history.push({ role: 'user', content: message })
  while (history.length > MAX_HISTORY) history.shift()

  logger.log(`[request] cid=${conversationId}, model=${model}, msg="${message.slice(0, 80)}"`)

  async function* generate(sig?: AbortSignal): AsyncGenerator<string> {
    let lastPing = Date.now()
    try {
      // 配置缺失 / 网关报错：细节只进日志，前端只收到 FAIL_TEXT 一句话
      if (!baseURL || !apiKey) {
        logger.error('[config] AI_GATEWAY_BASE_URL / AI_GATEWAY_API_KEY 未配置')
        yield sseEvent({ type: 'error_message', content: FAIL_TEXT })
        yield 'data: [DONE]\n\n'
        return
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
        yield sseEvent({ type: 'error_message', content: FAIL_TEXT })
      }
    }
    yield 'data: [DONE]\n\n'
  }

  return createSSEResponse(generate, signal)
}
