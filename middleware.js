export function middleware(context) {
  const { request, next, redirect, rewrite } = context
  const url = new URL(request.url)
  const path = url.pathname
  if (request.method !== 'GET' && request.method !== 'HEAD') return next()
  if (
    path === '/favicon.svg' || path === '/layout.json' || path.startsWith('/assets/') ||
    path.startsWith('/logo/') || path.startsWith('/kb/') ||
    path === '/api/kb' || path === '/chat' || path === '/llms.txt' || path === '/robots.txt'
  ) {
    return next()
  }
  if (path === '/human/') {
    return rewrite('/index.html')
  }

  const redirectUrl = new URL('/human/', request.url)
  redirectUrl.search = url.search
  return redirect(redirectUrl.toString(), 302)
}
