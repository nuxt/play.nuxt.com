// The Pages view: the app's routes in the activity bar, each with the file under
// pages/ it comes from. The routes are Nuxt's own: nuxt dev's Vite serves the module
// Nuxt generates for its router (#build/routes), which already holds what Nuxt makes of
// each file name, nested routes, route groups and definePageMeta's path and alias.
// vue-router's matcher, built from it, tells which route the preview is on and fills
// a dynamic route's params, as the app's router would.
import { defineExtension } from '~/lib/extensions'
import type { FileSystem } from '~/lib/workbench/fs/filesystem'
import type { Ref } from 'vue'
import { h, reactive, watch } from 'vue'
import { createRouterMatcher, START_LOCATION, type RouteRecordRaw, type RouterMatcher } from 'vue-router'
import { APP_DIR, type Project } from './composables/usePlayground'
import PagesView from './components/PagesView.vue'

const CONTAINER = 'pages'
const VIEW = 'pages.list'
const ROUTES = '/_nuxt/@id/virtual:nuxt:.nuxt%2Froutes.mjs'

/** The preview, as app.vue shows it. */
export interface Preview {
  /** The path, query and hash it shows. */
  path: Readonly<Ref<string>>
  /** Whether nuxt dev answers in it. */
  live: Readonly<Ref<boolean>>
  open: (path: string) => void
}

/** A route as the view lists it; `id` is its name. */
export interface Page {
  id: string
  path: string
  file: string | null
  depth: number
  params: { name: string, optional: boolean, repeatable: boolean }[]
  alias: string[]
}
type State =
  | { status: 'waiting' | 'empty' }
  | { status: 'error', error: string }
  | { status: 'ready', pages: Page[] }

/** What PagesView draws, and what it can ask for. */
export interface PagesModel {
  state: State
  /** Whether nuxt dev answers in the preview. */
  live: boolean
  /** The preview's path, the ids of the routes it matches (outermost first) and their params. */
  current: { path: string, matched: string[], params: Record<string, string | string[]> }
  /** Why the last go() of each route failed, such as a required param left empty. */
  failures: Record<string, string>
  refresh: () => void
  open: (file: string) => void
  /** Shows the route in the preview, with `params` typed for it. */
  go: (id: string, params?: Record<string, string>) => void
}

