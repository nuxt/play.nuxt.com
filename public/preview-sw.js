// The playground's Service Worker: the SDK's (/sw.js, copied from @vivari/core),
// with three changes.
//
// A page in a preview that navigates a frame to a root path, such as Nuxt DevTools'
// panel at /__devtools/, or the preview frame reloading itself at the bare path its
// router shows, reached the playground's own server: the SDK routes a root-path
// request into the VM by the preview that made it, but lets every navigation outside
// /preview/<port>/ go to the network. The frame then showed the playground inside
// itself. Such a navigation is now redirected to the same path under the preview
// (see intoPreview).
//
// And a preview popped out into its own tab. When nuxt dev stops,
// Vite's client reloads that tab, and the kernel answers with a plain-text "No
// server listening on port 3000" (502). That page has no script, so the tab stayed
// on it once nuxt dev was back. A tab's navigation that gets it now gets a page that
// says so and reloads itself once the port answers again. The preview iframe is left
// alone: the playground covers and reloads it itself.
//
// And a preview's images, media, stylesheets and scripts from other hosts. The SDK
// serves previews with COEP: require-corp, which blocks every such no-cors response that
// sends no Cross-Origin-Resource-Policy: most image hosts send none. Where the browser
// keeps a frame cross-origin isolated with COEP: credentialless (Chromium and Firefox,
// which the page checks with PROBE_PATH), previews get that instead, and those requests
// go out without cookies. Elsewhere (Safari and every iOS browser, which read the value
// as no policy and then refuse the frame) this worker fetches them itself: with CORS
// when the host allows it, else through the playground's /api/proxy, and answers with
// CORP added.
const PROBE_PATH = '/__coep-credentialless'
const CONFIG_CACHE = 'play-config'
const CREDENTIALLESS_KEY = 'https://play.config/coep-credentialless'
let credentialless = false
const restored = caches.open(CONFIG_CACHE)
  .then(cache => cache.match(CREDENTIALLESS_KEY))
  .then(async (hit) => { if (hit) credentialless = await hit.json() === true })
  .catch(() => {})
addEventListener('message', (event) => {
  if (event.data?.type !== 'play-coep-credentialless') return
  credentialless = event.data.supported === true
  event.waitUntil(caches.open(CONFIG_CACHE)
    .then(cache => cache.put(CREDENTIALLESS_KEY, new Response(JSON.stringify(credentialless))))
    .catch(() => {}))
})

const addListener = self.addEventListener.bind(self)
self.addEventListener = (type, listener, options) => addListener(type, type !== 'fetch'
  ? listener
  : (event) => {
      const { request } = event
      const url = new URL(request.url)
      if (request.mode === 'navigate' && url.pathname === PROBE_PATH) {
        return event.respondWith(new Response('<!doctype html><title>credentialless</title>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cross-Origin-Embedder-Policy': 'credentialless', 'Cross-Origin-Resource-Policy': 'same-origin' }
        }))
      }
      // Until the stored answer is read, a revived worker takes such a request too: it
      // answers it the same way in every browser.
      if (!credentialless && request.method === 'GET' && request.mode === 'no-cors' && url.origin !== self.location.origin && /^https?:$/.test(url.protocol)) {
        return event.respondWith(foreign(event))
      }
      const into = request.mode === 'navigate' && intoPreview(request)
      if (into) {
        // Not Response.redirect(): WebKit refuses a redirect into a frame of a COEP
        // page unless the 302 carries COEP itself, as the SDK's own redirect does.
        return event.respondWith(new Response(null, {
          status: 302,
          headers: { 'Location': into, 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' }
        }))
      }
      const tab = request.mode === 'navigate' && request.destination === 'document'
      const preview = url.pathname.includes('/preview/')
      if (tab || preview) {
        const respondWith = event.respondWith.bind(event)
        Object.defineProperty(event, 'respondWith', {
          value: response => respondWith(Promise.resolve(response)
            .then(r => tab ? stopped(r).then(r => withColorModeSync(r, request)) : r)
            .then(r => preview ? embedder(r) : r))
        })
      }
      return listener(event)
    }, options)
importScripts('/sw.js')

// The app's color mode, kept the same in the playground's preview and the tabs popped
// out of it (app/colormode.ts). A tab's page gets a script that applies what the
// playground sends and sends what its app changes itself; the playground passes that
// on to its preview and its other tabs. They go where the SDK sends a tab's ws/SSE
// frames, by the same routing: the playground's to its own tabs, a tab's to the
// playground it came from. These two helpers are outside the SDK's API: recheck them
// when @vivari/core changes.
self.addEventListener('message', (event) => {
  if (event.data?.type !== COLOR_MODE || typeof event.data.preference !== 'string') return
  const message = { type: COLOR_MODE, preference: event.data.preference }
  const source = event.source
  const fromTab = source && (frameKernel.has(source.id) || source.url.includes('/preview/'))
  event.waitUntil(fromTab ? forwardOutboundFrame(message, source.id) : broadcastInboundFrame(message, source?.id))
})
const COLOR_MODE = 'playground-color-mode'

