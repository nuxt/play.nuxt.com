import type { Vivari as VivariInstance } from '@vivari/core'
import type { Terminal } from '@xterm/xterm'
import type { FileSystem } from 'codelet/workbench'
import type { ProjectFs } from '~/lsp/vue'

export const APP_DIR = '/home/user/app'
export const PORT = 3000
// Left out of the explorer and the sync: dependencies and what nuxt dev generates.
const HIDDEN = ['node_modules', '.nuxt', '.output', '.data', '.git']

/** The project inside the VM; paths are `/`-rooted inside APP_DIR. */
export interface Project extends ProjectFs {
  /** Runs a command in the project; `onLine` gets each line of its output as it comes. */
  exec(command: string, args: string[], onLine?: (line: string) => void): Promise<{ code: number, output: string }>
  read(path: string): Promise<string>
  write(path: string, text: string): Promise<void>
  /**
   * Resolves once nuxt dev has rebuilt after a change, with how long that took, or
   * with the error line it printed instead; null when it says neither within `ms`.
   */
  restarted(ms?: number): Promise<{ took: number, error?: string } | null>
}

export type Phase = 'idle' | 'booting' | 'downloading' | 'restoring' | 'starting' | 'rendering' | 'ready' | 'error'

/** One timestamp per step of a cold start, in ms since navigation start. */
export interface Timings {
  start?: number
  boot?: number
  snapshot?: number
  restore?: number
  spawn?: number
  serverReady?: number
  firstRender?: number
  hydrated?: number
}

const stripAnsi = (s: string) => s.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n')

