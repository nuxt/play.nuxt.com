// The Tracing view: live Node diagnostics_channel / TracingChannel waterfall per
// server request, streamed from the VM's Nitro server plugin (app/tracing-collector.ts).
import { defineExtension } from '~/lib/extensions'
import type { FileSystem } from '~/lib/workbench/fs/filesystem'
import { h, reactive, watch } from 'vue'
import { APP_DIR, type Project } from './composables/usePlayground'
import type { Preview } from './pages'
import type { TraceRequest, TraceSpan } from './tracing-collector'
import TracingView from './components/TracingView.vue'

const CONTAINER = 'tracing'
const VIEW = 'tracing.list'
const MAX_REQUESTS = 60

export interface TracingModel {
  live: boolean
  recording: boolean
  requests: TraceRequest[]
  toggleRecording: () => void
  clear: () => void
  openPreview: (path: string) => void
  openFile: (file: string, line?: number) => void
  resolveFile: (span: TraceSpan, req: TraceRequest) => string | null
}

/** Resolves a span (or its request) back to a project file in the editor, when one exists. */
function findProjectFile(files: FileSystem, span: TraceSpan, req: TraceRequest): string | null {
  const all = files.files()

  // 1. Direct file path reported by the channel (nuxt.middleware path, or error stack).
  if (span.file) {
    const clean = span.file.startsWith(APP_DIR + '/')
      ? span.file.slice(APP_DIR.length)
      : (span.file.startsWith('/') ? span.file : `/${span.file}`)
    if (files.exists(clean)) return clean
  }

  // 2. Nuxt plugin name -> app/plugins/<name>.* or plugins/<name>.*
  if (span.channel === 'nuxt.plugin') {
    const name = String(span.attrs['plugin.name'] || '').replace(/^\d+\./, '')
    if (name && name !== 'anonymous') {
      const hit = all.find(p => /\/plugins\//.test(p) && p.toLowerCase().includes(name.toLowerCase()))
      if (hit) return hit
    }
  }

  // 3. Nuxt middleware name -> app/middleware/<name>.*
  if (span.channel === 'nuxt.middleware') {
    const name = String(span.attrs['middleware.name'] || '')
    if (name && name !== 'anonymous') {
      const hit = all.find(p => /\/middleware\//.test(p) && p.toLowerCase().includes(name.toLowerCase()))
      if (hit) return hit
    }
  }

  // 3b. Nuxt server function -> server/functions/<file>.*
  if (span.kind === 'function') {
    const fnFile = String(span.attrs['function.file'] || '').replace(/^\/+|\/+$/g, '')
    if (fnFile) {
      const hit = all.find(p => p.startsWith('/server/functions/') && (p.includes(`/${fnFile}.`) || p.includes(`/${fnFile}/index.`)))
      if (hit) return hit
    }
  }

  // 4. Server route -> server/api/... or server/routes/...
  if (span.kind === 'server') {
    const routePath = String(span.attrs['url.path'] || req.path).split('?')[0] || '/'
    const clean = routePath.replace(/^\/+|\/+$/g, '')
    if (clean) {
      const method = String(span.attrs['http.method'] || req.method || '').toLowerCase()
      const methodHit = method && all.find(p => p.startsWith('/server/') && (p.includes(`/${clean}.${method}.`) || p.includes(`/${clean}/index.${method}.`)))
      if (methodHit) return methodHit
      const hit = all.find(p => p.startsWith('/server/') && (p.includes(`/${clean}.`) || p.includes(`/${clean}/index.`)))
      if (hit) return hit
    }
  }

  // 5. SSR render / request -> matching page under app/pages/ or app/app.vue.
  if (span.channel === 'nuxt.request' || span.channel === 'nuxt.render') {
    const routePath = String(span.attrs['url.path'] || req.path).split('?')[0] || '/'
    const clean = routePath.replace(/^\/+|\/+$/g, '')
    const candidates = clean
      ? [`/app/pages/${clean}.vue`, `/app/pages/${clean}/index.vue`, `/pages/${clean}.vue`]
      : ['/app/pages/index.vue', '/pages/index.vue', '/app/app.vue', '/app.vue']
    const exact = candidates.find(c => files.exists(c))
    if (exact) return exact
  }

  return null
}

export function tracing(files: FileSystem, project: Project, preview: Preview) {
  return defineExtension({
    manifest: {
      name: 'tracing',
      contributes: {
        viewsContainers: { activitybar: [{ id: CONTAINER, title: 'Tracing', icon: 'activity' }] },
        views: { [CONTAINER]: [{ id: VIEW, name: 'Tracing', type: 'component' }] }
      }
    },
    activate(context, vscode, codelet) {
      const model: TracingModel = reactive({
        live: preview.live.value,
        recording: true,
        requests: [...project.recentTraces()].reverse(),
        toggleRecording() {
          model.recording = !model.recording
          updateChrome()
        },
        clear() {
          model.requests.splice(0, model.requests.length)
          project.clearTraces()
          updateChrome()
        },
        openPreview(path: string) {
          preview.open(path)
        },
        openFile(file: string, line?: number) {
          const selection = line && line > 0 ? new vscode.Range(line - 1, 0, line - 1, 0) : undefined
          void vscode.window.showTextDocument(vscode.Uri.file(file), selection ? { selection } : undefined)
        },
        resolveFile(span, req) {
          return findProjectFile(files, span, req)
        }
      })

      const view = codelet.window.createComponentView(VIEW, () => h(TracingView, { model }))
      context.subscriptions.push(view)

      function updateChrome() {
        const count = model.requests.length
        const errors = model.requests.filter(r => r.error || (r.status !== undefined && r.status >= 500)).length
        view.description = count ? `${count} req${count === 1 ? '' : 's'}` : (model.recording ? 'Listening' : 'Paused')
        view.badge = errors > 0
          ? { value: errors, tooltip: `${errors} request${errors === 1 ? '' : 's'} with errors` }
          : undefined
      }

      const offTrace = project.onTrace((trace) => {
        if (!model.recording) return
        model.requests.unshift(trace)
        if (model.requests.length > MAX_REQUESTS) model.requests.length = MAX_REQUESTS
        updateChrome()
      })

      const stopLive = watch(preview.live, (live) => {
        model.live = live
      })

      context.subscriptions.push({ dispose: offTrace }, { dispose: stopLive })
      updateChrome()
    }
  })
}
