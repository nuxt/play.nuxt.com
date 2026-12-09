// The Pages view: the app's routes in the activity bar, each with the file under
// pages/ it comes from. The routes are Nuxt's own: nuxt dev's Vite serves the module
// Nuxt generates for its router (#build/routes), which already holds what Nuxt makes of
// each file name, nested routes, route groups and definePageMeta's path and alias.
// vue-router's matcher, built from it, tells which route the preview is on and fills
// a dynamic route's params, as the app's router would.
import { defineExtension } from '~/lib/editor/extensions'
import type { FileSystem } from '~/lib/editor/workbench/fs/filesystem'
import type { Ref } from 'vue'
import { watch } from 'vue'
import { createRouterMatcher, START_LOCATION, type RouteRecordRaw, type RouterMatcher } from 'vue-router'
import { APP_DIR, type Project } from './composables/usePlayground'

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
interface Page {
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
        views: { [CONTAINER]: [{ id: VIEW, name: 'Pages', type: 'webview' }] }
      }
    },
    activate(context, vscode) {
      let state: State = { status: 'waiting' }
      let matcher: RouterMatcher | null = null
      let text: string | null = null
      let view: import('~/lib/editor/extensions').WebviewView | undefined
      const failures: Record<string, string> = {}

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
        if (!view) return
        view.description = state.status === 'ready' ? `${state.pages.length} route${state.pages.length === 1 ? '' : 's'}` : undefined
        void view.webview.postMessage({ state, live: preview.live.value, current: current(), failures })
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
          failures[id] = (e instanceof Error ? e.message : String(e)).replace(/^Missing required param '(.+)'$/, 'Fill in $1')
          return post()
        }
        preview.open(path)
        post()
      }

      context.subscriptions.push(vscode.window.registerWebviewViewProvider(VIEW, {
        resolveWebviewView(webviewView) {
          view = webviewView
          webviewView.webview.options = { enableScripts: true }
          webviewView.webview.html = HTML
          context.subscriptions.push(
            webviewView.webview.onDidReceiveMessage((message) => {
              if (message?.type === 'ready') {
                post()
                void load()
              }
              if (message?.type === 'refresh') void load()
              if (message?.type === 'open' && typeof message.file === 'string') void vscode.window.showTextDocument(vscode.Uri.file(message.file))
              if (message?.type === 'go') go(message.id, message.params)
            }),
            webviewView.onDidDispose(() => { view = undefined })
          )
        }
      }))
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