// codelet's FileSystem holds text, so a binary file is held as a data: URI, the
// form its explorer and media tabs read; it goes back to the VM as bytes.
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon' }
const utf8 = new TextDecoder('utf-8', { fatal: true })
function toText(path: string, bytes: Uint8Array) {
  try {
    const text = utf8.decode(bytes)
    if (!text.includes('\0')) return text
  } catch { /* not UTF-8 */ }
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return `data:${MIME[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'};base64,${btoa(bin)}`
}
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
  pnpm_config_strict_dep_builds: 'false'
}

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
  const phase = ref<Phase>('idle')
  const error = ref<string | null>(null)
  const timings = reactive<Timings>({})
  // Bytes of the starter snapshot received so far, and its size when the response says.
  const download = ref<{ loaded: number, total?: number }>({ loaded: 0 })
  const logs = ref('')
  const previewUrl = ref<string | null>(null)
  // Whether port 3000 answers: false once nuxt dev stops, until it serves again.
  const serving = ref(false)
  // The path, query and hash the preview shows, as the app sees them (no /preview/3000).
  const previewPath = ref('/')
  let frame: HTMLIFrameElement | null = null
  // The editor's copy of the project, keyed by `/`-rooted paths inside APP_DIR.
  const fs = shallowRef<FileSystem | null>(null)
  // The starter as restored, for Share, keyed like share links: no leading slash.
  const original: Record<string, string> = {}
  let vivari: VivariInstance | null = null
  let vmSync: ReturnType<typeof sync> | null = null
  // Each chunk the shell prints, without ANSI codes, for Project.restarted.
  const outputListeners = new Set<(text: string) => void>()
  // Who hears about the .nuxt and node_modules entries WATCHER reports.
  const generatedListeners = new Set<(path: string) => void>()
  // Also a performance mark, `playground:<step>`, which scripts/bench-cold-start.sh reads.
  const mark = (k: keyof Timings) => { timings[k] = Math.round(performance.mark(`playground:${k}`).startTime) }

  /** Starts the VM; `terminal` is where its shell runs, awaited just before it starts. */
  async function start(iframe: HTMLIFrameElement, terminal: Promise<Terminal>) {
    mark('start')
    try {
      // The editor's ~190 kB (gzipped) loads while the VM boots, not before it.
      const codelet = import('codelet/workbench')
      const { Vivari } = await import('@vivari/core')
      const params = new URLSearchParams(location.search)
      // ?snap=full picks public/snapshots/nuxt-minimal-full.vvsnap (not pruned), and so on.
      const variant = params.get('snap')
      const snapName = variant ? `nuxt-minimal-${variant.replace(/[^a-z0-9-]/gi, '')}` : 'nuxt-minimal'

      phase.value = 'booting'
      // Download the snapshot while the kernel boots: they do not depend on each other.
      // ?nocache measures a first visit: the snapshot skips the HTTP cache.
      const snapshotBytes = fetch(`/snapshots/${snapName}.vvsnap`, { cache: params.has('nocache') ? 'no-store' : 'default' }).then(async (r) => {
        if (!r.ok || !r.body) throw new Error(`snapshot ${snapName}: HTTP ${r.status}`)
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
        mark('snapshot')
        return bytes
      })
      // VFS whole-file compression makes the restore 12x slower (6.0 s vs 0.5 s for
      // the starter) in exchange for memory; ?compress=1 turns it back on.
      vivari = await Vivari.boot({ compress: params.get('compress') === '1' })
      mark('boot')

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
      // Not awaited: nothing before the first `pnpm add` needs it.
      void vivari.spawn('node', ['-e', LINKER]).then(async (linker) => {
        if (await linker.exit) console.error('[pnpm store]', await linker.output.text())
      })

      const exported = await vivari.export(APP_DIR, { exclude: HIDDEN })
      for (const file of exported.files) original[file.path] = toText(file.path, file.contents)
      const seed = { ...original }
      const shared = location.hash.startsWith('#files=') ? await decodeFiles(location.hash.slice(7)) : {}
      for (const [path, contents] of Object.entries(shared)) {
        if (contents === null) {
          delete seed[path]
          await vivari.fs.rm(`${APP_DIR}/${path}`)
        } else {
          seed[path] = contents
          await vivari.fs.writeFile(`${APP_DIR}/${path}`, toBytes(contents))
        }
      }
      const { FileSystem } = await codelet
      fs.value = new FileSystem(Object.fromEntries(Object.entries(seed).map(([p, c]) => [`/${p}`, c])))
      vmSync = sync(vivari, fs.value)

      phase.value = 'starting'
      frame = iframe
      vivari.attachPreview(iframe)
      relayToPopouts(vivari)
      trackPreviewPath(iframe)
      vivari.on('port', (port, kind) => {
        if (port === PORT && kind === 'close') serving.value = false
      })
      vivari.on('server-ready', (port, url) => {
        if (port !== PORT) return
        const stopped = !serving.value
        serving.value = true
        if (timings.serverReady) {
          // nuxt dev reports ready more than once while it starts; only a server that
          // stopped and came back (restarted from the terminal) reloads the preview,
          // on the page it was showing.
          if (stopped) openPreview()
          return
        }
        mark('serverReady')
        phase.value = 'rendering'
        previewUrl.value = url
        watchPreview(iframe)
      })
      await openShell(vivari, await terminal, `nuxt dev --port ${PORT}`)
      mark('spawn')
    } catch (e) {
      phase.value = 'error'
      error.value = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    }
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
  // hydrated once Vue has mounted on it.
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
      read()
      const win = iframe.contentWindow as (Window & { navigation?: EventTarget }) | null
      win?.navigation?.addEventListener('currententrychange', read)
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
  // as the editor knows: a file is unsaved while its text differs from it, and a
  // watcher event the editor's own write caused is told apart by it.
  function sync(vm: VivariInstance, files: FileSystem) {
    const synced = new Map(files.files().map(p => [p, files.read(p)]))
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
      save: (path: string) => toVM(path).catch(e => console.error('[sync] to VM', path, e))
    }
  }

  async function shareUrl() {
    const changed: Record<string, string | null> = {}
    const files = fs.value
    if (files) {
      for (const p of files.files()) {
        const text = files.read(p)
        if (text !== original[p.slice(1)]) changed[p.slice(1)] = text
      }
      for (const p of Object.keys(original)) if (!files.exists(`/${p}`)) changed[p] = null
    }
    const url = new URL(location.href)
    url.hash = Object.keys(changed).length ? `files=${await encodeFiles(changed)}` : ''
    return url.toString()
  }

  // What the workbench saves with Mod-S, and whether a file has nothing left to save.
  const save = (path: string) => vmSync?.save(path)
  const isSaved = (path: string) => vmSync?.isSaved(path) ?? true

  // Vivari's fs takes no trailing slash, so the project's root is APP_DIR itself.
  const inApp = (path: string) => path === '/' ? APP_DIR : APP_DIR + path
  // The project on the VM's disk, for the Modules panel: what it changes there comes
  // back to the editor through WATCHER, as the terminal's changes do.
  const project: Project = {
    async exec(command, args, onLine) {
      if (!vivari) throw new Error('The VM is not running')
      const proc = await vivari.spawn(command, args, { cwd: APP_DIR, env: VM_ENV })
      let output = ''
      let rest = ''
      for await (const chunk of proc.output) {
        const text = stripAnsi(chunk)
        output += text
        const lines = (rest + text).split('\n')
        rest = lines.pop()!
        for (const line of lines) onLine?.(line)
      }
      if (rest) onLine?.(rest)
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
    }
  }

  return { phase, error, timings, download, logs, previewUrl, previewPath, serving, fs, project, start, openPreview, popOutPreview, shareUrl, save, isSaved }
}
