const KEY = 'ai_view_count'
const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  Vary: 'Accept, Sec-Fetch-Mode, Sec-Fetch-Dest',
}

const json = (body, status = 200, head = false) =>
  new Response(head ? null : JSON.stringify(body), { status, headers })
const ok = (data, head) => json({ ok: true, data }, 200, head)
const error = (message, status, head) => json({ ok: false, error: message }, status, head)
function storeFor(env) {
  if (typeof env?.aiclass?.get === 'function') return env.aiclass
  return typeof aiclass === 'undefined' ? undefined : aiclass
}

function isTrustedInternal(request, env) {
  const token = env?.KB_INTERNAL_TOKEN ?? globalThis.KB_INTERNAL_TOKEN
  return Boolean(
    token &&
    request.headers.get('x-kb-internal') === '1' &&
    request.headers.get('authorization') === `Bearer ${token}`,
  )
}
const kbUrl = (kind, id) =>
  kind ? `/api/kb?kind=${kind}${id === undefined ? '' : `&id=${encodeURIComponent(id)}`}` : '/api/kb'
const parseCount = (raw) => {
  const count = Number(raw ?? 0)
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid AI counter value')
  return count
}

let pendingWrite = Promise.resolve()

function increment(store) {
  if (typeof store?.get !== 'function' || typeof store?.put !== 'function') return Promise.resolve(false)
  const write = pendingWrite.then(async () => {
    const count = parseCount(await store.get(KEY))
    if (count === Number.MAX_SAFE_INTEGER) return false
    await store.put(KEY, String(count + 1))
    return true
  }).catch(() => false)
  pendingWrite = write
  return write
}

function normalize(value) {
  return value.normalize('NFKC').toLowerCase().trim()
}

async function load(origin, path) {
  try {
    const response = await fetch(new URL(path, origin))
    return response.ok ? await response.json() : null
  } catch {
    return null
  }
}

function search(keyword, table) {
  const query = normalize(keyword)
  const tokens = query.split(/\s+/)
  const matches = []
  for (const [id, name, nameEn, kind, description = '', tags = []] of table) {
    const fields = [id, name, nameEn].map(normalize)
    const joined = fields.join(' ')
    const content = normalize([description, ...tags].join(' '))
    const score = fields.includes(query) ? 0
      : fields.some((field) => field.startsWith(query)) ? 1
      : joined.includes(query) ? 2
      : tokens.every((part) => joined.includes(part)) ? 3
      : content.includes(query) ? 4
      : tokens.every((part) => `${joined} ${content}`.includes(part)) ? 5 : -1
    if (score >= 0) matches.push({ score, id, name, nameEn, kind, link: kbUrl(kind, id) })
  }
  return matches.sort((left, right) => left.score - right.score).slice(0, 40)
    .map(({ score, ...hit }) => hit)
}

async function handle({ request, env }) {
  const { method } = request
  const url = new URL(request.url)
  const query = url.searchParams
  const store = storeFor(env)
  const head = method === 'HEAD'

  if (method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (method !== 'GET' && !head) {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD, OPTIONS' } })
  }
  if (query.get('stats') === '1') {
    try {
      if (!store?.get) return error('AI counter unavailable', 503, head)
      return ok({ [KEY]: parseCount(await store.get(KEY)) }, head)
    } catch {
      return error('AI counter unavailable', 503, head)
    }
  }

  const kind = query.get('kind')?.trim()
  const id = query.get('id')?.trim()
  const keyword = query.get('q')?.trim()
  let response
  if (query.has('q')) {
    if (!keyword || keyword.length > 120) return error('q must contain 1–120 characters', 400, head)
    const table = await load(url.origin, '/kb/search.json')
    if (!Array.isArray(table)) return error('Knowledge search index unavailable', 503, head)
    const hits = search(keyword, table)
    response = json({ ok: true, query: keyword, count: hits.length, hits }, 200, head)
  } else if (kind === 'site' || query.get('about') === '1') {
    const data = await load(url.origin, '/kb/site.json')
    if (!data) return error('Knowledge site document unavailable', 503, head)
    response = ok(data, head)
  } else if (!kind && !id) {
    const data = await load(url.origin, '/kb/index.json')
    if (!data) return error('Knowledge index unavailable', 503, head)
    response = ok(data, head)
  } else {
    if (!id || id.length > 160) return error('A valid kind and id are required', 400, head)
    const path = kind === 'disc' || kind === 'course'
      ? `/kb/${kind}/${encodeURIComponent(id)}.json`
      : null
    let data = path ? await load(url.origin, path) : null
    if (kind === 'node-shard') {
      data = /^\d+$/.test(id) ? await load(url.origin, `/kb/node/${id}.json`) : null
      if (Array.isArray(data)) {
        data = data.map((node) => ({
          ...node,
          links: { self: kbUrl('node', node.id), index: kbUrl() },
        }))
      }
    } else if (kind === 'node') {
      const kbIndex = await load(url.origin, '/kb/index.json')
      const shard = kbIndex?.nodeShard?.[id]
      if (shard !== undefined) {
        const nodes = await load(url.origin, `/kb/node/${shard}.json`)
        const node = Array.isArray(nodes) ? nodes.find((item) => item.id === id) : null
        data = node ? { kind: 'node', ...node, links: { self: kbUrl('node', id), index: kbUrl() } } : null
      }
    } else if (kind !== 'disc' && kind !== 'course') {
      return error('Unknown knowledge resource kind', 400, head)
    }
    if (!data) return error('Knowledge entry not found', 404, head)
    response = ok(data, head)
  }

  if (!head && !isTrustedInternal(request, env)) await increment(store)
  return response
}

export const onRequestGet = handle
export const onRequestHead = handle
export async function onRequestPost({ request, env }) {
  if (!isTrustedInternal(request, env)) return error('Forbidden', 403)
  if (!(await increment(storeFor(env)))) return error('AI counter unavailable', 503)
  return new Response(null, { status: 204, headers })
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers })
}