// The view's frame is a sandboxed srcdoc document styled by codelet's --cl-* colors.
const HTML = /* html */ `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  * { box-sizing: border-box }
  body { display: flex; flex-direction: column; height: 100vh; overflow: hidden; margin: 0 -8px }
  .bar { display: flex; align-items: center; gap: 6px; padding: 0 8px 6px; border-bottom: 1px solid var(--cl-line); font-size: 12px; min-width: 0 }
  .dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--cl-muted) }
  .dot.live { background: #22c55e }
  .where { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace }
  .where .label { color: var(--cl-muted); font-family: inherit }
  .icon { flex: none; display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 4px;
    background: none; color: var(--cl-muted); cursor: pointer }
  .icon:hover, .icon:focus-visible { background: color-mix(in srgb, var(--cl-fg) 8%, transparent); color: var(--cl-fg); outline: none }
  .icon[aria-expanded="true"] { color: var(--cl-accent) }
  #list { flex: 1; overflow: auto; padding: 4px 0 8px }
  .msg { margin: 8px; color: var(--cl-muted); font-size: 12px; line-height: 1.5 }
  .msg code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--cl-fg) }
  .route { position: relative; display: flex; align-items: center; gap: 4px; padding-inline-end: 6px }
  .route:hover { background: color-mix(in srgb, var(--cl-fg) 5%, transparent) }
  .route[aria-current="page"] { background: color-mix(in srgb, var(--cl-accent) 12%, transparent) }
  .route[aria-current="page"]::before { content: ""; position: absolute; inset-block: 0; inset-inline-start: 0; width: 2px; background: var(--cl-accent) }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; padding: 4px 0; border: 0; background: none;
    color: inherit; font: inherit; text-align: start; cursor: pointer }
  .main:focus-visible { outline: 1px solid var(--cl-accent); outline-offset: -1px }
  .path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px }
  .param { color: var(--cl-accent) }
  .file { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--cl-muted); font-size: 11px }
  .tag { margin-inline-start: 4px; padding: 0 4px; border: 1px solid var(--cl-line); border-radius: 3px; font-size: 10px }
  .here { flex: none; width: 6px; height: 6px; margin-inline: 4px; border-radius: 50%; background: var(--cl-accent) }
  .form { display: flex; flex-direction: column; gap: 4px; padding: 4px 8px 8px }
  label { display: flex; align-items: center; gap: 6px; font-size: 12px }
  label span { flex: none; min-width: 48px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--cl-accent) }
  input { flex: 1; min-width: 0; padding: 3px 6px; border: 1px solid var(--cl-line); border-radius: 4px; background: var(--cl-bg);
    color: inherit; font: inherit; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px }
  input:focus-visible { outline: none; border-color: var(--cl-accent) }
  .foot { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--cl-muted) }
  .btn { margin-inline-start: auto; padding: 2px 8px; border: 1px solid var(--cl-accent); border-radius: 4px; background: var(--cl-accent);
    color: var(--cl-bg); font: inherit; font-size: 11px; font-weight: 600; cursor: pointer }
  .btn:hover, .btn:focus-visible { filter: brightness(1.1); outline: none }
  .error { color: #ef4444; font-size: 11px }
</style></head>
<body>
  <div class="bar">
    <span class="dot" id="dot"></span>
    <span class="where" id="where"></span>
    <button class="icon" id="refresh" type="button" title="Read the routes again" aria-label="Read the routes again">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>
    </button>
  </div>
  <div id="list" aria-live="polite"></div>
  <script>
    const api = acquireVsCodeApi();
    const list = document.getElementById("list");
    let data = null;
    // The route whose params are being asked for, and what was typed for each route.
    let asking = null;
    const typed = {};

    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const ARROW = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>';

    // The path with each param in the accent color.
    const pathNode = (path) => {
      const node = el("span", "path");
      let at = 0;
      for (const m of path.matchAll(/:[\\w]+(?:\\([^)]*\\))?[?*+]?/g)) {
        node.append(path.slice(at, m.index), el("span", "param", m[0]));
        at = m.index + m[0].length;
      }
      node.append(path.slice(at));
      node.title = path;
      return node;
    };
    // The file under pages/, and the layer it comes from when it is not the app's own.
    const fileNode = (file) => {
      const node = el("span", "file");
      if (!file) { node.textContent = "No file"; return node; }
      const at = file.lastIndexOf("/pages/");
      const root = at < 0 ? "" : file.slice(0, at);
      node.textContent = at < 0 ? file.slice(1) : file.slice(at + 7);
      if (root && root !== "/app" && root !== "/src") node.append(el("span", "tag", root.slice(1)));
      node.title = file.slice(1);
      return node;
    };

    function go(page) {
      api.postMessage({ type: "go", id: page.id, params: typed[page.id] });
    }

    function form(page) {
      // Not a <form>: the frame's sandbox does not allow submitting one.
      const node = el("div", "form");
      node.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); go(page); }
        if (e.key === "Escape") { asking = null; draw(); }
      });
      const values = typed[page.id] || (typed[page.id] = {});
      // A route the preview is on starts from its params.
      const on = data.current.matched.includes(page.id);
      for (const p of page.params) {
        const label = el("label");
        const input = el("input");
        input.name = p.name;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.placeholder = p.repeatable ? (p.optional ? "a/b (optional)" : "a/b") : p.optional ? "optional" : "";
        const now = on ? data.current.params[p.name] : undefined;
        if (values[p.name] === undefined && now !== undefined) values[p.name] = Array.isArray(now) ? now.join("/") : now;
        input.value = values[p.name] || "";
        input.addEventListener("input", () => { values[p.name] = input.value; });
        label.append(el("span", "", ":" + p.name), input);
        node.append(label);
      }
      const foot = el("div", "foot");
      const failure = data.failures[page.id];
      foot.append(failure ? el("span", "error", failure) : el("span", "", "Enter opens it in the preview"));
      const submit = el("button", "btn", "Go");
      submit.type = "button";
      submit.addEventListener("click", () => go(page));
      foot.append(submit);
      node.append(foot);
      return node;
    }

    function row(page) {
      const node = el("div", "route");
      node.style.paddingInlineStart = (8 + page.depth * 14) + "px";
      const here = data.current.matched.at(-1) === page.id;
      if (here) node.setAttribute("aria-current", "page");
      const dynamic = page.params.length > 0;
      // A route whose params can all be left out, as [[lang]], opens without them.
      const direct = page.params.every((p) => p.optional);
      const main = el("button", "main");
      main.type = "button";
      main.append(pathNode(page.path), fileNode(page.file));
      if (page.alias.length) main.querySelector(".file").append(" · also " + page.alias.join(", "));
      main.title = [page.file && "Open " + page.file.slice(1), direct && "show it in the preview"].filter(Boolean).join(" and ");
      main.addEventListener("click", () => {
        if (page.file) api.postMessage({ type: "open", file: page.file });
        if (direct) api.postMessage({ type: "go", id: page.id });
        else if (asking !== page.id) open(page.id);
      });
      node.append(main);
      if (here) {
        const dot = el("span", "here");
        dot.title = "The preview shows this route";
        dot.setAttribute("role", "img");
        dot.setAttribute("aria-label", dot.title);
        node.append(dot);
      }
      if (dynamic) {
        const ask = el("button", "icon");
        ask.type = "button";
        ask.innerHTML = ARROW;
        ask.title = "Fill in " + page.params.map((p) => ":" + p.name).join(", ") + " and open it in the preview";
        ask.setAttribute("aria-label", ask.title);
        ask.setAttribute("aria-expanded", String(asking === page.id));
        ask.addEventListener("click", () => toggle(page.id));
        node.append(ask);
      }
      return node;
    }

    function draw() {
      document.getElementById("dot").className = "dot" + (data.live ? " live" : "");
      const where = document.getElementById("where");
      where.replaceChildren(el("span", "label", data.live ? "Preview " : "Not running "), data.current.path);
      where.title = data.current.path;
      const { state } = data;
      if (state.status === "waiting") return list.replaceChildren(el("p", "msg", "The routes show once nuxt dev is running."));
      if (state.status === "error") return list.replaceChildren(el("p", "msg", "The routes could not be read: " + state.error + "."));
      if (state.status === "empty") {
        const msg = el("p", "msg");
        msg.innerHTML = "No pages yet. Each <code>.vue</code> file in <code>app/pages/</code> becomes a route, and <code>&lt;NuxtPage /&gt;</code> in <code>app.vue</code> shows the current one.";
        return list.replaceChildren(msg);
      }
      // A redraw keeps typing in the field that had focus; a form that opens takes it.
      const active = document.activeElement;
      const focused = active && active.tagName === "INPUT" ? active.name : null;
      const nodes = [];
      for (const page of state.pages) {
        nodes.push(row(page));
        if (asking === page.id && page.params.length) nodes.push(form(page));
      }
      list.replaceChildren(...nodes);
      const inputs = [...list.querySelectorAll(".form input")];
      const target = focused !== null ? inputs.find((i) => i.name === focused) : opening ? inputs[0] : null;
      opening = false;
      if (target) target.focus();
    }
    let opening = false;
    const open = (id) => { asking = id; opening = true; draw(); };
    const toggle = (id) => { if (asking === id) { asking = null; draw(); } else open(id); };

    document.getElementById("refresh").addEventListener("click", () => api.postMessage({ type: "refresh" }));
    let answered = false;
    addEventListener("message", (event) => {
      if (!event.data || !event.data.state) return;
      answered = true;
      data = event.data;
      const scroll = list.scrollTop;
      draw();
      list.scrollTop = scroll;
    });
    // The host can start listening after this page has loaded: ask until it answers.
    const ready = () => {
      if (answered) return;
      api.postMessage({ type: "ready" });
      setTimeout(ready, 500);
    };
    ready();
  <\/script>
</body>
</html>`
