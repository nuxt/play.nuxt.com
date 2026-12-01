// The playground's Service Worker: the SDK's (/sw.js, copied from @vivari/core),
// with two changes.
//
// A page in a preview that navigates a frame to a root path, such as Nuxt DevTools'
// panel at /__devtools/, reached the playground's own server: the SDK routes a
// root-path request into the VM by the preview that made it, but lets every
// navigation outside /preview/<port>/ go to the network. The panel then showed the
// playground inside itself. Such a navigation is now redirected to the same path
// under the preview it came from, which the referrer names.
//
// And a preview popped out into its own tab. When nuxt dev stops,
// Vite's client reloads that tab, and the kernel answers with a plain-text "No
// server listening on port 3000" (502). That page has no script, so the tab stayed
// on it once nuxt dev was back. A tab's navigation that gets it now gets a page that
// says so and reloads itself once the port answers again. The preview iframe is left
// alone: the playground covers and reloads it itself.
const addListener = self.addEventListener.bind(self)
self.addEventListener = (type, listener, options) => addListener(type, type !== 'fetch'
  ? listener
  : (event) => {
      const into = event.request.mode === 'navigate' && intoPreview(event.request)
      if (into) {
        // Not Response.redirect(): WebKit refuses a redirect into a frame of a COEP
        // page unless the 302 carries COEP itself, as the SDK's own redirect does.
        return event.respondWith(new Response(null, {
          status: 302,
          headers: { 'Location': into, 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' }
        }))
      }
      if (event.request.mode === 'navigate' && event.request.destination === 'document') {
        const respondWith = event.respondWith.bind(event)
        Object.defineProperty(event, 'respondWith', { value: response => respondWith(Promise.resolve(response).then(stopped).then(r => withColorModeSync(r, event.request))) })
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

async function withColorModeSync(response, request) {
  if (!new URL(request.url).pathname.startsWith('/preview/') || !response.headers.get('Content-Type')?.includes('text/html')) return response
  const html = await response.text()
  const script = `<script>(${colorModeSync})(${JSON.stringify(COLOR_MODE)})</script>`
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
function intoPreview(request) {
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.includes('/preview/')) return null
  let from
  try { from = new URL(request.referrer) } catch { return null }
  const port = from.origin === self.location.origin && from.pathname.match(/^\/preview\/(\d+)\//)?.[1]
  return port ? `/preview/${port}${url.pathname}${url.search}` : null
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
