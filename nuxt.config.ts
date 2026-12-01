// Cross-origin isolation is what gives Vivari SharedArrayBuffer + Atomics.wait.
// Every response needs it, including Vite's own dev responses (the SDK's nested
// worker scripts are refused without COEP), hence both routeRules and vite.server.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp'
}

export default defineNuxtConfig({
  modules: ['@nuxt/ui'],
  ssr: false,
  devtools: { enabled: false },
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2026-11-01',
  app: {
    head: { htmlAttrs: { lang: 'en' } }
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
