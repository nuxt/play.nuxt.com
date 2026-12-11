import { DEFAULT_STARTER, STARTERS, starterNamed, withStarter } from '#shared/starters'
import { importPath, parseImport } from '#shared/imports'
import { linkHash } from '#shared/links'

// A share link without a browser, for agents, and behind nuxt.com/mcp's
// create-reproduction tool. GET /api/share describes the request. It answers { url }:
// what the page's Share makes (usePlayground.ts), the files that differ from the
// starter, a null for a starter file to delete, as JSON, gzipped and base64url-encoded
// into the hash. Nothing is stored. With `nuxt: 5`, a link on the Nuxt 5 starter
// (?nuxt=5) instead of Nuxt 4's.
//
// With `repo`, a repository directory as the page imports it (#shared/imports), such
// as "https://github.com/nuxt/examples/tree/main/examples/hello-world" or
// "github/nuxt/examples/examples/hello-world", and optionally its `ref`: the link opens
// that import, and `files` are what differs from it.
//
// With `open`, the files the editor opens, the first shown (the files sent, without
// it), and with `preview`, the path the preview opens on: both after the files in the
// hash (#shared/links).
interface ShareInput { files?: unknown, nuxt?: unknown, repo?: unknown, ref?: unknown, open?: unknown, preview?: unknown }

const majors = Object.values(STARTERS).map(s => s.major).join(' or ')

/** Why the input is not a share request, or undefined when it is one. */
function invalid(input: ShareInput | null | undefined) {
  if (!input || typeof input !== 'object') return 'Send a JSON body such as { "files": { "app/app.vue": "<template><h1>Hello</h1></template>" } }, with content-type: application/json.'
  const { files, nuxt, repo, ref, open, preview } = input
  if (files === undefined && repo === undefined) return '"files" is missing: an object of file paths, such as "app/app.vue", to their full text, or null to delete a starter file.'
  if (files !== undefined && (files === null || typeof files !== 'object' || Array.isArray(files))) return '"files" must be an object of file paths, such as "app/app.vue", to their full text, or null to delete a starter file.'
  const wrong = files && Object.entries(files).find(([, text]) => text !== null && typeof text !== 'string')
  if (wrong) return `"files"["${wrong[0]}"] must be the file's full text as a string, or null to delete it.`
  if (nuxt !== undefined && !starterNamed(nuxt)) return `"nuxt" must be ${majors}; leave it out for Nuxt ${STARTERS[DEFAULT_STARTER].major}.`
  if (open !== undefined && (!Array.isArray(open) || open.some(path => typeof path !== 'string' || !path))) return '"open" must be an array of file paths for the editor to open, such as ["nuxt.config.ts", "app/app.vue"]; the first is the one shown.'
  if (preview !== undefined && (typeof preview !== 'string' || !preview.startsWith('/'))) return '"preview" must be the path the preview opens on, starting with "/", such as "/about".'
  if (ref !== undefined && typeof ref !== 'string') return '"ref" must be a branch, tag or commit of "repo", as a string.'
  if (repo !== undefined && (typeof repo !== 'string' || !parseImport(repo, ref as string | undefined))) return '"repo" must be the web URL of a public repository or one of its directories on GitHub, GitLab, Codeberg or Bitbucket, such as "https://github.com/nuxt/examples/tree/main/examples/hello-world".'
}

async function createShareUrl(input: ShareInput | null | undefined, origin: string) {
  const reason = invalid(input)
  if (reason) throw createError({ statusCode: 400, statusMessage: 'Invalid share request', message: `${reason} See ${origin}/llms.txt.` })
  const { files = {}, nuxt, repo, ref, open, preview } = input as { files?: Record<string, string | null>, nuxt?: unknown, repo?: string, ref?: string, open?: string[], preview?: string }
  const starter = nuxt === undefined ? DEFAULT_STARTER : starterNamed(nuxt)!
  const source = repo === undefined ? undefined : parseImport(repo, ref)
  // Without the lockfile, as the page's Share makes them: opening the link installs from package.json.
  const diff = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(/^\/+/, ''), text]).filter(([path]) => path !== 'pnpm-lock.yaml'))
  // On an import without ?nuxt=, the page picks the starter its package.json asks for.
  const url = new URL(source ? importPath(source) : '/', origin)
  if (!source || nuxt !== undefined) withStarter(url, starter)
  let encoded = ''
  if (Object.keys(diff).length || !source) {
    const stream = new Blob([JSON.stringify(diff)]).stream().pipeThrough(new CompressionStream('gzip'))
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    encoded = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }
  url.hash = linkHash(encoded, { open: open?.map(path => path.replace(/^\/+/, '')), preview })
  return url.toString()
}

export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => {
    throw createError({ statusCode: 400, statusMessage: 'Invalid share request', message: `The body is not JSON. Send content-type: application/json and a body such as { "files": { "app/app.vue": "<template><h1>Hello</h1></template>" } }. See ${getRequestURL(event).origin}/llms.txt.` })
  })
  return { url: await createShareUrl(body, getRequestURL(event).origin) }
})
