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
  const url = new URL(context.request.url)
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
      /** 完整 base URL（公开地址，不含密钥）；用它比对两个项目是否一字不差（比如有没有 /v1） */
      baseUrl: base || null,
      apiKeyConfigured: Boolean(key),
      /**
       * ★ 密钥**指纹**：只给长度与前 12 位 sha256，永远不返回明文。
       *   和另一个项目比一下就知道"是不是同一把 key"（不同项目的环境变量最容易出错）。
       */
      apiKeyLength: key ? key.length : 0,
      apiKeySha256: key ? (await sha256Hex(key)).slice(0, 12) : null,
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

  // ★ `?probe=1`：用当前配置**直连网关**发两次最小请求（stream / 非 stream），
  //   把网关的原始状态码与响应体前 300 字带回来。
  //   这是区分「流式通道坏了」还是「模型/上游整体不可用」的唯一办法 —— 只花 1 个 token。
  if (url?.searchParams?.get('probe') === '1') {
    out.probe = {
      stream: await rawCall(base, key, model, true),
      plain: await rawCall(base, key, model, false),
    }
  }

  // ★ `?models=1`：从**边缘函数内部**逐个探候选模型，看是"只有这个模型不行"还是"整条上游都不行"。
  //   只允许白名单里的 id（不开放给公网当代理用），每个只花 1 个 token。
  //   一次最多 4 个（边缘函数有超时，4×6s 封顶）。
  if (url?.searchParams?.get('models') === '1') {
    const want = (url.searchParams.get('list') || '').split(',').map((s) => s.trim()).filter(Boolean)
    const picked = (want.length ? want : CANDIDATE_MODELS).filter((m) => CANDIDATE_MODELS.includes(m)).slice(0, 4)
    out.modelProbe = []
    for (const m of picked) out.modelProbe.push({ model: m, ...(await rawCall(base, key, m, false)) })
  }

  // ★ `?reach=1`：从**边缘函数内部**测各个上游域名能不能连通（不需要 key）。
  //   背景：本机调网关 200、边缘调网关 502 provider_error，唯一变量是"出口位置"。
  //   如果这里 open.bigmodel.cn 超时/报错，就坐实了"边缘出口摸不到智谱"。
  if (url?.searchParams?.get('reach') === '1') {
    out.reach = []
    for (const h of REACH_HOSTS) out.reach.push({ host: h, ...(await reach(h)) })
  }

  // ★ `?badkey=1`：故意用一把**无效** key 调同一接口。
  //   若返回 401 auth_failed → 说明边缘函数发出去的 key 是**真的被网关看到了**（鉴权正常）；
  //   若同样返回 502 provider_error → 说明网关根本没校验我们的 key（边缘直连被改走项目默认凭据），
  //   那就必须在控制台给这个项目绑定 zai 的模型密钥。
  if (url?.searchParams?.get('badkey') === '1') {
    out.badKeyProbe = await rawCall(base, 'sk-invalid-diag-probe-0000', model, false)
  }

  // ★ `?ua=1`：同一份配置、同一个模型，只改 `User-Agent` 重试 3 次。
  //   边缘函数默认 UA 是 `undici`，浏览器/curl 则不是 —— 如果 UA 不同结果不同，
  //   就说明网关按调用方 UA/客户端类型做了分流（边缘内部直连走的是另一条路）。
  if (url?.searchParams?.get('ua') === '1') {
    out.uaProbe = []
    for (const v of UA_VARIANTS) {
      out.uaProbe.push({ name: v.name, ...(await rawCall(base, key, model, false, v.headers)) })
    }
  }

  return json(out)
}

/** 可达性探测目标：网关本身 + 两家上游官方域名（用于定位是不是出网问题） */
const REACH_HOSTS = ['https://ai-gateway.edgeone.link/v1/models', 'https://open.bigmodel.cn/', 'https://api.deepseek.com/']

/** 只用一次 GET 看能不能建连（不需要 key，也不关心业务状态码） */
async function reach(h) {
  const t0 = Date.now()
  try {
    const res = await fetch(h, { signal: AbortSignal.timeout?.(6000) })
    return { status: res.status, ms: Date.now() - t0 }
  } catch (err) {
    return { error: String(err?.message || err), ms: Date.now() - t0 }
  }
}

/** 用不同客户端身份复测网关（只是换个 UA，请求体/模型/key 完全一致） */
const UA_VARIANTS = [
  { name: 'undici-default', headers: {} },
  { name: 'curl', headers: { 'User-Agent': 'curl/8.5.0', Accept: '*/*' } },
  {
    name: 'browser',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: '*/*',
      Origin: 'https://aiclass.center',
    },
  },
]

/** 候选模型（只用于自检探测；不在白名单里的 id 不会被调用） */
const CANDIDATE_MODELS = [
  'zai/glm-4-flash-250414',
  'zai/glm-4.5-flash',
  'zai/glm-4-flash',
  'zai/glm-4-air',
  'zai/glm-4-plus',
  'deepseek/deepseek-chat',
  'deepseek/deepseek-v3',
  'qwen/qwen-turbo',
  'qwen/qwen-plus',
  'hunyuan/hunyuan-lite',
  'hunyuan/hunyuan-turbos-latest',
  'moonshot/kimi-k2-0711-preview',
]

/** 直连网关发一个最小请求，返回状态与响应片段（失败也只返回信息，不抛） */
async function rawCall(base, key, model, stream, extraHeaders = {}) {
  const t0 = Date.now()
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...extraHeaders },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 1,
        stream,
      }),
      signal: AbortSignal.timeout?.(20000),
    })
    const text = await res.text()
    return { status: res.status, ms: Date.now() - t0, body: text.slice(0, 300) }
  } catch (err) {
    return { error: String(err?.message || err), ms: Date.now() - t0 }
  }
}

/** 只留 host（把可能带 token 的 query/path 都去掉） */
function safeHost(u) {
  try {
    return new URL(u).host
  } catch {
    return null
  }
}

/** 密钥指纹：sha256 前 12 位（不可逆，仅用于比对是不是同一把 key） */
async function sha256Hex(s) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return 'unavailable'
  }
}
