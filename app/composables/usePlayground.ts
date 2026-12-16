import type { Vivari as VivariInstance } from '@vivari/core'
import type { Terminal } from '@xterm/xterm'
import { FileSystem } from '~/lib/workbench/fs/filesystem'
import type { ProjectFs } from '~/lib/lsp/vue'
import { DEFAULT_STARTER, STARTERS, starterNamed, withStarter, type StarterId } from '#shared/starters'
import { toText } from '#shared/files'
import { FORGES, importName, importPath, importWebUrl, parseImport } from '#shared/imports'
import { linkHash, parseHash, type Layout } from '#shared/links'
import type { ImportedProject } from '../../server/api/import/[...path].get'
import { deleteDraft, digest, loadDraft, saveDraft } from '../drafts'
import { canKeepInstalls, clearInstalls, loadInstall, saveInstall } from '../installs'
import { TRACE_DIR, TRACE_PLUGIN_PATH, TRACE_TAILER, TRACING_PLUGIN, type TraceRequest } from '../tracing-collector'

export const APP_DIR = '/home/user/app'
export const PORT = 3000
// Left out of the explorer and the sync: dependencies and what nuxt dev generates.
export const HIDDEN = ['node_modules', '.nuxt', '.output', '.data', '.git']

/** The project inside the VM; paths are `/`-rooted inside APP_DIR. */
export interface Project extends ProjectFs {
  /**
   * Runs a command in the project; `onLine` gets each line of its output as it comes,
   * `reply` to type an answer to a prompt in it, and `stop` to end it (SIGTERM).
   */
  exec(command: string, args: string[], onLine?: (line: string, reply: (text: string) => void, stop: () => void) => void): Promise<{ code: number, output: string }>
  read(path: string): Promise<string>
  write(path: string, text: string): Promise<void>
  /**
   * Resolves once nuxt dev has rebuilt after a change, with how long that took, or
   * with the error line it printed instead; null when it says neither within `ms`.
   */
  restarted(ms?: number): Promise<{ took: number, error?: string } | null>
  /** Requests a path from nuxt dev, as the preview would. */
  fetch(path: string): Promise<Response>
  /** Counts as setting the project up (watchSettling) until `work` settles, such as a module's install and the restart after it. */
  whileSettling(work: Promise<unknown>): void
  /** Subscribes to server-side diagnostics_channel request traces streamed from the VM. */
  onTrace(listener: (trace: TraceRequest) => void): () => void
  /** Traces buffered before the Tracing panel mounted. */
  recentTraces(): TraceRequest[]
  clearTraces(): void
}

export type Phase = 'idle' | 'booting' | 'downloading' | 'restoring' | 'installing' | 'starting' | 'rendering' | 'ready' | 'error'
const SETTLING: Phase[] = ['booting', 'downloading', 'restoring', 'installing', 'starting']

/** One timestamp per step of a cold start, in ms since navigation start. */
export interface Timings {
  start?: number
  /** Only on a page that imports a repository: see importing. */
  import?: number
  boot?: number
  snapshot?: number
  restore?: number
  /** Only on a start that had packages to install: see installPackages. */
  install?: number
  spawn?: number
  serverReady?: number
  firstRender?: number
  hydrated?: number
}

const stripAnsi = (s: string) => s.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n')

// A file held as text (#shared/files) goes back to the VM as bytes when it is a data: URI.
function toBytes(text: string): string | Uint8Array {
  const at = text.indexOf(';base64,')
  if (!text.startsWith('data:') || at < 0) return text
  return Uint8Array.from(atob(text.slice(at + 8)), c => c.charCodeAt(0))
}

// Share links carry only the files that differ from the starter, gzipped into the
// hash: their contents, or null for a starter file that was deleted.
async function encodeFiles(files: Record<string, string | null>) {
  const stream = new Blob([JSON.stringify(files)]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
async function decodeFiles(encoded: string): Promise<Record<string, string | null>> {
  const bin = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return JSON.parse(await new Response(stream).text())
}

type Diff = Record<string, string | null>
// Share links leave out the lockfile: once package.json changes it is the whole file
// (tens of KB in the link), and opening the link installs from package.json anyway.
const LOCKFILE = 'pnpm-lock.yaml'
const withoutLock = ({ [LOCKFILE]: _, ...diff }: Diff) => diff
const diffOf = (from: Record<string, string>, to: Record<string, string>) => {
  const diff: Diff = {}
  for (const [p, text] of Object.entries(to)) if (text !== from[p]) diff[p] = text
  for (const p of Object.keys(from)) if (!(p in to)) diff[p] = null
  return diff
}
const sameDiff = (a: Diff, b: Diff) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(p => a[p] === b[p])
// The tabs a project opens on when its link or draft does not say, the first shown: the
// files it added or changed, so a link that only changes nuxt.config.ts shows it, else
// app/app.vue.
const defaultOpen = (diff: Diff) => {
  const changed = Object.keys(withoutLock(diff)).filter(p => diff[p] !== null).sort()
  return changed.length ? changed : ['app/app.vue']
}
const sameList = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((p, i) => p === b[i])

// A project's package.json moved from one starter onto another: each field and
// dependency still as the first starter has it becomes the second's, and what the
// visitor added or changed stays. Undefined when that leaves the second starter's own
// package.json, or the text does not parse.
type Json = Record<string, any>
function rebasePackageJson(text: string, from: Json, to: Json) {
  const rebase = (current: Json, a: Json = {}, b: Json = {}) => {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(current[key]) !== JSON.stringify(a[key])) continue
      if (b[key] === undefined) delete current[key]
      else current[key] = b[key]
    }
  }
  try {
    const pkg: Json = JSON.parse(text)
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      if (pkg[field]) rebase(pkg[field], from[field], to[field])
    }
    rebase(pkg, from, to)
    return JSON.stringify(pkg) === JSON.stringify(to) ? undefined : `${JSON.stringify(pkg, null, 2)}\n`
  } catch {
    return undefined
  }
}

// The packages a package.json asks for, to tell whether node_modules, which always
// comes from the starter's snapshot, still matches it; null when it does not parse.
function dependencies(packageJson?: string) {
  try {
    const { dependencies, devDependencies, optionalDependencies } = JSON.parse(packageJson ?? '')
    return JSON.stringify([dependencies, devDependencies, optionalDependencies])
  } catch {
    return null
  }
}

