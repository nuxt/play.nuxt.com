import { bitbucket } from 'forges/bitbucket'
import { forgejo } from 'forges/forgejo'
import { github } from 'forges/github'
import { gitlab } from 'forges/gitlab'
import { FORGES, importName, importPath, parseImport, type ForgeName } from '#shared/imports'
import { toText } from '#shared/files'
import { STARTERS, starterFor, starterNamed } from '#shared/starters'

// A directory of a public repository as a playground project, for the page at the
// same path (#shared/imports): GET /api/import/github/nuxt/examples/examples/hello-world
// answers { files, sha, starter, ... }. It reads the forge through forges
// (forges.link), so one code path serves GitHub, GitLab, Codeberg and Bitbucket,
// and it runs here because the forges' raw file endpoints send no CORS headers.
//
// A ref that is not a full commit sha (or none, for the default branch) is resolved
// first and redirected to ?ref=<sha>: that answer is cached for a minute, and the
// files at a commit, which never change, for a year. On GitHub that is 2 API
// requests per import (the commit and the tree; the files come from
// raw.githubusercontent.com, outside the API's limit), which without a token is 60
// an hour for every visitor of this deployment together: NUXT_GITHUB_TOKEN raises it to 5,000.

// What a playground project is not made of: what an install or a build writes, and
// lockfiles or package-manager config that pin another install's versions or
// node_modules layout (the starter's lockfile and pre-installed node_modules stay).
const SKIP_DIRS = new Set(['node_modules', '.nuxt', '.output', '.data', '.git', '.vercel', '.netlify', '.turbo', '.cache'])
const SKIP_FILES = new Map<string, string>([
  ['pnpm-lock.yaml', 'lockfile'],
  ['package-lock.json', 'lockfile'],
  ['npm-shrinkwrap.json', 'lockfile'],
  ['yarn.lock', 'lockfile'],
  ['bun.lock', 'lockfile'],
  ['bun.lockb', 'lockfile'],
  ['pnpm-workspace.yaml', 'package manager config'],
  ['.npmrc', 'package manager config'],
  ['.DS_Store', 'OS metadata']
])
// The answer is streamed, which Vercel's 4.5 MB cap on a function's response leaves
// alone, and stays under the 20 MB its CDN caches of a streamed one. MAX_TOTAL is the
// answer's own size, binary files a third larger as base64, so the page holds about
// that much in memory (a phone's included) before it writes the files to the VM.
const MAX_FILES = 2000
const MAX_FILE = 1024 * 1024
const MAX_TOTAL = 15 * 1024 * 1024
const encoder = new TextEncoder()
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`
const SHA = /^[0-9a-f]{40}$/

export interface ImportedProject {
  /** As in a share link: path inside the project to its text, or a data: URI for a binary file. */
  files: Record<string, string>
  /** Files left out, and why. */
  skipped: { path: string, reason: string }[]
  /** What the playground changed to run it, such as package.json's nuxt. */
  notes: string[]
  sha: string
  starter: keyof typeof STARTERS
}

function provider(forge: ForgeName) {
  const token = useRuntimeConfig().githubToken
  switch (forge) {
    case 'github': return github(token ? { auth: { type: 'token', token } } : {})
    case 'gitlab': return gitlab()
    case 'codeberg': return forgejo({ baseUrl: 'https://codeberg.org' })
    case 'bitbucket': return bitbucket()
  }
}

// Errors are told apart by name: their classes come from the root entry, which
// would bring every other forge into the server's output.
const isError = (e: unknown, name: string) => (e as Error)?.name === name

export default defineEventHandler(async (event): Promise<ReadableStream<Uint8Array>> => {
  const query = getQuery(event)
  const source = parseImport(event.path.split('?')[0]!.replace(/^\/api\/import/, ''), typeof query.ref === 'string' ? query.ref : undefined)
  if (!source) throw createError({ statusCode: 400, statusMessage: `Not a repository path: use /api/import/<${Object.keys(FORGES).join('|')}>/<owner>/<repo>/<dir>` })
  const forge = provider(source.forge)
  const repo = { forge: forge.forge, instance: forge.instance, owner: source.owner, name: source.name }
  const label = FORGES[source.forge].label
  const where = `${source.owner}/${source.name} on ${label}`
  const explicit = starterNamed(query.nuxt)

  try {
    if (!source.ref || !SHA.test(source.ref)) {
      let sha: string
      try {
        sha = await forge.contents.resolveRef(repo, source.ref ?? 'HEAD')
      } catch (e) {
        // GitHub answers 422 for a ref it does not have.
        if (!isError(e, 'NotFoundError') && (e as { status?: number }).status !== 422) throw e
        // Which of the two is missing costs one more request, on this path only.
        const exists = source.ref && await forge.repos.get(repo).then(() => true, () => false)
        throw createError({
          statusCode: 404,
          statusMessage: exists
            ? `${where} has no branch, tag or commit "${source.ref}"`
            : `${where} was not found. It may be private: the playground imports public repositories only`
        })
      }
      const to = new URL(`/api/import${importPath({ ...source, ref: sha })}`, 'http://x')
      if (explicit) to.searchParams.set('nuxt', STARTERS[explicit].major)
      setHeader(event, 'Cache-Control', 'public, max-age=60, s-maxage=60')
      return sendRedirect(event, to.pathname + to.search, 302) as never
    }
    const sha = source.ref

    const entries: { path: string, size?: number }[] = []
    try {
      for await (const entry of forge.contents.tree(repo, { ref: sha, path: source.dir || undefined, recursive: true })) {
        // Paths are from the repository's root, except GitHub's, which a tree read at
        // <sha>:<dir> gives from that directory (forges 0.4.1). Forgejo's read ignores
        // the directory, so what is outside it is dropped.
        let path = entry.path
        if (source.dir && source.forge !== 'github') {
          if (!path.startsWith(`${source.dir}/`)) continue
          path = path.slice(source.dir.length + 1)
        }
        if (entry.type !== 'file' || entry.mode === '120000') continue
        entries.push({ path, size: entry.size })
      }
    } catch (e) {
      if (!isError(e, 'NotFoundError')) throw e
      throw createError({ statusCode: 404, statusMessage: source.dir ? `${where} has no directory "${source.dir}" at ${sha.slice(0, 7)}` : `${where} has no commit ${sha}` })
    }
    if (source.dir && !entries.length) throw createError({ statusCode: 404, statusMessage: `${where} has no directory "${source.dir}" at ${sha.slice(0, 7)}` })

    const skipped: ImportedProject['skipped'] = []
    const wanted = entries.filter(({ path, size }) => {
      const segments = path.split('/')
      if (segments.some(s => SKIP_DIRS.has(s))) return false
      const skipReason = SKIP_FILES.get(segments.at(-1)!)
      if (skipReason) {
        skipped.push({ path, reason: skipReason })
        return false
      }
      if (size !== undefined && size > MAX_FILE) {
        skipped.push({ path, reason: `${mb(size)}, over 1 MB` })
        return false
      }
      return true
    })
    if (!wanted.some(e => e.path === 'package.json' || /^nuxt\.config\.[cm]?[jt]s$/.test(e.path))) {
      throw createError({ statusCode: 422, statusMessage: `${importName(source)} is not a Nuxt project: it has no package.json or nuxt.config at ${sha.slice(0, 7)}` })
    }
    if (wanted.length > MAX_FILES) {
      throw createError({ statusCode: 413, statusMessage: `${importName(source)} has ${wanted.length} files, over the ${MAX_FILES.toLocaleString('en')} the playground imports: import one of its directories instead` })
    }
    // The tree's sizes (all but GitLab's give them) refuse a large import before any
    // file is read; the answer is checked as it grows too.
    const known = wanted.reduce((sum, { size }) => sum + (size ?? 0), 0)
    if (known > MAX_TOTAL) {
      throw createError({ statusCode: 413, statusMessage: `${importName(source)} has ${mb(known)} of files, over the ${MAX_TOTAL / 1048576} MB the playground imports: import one of its directories instead` })
    }

    const files: Record<string, string> = {}
    let total = 0
    // A few at a time: the forges' raw endpoints have limits of their own.
    const queue = [...wanted]
    await Promise.all(Array.from({ length: 16 }, async () => {
      for (let entry = queue.shift(); entry; entry = queue.shift()) {
        const full = source.dir ? `${source.dir}/${entry.path}` : entry.path
        const file = await forge.contents.getFile(repo, full, { ref: sha, metadata: false })
        const bytes = typeof file.content === 'string' ? new TextEncoder().encode(file.content) : file.content
        if (bytes.byteLength > MAX_FILE) {
          skipped.push({ path: entry.path, reason: `${mb(bytes.byteLength)}, over 1 MB` })
          continue
        }
        const text = toText(entry.path, bytes)
        total += encoder.encode(JSON.stringify(text)).byteLength + entry.path.length + 4
        if (total > MAX_TOTAL) throw createError({ statusCode: 413, statusMessage: `${importName(source)} is over the ${MAX_TOTAL / 1048576} MB the playground imports: import one of its directories instead` })
        files[entry.path] = text
      }
    }))

    // The playground runs its starter's Nuxt (node_modules comes from its snapshot):
    // a project on another version is moved onto it, as Bring my changes does, and
    // what an install here cannot resolve goes.
    const notes: string[] = []
    const removed: string[] = []
    const fromCatalog: string[] = []
    let pkg: Record<string, any> | undefined
    try {
      pkg = files['package.json'] ? JSON.parse(files['package.json']) : undefined
    } catch {
      notes.push('package.json does not parse, so nothing was installed from it')
    }
    const fields = ['dependencies', 'devDependencies', 'optionalDependencies'] as const
    const starter = explicit ?? starterFor(fields.map(f => pkg?.[f]?.nuxt).find(Boolean))
    if (pkg) {
      const own = STARTERS[starter].packageJson.dependencies as Record<string, string>
      for (const field of fields) {
        const deps = pkg[field] as Record<string, string> | undefined
        for (const [name, spec] of Object.entries(deps ?? {})) {
          if (name in own && spec !== own[name]) {
            notes.push(`${name} ${spec} runs as ${own[name]}, the ${STARTERS[starter].label} starter's`)
            deps![name] = own[name]!
          } else if (/^(?:workspace|link|file|portal):/.test(spec)) {
            removed.push(name)
            delete deps![name]
          } else if (spec.startsWith('catalog:')) {
            fromCatalog.push(name)
            deps![name] = 'latest'
          }
        }
      }
      const list = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')
      if (removed.length) notes.push(`${list(removed)} ${removed.length > 1 ? 'were' : 'was'} removed: they are in the repository's workspace, and only ${source.dir || 'its root'} is imported`)
      if (fromCatalog.length) notes.push(`${list(fromCatalog)} ${fromCatalog.length > 1 ? 'install at their' : 'installs at its'} latest version: the workspace's catalog is not imported`)
      // pnpm would download the package manager they name.
      for (const field of ['packageManager', 'devEngines']) {
        if (field in pkg) {
          notes.push(`package.json's ${field} was removed`)
          delete pkg[field]
        }
      }
      if (notes.length) files['package.json'] = `${JSON.stringify(pkg, null, 2)}\n`
    }
    if (!Object.keys(files).some(p => /^nuxt\.config\.[cm]?[jt]s$/.test(p)) && !fields.some(f => pkg?.[f]?.nuxt)) {
      throw createError({ statusCode: 422, statusMessage: `${importName(source)} is not a Nuxt project: it has no nuxt.config, and its package.json does not depend on nuxt` })
    }

    setHeader(event, 'Cache-Control', 'public, max-age=3600, s-maxage=31536000, immutable')
    setHeader(event, 'Content-Type', 'application/json; charset=utf-8')
    // The ImportedProject, one file per chunk.
    const head = JSON.stringify({ skipped: skipped.sort((a, b) => a.path.localeCompare(b.path)), notes, sha, starter })
    const paths = Object.keys(files).sort()
    let next = -1
    return new ReadableStream({
      pull(controller) {
        if (next === -1) controller.enqueue(encoder.encode(`${head.slice(0, -1)},"files":{`))
        else if (next < paths.length) controller.enqueue(encoder.encode(`${next ? ',' : ''}${JSON.stringify(paths[next])}:${JSON.stringify(files[paths[next]!])}`))
        else {
          controller.enqueue(encoder.encode('}}'))
          controller.close()
        }
        next++
      }
    })
  } catch (e) {
    if (isError(e, 'RateLimitedError')) {
      const at = (e as { resetAt?: Date }).resetAt
      if (at) setHeader(event, 'Retry-After', Math.max(1, Math.ceil((at.getTime() - Date.now()) / 1000)))
      throw createError({
        statusCode: 429,
        statusMessage: `${label} limits how often the playground reads it, and the limit is used up${at ? ` until ${at.toISOString().slice(11, 16)} UTC` : ''}. Try again then`
      })
    }
    if (isError(e, 'ForbiddenError') || isError(e, 'AuthenticationRequiredError')) {
      throw createError({ statusCode: 403, statusMessage: `${label} refused to show ${where}: the playground imports public repositories only` })
    }
    // Any other answer from the forge, or none.
    if ((e as { forge?: string }).forge) throw createError({ statusCode: 502, statusMessage: `${label} failed to answer for ${where}: ${(e as Error).message}` })
    throw e
  }
})
