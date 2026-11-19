// The Modules view: Nuxt's module catalog in the activity bar, installed the way
// `nuxi module add` does it. Install runs INSTALLER in the VM, then adds the module
// to `modules` in nuxt.config.ts, which restarts nuxt dev with it; Uninstall undoes both.
import type { useToast } from '@nuxt/ui/composables'
import { defineExtension } from 'codelet/extensions'
import type { FileSystem } from 'codelet/workbench'
import type { Project } from './composables/usePlayground'

const CONTAINER = 'modules'
const VIEW = 'modules.list'
const CONFIG = '/nuxt.config.ts'

/**
 * The package manager the panel runs, and what it reads off its output; the toast and
 * the cards take every command and line from here. pnpm because the starter is
 * installed with it: npm fails on pnpm's node_modules.
 */
const INSTALLER = {
  command: 'pnpm',
  args: { install: ['add'], uninstall: ['remove'] },
  /**
   * What changed and how long it took, from pnpm's closing lines, which without a TTY
   * are "+ ms 2.1.3" (or "- ms 2.1.3") and "Done in 4.5s using pnpm v11.28.9".
   */
  summary: (output: string) => {
    const changed = [...output.matchAll(/^([+-]) (\S+) (\S+)$/gm)].map(([, sign, pkg, version]) => `${sign === '+' ? 'added' : 'removed'} ${pkg} ${version}`)
    const took = output.match(/Done in (\S+)/)?.[1]
    return [changed.join(', '), took && `in ${took}`].filter(Boolean).join(' ') || undefined
  },
  /**
   * What a line of its output says it is doing, for the toast: pnpm without a TTY
   * prints "Progress: resolved 35, reused 22, downloaded 1, added 0" as it goes and
   * "Packages: +7 -5" before linking. Undefined for its other lines, such as warnings
   * and the +/- bar.
   */
  progress: (line: string) => {
    let m = line.match(/^Progress: resolved (\d+), reused (\d+), downloaded (\d+), added (\d+)/)
    if (m) return `Resolving packages: ${m[1]} resolved, ${m[2]} reused, ${m[3]} downloaded, ${m[4]} added`
    if ((m = line.match(/^Packages: (.+)$/))) return `Linking packages (${m[1]!.trim()})…`
  },
  /** The line of a failure that says why, such as "[ERR_PNPM_FETCH_404] GET …: Not Found - 404". */
  reason: (output: string) => output.match(/\[(ERR_PNPM_\w+)\] (.+)/)?.[2]
}
const commandLine = (action: 'install' | 'uninstall', pkg: string) => [INSTALLER.command, ...INSTALLER.args[action], pkg].join(' ')

/** What the view shows of an entry of https://nuxt.com/api/v1/modules, proxied at /api/modules. */
interface Module {
  name: string
  npm: string
  description: string
  category: string
  type: string
  icon: string | null
  downloads: number
  stars: number
}
type Catalog = { modules: Module[] } | { error: string } | null

/** The package's name as nuxt.config.ts writes it, in a string or a `[name, options]` pair. */
const entryName = (entry: unknown) => Array.isArray(entry) ? entry[0] : entry

/** Edits `modules` in nuxt.config.ts; resolves whether that changed the file. */
async function editModules(project: Project, edit: (modules: unknown[]) => void) {
  const [{ parseModule, generateCode }, { getDefaultExportOptions }] = await Promise.all([import('magicast/core'), import('magicast/helpers')])
  const before = await project.read(CONFIG)
  const mod = parseModule(before)
  const config = getDefaultExportOptions(mod)
  config.modules ||= []
  edit(config.modules)
  if (!config.modules.length) delete config.modules
  const after = generateCode(mod).code
  if (after === before) return false
  await project.write(CONFIG, after)
  return true
}

/**
 * `toast` is the page's: each install or uninstall is one toast, which says what it is
 * doing until Nuxt has restarted, then what it did.
 */