// What the terminal's and the Modules panel's commands run with.
const VM_ENV = {
  NUXT_TELEMETRY_DISABLED: '1',
  PATH: `${APP_DIR}/node_modules/.bin:/bin`,
  // Where scripts/build-starter-snapshot.mjs installed the starter from, so the
  // snapshot carries what `pnpm add` reads about installed packages: the store's
  // index (not its files, so they must not be verified) and the record that the
  // lockfile passed pnpm's supply-chain checks.
  pnpm_config_store_dir: `${APP_DIR}/node_modules/.pnpm-store`,
  pnpm_config_cache_dir: `${APP_DIR}/node_modules/.pnpm-cache`,
  pnpm_config_verify_store_integrity: 'false',
  // pnpm 11 fails an install whose dependencies have build scripts it did not run
  // (vue-demi's, under @nuxt/ui, @nuxt/content and @nuxt/image) after installing
  // everything; this makes that the warning pnpm 10 printed.
  pnpm_config_strict_dep_builds: 'false',
  // PNPMFILE below, for every pnpm the VM runs.
  pnpm_config_global_pnpmfile: '/home/user/.config/pnpm/pnpmfile.cjs'
}

// pnpm 11 skips @img/sharp-wasm32, sharp's wasm32 build, on linux/wasm32: it reaches
// it through @img/sharp-webcontainers-wasm32, installed, and @img/sharp-freebsd-wasm32,
// skipped for its os, and skips it for both. Without it sharp does not load and
// @nuxt/image's IPX answers 500 for every image. sharp without the freebsd one reaches
// it only through the other. pnpm 12 installs it; the VM's pnpm is 11.
const PNPMFILE = `module.exports = { hooks: { readPackage (pkg) {
  if (pkg.name === 'sharp' && pkg.optionalDependencies) delete pkg.optionalDependencies['@img/sharp-freebsd-wasm32']
  return pkg
} } }
`

// Links the pnpm store's files back to their twins in node_modules/.pnpm: the
// snapshot has no hard links, so it carries only the list (see
// scripts/build-starter-snapshot.mjs). pnpm imports a package from them when it
// relinks it, as a new peer makes it do (`pnpm add @pinia/nuxt`).
const LINKER = `
const fs = require('node:fs')
const root = ${JSON.stringify(APP_DIR)}
const files = root + '/node_modules/.pnpm-store/v11/files'
const list = files + '/../links.json'
if (fs.existsSync(list)) {
  const dirs = new Set()
  for (const [file, twin] of JSON.parse(fs.readFileSync(list, 'utf8'))) {
    const to = files + '/' + file
    const dir = to.slice(0, to.lastIndexOf('/'))
    if (!dirs.has(dir)) { fs.mkdirSync(dir, { recursive: true }); dirs.add(dir) }
    if (fs.existsSync(to)) continue
    if (twin) fs.linkSync(root + '/' + twin, to)
    else fs.writeFileSync(to, '')
  }
}
`

// Exposes pnpm's hidden-hoisted transitive dependencies (node_modules/.pnpm/node_modules)
// in root node_modules without changing .modules.yaml (which would make pnpm purge the
// starter's pre-installed node_modules). Imported repos that relied on shamefullyHoist
// or npm/yarn/bun hoisting (e.g. importing `unocss` via `@unocss/nuxt`) then resolve them.
const HOISTER = `
const fs = require('node:fs')
const nm = ${JSON.stringify(APP_DIR)} + '/node_modules'
const hidden = nm + '/.pnpm/node_modules'
const link = (src, dst) => { try { fs.lstatSync(dst) } catch { fs.symlinkSync(src, dst) } }
if (fs.existsSync(hidden)) {
  for (const entry of fs.readdirSync(hidden)) {
    if (entry.startsWith('.')) continue
    if (entry.startsWith('@')) {
      fs.mkdirSync(nm + '/' + entry, { recursive: true })
      for (const sub of fs.readdirSync(hidden + '/' + entry)) link('../.pnpm/node_modules/' + entry + '/' + sub, nm + '/' + entry + '/' + sub)
    } else {
      link('.pnpm/node_modules/' + entry, nm + '/' + entry)
    }
  }
}
`

// Prints the path of each entry that changes in the project, relative to it, one per
// line. It runs in the VM because vivari.fs.watch reports only the page's own
// writes, not a process's (npm, nuxt). One fs.watch per directory: Node's recursive
// watch, as Vivari runs it, throws on a file npm removes while it is being listed,
// and Vivari's fs.watch needs absolute paths.
const WATCHER = `
const fs = require('node:fs')
const root = ${JSON.stringify(APP_DIR)}
const hidden = new Set(${JSON.stringify(HIDDEN)})
// Hidden directories whose entries are still reported, for the editor's language
// server: what nuxt writes to .nuxt, and the packages an install links into
// node_modules. Their subdirectories are not watched.
const shallow = new Set(['.nuxt', '.nuxt/types', 'node_modules'].map(dir => root + '/' + dir))
const watched = new Set()
const descend = (dir, path, name) => shallow.has(path) || (!shallow.has(dir) && !hidden.has(name))
function add(dir) {
  if (watched.has(dir)) return
  watched.add(dir)
  try {
    const watcher = fs.watch(dir, (_, name) => {
      if (!name) return
      const path = dir + '/' + name
      if (hidden.has(name) && !shallow.has(path)) return
      console.log(path.slice(root.length + 1))
      try { if (descend(dir, path, name) && fs.statSync(path).isDirectory()) add(path) } catch {}
    })
    watcher.on('error', () => { watcher.close(); watched.delete(dir) })
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }))
      if (entry.isDirectory() && descend(dir, dir + '/' + entry.name, entry.name)) add(dir + '/' + entry.name)
  } catch { watched.delete(dir) }
}
add(root)
`

