/**
 * 与 docs-conductance-lab 共用的中转工具：日志 / SSE 封装 / OpenAI 兼容的流式客户端。
 *   ★ 这份实现是照抄那边（agents/_shared.ts）的，**协议完全一致**：
 *     上游是 OpenAI 兼容的 /chat/completions（stream:true），
 *     下游是 SSE：`data: {"type":"text_delta","delta":"…"}` … `data: [DONE]`。
 *   ⚠ 改这里等于改前后端的契约，改之前先看 front-end（src/ask.ts）的解析逻辑。
 */

export function createLogger(tag: string) {
  const prefix = `[${tag}]`
  return {
    log: (...args: any[]) => console.log(prefix, ...args),
    error: (...args: any[]) => console.error(prefix, ...args),
  }
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, makers-conversation-id, Authorization',
}

export function sseEvent(data: Record<string, any>): string {
  return `data: ${JSON.stringify(data)}\n\n`
}

export function createSSEResponse(
  generator: (signal?: AbortSignal) => AsyncGenerator<string>,
  signal?: AbortSignal,
): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of generator(signal)) {
          if (signal?.aborted) break
          controller.enqueue(encoder.encode(chunk))
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          controller.enqueue(
            encoder.encode(sseEvent({ type: 'error_message', content: err?.message || 'Unknown error' })),
          )
        }
      } finally {
        try {
          controller.close()
        } catch {
          /* 已关闭 */
        }
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...CORS_HEADERS,
    },
  })
}

/** OPTIONS 预检 / 带 CORS 的 JSON 响应 */
export function corsResponse(body?: any, status = 200): Response {
  if (body === undefined) return new Response(null, { status: 204, headers: CORS_HEADERS })
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  })
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | any[]
  tool_call_id?: string
  tool_calls?: any[]
}

export interface StreamDelta {
  type: 'text' | 'tool_call' | 'done'
  text?: string
  toolCall?: { index: number; id: string; name: string; arguments: string }
  finishReason?: string | null
}

/** 调 OpenAI 兼容接口，把流式响应解析成一个个增量 */
export async function* streamChat(
  baseURL: string,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
  tools?: any[],
  signal?: AbortSignal,
): AsyncGenerator<StreamDelta> {
  const url = `${baseURL.replace(/\/+$/, '')}/chat/completions`

  const body: any = { model, messages, stream: true, max_tokens: 8192 }
  if (tools && tools.length > 0) body.tools = tools

  const payload = JSON.stringify(body)
  /**
   * ★ 5xx 重试一次。
   *   网关（或其上游 provider）的网络抖动很常见，实测会直接回
   *   `502 {"error":{"message":"Provider network request failed","type":"provider_error"}}`。
   *   这种错误多数几百毫秒后就正常，不值得让用户看到一条失败气泡。
   *   ⚠ 只重试 5xx：4xx 是配置/请求本身错了（key 失效、模型名写错），重试没意义。
   */
  let res: Response | null = null
  for (let attempt = 1; ; attempt++) {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: payload,
      signal,
    })
    if (res.ok) break

    const text = await res.text().catch(() => '')
    if (res.status >= 500 && attempt < 2 && !signal?.aborted) {
      await new Promise((r) => setTimeout(r, 700))
      continue
    }
    throw new Error(`模型网关 ${res.status}（${model}）：${text.slice(0, 300)}`)
  }

  const reader = res.body?.getReader()
  if (!reader) throw new Error('No response body')

  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split('\n')
    buffer = lines.pop() || ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data: ')) continue
      const payload = trimmed.slice(6)
      if (payload === '[DONE]') {
        yield { type: 'done' }
        return
      }
      try {
        const chunk = JSON.parse(payload)
        const choice = chunk.choices?.[0]
        if (!choice) continue

        const delta = choice.delta
        if (delta?.content) yield { type: 'text', text: delta.content }
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            yield {
              type: 'tool_call',
              toolCall: {
                index: tc.index ?? 0,
                id: tc.id || '',
                name: tc.function?.name || '',
                arguments: tc.function?.arguments || '',
              },
            }
          }
        }
        if (choice.finish_reason) yield { type: 'done', finishReason: choice.finish_reason }
      } catch {
        /* 半包/噪声行，跳过 */
      }
    }
  }
}