// The module is plain JavaScript: an array of route objects whose components are lazy
// imports, which Nuxt 5 chains a .then() to for a page whose definePageMeta could not
// be read at build time. It is evaluated with import() standing for a promise that
// never settles but remembers its URL, and any other name in it, such as that page's
// `…Meta` or `createClientPage` around a .client.vue page, for a function that
// returns its first argument and has no properties.
const stub: unknown = new Proxy(() => {}, { get: () => undefined, apply: (_, __, args) => args[0] })
const scope = new Proxy({}, {
  has: (_, key) => typeof key === 'string' && key !== '__url' && !(key in globalThis),
  get: (_, key) => key === Symbol.unscopables ? undefined : stub
})
const URL_OF = Symbol('url')
function lazy(url: string) {
  const promise = { [URL_OF]: url, then: () => promise }
  return promise
}
/** The routes in the module's text, components as their URLs; null when it has none, as without a pages directory. */
function evaluate(code: string): RouteRecordRaw[] | null {
  const at = code.indexOf('\nexport default ')
  if (at < 0) return null
  const literal = code.slice(at + 16)
    .replace(/\n\/\/# sourceMappingURL=\S*\s*$/, '')
    .replace(/\bimport\(/g, '__url(')
  // eslint-disable-next-line no-new-func
  const routes: RouteRecordRaw[] = new Function('scope', '__url', `with (scope) { return (${literal}) }`)(scope, lazy)
  const resolve = (records: { component?: unknown, children?: unknown[] }[]) => {
    for (const record of records) {
      const component = typeof record.component === 'function' ? record.component() : record.component
      record.component = (component as Record<symbol, string> | undefined)?.[URL_OF] ?? (typeof component === 'string' ? component : undefined)
      if (record.children) resolve(record.children as typeof records)
    }
  }
  resolve(routes)
  return routes
}

/** `:id()` as vue-router writes a param without a pattern, read as `:id`. */
const display = (path: string) => path.replace(/\(\)/g, '')

export function pages(files: FileSystem, project: Project, preview: Preview) {
  let refresh: (delays?: number[]) => void = () => {}
  const extension = defineExtension({
    manifest: {
      name: 'pages',
      contributes: {
        viewsContainers: { activitybar: [{ id: CONTAINER, title: 'Pages', icon: 'signpost' }] },
        views: { [CONTAINER]: [{ id: VIEW, name: 'Pages', type: 'component' }] }
      }
    },
    activate(context, vscode, codelet) {
      let state: State = { status: 'waiting' }
      let matcher: RouterMatcher | null = null
      let text: string | null = null
      const failures: Record<string, string> = {}
      const model: PagesModel = reactive({
        state,
        live: preview.live.value,
        current: { path: preview.path.value, matched: [], params: {} },
        failures: {},
        refresh: () => void load(),
        open: file => void vscode.window.showTextDocument(vscode.Uri.file(file)),
        go: (id, params) => go(id, params)
      })
      const view = codelet.window.createComponentView(VIEW, () => h(PagesView, { model }))
      context.subscriptions.push(view)

      // A component's URL, as Vite serves it, back to the file in the editor: under
      // /_nuxt/@fs/ for a file outside Vite's root (a layer's), else inside the root,
      // which is srcDir: app/ in Nuxt 4's layout, the project's root in Nuxt 3's.
      function fileOf(url: unknown) {
        if (typeof url !== 'string' || !url.startsWith('/_nuxt/')) return null
        const rest = decodeURI(url.slice(7).split('?')[0]!)
        if (rest.startsWith(`@fs${APP_DIR}/`)) return rest.slice(3 + APP_DIR.length)
        return [`/app/${rest}`, `/${rest}`, `/src/${rest}`].find(p => files.exists(p))
          ?? files.files().find(p => p.endsWith(`/${rest}`)) ?? null
      }

      function list(routes: RouteRecordRaw[]): Page[] {
        matcher = createRouterMatcher(routes, {})
        const out: Page[] = []
        const order = (a: { record: { path: string } }, b: { record: { path: string } }) => a.record.path.localeCompare(b.record.path)
        const walk = (nodes: ReturnType<RouterMatcher['getRoutes']>, depth: number) => {
          for (const m of nodes.filter(n => !n.record.aliasOf).sort(order)) {
            out.push({
              id: String(m.record.name ?? m.record.path),
              path: display(m.record.path),
              file: fileOf(m.record.components?.default),
              depth,
              params: m.keys.map(k => ({ name: k.name, optional: k.optional, repeatable: k.repeatable })),
              alias: m.alias.map(a => display(a.record.path))
            })
            walk(m.children, depth + 1)
          }
        }
        walk(matcher.getRoutes().filter(m => !m.parent), 0)
        return out
      }

      function current() {
        const path = preview.path.value.replace(/[?#].*$/, '')
        try {
          const at = matcher?.resolve({ path }, START_LOCATION)
          return { path: preview.path.value, matched: at?.matched.map(r => String(r.name ?? r.path)) ?? [], params: at?.params ?? {} }
        } catch {
          return { path: preview.path.value, matched: [], params: {} }
        }
      }

      function post() {
        view.description = state.status === 'ready' ? `${state.pages.length} route${state.pages.length === 1 ? '' : 's'}` : undefined
        Object.assign(model, { state, live: preview.live.value, current: current(), failures: { ...failures } })
      }

      // One fetch now and one after each delay, until the module changes: nuxt dev
      // regenerates it a moment after a page is added, renamed or deleted, and a
      // new pages directory restarts Nuxt first.
      let timers: ReturnType<typeof setTimeout>[] = []
      refresh = (delays = [0]) => {
        for (const t of timers) clearTimeout(t)
        const before = text
        timers = delays.map(ms => setTimeout(async () => {
          if (text !== before) return
          await load()
        }, ms))
      }
      async function load() {
        if (!preview.live.value) {
          state = { status: 'waiting' }
          return post()
        }
        try {
          const res = await project.fetch(ROUTES)
          if (!res.ok) throw new Error(`nuxt dev answered ${res.status}`)
          const code = await res.text()
          if (code === text && state.status !== 'error') return
          text = code
          const routes = evaluate(code)
          state = routes?.length ? { status: 'ready', pages: list(routes) } : { status: 'empty' }
          if (!routes?.length) matcher = null
        } catch (e) {
          state = { status: 'error', error: e instanceof Error ? e.message : String(e) }
        }
        post()
      }

      // In the order nuxt dev may take to show a change: its watcher, then a restart.
      const SOON = [400, 1200, 2500, 5000, 9000]
      const touchesPages = (path: string) => /(?:^|\/)pages(?:\/|$)/.test(path) || /^\/nuxt\.config\.\w+$/.test(path)
      const off = files.onDidChange((changes) => {
        // An edit counts once saved (see `saved` below); a new, renamed or deleted
        // path reaches the VM 300 ms after it changes.
        if (changes.some(c => c.type !== 'changed' && touchesPages(c.path))) refresh(SOON)
      })
      const stopPath = watch(preview.path, post)
      const stopLive = watch(preview.live, live => live ? refresh(SOON) : load())
      context.subscriptions.push({ dispose: off }, { dispose: stopPath }, { dispose: stopLive })

      function go(id: string, params: Record<string, string> | undefined) {
        delete failures[id]
        let path: string
        try {
          // An id is a route's name, or its path when it has none (Nuxt 5 leaves a
          // page unnamed when its definePageMeta could not be read at build time).
          const record = matcher?.getRecordMatcher(id) ?? matcher?.getRoutes().find(m => m.record.path === id)
          if (!record) return
          const values: Record<string, string | string[]> = {}
          for (const key of record.keys) {
            const value = params?.[key.name]?.trim() ?? ''
            if (!value) continue
            // A repeatable param, [...slug], takes each segment of what was typed.
            values[key.name] = key.repeatable
              ? value.split('/').filter(Boolean).map(encodeURIComponent)
              : encodeURIComponent(value)
          }
          path = record.stringify(values)
        } catch (e) {
          failures[id] = (e instanceof Error ? e.message : String(e)).replace(/^Missing required param ['"](.+)['"]$/, 'Fill in $1')
          return post()
        }
        preview.open(path)
        post()
      }

      void load()
    }
  })
  return {
    extension,
    /** Files the workbench saved to the VM: a page's definePageMeta can change its route. */
    saved: (paths: string[]) => {
      if (paths.some(p => /(?:^|\/)pages\/.+\.vue$/.test(p))) refresh([400, 1200, 2500])
    }
  }
}
