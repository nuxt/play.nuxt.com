// An image, font, media file, stylesheet or script from another host for a preview, as
// GET /api/proxy?url=<url>: the same bytes, from this origin. The preview Service Worker
// (public/preview-sw.js) fetches here, in browsers without COEP: credentialless, what a
// preview loads from a host that sends neither Cross-Origin-Resource-Policy nor CORS,
// which COEP: require-corp would block. Nothing a preview loads is known ahead, so there
// is no allowlist of hosts. What keeps it from being an open proxy for the rest of the web:
// only a same-origin fetch() gets an answer, which a page on another site cannot make and a
// navigation is not, so it cannot hotlink through it or open a proxied page as a document
// of this origin (its answers are sandboxed and never sniffed either); loopback and private
// addresses are refused at every redirect; and an answer stops at MAX_BYTES.
const MAX_BYTES = 20 * 1024 * 1024
const MAX_REDIRECTS = 5
const FORWARDED = ['accept', 'range', 'user-agent']
const KEPT = ['content-type', 'content-range', 'accept-ranges', 'last-modified', 'etag']

export default defineEventHandler(async (event) => {
  if (getRequestHeader(event, 'sec-fetch-site') !== 'same-origin' || getRequestHeader(event, 'sec-fetch-dest') !== 'empty') {
    throw createError({ statusCode: 403, statusMessage: 'Only the playground\'s preview fetches through this proxy' })
  }
  let url = target(getQuery(event).url)
  const headers = Object.fromEntries(FORWARDED.flatMap(name => getRequestHeader(event, name) ? [[name, getRequestHeader(event, name)!]] : []))
  let upstream: Response
  for (let redirects = 0; ; redirects++) {
    upstream = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(15_000) })
      .catch(() => { throw createError({ statusCode: 502, statusMessage: `Could not reach ${url.host}` }) })
    const location = upstream.headers.get('location')
    if (upstream.status < 300 || upstream.status >= 400 || !location) break
    if (redirects === MAX_REDIRECTS) throw createError({ statusCode: 502, statusMessage: 'Too many redirects' })
    url = target(new URL(location, url).href)
  }
  if (Number(upstream.headers.get('content-length')) > MAX_BYTES) {
    await upstream.body?.cancel()
    throw createError({ statusCode: 413, statusMessage: `Larger than ${MAX_BYTES / 1024 / 1024} MB` })
  }

  const out = new Headers({
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': 'default-src \'none\'; sandbox',
    'X-Content-Type-Options': 'nosniff',
    // Vercel's CDN keeps one copy for the Service Worker's requests: a request from
    // anywhere else misses it and is refused above.
    'Vary': 'Sec-Fetch-Site, Sec-Fetch-Dest',
    'Cache-Control': upstream.status === 200 && !/no-store|no-cache|private/.test(upstream.headers.get('cache-control') ?? '')
      ? 'public, max-age=3600, s-maxage=3600'
      : 'no-store'
  })
  for (const name of KEPT) {
    const value = upstream.headers.get(name)
    if (value) out.set(name, value)
  }
  // fetch() hands over the body decoded, so a compressed answer's length is not its own.
  if (!upstream.headers.has('content-encoding') && upstream.headers.has('content-length')) out.set('content-length', upstream.headers.get('content-length')!)
  let sent = 0
  const body = upstream.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      sent += chunk.byteLength
      if (sent > MAX_BYTES) controller.error(new Error(`Larger than ${MAX_BYTES} bytes`))
      else controller.enqueue(chunk)
    }
  }))
  return new Response(body, { status: upstream.status, statusText: upstream.statusText, headers: out })
})

function target(value: unknown) {
  let url: URL
  try {
    url = new URL(String(value))
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Pass ?url=<http or https URL>' })
  }
  if (!/^https?:$/.test(url.protocol) || isPrivate(url.hostname)) {
    throw createError({ statusCode: 400, statusMessage: `Not proxied: ${url.protocol}//${url.host}` })
  }
  return url
}

// The URL parser has already turned every IPv4 spelling (2130706433, 0x7f.1) into dotted
// decimal. An IPv6 literal is refused whole: no image host a preview loads is one.
function isPrivate(host: string) {
  if (host === 'localhost' || /\.(localhost|local|internal)$/.test(host) || host.startsWith('[')) return true
  const ip = host.match(/^(\d+)\.(\d+)\.\d+\.\d+$/)
  if (!ip) return false
  const [a, b] = [Number(ip[1]), Number(ip[2])]
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
}
