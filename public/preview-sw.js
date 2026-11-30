// The playground's Service Worker: the SDK's (/sw.js, copied from @vivari/core),
// with one change for a preview popped out into its own tab. When nuxt dev stops,
// Vite's client reloads that tab, and the kernel answers with a plain-text "No
// server listening on port 3000" (502). That page has no script, so the tab stayed
// on it once nuxt dev was back. A tab's navigation that gets it now gets a page that
// says so and reloads itself once the port answers again. The preview iframe is left
// alone: the playground covers and reloads it itself.
const addListener = self.addEventListener.bind(self)
self.addEventListener = (type, listener, options) => addListener(type, type !== 'fetch'
  ? listener
  : (event) => {
      if (event.request.mode === 'navigate' && event.request.destination === 'document') {
        const respondWith = event.respondWith.bind(event)
        Object.defineProperty(event, 'respondWith', { value: response => respondWith(Promise.resolve(response).then(stopped)) })
      }
      return listener(event)
    }, options)
importScripts('/sw.js')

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