export function modules(files: FileSystem, project: Project, toast: ReturnType<typeof useToast>) {
  return defineExtension({
    manifest: {
      name: 'modules',
      contributes: {
        viewsContainers: { activitybar: [{ id: CONTAINER, title: 'Modules', icon: 'extensions' }] },
        views: { [CONTAINER]: [{ id: VIEW, name: 'Modules', type: 'webview' }] }
      }
    },
    activate(context, vscode) {
      let catalog: Catalog = null
      // One install at a time: two would race on package.json and node_modules.
      let busy: { npm: string, action: 'install' | 'uninstall' } | null = null
      const errors: Record<string, string> = {}
      let view: import('codelet/extensions').WebviewView | undefined

      // Installed is what the project says: a dependency in package.json, or an
      // entry in nuxt.config.ts's `modules`, which also covers a hand-added one.
      function installed() {
        const names = new Set<string>()
        try {
          const pkg = JSON.parse(files.read('/package.json'))
          for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) names.add(name)
        } catch { /* missing or mid-edit */ }
        const config = files.exists(CONFIG) ? files.read(CONFIG) : ''
        return (catalog && 'modules' in catalog ? catalog.modules : [])
          .filter(m => names.has(m.npm) || config.includes(`'${m.npm}'`) || config.includes(`"${m.npm}"`))
          .map(m => m.npm)
      }

      function post(withCatalog = false) {
        if (!view) return
        const state = { installed: installed(), busy, errors }
        view.description = state.installed.length ? `${state.installed.length} installed` : undefined
        void view.webview.postMessage(withCatalog ? { ...state, catalog } : state)
      }

      let loading = false
      async function load() {
        if (loading) return
        loading = true
        catalog = null
        post(true)
        try {
          const res = await fetch('/api/modules')
          if (!res.ok) throw new Error(`nuxt.com answered ${res.status}`)
          const data = await res.json() as { modules: (Omit<Module, 'downloads' | 'stars'> & { stats?: { downloads?: number, stars?: number } })[] }
          catalog = {
            modules: data.modules
              .map(m => ({ name: m.name, npm: m.npm, description: m.description, category: m.category, type: m.type, icon: m.icon || null, downloads: m.stats?.downloads ?? 0, stars: m.stats?.stars ?? 0 }))
              // Most entries have no download count yet: stars order those.
              .sort((a, b) => b.downloads - a.downloads || b.stars - a.stars)
          }
        } catch (e) {
          catalog = { error: e instanceof Error ? e.message : String(e) }
        }
        loading = false
        post(true)
      }

      async function run(npm: string, action: 'install' | 'uninstall') {
        if (busy) return
        busy = { npm, action }
        delete errors[npm]
        post()
        const name = (catalog && 'modules' in catalog ? catalog.modules.find(m => m.npm === npm)?.name : undefined) ?? npm
        const id = `module-${action}-${npm}`
        const step = (description: string) => toast.update(id, { description, duration: 0 })
        const installing = action === 'install'
        // Started after toast.promise has shown the toast, which step() then rewrites.
        const work = Promise.resolve().then(async () => {
          // The installer first, nuxt.config.ts last, both ways: only the config edit
          // restarts Nuxt, so it restarts once, on a finished node_modules.
          const summary = await install(action, npm, step)
          step(installing ? `Adding it to modules in nuxt.config.ts…` : `Removing it from modules in nuxt.config.ts…`)
          const changed = await editModules(project, (list) => {
            const at = list.findIndex(entry => entryName(entry) === npm)
            if (installing && at < 0) list.push(npm)
            if (!installing && at >= 0) list.splice(at, 1)
          })
          if (!changed) return [summary, installing ? 'It was already in nuxt.config.ts.' : 'It was not in nuxt.config.ts.']
          step('Restarting Nuxt…')
          const restart = await project.restarted()
          if (restart?.error) throw new Error(`Nuxt failed to restart: ${restart.error}`)
          return [
            summary,
            installing ? 'Added to modules in nuxt.config.ts.' : 'Removed from modules in nuxt.config.ts.',
            restart ? `Nuxt restarted in ${(restart.took / 1000).toFixed(1)} s.` : 'Nuxt is still restarting: see the terminal.'
          ]
        })
        const openConfig = { label: 'nuxt.config.ts', color: 'neutral' as const, variant: 'outline' as const, onClick: () => void vscode.window.showTextDocument(vscode.Uri.file(CONFIG)) }
        void toast.promise(work, {
          loading: { id, title: `${installing ? 'Installing' : 'Uninstalling'} ${npm}`, description: `Running ${commandLine(action, npm)}…` },
          success: details => ({
            title: `${installing ? 'Installed' : 'Uninstalled'} ${npm}`,
            description: details.join(' '),
            color: 'success',
            icon: 'i-lucide-circle-check',
            actions: installing
              ? [{ label: 'Docs', color: 'neutral', variant: 'outline', onClick: () => void window.open(`https://nuxt.com/modules/${encodeURIComponent(name)}`, '_blank', 'noopener') }, openConfig]
              : [openConfig]
          }),
          error: e => ({
            title: `Could not ${action} ${npm}`,
            description: reason(e),
            color: 'error',
            icon: 'i-lucide-circle-x'
          })
        })
        try {
          await work
        } catch (e) {
          errors[npm] = e instanceof Error ? e.message : String(e)
        }
        busy = null
        post()
      }
      /** The line of a failure that says why; the card under the module keeps the rest. */
      function reason(e: unknown) {
        const message = e instanceof Error ? e.message : String(e)
        return (INSTALLER.reason(message) ?? message.split('\n')[0]!).slice(0, 200)
      }
      /** Runs the installer; resolves with what it did, such as "pnpm: added ms 2.1.3 in 4.5s." */
      async function install(action: 'install' | 'uninstall', pkg: string, step: (description: string) => void) {
        const { code, output } = await project.exec(INSTALLER.command, [...INSTALLER.args[action], pkg], (line) => {
          const now = INSTALLER.progress(line.trim())
          if (now) step(now)
        })
        // Its last lines say what went wrong; the rest is its progress.
        if (code !== 0) throw new Error(`${commandLine(action, pkg)} exited with ${code}\n${output.trim().split('\n').slice(-12).join('\n')}`)
        const summary = INSTALLER.summary(output)
        return summary ? `${INSTALLER.command}: ${summary}.` : `${commandLine(action, pkg)} finished.`
      }

      // package.json and nuxt.config.ts change under the view: the installer and the panel write
      // them in the VM, and someone may edit them by hand.
      const off = files.onDidChange((changes) => {
        if (changes.some(({ path }) => path === '/package.json' || path === CONFIG)) post()
      })
      context.subscriptions.push({ dispose: off })

      context.subscriptions.push(vscode.window.registerWebviewViewProvider(VIEW, {
        resolveWebviewView(webviewView) {
          view = webviewView
          webviewView.webview.options = { enableScripts: true }
          webviewView.webview.html = HTML
          context.subscriptions.push(
            webviewView.webview.onDidReceiveMessage((message) => {
              if (message?.type === 'ready') {
                if (catalog === null || 'error' in catalog) void load()
                else post(true)
              }
              if (message?.type === 'retry') void load()
              if (message?.type === 'install' || message?.type === 'uninstall') void run(message.npm, message.type)
              if (message?.type === 'open') window.open(`https://nuxt.com/modules/${encodeURIComponent(message.name)}`, '_blank', 'noopener')
            }),
            webviewView.onDidDispose(() => { view = undefined })
          )
        }
      }))
    }
  })
}

