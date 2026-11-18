import type { Vivari as VivariInstance, VivariProcess } from '@vivari/core'

export const APP_DIR = '/home/user/app'
export const PORT = 3000
export const EDITABLE = ['app/app.vue', 'nuxt.config.ts', 'package.json']

export type Phase = 'idle' | 'booting' | 'downloading' | 'restoring' | 'starting' | 'rendering' | 'ready' | 'error'

/** One timestamp per step of a cold start, in ms since navigation start. */
export interface Timings {
  boot?: number
  snapshot?: number
  restore?: number
  spawn?: number
  serverReady?: number
  firstRender?: number
  hydrated?: number
}

const stripAnsi = (s: string) => s.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n')

// Share links carry only the files that differ from the starter, gzipped into the hash.
async function encodeFiles(files: Record<string, string>) {
  const stream = new Blob([JSON.stringify(files)]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
async function decodeFiles(encoded: string): Promise<Record<string, string>> {
  const bin = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return JSON.parse(await new Response(stream).text())
}

export function usePlayground() {
  const phase = ref<Phase>('idle')
  const error = ref<string | null>(null)
  const timings = reactive<Timings>({})
  const snapshotInfo = ref<{ name: string, bytes: number } | null>(null)
  const logs = ref('')
  const previewUrl = ref<string | null>(null)
  const files = reactive<Record<string, string>>({})
  const original: Record<string, string> = {}
  let vivari: VivariInstance | null = null
  let devProcess: VivariProcess | null = null
  const mark = (k: keyof Timings) => { timings[k] = Math.round(performance.now()) }

  async function start(iframe: HTMLIFrameElement) {
    try {
      const { Vivari } = await import('@vivari/core')
      const params = new URLSearchParams(location.search)
      // ?snap=full picks public/snapshots/nuxt-minimal-full.vvsnap (not pruned), and so on.
      const variant = params.get('snap')
      const snapName = variant ? `nuxt-minimal-${variant.replace(/[^a-z0-9-]/gi, '')}` : 'nuxt-minimal'

      phase.value = 'booting'
      // Download the snapshot while the kernel boots: they do not depend on each other.
      // ?nocache measures a first visit: the snapshot skips the HTTP cache.
      const snapshotBytes = fetch(`/snapshots/${snapName}.vvsnap`, { cache: params.has('nocache') ? 'no-store' : 'default' }).then(async (r) => {
        if (!r.ok) throw new Error(`snapshot ${snapName}: HTTP ${r.status}`)
        const bytes = new Uint8Array(await r.arrayBuffer())
        mark('snapshot')
        snapshotInfo.value = { name: snapName, bytes: bytes.byteLength }
        return bytes
      })
      // VFS whole-file compression makes the restore 12x slower (6.0 s vs 0.5 s for
      // the starter) in exchange for memory; ?compress=1 turns it back on.
      vivari = await Vivari.boot({ compress: params.get('compress') === '1' })
      mark('boot')

      phase.value = 'downloading'
      const bytes = await snapshotBytes

      phase.value = 'restoring'
      await vivari.restore(bytes, { mountPoint: APP_DIR })
      mark('restore')

      for (const path of EDITABLE) {
        original[path] = await vivari.fs.readFile(`${APP_DIR}/${path}`, 'utf-8')
        files[path] = original[path]
      }
      const shared = location.hash.startsWith('#files=') ? await decodeFiles(location.hash.slice(7)) : {}
      for (const [path, contents] of Object.entries(shared)) {
        files[path] = contents
        await vivari.fs.writeFile(`${APP_DIR}/${path}`, contents)
      }

      phase.value = 'starting'
      vivari.attachPreview(iframe)
      vivari.on('server-ready', (port, url) => {
        if (port !== PORT || timings.serverReady) return
        mark('serverReady')
        phase.value = 'rendering'
        previewUrl.value = url
        watchPreview(iframe)
      })
      devProcess = await vivari.spawn('node', ['node_modules/nuxt/bin/nuxt.mjs', 'dev', '--port', String(PORT)], {
        cwd: APP_DIR,
        env: { NUXT_TELEMETRY_DISABLED: '1', PORT: String(PORT) }
      })
      mark('spawn')
      void (async () => {
        for await (const chunk of devProcess!.output) logs.value = (logs.value + stripAnsi(chunk)).slice(-20000)
      })()
    } catch (e) {
      phase.value = 'error'
      error.value = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    }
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

  async function save(path: string) {
    if (!vivari) return
    await vivari.fs.writeFile(`${APP_DIR}/${path}`, files[path] ?? '')
  }

  async function shareUrl() {
    const changed = Object.fromEntries(Object.entries(files).filter(([p, c]) => c !== original[p]))
    const url = new URL(location.href)
    url.hash = Object.keys(changed).length ? `files=${await encodeFiles(changed)}` : ''
    return url.toString()
  }

  return { phase, error, timings, snapshotInfo, logs, previewUrl, files, start, save, shareUrl }
}
