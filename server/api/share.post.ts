import { DEFAULT_STARTER, STARTERS, starterNamed, withStarter } from '#shared/starters'
import { importPath, parseImport } from '#shared/imports'

// A share link without a browser, for agents: POST { files: { "app/app.vue": "…" } }
// answers { url }; with `nuxt: 5`, a link on the Nuxt 5 starter (?nuxt=5) instead of
// Nuxt 4's. The link is what the page's Share makes (usePlayground.ts): the files
// that differ from the starter, a null for a starter file to delete, as JSON, gzipped
// and base64url-encoded into the hash. Nothing is stored.
//
// With `repo`, a repository directory as the page imports it (#shared/imports), such
// as "https://github.com/nuxt/examples/tree/main/examples/hello-world" or
// "github/nuxt/examples/examples/hello-world", and optionally its `ref`: the link opens
// that import, and `files` are what differs from it.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ files?: unknown, nuxt?: unknown, repo?: unknown, ref?: unknown }>(event)
  const files = body?.files ?? (body?.repo ? {} : undefined)
  const starter = body?.nuxt === undefined ? DEFAULT_STARTER : starterNamed(body.nuxt)
  const source = typeof body?.repo === 'string' ? parseImport(body.repo, typeof body.ref === 'string' ? body.ref : undefined) : undefined
  if (!starter || (body?.repo !== undefined && !source) || !files || typeof files !== 'object' || Array.isArray(files) || !Object.values(files).every(v => v === null || typeof v === 'string')) {
    throw createError({ statusCode: 400, statusMessage: `Send { files: { [path]: string | null }, nuxt?: ${Object.values(STARTERS).map(s => s.major).join(' | ')}, repo?: "https://github.com/<owner>/<repo>/tree/<ref>/<dir>", ref?: string }` })
  }
  // Without the lockfile, as the page's Share makes them: opening the link installs from package.json.
  const diff = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(/^\/+/, ''), text]).filter(([path]) => path !== 'pnpm-lock.yaml'))
  // On an import without ?nuxt=, the page picks the starter its package.json asks for.
  const url = new URL(source ? importPath(source) : '/', getRequestURL(event).origin)
  if (!source || body.nuxt !== undefined) withStarter(url, starter)
  if (Object.keys(diff).length || !source) {
    const stream = new Blob([JSON.stringify(diff)]).stream().pipeThrough(new CompressionStream('gzip'))
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    url.hash = `files=${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
  }
  return { url: url.toString() }
})
