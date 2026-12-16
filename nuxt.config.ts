// Cross-origin isolation is what gives Vivari SharedArrayBuffer + Atomics.wait.
// Every response needs it, including Vite's own dev responses (the SDK's nested
// worker scripts are refused without COEP), hence both routeRules and vite.server.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp'
}

export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@vercel/analytics'],
  ssr: false,
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2026-11-01',
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      // With ssr: false, app.head is what the served HTML holds, so link previews and
      // crawlers that don't run JavaScript read these. A share link's files are in the
      // URL hash, which never reaches the server, so every page gets the same card.
      title: 'Nuxt Playground',
      meta: [
        { name: 'description', content: 'Run Nuxt in your browser, edit it live, and share a link to what you built.' },
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'Nuxt Playground' },
        { property: 'og:title', content: 'Nuxt Playground' },
        { property: 'og:description', content: 'Run Nuxt in your browser, edit it live, and share a link to what you built.' },
        { property: 'og:url', content: 'https://play.nuxt.com' },
        { property: 'og:image', content: 'https://play.nuxt.com/og.png' },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:site', content: '@nuxt_js' }
      ],
      // For agents that fetch the page without running it: where the share API and
      // nuxt.com's MCP server are described (public/llms.txt, server/api/share.get.ts).
      link: [
        { rel: 'help', type: 'text/markdown', href: '/llms.txt', title: 'Create a reproduction: API and MCP tool for agents' },
        { rel: 'service-desc', type: 'application/json', href: '/api/share' }
      ],
      noscript: [{
        tagPosition: 'bodyOpen',
        innerHTML: '<h1>Nuxt Playground</h1><p>Nuxt running in your browser, with an editor, a terminal and a live preview. It needs JavaScript.</p><h2>Create a reproduction</h2><p>Agents and scripts: <code>POST https://play.nuxt.com/api/share</code> with <code>{ "files": { "app/app.vue": "…" } }</code> returns <code>{ "url" }</code>, a share link that opens those files. The Nuxt MCP server at <code>https://nuxt.com/mcp</code> has a <code>create-reproduction</code> tool that does the same. <a href="/llms.txt">/llms.txt</a> has the details.</p>'
      }],
      // The playground never runs where a preview's page belongs: in a frame of its own
      // origin, or in a tab popped out of the preview, which the preview's pages mark
      // (public/preview-sw.js). The app's router shows the bare path there, so a reload
      // or a link leaves /preview/3000/ and would boot a second VM. It goes into the
      // preview instead, or, when it is already there (no Service Worker answered),
      // stops and says so. It takes the preview's URL before it reloads: Vivari's
      // Service Worker sends a request started by a page outside /preview/ to that
      // page as the kernel's, and this one has none. In a marked tab, a URL typed or
      // opened from a bookmark (no referrer) is the playground's own, and clears the
      // mark. A cross-origin embedder can't be read, so the playground still runs there.
      script: [{
        tagPriority: 'critical',
        innerHTML: `(() => {
  let nested = false, fromHere = false
  try { nested = window !== window.top && window.parent.location.origin === location.origin } catch {}
  try { fromHere = new URL(document.referrer).origin === location.origin } catch {}
  const port = sessionStorage.getItem('play-preview-tab')
  const tab = !nested && port && (performance.getEntriesByType('navigation')[0]?.type !== 'navigate' || fromHere)
  if (!nested && !tab) return sessionStorage.removeItem('play-preview-tab')
  window.stop()
  if (!location.pathname.startsWith('/preview/')) {
    history.replaceState(null, '', '/preview/' + (tab ? port : 3000) + location.pathname + location.search + location.hash)
    return location.reload()
  }
  document.documentElement.innerHTML = '<body style="font:14px system-ui;padding:2rem;color:#666">This preview could not load. Reload the playground.</body>'
})()`
      }, {
        // The editor theme's colors, as app/components/PlaygroundEditor.vue last set them
        // on <html>, so the page has them before the editor's chunk has loaded.
        tagPriority: 'critical',
        innerHTML: `try { const t = JSON.parse(localStorage.getItem('playground-editor-paint') || '{}'); for (const k in t) document.documentElement.style.setProperty(k, t[k]) } catch {}`
      }]
    }
  },
  // The preview is on this origin, so an app with @nuxtjs/color-mode shares this
  // localStorage: under the module's default key, this toggle would set its mode too.
  colorMode: { preference: 'dark', storageKey: 'playground-color-mode' },
  runtimeConfig: {
    // NUXT_GITHUB_TOKEN: a token with no scopes raises GitHub's API limit for
    // imports (server/api/import) from 60 requests an hour to 5,000.
    githubToken: ''
  },
  routeRules: {
    '/**': { headers: isolation },
    '/': { headers: { ...isolation, Vary: 'Accept' } },
    // The preview Service Worker controls the whole origin: the playground's, which
    // imports the SDK's.
    '/preview-sw.js': { headers: { ...isolation, 'Service-Worker-Allowed': '/', 'Cache-Control': 'no-cache' } },
    '/sw.js': { headers: { ...isolation, 'Cache-Control': 'no-cache' } },
    '/snapshots/**': { headers: { ...isolation, 'Cache-Control': 'public, max-age=3600' } },
    // The Vue language server's types pack (scripts/build-starter-snapshot.mjs).
    '/types/**': { headers: { ...isolation, 'Cache-Control': 'public, max-age=3600' } },
    // The SDK's content-hashed workers and Wasm. Without this Vercel serves them
    // must-revalidate, and its 304s drop COEP, so WebKit intermittently refuses
    // a re-fetched process worker and nuxt dev never starts.
    '/assets/**': { headers: { ...isolation, 'Cache-Control': 'public, max-age=31536000, immutable' } },
    // The Modules panel's catalog. nuxt.com sends no CORS headers, so the page reads it
    // through this origin.
    '/api/modules': { proxy: 'https://nuxt.com/api/v1/modules' }
  },
  nitro: {
    vercel: {
      config: {
        routes: [
          {
            src: '^/$',
            has: [{ type: 'header', key: 'accept', value: '(.*)text/markdown(.*)' }],
            headers: {
              ...isolation,
              'Content-Type': 'text/markdown; charset=utf-8',
              'Content-Location': '/llms.txt',
              'Vary': 'Accept'
            },
            dest: '/llms.txt'
          }
        ]
      }
    }
  },
  hooks: {
    // The page prefetches every chunk, and the Vue language server's worker is 1.7 MB
    // gzipped: it would compete with the starter snapshot's download.
    'build:manifest'(manifest) {
      for (const [key, chunk] of Object.entries(manifest)) {
        if (key.includes('vue.worker')) chunk.prefetch = chunk.preload = false
      }
    }
  },
  vite: {
    server: { headers: isolation },
    // The SDK starts its workers with new URL(..., import.meta.url); pre-bundling
    // would move the module away from its assets.
    optimizeDeps: { exclude: ['@vivari/core'] },
    worker: { format: 'es' }
  }
})
