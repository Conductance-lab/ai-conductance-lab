/**
 * 自检接口：`GET /api/diag`
 *
 * 只回答一件线上最常问的事：**AI 网关这一侧到底配了什么、模型能不能用**。
 *   · 只暴露"有没有配"与"模型名"，**永远不返回 key 的值**（连长度都不给）；
 *   · 顺手探一次 `GET {base}/models`，把网关认可的模型列表带回来 ——
 *     如果 AI_GATEWAY_MODEL 没配、代码里的默认模型又已下线，这里能一眼看出来。
 *
 * 用法：浏览器直接打开 https://<你的站点>/api/diag
 */
const CORS = {
  'content-type': 'application/json; charset=UTF-8',
  'Access-Control-Allow-Origin': '*',
  'cache-control': 'no-store',
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS })

export async function onRequestGet(context) {
  const env = context.env ?? {}
  const base = (env.AI_GATEWAY_BASE_URL || '').replace(/\/+$/, '')
  const key = env.AI_GATEWAY_API_KEY || ''
  const model = env.AI_GATEWAY_MODEL || '（未配置，代码默认 zai/glm-4-flash-250414）'

  const out = {
    ok: true,
    gateway: {
      /** 只报"有没有"，不报值 */
      baseUrlConfigured: Boolean(base),
      baseUrlHost: base ? safeHost(base) : null,
      apiKeyConfigured: Boolean(key),
      model,
    },
    modelsProbe: null,
  }

  if (!base || !key) {
    out.ok = false
    out.hint = '缺少 AI_GATEWAY_BASE_URL 或 AI_GATEWAY_API_KEY：去 EdgeOne 项目的「环境变量」里补上'
    return json(out, 200)
  }

  // 探一次 /models：OpenAI 兼容网关基本都支持；失败也只是"探不到"，不影响判断配置
  try {
    const res = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout?.(8000),
    })
    const text = await res.text()
    let ids = null
    try {
      const body = JSON.parse(text)
      ids = (body.data ?? body.models ?? []).map((m) => m.id ?? m.name).filter(Boolean)
    } catch {
      /* 不是 JSON 就不猜 */
    }
    out.modelsProbe = {
      status: res.status,
      /** 网关认可的模型（最多列 60 个，方便对照 AI_GATEWAY_MODEL 是否写错/已下线） */
      models: ids ? ids.slice(0, 60) : null,
      bodySnippet: ids ? null : text.slice(0, 300),
    }
  } catch (err) {
    out.modelsProbe = { error: String(err?.message || err) }
  }

  return json(out)
}

/** 只留 host（把可能带 token 的 query/path 都去掉） */
function safeHost(u) {
  try {
    return new URL(u).host
  } catch {
    return null
  }
}