export function usePlayground() {
  const query = new URLSearchParams(location.search)
  // The starter this URL names (?nuxt=5), v4 without one: a link from before there
  // were two opens where it was made. A page that imports a repository without
  // ?nuxt= takes the one its package.json's nuxt asks for (server/api/import).
  const namedStarter = starterNamed(query.get('nuxt'))
  const starter: StarterId = namedStarter ?? DEFAULT_STARTER
  // The repository directory this page's path imports (#shared/imports), loaded over
  // the starter in place of its files; once loaded, `imported` says what it brought.
  const source = parseImport(location.pathname, query.get('ref'))
  const imported = shallowRef<(Omit<ImportedProject, 'files'> & { name: string, forge: string, url: string, files: number }) | null>(null)
  // The version node_modules holds, once the starter is restored.
  const nuxtVersion = ref<string | null>(null)
  const phase = ref<Phase>('idle')
  const error = ref<string | null>(null)
  const timings = reactive<Timings>({})
  // Bytes of the starter snapshot received so far, and its size when the response says.
  const download = ref<{ loaded: number, total?: number }>({ loaded: 0 })
  const logs = ref('')
  const previewUrl = ref<string | null>(null)
  // Whether the preview has shown a first page, which the start's steps make way for.
  const previewLoaded = ref(false)
  // Whether nuxt dev listens on port 3000 and the preview shows it: false once it
  // stops, until it is run again and the preview has loaded from it.
  const serving = ref(false)
  // Whether nuxt dev, run again, listens while the preview still shows the page from before.
  const restarting = ref(false)
  // Work such as a module's install, which watchSettling counts as setting the project up.
  const settlingWork = ref(0)
  // The path, query and hash the preview shows, as the app sees them (no /preview/3000).
  const previewPath = ref('/')
  // The tabs and sidebar view the editor opens on, from the draft, the link, or
  // defaultOpen, then as the editor reports them (setLayout), for Share and the draft.
  const layout = shallowRef<Layout>({})
  let frame: HTMLIFrameElement | null = null
  // The editor's copy of the project, keyed by `/`-rooted paths inside APP_DIR.
  const fs = shallowRef<FileSystem | null>(null)
  // The starter as restored, for Share, keyed like share links: no leading slash.
  const original: Record<string, string> = {}
  // The project this URL names before its #files=: the starter, or the import over it.
  // A share link of an import holds what differs from the import.
  let named: Record<string, string> = original
  let vivari: VivariInstance | null = null
  let vmSync: ReturnType<typeof sync> | null = null
  // The project is saved in this browser as a draft (../drafts.ts) and comes back on
  // the next load. Each URL has its own: the starter's, and one per share link, so
  // opening a link neither shows nor replaces the work done on the starter, and the
  // edits made on a link survive a refresh too. `base` is the project the URL names,
  // as a diff from the starter: empty, or the share link's files. Each starter has its
  // own drafts: Nuxt 4's keep the keys they had before there were two.
  // An import's drafts are keyed by its path too, with its ref as the URL gives it, so
  // one on a branch survives the branch moving on.
  let importKey = source ? importPath(source) : ''
  const draftKeyOf = async (link: string) => {
    const of = importKey ? `${importKey}#${link}` : link
    return (of ? await digest(of) : 'starter') + (starter === DEFAULT_STARTER ? '' : `@${starter}`)
  }
  let draftKey = ''
  let base: Diff = {}
  let starterId = ''
  // False once a write failed (private browsing) or a reset is under way.
  let drafting = true
  let draftWrites: Promise<unknown> = Promise.resolve()
  let draftTimer: ReturnType<typeof setTimeout> | undefined
  // Whether the project differs from `base`, which is what Reset undoes.
  const changed = ref(false)
  // Set when this load brought a draft back, for the page to say so.
  const restored = ref<{ savedAt: number, starterUpdated: boolean } | null>(null)
  // Set when this load restored node_modules from this browser (../installs.ts): its size and time.
  const installRestored = ref('')
  // Each chunk the shell prints, without ANSI codes, for Project.restarted.
  const outputListeners = new Set<(text: string) => void>()
  // Who hears about the .nuxt and node_modules entries WATCHER reports.
  const generatedListeners = new Set<(path: string) => void>()
  // Completed request traces streamed from /tmp/play-traces.ndjson by TRACE_TAILER.
  const traceListeners = new Set<(trace: TraceRequest) => void>()
  const traceBuffer: TraceRequest[] = []
  // Also a performance mark, `playground:<step>`, which scripts/bench-cold-start.sh reads.
  const mark = (k: keyof Timings) => { timings[k] = Math.round(performance.mark(`playground:${k}`).startTime) }

  /** Starts the VM; `terminal` is where its shell runs, awaited just before it starts. */
  async function start(iframe: HTMLIFrameElement, terminal: Promise<Terminal>) {
    mark('start')
    try {
      // The import's files come from the server while the VM boots. Its errors (a
      // private repository, a missing directory, the forge's rate limit) say what to fix.
      const importing = source && (async () => {
        const url = new URL(`/api/import${importPath(source)}`, location.origin)
        if (namedStarter) url.searchParams.set('nuxt', STARTERS[namedStarter].major)
        const r = await fetch(url)
        const body = await r.json().catch(() => null)
        if (!r.ok || !body?.files) {
          const detail = body?.message ?? `the server answered HTTP ${r.status} with ${r.headers.get('content-type') ?? 'no content type'} instead of the project`
          throw Object.assign(new Error(detail), { name: `Could not import ${importName(source)}` })
        }
        mark('import')
        return body as ImportedProject
      })()
      // Awaited after the boot (and where it is used), not left unhandled until then.
      importing?.catch(() => {})
      const { Vivari } = await import('@vivari/core')
      const params = new URLSearchParams(location.search)
      // ?snap=full picks public/snapshots/nuxt-v4-full.vvsnap (not pruned), and so on.
      const variant = params.get('snap')
      const snapName = `nuxt-${starter}${variant ? `-${variant.replace(/[^a-z0-9-]/gi, '')}` : ''}`
      // The starter snapshot's version, for the installs kept in this browser (../installs.ts).
      let snapshotTag = ''
      // What an install's node_modules follows from: the starter's node_modules, and what
      // package.json and the lockfile ask for.
      const installKey = (packageJson = '', lockfile = '') => {
        let pnpm
        try { pnpm = JSON.parse(packageJson).pnpm } catch { /* dependencies() is null too */ }
        return digest(JSON.stringify([snapName, snapshotTag, dependencies(packageJson), pnpm, lockfile]))
      }
      // Packs node_modules as the install left it, under the key it ran from and the one
      // its lockfile now gives, without pnpm's store (hard links the snapshot would
      // copy: +210 MB for @nuxt/ui) and caches. The starter's store stays in place.
      async function keepInstall(vm: VivariInstance, before: string) {
        const [packageJson, lockfile] = await Promise.all(['package.json', LOCKFILE].map(p => vm.fs.readFile(`${APP_DIR}/${p}`, 'utf-8') as Promise<string>))
        const t0 = performance.now()
        // Transferred from Vivari's worker, so on an ArrayBuffer of its own.
        const bytes = await vm.snapshot(`${APP_DIR}/node_modules`, { exclude: ['.pnpm-store', '.pnpm-cache', '.cache', '.vite'] }) as Uint8Array<ArrayBuffer>
        const packed = performance.now() - t0
        await saveInstall([...new Set([await installKey(packageJson, lockfile), before])], bytes, lockfile!)
        console.info(`[installs] kept node_modules: ${(bytes.byteLength / 1048576).toFixed(1)} MB, packed in ${Math.round(packed)} ms, written in ${Math.round(performance.now() - t0 - packed)} ms`)
      }

      phase.value = 'booting'
      // Download the snapshot while the kernel boots: they do not depend on each other.
      // ?nocache measures a first visit: the snapshot skips the HTTP cache.
      const fetchSnapshot = (cache: RequestCache) => fetch(`/snapshots/${snapName}.vvsnap`, { cache }).then(async (r) => {
        // A 4xx comes back the same every time, so it is not retried (see below).
        if (!r.ok || !r.body) throw Object.assign(new Error(`snapshot ${snapName}: HTTP ${r.status}`), { final: r.status < 500 })
        snapshotTag = r.headers.get('etag') ?? ''
        // Content-Length is the size on the wire, so it is only a total when not encoded.
        const length = Number(r.headers.get('content-length'))
        const total = length && !r.headers.get('content-encoding') ? length : undefined
        const chunks: Uint8Array[] = []
        let loaded = 0
        // A reader, not for await: Safari's ReadableStream is not async-iterable.
        const reader = r.body.getReader()
        for (let read = await reader.read(); !read.done; read = await reader.read()) {
          chunks.push(read.value)
          loaded += read.value.byteLength
          download.value = { loaded, total }
        }
        const bytes = new Uint8Array(loaded)
        let at = 0
        for (const chunk of chunks) {
          bytes.set(chunk, at)
          at += chunk.byteLength
        }
        return bytes
      })
      // A connection that drops partway through the download (17 to 33 MB) fails the read
      // ("Error in input stream" in Firefox, "network error" in Chromium) after the
      // response has started, so nothing below fetch() can resume it: download it
      // again, past the HTTP cache, before giving up.
      const snapshotBytes = (async () => {
        // Without ?nuxt=, the import names the starter to download; on another than
        // this page's, the page loads again on it, as the menu by the title would.
        if (importing && !namedStarter) {
          const { starter: wanted } = await importing
          if (wanted !== starter) {
            location.replace(withStarter(new URL(location.href), wanted))
            return new Promise<never>(() => {})
          }
        }
        for (let attempt = 1; ; attempt++) {
          try {
            const bytes = await fetchSnapshot(attempt > 1 ? 'reload' : params.has('nocache') ? 'no-store' : 'default')
            mark('snapshot')
            return bytes
          } catch (err) {
            if (attempt === 3 || (err as { final?: boolean }).final) throw err
            console.warn(`[playground] snapshot download failed (attempt ${attempt}), retrying:`, err)
            download.value = { loaded: 0 }
            await new Promise(resolve => setTimeout(resolve, 1000 * attempt))
          }
        }
      })()
      snapshotBytes.catch(() => {})
      // VFS whole-file compression makes the restore 12x slower (6.0 s vs 0.5 s for
      // the starter) in exchange for memory; ?compress=1 turns it back on.
      // public/preview-sw.js is the SDK's Service Worker with a stopped page for pop-outs.
      // depCache: false, as installs.ts keeps the packed install: Vivari's own cache
      // packed node_modules with pnpm's store and caches (591 MB with @nuxt/ui) after
      // every new lockfile, and reads it back only when node_modules is missing, which
      // the starter snapshot never leaves it. What earlier visits stored there goes.
      vivari = await Vivari.boot({ compress: params.get('compress') === '1', depCache: false, serviceWorkerUrl: '/preview-sw.js' })
      navigator.storage?.getDirectory?.().then(root => root.removeEntry('vv-depcache', { recursive: true })).catch(() => {})
      checkCredentialless()
      mark('boot')
      // An import that failed stops the start here, not after the starter's download.
      await importing

      phase.value = 'downloading'
      const bytes = await snapshotBytes

      phase.value = 'restoring'
      // The VFS is mirrored to OPFS, so an earlier visit's files are still there and
      // the restore only overwrites the starter's: clear the project first (not
      // node_modules or .nuxt, which the restore and nuxt dev rewrite anyway).
      if (await vivari.fs.exists(APP_DIR)) {
        for (const name of await vivari.fs.readdir(APP_DIR)) if (!HIDDEN.includes(name)) await vivari.fs.rm(`${APP_DIR}/${name}`)
        // Starters before pnpm were installed with npm, whose real directories are
        // where pnpm's layout puts symlinks: clear node_modules once.
        if (await vivari.fs.exists(`${APP_DIR}/node_modules`) && !await vivari.fs.exists(`${APP_DIR}/node_modules/.modules.yaml`)) {
          await vivari.fs.rm(`${APP_DIR}/node_modules`)
        }
      }
      await vivari.restore(bytes, { mountPoint: APP_DIR })
      mark('restore')
      nuxtVersion.value = JSON.parse(await vivari.fs.readFile(`${APP_DIR}/node_modules/nuxt/package.json`, 'utf-8')).version
      // The VM's fetch is the browser's, and Google Fonts' and Fontshare's APIs send no
      // CORS headers: @nuxt/fonts (in @nuxt/ui) reaches them through unifont's proxy,
      // which it only picks by itself in a browser tab or a WebContainer. Nuxt reads
      // ~/.nuxtrc under the project's own config, which can still set fonts.apiBase.
      // It also enables Nuxt/Nitro diagnostics_channel tracing and registers the
      // playground's trace collector plugin without touching the user's nuxt.config.ts.
      await vivari.fs.writeFile('/home/user/.nuxtrc', [
        'fonts.apiBase=https://proxy.unifont.dev',
        'tracingChannel.nuxt=true',
        'tracingChannel.functions=true',
        'tracingChannel.srvx=true',
        'tracingChannel.h3=false',
        'tracingChannel.unstorage=false',
        'tracingChannel.db0=false',
        `nitro.plugins[]=${TRACE_PLUGIN_PATH}`
      ].join('\n') + '\n')
      // Tail completed request traces out of the VM onto the page, like WATCHER.
      // Only record traces that start once the server has answered its first readiness
      // check (`server-ready`), skipping cold-start probes and loading-screen polls.
      let serverReadyAt = 0
      void vivari.spawn('node', ['-e', TRACE_TAILER]).then(async (tailer) => {
        let rest = ''
        for await (const chunk of tailer.stdout) {
          const lines = (rest + chunk).split('\n')
          rest = lines.pop()!
          for (const line of lines) {
            if (!line) continue
            try {
              const trace = JSON.parse(line) as TraceRequest
              if (!serverReadyAt || trace.timestamp < serverReadyAt) continue
              traceBuffer.push(trace)
              if (traceBuffer.length > 60) traceBuffer.shift()
              for (const listener of traceListeners) listener(trace)
            } catch {}
          }
        }
      })
      await vivari.fs.mkdir('/home/user/.config/pnpm', { recursive: true })
      await vivari.fs.writeFile(VM_ENV.pnpm_config_global_pnpmfile, PNPMFILE)
      // Not awaited: nothing before the first pnpm command needs it.
      const linked = vivari.spawn('node', ['-e', LINKER]).then(async (linker) => {
        if (await linker.exit) console.error('[pnpm store]', await linker.output.text())
      })

      const exported = await vivari.export(APP_DIR, { exclude: HIDDEN })
      for (const file of exported.files) original[file.path] = toText(file.path, file.contents)
      starterId = await digest(JSON.stringify(Object.keys(original).sort().map(p => [p, original[p]])))
      if (importing) {
        const { files, ...about } = await importing
        // The import replaces the starter's files, but for its package.json, when the
        // directory has none, and the lockfile, which pnpm installs what package.json
        // adds against.
        named = { ...files }
        for (const keep of ['package.json', LOCKFILE]) if (!(keep in named) && keep in original) named[keep] = original[keep]!
        imported.value = { ...about, name: importName(source!), forge: FORGES[source!.forge].label, url: importWebUrl(source!, about.sha), files: Object.keys(files).length }
      }
      const seed = { ...original }
      const { files: link, layout: linkLayout } = parseHash(location.hash)
      const project = { ...named }
      for (const [path, contents] of Object.entries(link ? await decodeFiles(link) : {})) {
        if (contents === null) delete project[path]
        else project[path] = contents
      }
      base = diffOf(original, project)
      draftKey = await draftKeyOf(link)
      // A link pasted over this page only changes the hash, which loads nothing.
      addEventListener('hashchange', () => location.reload())
      const draft = await loadDraft(draftKey).catch(() => undefined)
      const applied = { ...draft?.files ?? base }
      if (draft) {
        // A draft taken against an earlier deployment's starter keeps the visitor's
        // files but not their lockfile: it pins that starter's versions, which pnpm
        // would download again over the ones in node_modules. With the new starter's
        // lockfile it only resolves what their package.json adds.
        const starterUpdated = draft.starter !== starterId
        if (starterUpdated) delete applied['pnpm-lock.yaml']
        changed.value = true
        restored.value = { savedAt: draft.savedAt, starterUpdated }
      }
      for (const [path, contents] of Object.entries(applied)) {
        if (contents === null) {
          delete seed[path]
          await vivari.fs.rm(`${APP_DIR}/${path}`)
        } else {
          seed[path] = contents
          await vivari.fs.writeFile(`${APP_DIR}/${path}`, toBytes(contents))
        }
      }
      // node_modules is the starter's: a draft or a share link whose package.json asks
      // for other packages gets them before nuxt dev needs them, from this browser's last
      // install of the same project when it kept one, or else from `pnpm install`.
      const wanted = dependencies(seed['package.json'])
      let install = !!wanted && wanted !== dependencies(original['package.json'])
      const keyBefore = install && snapshotTag && canKeepInstalls() ? await installKey(seed['package.json'], seed[LOCKFILE]) : ''
      const cached = keyBefore ? await loadInstall(keyBefore).catch(() => undefined) : undefined
      if (cached) {
        phase.value = 'installing'
        const t0 = performance.now()
        const size = cached.bytes.byteLength
        try {
          await vivari.restore(cached.bytes, { mountPoint: `${APP_DIR}/node_modules` })
          seed[LOCKFILE] = cached.lockfile
          await vivari.fs.writeFile(`${APP_DIR}/${LOCKFILE}`, cached.lockfile)
          install = false
          installRestored.value = `${(size / 1048576).toFixed(1)} MB in ${Math.round(performance.now() - t0)} ms`
          mark('install')
        } catch (e) {
          console.warn('[installs] not restored, installing instead', e)
        }
      }
      // The editor opens on the text it held, so what was not saved is unsaved again.
      const editor = { ...seed }
      for (const [path, text] of Object.entries(draft?.unsaved ?? {})) if (path in seed) editor[path] = text
      // The draft's tabs, view and preview path as they were left, else the link's.
      const opened = draft?.layout ?? linkLayout
      layout.value = { ...opened, open: opened.open ?? defaultOpen(diffOf(named, editor)) }
      if (opened.preview) previewPath.value = opened.preview
      const rooted = (files: Record<string, string>) => Object.entries(files).map(([p, c]) => [`/${p}`, c] as const)
      fs.value = new FileSystem(Object.fromEntries(rooted(editor)))
      vmSync = sync(vivari, fs.value, new Map(rooted(seed)))
      fs.value.onDidChange(() => scheduleDraft())
      // Once now too: a draft brought onto a new starter is kept as one against it.
      scheduleDraft()

      phase.value = 'starting'
      frame = iframe
      vivari.attachPreview(iframe)
      relayToPopouts(vivari)
      trackPreviewPath(iframe)
      // The preview opens as soon as nuxt dev listens, about a second after it is
      // run and well before it can render: Nuxt CLI answers with its loading screen
      // until then, which reloads itself into the app. The port is bound, closed and
      // bound again within a few ms while nuxt dev starts, so only one that stays
      // bound counts. The same goes for a nuxt dev run again from the terminal (or
      // restarted with `r`), which comes back on the page the preview was showing.
      // The frame keeps its old document (the app, or Vivari's "No server listening")
      // until that request is answered, about 3 s later, so it counts as serving only
      // once the new page has loaded. Until then the preview says nuxt dev is starting.
      let bound: ReturnType<typeof setTimeout> | undefined
      let binds = 0
      vivari.on('port', (port, kind) => {
        if (port !== PORT) return
        clearTimeout(bound)
        const bind = ++binds
        if (kind === 'close') {
          serving.value = false
          restarting.value = false
          return
        }
        bound = setTimeout(() => {
          if (!previewUrl.value) {
            serving.value = true
            // At the link's or the draft's path, else at /.
            previewUrl.value = vivari!.previewUrl(PORT, previewPath.value)
            return
          }
          restarting.value = true
          iframe.addEventListener('load', () => {
            if (bind !== binds) return
            restarting.value = false
            serving.value = true
          }, { once: true })
          openPreview()
        }, 100)
      })
      // The server has answered a request: from here the app itself is on its way.
      vivari.on('server-ready', (port) => {
        if (port !== PORT || timings.serverReady) return
        serverReadyAt = Date.now()
        mark('serverReady')
        phase.value = 'rendering'
        watchPreview(iframe)
      })
      const term = await terminal
      if (installRestored.value) {
        term.write(`\x1B[2mnode_modules: restored from this browser's last install of this project (${installRestored.value})\x1B[0m\r\n`)
        await hoistHiddenDeps(vivari)
      }
      if (install) {
        phase.value = 'installing'
        await linked
        const code = await installPackages(vivari, term)
        mark('install')
        phase.value = 'starting'
        // Kept once the app has rendered, so packing it does not slow nuxt dev's start.
        if (code === 0 && keyBefore) {
          const vm = vivari
          const stop = watch(phase, (now) => {
            if (now !== 'ready') return
            stop()
            keepInstall(vm, keyBefore).catch(e => console.warn('[installs] not kept', e))
          })
        }
      }
      // Write the tracing collector after any node_modules restore or pnpm install so a
      // cached install snapshot can never overwrite it with a stale version.
      await vivari.fs.mkdir(TRACE_DIR, { recursive: true })
      await vivari.fs.writeFile(TRACE_PLUGIN_PATH, TRACING_PLUGIN)
      await openShell(vivari, term, `nuxt dev --port ${PORT}`)
      mark('spawn')
    } catch (e) {
      phase.value = 'error'
      error.value = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    }
  }

  // Runs `pnpm install` on the terminal, as if typed there. It is not typed into the
  // shell so that its end is known: the start's steps show it, and nuxt dev starts
  // after it whether or not it worked (the terminal says why it did not).
  async function installPackages(vm: VivariInstance, term: Terminal) {
    term.write('\x1B[2m$ pnpm install --ignore-scripts\x1B[0m\r\n')
    // Without the project's own scripts: its postinstall is `nuxt prepare`, which
    // nuxt dev does next anyway. CI=true disables pnpm 11's interactive node_modules
    // purge prompt (e.g. when an imported repo's pnpm-workspace.yaml sets
    // shamefullyHoist: true); --no-frozen-lockfile overrides CI's frozen-lockfile default.
    const proc = await vm.spawn('pnpm', ['install', '--ignore-scripts', '--no-frozen-lockfile'], {
      cwd: APP_DIR,
      env: { ...VM_ENV, CI: 'true' }
    })
    for await (const chunk of proc.output) {
      term.write(chunk.replace(/\r?\n/g, '\r\n'))
      logs.value = (logs.value + stripAnsi(chunk)).slice(-20000)
    }
    const code = await proc.exit
    if (code === 0) await hoistHiddenDeps(vm)
    term.write('\r\n')
    return code
  }

  async function hoistHiddenDeps(vm: VivariInstance) {
    const hoist = await vm.spawn('node', ['-e', HOISTER], { cwd: APP_DIR })
    if (await hoist.exit) console.error('[pnpm hoist]', await hoist.output.text())
  }

  // Vivari's interactive `sh`, on a TTY sized to the terminal: it edits the line,
  // keeps history, and turns Ctrl+C into a SIGINT for the command in the foreground.
  // `run` is typed into the first one; after `exit`, a fresh shell takes its place.
  async function openShell(vm: VivariInstance, term: Terminal, run?: string) {
    const shell = await vm.spawn('sh', [], {
      cwd: APP_DIR,
      env: { ...VM_ENV, PORT: String(PORT), ...run && { VV_RUN: run } },
      terminal: { cols: term.cols, rows: term.rows }
    })
    const input = shell.input.getWriter()
    const subscriptions = [
      term.onData(data => void input.write(data)),
      term.onResize(size => shell.resize(size))
    ]
    // xterm may have fitted itself to the panel while the shell was starting.
    shell.resize({ cols: term.cols, rows: term.rows })
    void (async () => {
      for await (const chunk of shell.output) {
        term.write(chunk)
        const text = stripAnsi(chunk)
        logs.value = (logs.value + text).slice(-20000)
        for (const listener of outputListeners) listener(text)
      }
    })()
    void shell.exit.then(() => {
      for (const s of subscriptions) s.dispose()
      if (vm.destroyed) return
      term.write('\r\n')
      return openShell(vm, term)
    })
  }

  // The preview first shows Nuxt CLI's "Starting Nuxt..." page, which reloads
  // itself; the app counts as rendered once #__nuxt is in the document, and as
  // hydrated once Vue has mounted on it. An error page the server rendered without the
  // app (Nitro's, for a Vite error) never hydrates: the start is over once it shows, so
  // the preview bar can reload it after a fix. The loading screen answers 503.
  function watchPreview(iframe: HTMLIFrameElement) {
    const timer = setInterval(() => {
      let doc: Document | null = null
      try { doc = iframe.contentDocument } catch { /* cross-origin preview: no timings */ }
      const root = doc?.querySelector<HTMLElement & { __vue_app__?: unknown }>('#__nuxt')
      if (root && !timings.firstRender && root.childElementCount > 0) mark('firstRender')
      if (root?.__vue_app__ && !timings.hydrated) {
        mark('hydrated')
        phase.value = 'ready'
        clearInterval(timer)
      }
      // responseStatus is 0 where the browser does not report it.
      const status = (doc?.defaultView?.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.responseStatus ?? 0
      if (!root && doc?.readyState === 'complete' && status >= 400 && status !== 503) {
        phase.value = 'ready'
        clearInterval(timer)
      }
    }, 100)
  }

  // The frame is same-origin, so its location is readable: on each load, and on each
  // client-side navigation (Vue Router's pushState), which the Navigation API reports.
  // A load is at /preview/3000/<path>; the app's router, whose base is /, then pushes
  // paths without that prefix.
  function trackPreviewPath(iframe: HTMLIFrameElement) {
    const prefix = new RegExp(`^/preview/${PORT}(?=/|$)`)
    const read = () => {
      try {
        const at = iframe.contentWindow?.location
        if (at?.origin === location.origin && at.protocol.startsWith('http')) {
          previewPath.value = (at.pathname.replace(prefix, '') || '/') + at.search + at.hash
        }
      } catch { /* a browser error page is cross-origin */ }
    }
    iframe.addEventListener('load', () => {
      if (previewUrl.value) previewLoaded.value = true
      read()
      try {
        const win = iframe.contentWindow as (Window & { navigation?: EventTarget }) | null
        win?.navigation?.addEventListener('currententrychange', read)
      } catch { /* a browser error page is cross-origin */ }
    })
  }

  /** Loads `path` in the preview from the server, so nuxt dev renders it again. */
  function openPreview(path = previewPath.value) {
    if (vivari && frame) frame.src = vivari.previewUrl(PORT, path)
  }

  // Opens the preview in its own tab. The URL carries this tab's kernel token, so the
  // shared Service Worker routes the tab's requests to this VM. Window.open's null
  // return is expected: COOP severs the new tab from this one.
  function popOutPreview() {
    if (vivari) window.open(vivari.previewUrl(PORT, previewPath.value), '_blank')
  }

  // Tells the preview Service Worker whether this browser keeps a frame served with
  // COEP: credentialless cross-origin isolated inside this page (public/preview-sw.js
  // then serves previews with it, so they load images from hosts that send no CORP).
  // Safari reads the value as no policy and refuses the frame: its load leaves a
  // document this page cannot read, and the worker keeps require-corp.
  function checkCredentialless() {
    const probe = document.createElement('iframe')
    probe.hidden = true
    probe.src = '/__coep-credentialless'
    probe.addEventListener('load', () => {
      let supported = false
      try { supported = probe.contentDocument?.title === 'credentialless' && probe.contentWindow!.crossOriginIsolated } catch { /* refused */ }
      probe.remove()
      navigator.serviceWorker.controller?.postMessage({ type: 'play-coep-credentialless', supported })
    }, { once: true })
    document.body.append(probe)
  }

  // attachPreview delivers the dev server's ws/SSE frames (Vite HMR) only to the
  // iframe. A popped-out tab can't be reached by postMessage, so hand them to the
  // Service Worker too, which forwards them to the preview tabs; Vivari's Studio does
  // the same. Its outbound frames already reach the kernel through the Service Worker.
  // `internal` is outside Vivari's semver: recheck this when @vivari/core changes.
  function relayToPopouts(vm: VivariInstance) {
    for (const type of ['vv-ws', 'vv-sse']) {
      vm.internal.on(type, (m) => {
        const msg = (m as { msg?: object }).msg
        if (msg) navigator.serviceWorker.controller?.postMessage({ ...msg, type, dir: 'in' })
      })
    }
  }

  // Keeps the editor's FileSystem and the VM's directory the same, both ways. An
  // edit reaches the VM when its file is saved (Mod-S); a created, deleted or renamed
  // path goes 300 ms after its last change. The VM's own changes (nuxt, the terminal)
  // come back through WATCHER. `synced` is what the VM holds for each file as far
  // as the editor knows, starting from `synced`: a file is unsaved while its text
  // differs from it, and a watcher event the editor's own write caused is told apart by it.
  function sync(vm: VivariInstance, files: FileSystem, synced: Map<string, string>) {
    const pending = new Map<string, ReturnType<typeof setTimeout>>()

    async function toVM(path: string) {
      pending.delete(path)
      const target = APP_DIR + path
      const type = files.stat(path)
      if (!type) {
        for (const p of synced.keys()) if (p === path || p.startsWith(`${path}/`)) synced.delete(p)
        await vm.fs.rm(target)
      } else if (type === 'directory') {
        await vm.fs.mkdir(target)
      } else {
        const text = files.read(path)
        if (synced.get(path) === text) return
        synced.set(path, text)
        await vm.fs.writeFile(target, toBytes(text))
      }
    }
    files.onDidChange((changes) => {
      for (const { type, path } of changes) {
        if (type === 'changed' && files.stat(path) === 'file') continue // waits for a save
        clearTimeout(pending.get(path))
        pending.set(path, setTimeout(() => toVM(path).catch(e => console.error('[sync] to VM', path, e)), 300))
      }
    })

    async function fromVM(path: string) {
      if (pending.has(path)) return // the editor's newer edit wins
      const stats = await vm.fs.stat(APP_DIR + path).catch(() => null)
      if (!stats) {
        synced.delete(path)
        if (files.exists(path)) files.delete(path)
      } else if (stats.isDirectory()) {
        if (!files.exists(path)) files.createDirectory(path)
      } else {
        if (synced.has(path) && !isSaved(path)) return // the editor's unsaved edit wins
        const text = toText(path, await vm.fs.readFile(APP_DIR + path))
        if (synced.get(path) === text || pending.has(path)) return
        synced.set(path, text)
        files.write(path, text)
      }
    }
    const seen = new Map<string, ReturnType<typeof setTimeout>>()
    void vm.spawn('node', ['-e', WATCHER]).then(async (watcher) => {
      let rest = ''
      for await (const chunk of watcher.stdout) {
        const lines = (rest + chunk).split('\n')
        rest = lines.pop()!
        for (const line of lines) {
          const rel = `/${line}`
          if (rel.split('/').some(segment => HIDDEN.includes(segment))) {
            for (const listener of generatedListeners) listener(rel)
            continue
          }
          clearTimeout(seen.get(rel))
          seen.set(rel, setTimeout(() => {
            seen.delete(rel)
            fromVM(rel).catch(e => console.error('[sync] from VM', rel, e))
          }, 50))
        }
      }
    })

    function isSaved(path: string) {
      return !files.exists(path) || files.stat(path) !== 'file' || synced.get(path) === files.read(path)
    }
    return {
      isSaved,
      /** The text the VM holds for a file; undefined for one it has not been sent yet. */
      saved: (path: string) => synced.get(path),
      save: (path: string) => toVM(path).catch(e => console.error('[sync] to VM', path, e))
    }
  }

  // The project as a diff from the starter (or `from`), the form share links and
  // drafts hold; `read` picks the text that counts as a file's.
  function diffFromStarter(files: FileSystem, read: (path: string) => string, from = original) {
    const diff: Diff = {}
    for (const p of files.files()) {
      const text = read(p)
      if (text !== from[p.slice(1)]) diff[p.slice(1)] = text
    }
    for (const p of Object.keys(from)) if (!files.exists(`/${p}`)) diff[p] = null
    return diff
  }

  /**
   * Puts the link to the project as the editor shows it in the address bar; resolves with it.
   * On an import, the link is the import at the commit it loaded, with what differs from it.
   */
  async function share() {
    const files = fs.value
    const diff = withoutLock(files ? diffFromStarter(files, p => files.read(p), named) : {})
    const link = Object.keys(diff).length ? await encodeFiles(diff) : ''
    const url = new URL(location.href)
    if (source && imported.value) {
      importKey = importPath({ ...source, ref: imported.value.sha })
      url.pathname = importPath({ ...source, ref: undefined })
      url.searchParams.set('ref', imported.value.sha)
    }
    url.hash = linkHash(link, shown(diff))
    history.replaceState(null, '', url)
    // The page is on that link from now on: what changes next is its draft, and the
    // one of the URL it left stays as it is.
    base = withoutLock(files ? diffFromStarter(files, p => files.read(p)) : {})
    draftKey = await draftKeyOf(link)
    scheduleDraft()
    return url.toString()
  }

  // What a link to `diff` says about the page: the tabs, view and preview path that
  // differ from what it would open on anyway (defaultOpen, the explorer, /).
  const shown = (diff: Diff): Layout => {
    const { open, active, view } = layout.value
    const opensAnyway = sameList(open, defaultOpen(diff)) && (!active || active === open?.[0])
    return { ...!opensAnyway && { open, active }, view: view === 'files' ? undefined : view, preview: previewPath.value }
  }

  /** The editor's tabs, the one shown and the sidebar's view, as they change. */
  function setLayout(editor: Layout) {
    layout.value = { ...editor, preview: previewPath.value }
    scheduleDraft()
  }
  watch(previewPath, (preview) => {
    layout.value = { ...layout.value, preview }
    scheduleDraft()
  })

  // Saves the draft 400 ms after the last change: what the VM holds as `files`, since
  // that is what the preview ran, and the editor's unsaved text next to it.
  function scheduleDraft(delay = 400) {
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      const files = fs.value
      if (!files || !vmSync || !drafting) return
      const saved = (p: string) => vmSync!.saved(p) ?? files.read(p)
      const diff = diffFromStarter(files, saved)
      const unsaved: Record<string, string> = {}
      for (const p of files.files()) if (files.read(p) !== saved(p)) unsaved[p.slice(1)] = files.read(p)
      // The install a link's package.json starts rewrites the lockfile: that alone is not a change.
      changed.value = !sameDiff(withoutLock(diff), withoutLock(base)) || Object.keys(unsaved).length > 0
      const key = draftKey
      const write = () => changed.value ? saveDraft(key, { files: diff, unsaved, layout: layout.value, starter: starterId, savedAt: Date.now() }) : deleteDraft(key)
      draftWrites = draftWrites.then(write).catch((e) => {
        drafting = false
        console.warn('[draft] not saved in this browser', e)
      })
    }, delay)
  }

  /** Whether the project differs from its starter: what switching starters can bring along. */
  const differsFromStarter = () => !!fs.value && Object.keys(withoutLock(diffFromStarter(fs.value, p => fs.value!.read(p)))).length > 0

  /**
   * Loads the page on another starter. With `carry`, on the project as the editor shows
   * it, moved onto that starter as a share link would be; without, on that starter (or
   * the draft this browser keeps for it). This project's draft stays where it is.
   */
  async function switchStarter(to: StarterId, carry: boolean) {
    const url = withStarter(new URL(location.href), to)
    url.hash = ''
    // An import's project comes along as a share link of the other starter's.
    if (source) {
      url.pathname = '/'
      url.searchParams.delete('ref')
    }
    const files = fs.value
    if (carry && files) {
      const diff = withoutLock(diffFromStarter(files, p => files.read(p)))
      if ('package.json' in diff) {
        const moved = diff['package.json'] && rebasePackageJson(diff['package.json'], JSON.parse(original['package.json'] ?? '{}'), STARTERS[to].packageJson)
        if (moved) diff['package.json'] = moved
        else delete diff['package.json']
      }
      if (Object.keys(diff).length) url.hash = linkHash(await encodeFiles(diff), shown(diff))
    }
    await leave(url)
  }

  /** Loads another URL once this project's draft holds the last edits. */
  async function leave(url: string | URL) {
    // The last edits' draft now, not 400 ms after them, and written before leaving.
    scheduleDraft(0)
    await new Promise(resolve => setTimeout(resolve))
    await draftWrites
    location.assign(url)
  }

  /** Drops the draft and loads the page again, on the starter or the share link it names. */
  async function reset() {
    drafting = false
    clearTimeout(draftTimer)
    await draftWrites
    await deleteDraft(draftKey).catch(() => {})
    // Also the escape from a kept install that went wrong: the next one installs again.
    await clearInstalls().catch(() => {})
    location.reload()
  }

  // What the workbench saves with Mod-S, and whether a file has nothing left to save.
  const save = (path: string) => vmSync?.save(path).then(() => scheduleDraft())
  const isSaved = (path: string) => vmSync?.isSaved(path) ?? true

  // Vivari's fs takes no trailing slash, so the project's root is APP_DIR itself.
  const inApp = (path: string) => path === '/' ? APP_DIR : APP_DIR + path
  // The project on the VM's disk, for the Modules panel: what it changes there comes
  // back to the editor through WATCHER, as the terminal's changes do.
  const project: Project = {
    async exec(command, args, onLine) {
      if (!vivari) throw new Error('The VM is not running')
      const proc = await vivari.spawn(command, args, { cwd: APP_DIR, env: VM_ENV })
      const input = proc.input.getWriter()
      const reply = (text: string) => void input.write(text)
      const stop = () => proc.kill()
      let output = ''
      let rest = ''
      for await (const chunk of proc.output) {
        const text = stripAnsi(chunk)
        output += text
        const lines = (rest + text).split('\n')
        rest = lines.pop()!
        for (const line of lines) onLine?.(line, reply, stop)
      }
      if (rest) onLine?.(rest, reply, stop)
      return { code: await proc.exit, output }
    },
    async read(path) {
      return new TextDecoder().decode(await vivari!.fs.readFile(APP_DIR + path))
    },
    async write(path, text) {
      await vivari!.fs.writeFile(APP_DIR + path, text)
    },
    // Read off the terminal: nuxt dev reports neither a restart nor its failure any
    // other way. In plain logs each rebuild ends with Nitro's line; its dashboard
    // (the terminal is a TTY) folds that into its logs view and redraws its status
    // line instead, from "BUILDING   compiling changes" back to "READY   …". A module
    // that breaks it prints an ERROR (or crashes the process) first.
    restarted(ms = 60_000) {
      return new Promise((resolve) => {
        const from = performance.now()
        let seen = ''
        const done = (result: { took: number, error?: string } | null) => {
          outputListeners.delete(listen)
          clearTimeout(timer)
          resolve(result)
        }
        const listen = (text: string) => {
          seen += text
          const failed = seen.match(/^.*\b(?:ERROR|Unhandled error)\b.*$/m)
          if (failed) done({ took: performance.now() - from, error: failed[0].replace(/^[\s●✖]+/, '').trim() })
          else if (seen.includes('Nuxt Nitro server built') || /\b(?:BUILDING|STARTING|RESTART) {2,}[\s\S]*\bREADY {2,}/.test(seen)) done({ took: performance.now() - from })
        }
        const timer = setTimeout(() => done(null), ms)
        outputListeners.add(listen)
      })
    },
    async fetch(path) {
      if (!vivari) throw new Error('The VM is not running')
      return fetch(vivari.previewUrl(PORT, path), { cache: 'no-store' })
    },
    // For the editor's language server: .nuxt and node_modules included.
    async stat(path) {
      const s = await vivari!.fs.stat(inApp(path)).catch(() => null)
      return s && { type: s.isDirectory() ? 2 : 1, mtime: s.mtimeMs, size: s.size }
    },
    readFile: path => vivari!.fs.readFile(inApp(path), 'utf-8').catch(() => null),
    async readDirectory(path) {
      const entries = await vivari!.fs.readdir(inApp(path), { withFileTypes: true }).catch(() => [])
      return entries.map(e => [e.name, e.isDirectory() ? 2 : 1] as [string, 1 | 2])
    },
    watchGenerated(listener) {
      generatedListeners.add(listener)
      return () => generatedListeners.delete(listener)
    },
    // Until nuxt dev first answers, and while it restarts: it writes .nuxt's types as it starts.
    watchSettling(listener) {
      return watch(() => SETTLING.includes(phase.value) || restarting.value || settlingWork.value > 0, listener, { immediate: true })
    },
    whileSettling(work) {
      settlingWork.value++
      void work.catch(() => {}).finally(() => settlingWork.value--)
    },
    onTrace(listener) {
      traceListeners.add(listener)
      return () => traceListeners.delete(listener)
    },
    recentTraces: () => [...traceBuffer],
    clearTraces() {
      traceBuffer.length = 0
    }
  }

  return { starter, source, imported, nuxtVersion, differsFromStarter, switchStarter, leave, phase, error, timings, download, logs, previewUrl, previewLoaded, previewPath, serving, restarting, fs, layout, setLayout, project, changed, restored, installRestored, start, openPreview, popOutPreview, share, reset, save, isSaved }
}
