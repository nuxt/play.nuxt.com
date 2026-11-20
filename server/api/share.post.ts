// A share link without a browser, for agents: POST { files: { "app/app.vue": "…" } }
// answers { url }. The link is what the page's Share makes (usePlayground.ts): the
// files that differ from the starter, a null for a starter file to delete, as JSON,
// gzipped and base64url-encoded into the hash. Nothing is stored.
export default defineEventHandler(async (event) => {
  const body = await readBody<{ files?: unknown }>(event)
  const files = body?.files
  if (!files || typeof files !== 'object' || Array.isArray(files) || !Object.values(files).every(v => v === null || typeof v === 'string')) {
    throw createError({ statusCode: 400, statusMessage: 'Send { files: { [path]: string | null } }' })
  }
  // Without the lockfile, as the page's Share makes them: opening the link installs from package.json.
  const diff = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(/^\/+/, ''), text]).filter(([path]) => path !== 'pnpm-lock.yaml'))
  const stream = new Blob([JSON.stringify(diff)]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  const url = new URL('/', getRequestURL(event).origin)
  url.hash = `files=${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
  return { url: url.toString() }
})