// The view's frame is a sandboxed srcdoc document styled by codelet's --cl-* colors.
// It inherits the page's COEP, so icons come from raw.githubusercontent.com, which
// sends Cross-Origin-Resource-Policy: cross-origin (ipx.nuxt.com, nuxt.com's own, does not).
const HTML = /* html */ `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><style>
  * { box-sizing: border-box }
  body { display: flex; flex-direction: column; gap: 6px; height: 100vh; overflow: hidden }
  .bar { display: flex; flex-direction: column; gap: 6px }
  input, select { width: 100%; padding: 4px 6px; border: 1px solid var(--cl-line); border-radius: 4px;
    background: var(--cl-bg); color: inherit; font: inherit; font-size: 12px }
  input:focus-visible, select:focus-visible { outline: none; border-color: var(--cl-accent) }
  #list { flex: 1; overflow: auto; margin: 0 -8px; padding-bottom: 8px }
  .msg { margin: 8px; color: var(--cl-muted); font-size: 12px; line-height: 1.5 }
  .heading { position: sticky; top: 0; z-index: 1; padding: 6px 8px 4px; background: var(--cl-bg);
    color: var(--cl-muted); font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase }
  .card { display: flex; gap: 10px; padding: 8px }
  .card:hover { background: color-mix(in srgb, var(--cl-fg) 5%, transparent) }
  .icon { flex: none; width: 36px; height: 36px; border-radius: 6px; object-fit: contain }
  .fallback { display: grid; place-items: center; background: color-mix(in srgb, var(--cl-fg) 8%, transparent); color: var(--cl-muted) }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px }
  .top { display: flex; align-items: baseline; gap: 6px; min-width: 0 }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0; border: 0;
    background: none; color: inherit; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; text-align: start }
  .name:hover, .name:focus-visible { color: var(--cl-accent); text-decoration: underline; outline: none }
  .official { flex: none; color: var(--cl-accent); font-size: 10px; font-weight: 600 }
  .downloads { flex: none; margin-inline-start: auto; color: var(--cl-muted); font-size: 11px; font-variant-numeric: tabular-nums }
  .desc { color: var(--cl-muted); font-size: 12px; line-height: 16px; display: -webkit-box; -webkit-line-clamp: 2;
    -webkit-box-orient: vertical; overflow: hidden }
  .foot { display: flex; align-items: center; gap: 6px; min-height: 22px }
  .meta { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--cl-muted); font-size: 11px }
  .btn { flex: none; padding: 2px 8px; border: 1px solid var(--cl-accent); border-radius: 4px; background: var(--cl-accent);
    color: var(--cl-bg); font: inherit; font-size: 11px; font-weight: 600; cursor: pointer }
  .btn:hover:not(:disabled), .btn:focus-visible { filter: brightness(1.1); outline: none }
  .btn.quiet { background: none; border-color: var(--cl-line); color: inherit; font-weight: 400 }
  .btn.quiet:hover:not(:disabled), .btn.quiet:focus-visible { border-color: var(--cl-accent); color: var(--cl-accent) }
  .btn:disabled { cursor: default; opacity: .5 }
  .btn.working { opacity: 1; background: none; border-color: var(--cl-line); color: var(--cl-muted); font-weight: 400 }
  .error { margin: 4px 0 0; padding: 4px 6px; max-height: 120px; overflow: auto; border-radius: 4px;
    background: color-mix(in srgb, #ef4444 12%, transparent); color: #ef4444; font-size: 11px; white-space: pre-wrap }
</style></head>
<body>
  <div class="bar">
    <input id="query" type="search" placeholder="Search modules" aria-label="Search modules" autocomplete="off" spellcheck="false">
    <select id="category" aria-label="Category"><option value="">All categories</option></select>
  </div>
  <div id="list" aria-live="polite"><p class="msg">Loading modules from nuxt.com…</p></div>
  <script>
    const api = acquireVsCodeApi();
    const list = document.getElementById("list");
    const query = document.getElementById("query");
    const category = document.getElementById("category");
    let catalog = null;
    let state = { installed: [], busy: null, errors: {} };

    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const PUZZLE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M10 3h4v3a2 2 0 1 0 4 0V3h3v7h-3a2 2 0 1 0 0 4h3v7h-7v-3a2 2 0 1 0-4 0v3H3v-7h3a2 2 0 1 0 0-4H3V3z"/></svg>';
    const fallback = () => { const node = el("div", "icon fallback"); node.innerHTML = PUZZLE; return node; };
    const count = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\\.0$/, "") + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(n);

    const card = (m) => {
      const node = el("div", "card");
      let icon;
      if (m.icon) {
        icon = el("img", "icon");
        icon.alt = "";
        icon.loading = "lazy";
        icon.src = "https://raw.githubusercontent.com/nuxt/modules/main/icons/" + m.icon;
        icon.addEventListener("error", () => icon.replaceWith(fallback()), { once: true });
      } else icon = fallback();
      const body = el("div", "body");
      const top = el("div", "top");
      const name = el("button", "name", m.name);
      name.type = "button";
      name.title = "Open " + m.name + " on nuxt.com";
      name.addEventListener("click", () => api.postMessage({ type: "open", name: m.name }));
      top.append(name);
      if (m.type === "official") top.append(el("span", "official", "Official"));
      // The API reports 0 for some packages, which reads as unused rather than unknown.
      if (m.downloads) {
        const downloads = el("span", "downloads", count(m.downloads));
        downloads.title = m.downloads.toLocaleString() + " downloads in the last 30 days";
        top.append(downloads);
      }
      const foot = el("div", "foot");
      foot.append(el("span", "meta", m.npm + " · " + m.category));
      const installed = state.installed.includes(m.npm);
      const busy = state.busy && state.busy.npm === m.npm ? state.busy.action : null;
      const button = el("button", busy ? "btn working" : installed ? "btn quiet" : "btn",
        busy === "install" ? "Installing…" : busy === "uninstall" ? "Uninstalling…" : installed ? "Uninstall" : "Install");
      button.type = "button";
      button.disabled = !!state.busy;
      button.title = (installed ? "Uninstall " + m.npm + " and remove it from" : "Install " + m.npm + " and add it to") + " nuxt.config.ts";
      button.addEventListener("click", () => api.postMessage({ type: installed ? "uninstall" : "install", npm: m.npm }));
      foot.append(button);
      body.append(top, el("div", "desc", m.description), foot);
      if (state.errors[m.npm]) body.append(el("pre", "error", state.errors[m.npm]));
      node.append(icon, body);
      return node;
    };

    const draw = () => {
      if (!catalog) return list.replaceChildren(el("p", "msg", "Loading modules from nuxt.com…"));
      if (catalog.error) {
        const retry = el("button", "btn quiet", "Retry");
        retry.type = "button";
        retry.addEventListener("click", () => api.postMessage({ type: "retry" }));
        const msg = el("p", "msg", "The modules could not be loaded: " + catalog.error + ". ");
        msg.append(retry);
        return list.replaceChildren(msg);
      }
      const q = query.value.trim().toLowerCase();
      const c = category.value;
      const shown = catalog.modules.filter((m) => (!c || m.category === c) &&
        (!q || [m.name, m.npm, m.description, m.category].some((s) => s.toLowerCase().includes(q))));
      const installed = shown.filter((m) => state.installed.includes(m.npm));
      const rest = shown.filter((m) => !state.installed.includes(m.npm));
      // Without a category, Nuxt's own modules come before the community's.
      const official = c ? [] : rest.filter((m) => m.type === "official");
      const others = rest.filter((m) => !official.includes(m));
      const nodes = [];
      // As VS Code's Extensions view: what the project has first, then the rest by downloads.
      if (installed.length) nodes.push(el("div", "heading", "Installed · " + installed.length), ...installed.map(card));
      if (official.length) nodes.push(el("div", "heading", "Official · " + official.length), ...official.map(card));
      if (others.length) nodes.push(el("div", "heading", (q || c ? "Results · " : "Popular · ") + others.length), ...others.map(card));
      list.replaceChildren(...(nodes.length ? nodes : [el("p", "msg", "No module matches.")]));
    };

    query.addEventListener("input", draw);
    category.addEventListener("change", draw);
    // The host can start listening after this page has loaded, and a "ready" posted
    // before that is lost: ask again until it answers.
    let answered = false;
    addEventListener("message", (event) => {
      const data = event.data;
      if (!data || !Array.isArray(data.installed)) return;
      answered = true;
      if ("catalog" in data) {
        catalog = data.catalog;
        const categories = catalog && catalog.modules ? [...new Set(catalog.modules.map((m) => m.category))].sort() : [];
        const current = category.value;
        category.replaceChildren(new Option("All categories", ""), ...categories.map((name) => new Option(name, name)));
        category.value = categories.includes(current) ? current : "";
      }
      state = data;
      const scroll = list.scrollTop;
      draw();
      list.scrollTop = scroll;
    });
    const ask = () => {
      if (answered) return;
      api.postMessage({ type: "ready" });
      setTimeout(ask, 500);
    };
    ask();
  <\/script>
</body>
</html>`
