export const HUMAN_PATH = '/human/'
export const KB_PATH = '/api/kb'

const machinePaths = new Set([KB_PATH, '/llms.txt', '/robots.txt', '/sitemap.xml', '/chat'])
const publicFiles = new Set(['/favicon.svg', '/layout.json', '/logo/conductance-lab.png'])

export function isDocumentRequest(headers) {
  const mode = headers.get('sec-fetch-mode')
  if (mode) return mode === 'navigate'
  const dest = headers.get('sec-fetch-dest')
  if (dest === 'document' || dest === 'iframe' || dest === 'frame') return true
  return (headers.get('accept') ?? '').split(',').some((item) => /^(text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(item.trim()))
}

export function siteRoute(request, dev = false, internalToken = '') {
  if (request.method !== 'GET' && request.method !== 'HEAD') return 'pass'
  const path = new URL(request.url).pathname
  if (path === HUMAN_PATH) return 'human'
  if (path.startsWith('/kb/')) return 'pass'
  if (publicFiles.has(path) || path.startsWith('/assets/')) return 'pass'
  if (dev && /^(?:\/@(?:vite|fs|id)\/|\/src\/|\/data\/|\/node_modules\/)/.test(path)) return 'pass'
  if (machinePaths.has(path)) return 'pass'
  return 'redirect'
}