// The page also marks its tab as a preview's, for the playground's boot guard in
// nuxt.config.ts: the app's router rewrites the tab's URL to the bare path, so a
// reload of the tab asks for the playground's page, which then goes back into the preview.
async function withColorModeSync(response, request) {
  const port = new URL(request.url).pathname.match(/^\/preview\/(\d+)(?:\/|$)/)?.[1]
  if (!port || !response.headers.get('Content-Type')?.includes('text/html')) return response
  const html = await response.text()
  const script = `<script>sessionStorage.setItem('play-preview-tab', '${port}');(${colorModeSync})(${JSON.stringify(COLOR_MODE)})</script>`
  const headers = new Headers(response.headers)
  headers.delete('Content-Length')
  return new Response(/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + script) : script + html, { status: response.status, statusText: response.statusText, headers })
}

// Runs in the tab: the module's own `$colorMode`, read every 250 ms as the playground
// does. What the playground sends waits until the app is there.
function colorModeSync(type) {
  const sw = navigator.serviceWorker
  if (!sw) return
  let known, wanted
  const colorMode = () => document.querySelector('#__nuxt, [data-v-app]')?.__vue_app__?.$nuxt?.$colorMode
  sw.addEventListener('message', (event) => {
    if (event.data?.type === type) wanted = event.data.preference
  })
  sw.startMessages()
  setInterval(() => {
    const mode = colorMode()
    if (!mode) return
    if (wanted !== undefined) {
      known = mode.preference = wanted
      wanted = undefined
    } else if (known === undefined) {
      known = mode.preference
    } else if (mode.preference !== known) {
      known = mode.preference
      sw.controller?.postMessage({ type, preference: known })
    }
  }, 250)
}

// Where a navigation from a preview page to a path outside any preview belongs.
//
// The referrer alone misses most of them. A preview's app is served with the prefix
// stripped, and its router then rewrites the frame's URL to the bare path (/preview/3000/d
// becomes /d). A reload of that document, such as Vite's or nuxt dev's location.reload()
// when the server restarts, asks for /d with a referrer that names no preview, and the
// frame loaded the playground inside itself. The playground frames no page of its own
// besides the probe (answered above) and Vivari's bridge pages, so any other frame
// navigation on this origin is a preview's: it goes to the preview the referrer names,
// else to the playground's one (PORT in app/composables/usePlayground.ts).
const PREVIEW_PORT = 3000
function intoPreview(request) {
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.includes('/preview/')) return null
  let from = null
  try { from = new URL(request.referrer) } catch { /* no referrer */ }
  let port = from?.origin === self.location.origin && from.pathname.match(/^\/preview\/(\d+)\//)?.[1]
  if (!port && (request.destination === 'iframe' || request.destination === 'frame') && !/^\/__vv-(bridge|preview-boot)(\.html)?$/.test(url.pathname)) port = PREVIEW_PORT
  return port ? `/preview/${port}${url.pathname}${url.search}` : null
}

// The SDK's own preview responses carry require-corp; this is what turns them into
// credentialless where that works.
async function embedder(response) {
  await restored
  if (credentialless && response.headers.get('Cross-Origin-Embedder-Policy') === 'require-corp') {
    response.headers.set('Cross-Origin-Embedder-Policy', 'credentialless')
  }
  return response
}

// A no-cors request to another origin. The playground's own (its Modules panel's
// icons send CORP) goes out as it is. A preview's is sent without credentials, as
// credentialless would send it. Its response is rebuilt so it is not opaque and
// carries CORP; a rebuilt response also keeps the request's URL, which a stylesheet's
// relative url()s resolve against. Origins that refused CORS once go straight to
// the proxy.
const noCors = new Set()
async function foreign(event) {
  const { request } = event
  const client = event.clientId && await self.clients.get(event.clientId)
  if (!client?.url.includes('/preview/')) return fetch(request)
  const origin = new URL(request.url).origin
  const range = request.headers.get('Range')
  const headers = range ? { Range: range } : {}
  let response = noCors.has(origin)
    ? null
    : await fetch(request.url, { mode: 'cors', credentials: 'omit', headers, referrerPolicy: 'no-referrer' }).catch(() => null)
  if (!response) {
    noCors.add(origin)
    response = await fetch(`/api/proxy?url=${encodeURIComponent(request.url)}`, { headers })
  }
  const out = new Headers(response.headers)
  out.set('Cross-Origin-Resource-Policy', 'cross-origin')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: out })
}

async function stopped(response) {
  if (response.status !== 502 || !(await response.clone().text()).startsWith('No server listening')) return response
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>nuxt dev is not running</title>
<style>html{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 system-ui,sans-serif;text-align:center}p{margin:.25rem 1.5rem}.muted{opacity:.65;font-size:12px}code{font-family:ui-monospace,monospace}</style>
</head><body><div><p><strong>nuxt dev is not running</strong></p>
<p class="muted">Run <code>nuxt dev</code> in the playground's terminal. This tab reloads once it is back.</p></div>
<script>setInterval(() => fetch(location.href, { method: 'HEAD', cache: 'no-store' }).then(r => { if (r.status !== 502) location.reload() }, () => {}), 1000)</script>
</body></html>`, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin'
    }
  })
}
