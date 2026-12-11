// The Modules view: Nuxt's module catalog in the activity bar. Install runs
// `nuxt module add` in the VM, which installs the module and its required peers with
// pnpm and adds it to `modules` in nuxt.config.ts, which restarts nuxt dev with it;
// Uninstall runs `nuxt module remove`, which undoes both.
import type { useToast } from '@nuxt/ui/composables'
import { h, reactive } from 'vue'
import { defineExtension } from '~/lib/extensions'
import ModulesView from './components/ModulesView.vue'
import type { FileSystem } from '~/lib/workbench/fs/filesystem'
import type { Project } from './composables/usePlayground'

const CONTAINER = 'modules'
const VIEW = 'modules.list'
const CONFIG = '/nuxt.config.ts'
/** The extensions Nuxt loads a nuxt.config with (c12). */
const CONFIG_EXTENSIONS = ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs']

/** The Nuxt CLI's command for each action; the toast and the cards show it. */
const ARGS = { install: ['module', 'add'], uninstall: ['module', 'remove'] }
const commandLine = (action: 'install' | 'uninstall', pkg: string) => ['nuxt', ...ARGS[action], pkg].join(' ')

/**
 * A step the CLI reports, without its symbol: "Installing @pinia/nuxt@1.0.3 as a
 * dependency", "Dependencies installed [11s]", "Adding @pinia/nuxt to the modules".
 * Undefined for the rest of its output: warnings, the package manager's own lines
 * (under a │ bar) and what nuxt prepare's modules print.
 */
/**
 * The project's own packages, which the starters list. A module can peer on them, and
 * nothing else in package.json lists `nuxt`, so `nuxt module remove` offers to remove
 * it with the module: they are kept.
 */
const PROJECT_PACKAGES = new Set(['nuxt', 'vue', 'vue-router', 'nitro'])

const cliStep = (line: string) => line.match(/^[●◇◆◒◐◓◑]\s+(.+)$/)?.[1]?.trim()

/** A list the CLI prints, such as Nuxt UI's 18 peers, cut to its first two for the toast. */
function few(list: string) {
  const items = list.split(', ')
  return items.length > 3 ? `${items.slice(0, 2).join(', ')} and ${items.length - 2} more` : list
}
/** What the view shows of an entry of https://nuxt.com/api/v1/modules, proxied at /api/modules. */
export interface Module {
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

/** A module the project's config names by npm package that the catalog does not list. */
export interface UnlistedModule {
  npm: string
  description: string
  /** From node_modules, or npm's latest when it is not installed (then `installed` is false). */
  version: string | null
  installed: boolean
  /** The layer whose nuxt.config names it, which `nuxt module remove` does not edit. */
  layer: string | null
}

/**
 * Skips the comment, string or regular expression literal at `i`, if any: the index
 * after it, else `i`. A `/` starts a regular expression where a value can start,
 * after an operator (not postfix `++`/`--`), punctuation or a keyword such as `return`,
 * and is a division after a value.
 */
function skip(source: string, i: number) {
  const c = source[i]
  if (c === '/' && source[i + 1] === '/') {
    const end = source.indexOf('\n', i)
    return end < 0 ? source.length : end
  }
  if (c === '/' && source[i + 1] === '*') {
    const end = source.indexOf('*/', i + 2)
    return end < 0 ? source.length : end + 2
  }
  if (c === '\'' || c === '"' || c === '`') {
    let j = i + 1
    while (j < source.length && source[j] !== c) j += source[j] === '\\' ? 2 : 1
    return j + 1
  }
  if (c === '/' && /(?:^|[(,=:[!&|?{};*%<>~^]|(?<![+\-])[+\-]|\b(?:return|typeof|void|delete|throw|case|do|else|in|of|yield|await|new))\s*$/.test(source.slice(Math.max(0, i - 10), i))) {
    let j = i + 1
    let inClass = false
    for (; j < source.length && source[j] !== '\n'; j++) {
      if (source[j] === '\\') j++
      else if (source[j] === '[') inClass = true
      else if (source[j] === ']') inClass = false
      else if (source[j] === '/' && !inClass) return j + 1
    }
    return j
  }
  return i
}

/** Where `export default` is, outside comments and strings; 0 when there is none. */
function exportStart(source: string) {
  for (let i = 0; i < source.length;) {
    const next = skip(source, i)
    if (next !== i) i = next
    else if (/^export\s+default\b/.test(source.slice(i, i + 32)) && !/[\w$]/.test(source[i - 1] ?? '')) return i
    else i++
  }
  return 0
}

/** Skips whitespace and comments from `i`. */
function skipSpace(source: string, i: number) {
  for (;;) {
    while (/\s/.test(source[i] ?? '')) i++
    if (source[i] !== '/' || (source[i + 1] !== '/' && source[i + 1] !== '*')) return i
    i = skip(source, i)
  }
}

/** The source of each element of the array whose `[` is at `open`. */
function elements(source: string, open: number) {
  const items: string[] = []
  let depth = 0
  let from = open + 1
  for (let i = open + 1; i < source.length;) {
    const next = skip(source, i)
    if (next !== i) {
      i = next
      continue
    }
    const c = source[i]!
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) {
      if (depth === 0) {
        items.push(source.slice(from, i))
        break
      }
      depth--
    } else if (c === ',' && depth === 0) {
      items.push(source.slice(from, i))
      from = i + 1
    }
    i++
  }
  return items.map(item => item.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '').trim()).filter(Boolean)
}

/** The string literal `text` is, without its quotes, or null. */
const literal = (text: string) => text.match(/^(['"`])([^'"`$\\]*)\1$/)?.[2] ?? null

/**
 * The names a nuxt.config lists under `key` at the top level of its config object,
 * as `nuxt module add` writes them: strings, and the first item of `[name, options]`
 * tuples. Inline modules, imports and variables have no name to show: null.
 */
function configEntries(source: string, key: 'modules' | 'extends'): (string | null)[] {
  let depth = 0
  // The exported object's, not one declared before it, such as `const defaults = { modules }`.
  for (let i = exportStart(source); i < source.length;) {
    const next = skip(source, i)
    if (next !== i) {
      // A quoted key: 'modules': [...]
      if (depth === 1 && source.slice(i + 1, next - 1) === key && /^['"]$/.test(source[i]!)) {
        const colon = skipSpace(source, next)
        if (source[colon] === ':') return valueAt(source, skipSpace(source, colon + 1))
      }
      i = next
      continue
    }
    const c = source[i]!
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (depth === 1 && source.startsWith(key, i) && !/[\w$]/.test(source[i - 1] ?? '')) {
      const colon = skipSpace(source, i + key.length)
      if (source[colon] === ':') return valueAt(source, skipSpace(source, colon + 1))
    }
    i++
  }
  return []
}
function valueAt(source: string, at: number): (string | null)[] {
  if (source[at] !== '[') {
    // `extends` also takes one string.
    const one = literal(source.slice(at, skip(source, at)))
    return one === null ? [] : [one]
  }
  return elements(source, at).map(item => item.startsWith('[') ? literal(elements(item, 0)[0] ?? '') : literal(item))
}

/**
 * The package a config entry names, or null for a path, an alias or a protocol
 * (`./modules/foo`, `~/modules/foo`, `@/x`, `github:org/repo`): `@scope/name/sub` is
 * `@scope/name`, as Nuxt resolves it.
 */
function packageName(entry: string) {
  return entry.match(/^((?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*)(?:\/[^:]*)?$/i)?.[1] ?? null
}

/** What ModulesView draws, and what it can ask for. */
export interface ModulesModel {
  catalog: Catalog
  /** The npm names of the catalog's modules the project has. */
  installed: string[]
  /** What the project's config and its layers' name by package and the catalog leaves out. */
  unlisted: UnlistedModule[]
  /** One install at a time: two would race on package.json and node_modules. */
  busy: { npm: string, action: 'install' | 'uninstall' } | null
  /** What went wrong with each module's last install or uninstall. */
  errors: Record<string, string>
  /** Loads the catalog unless it is loaded or loading; `again` reloads it. */
  load: (again?: boolean) => void
  run: (npm: string, action: 'install' | 'uninstall') => void
  open: (name: string) => void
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
        views: { [CONTAINER]: [{ id: VIEW, name: 'Modules', type: 'component' }] }
      }
    },
    activate(context, vscode, codelet) {
      const model: ModulesModel = reactive({
        catalog: null,
        installed: [],
        unlisted: [],
        busy: null,
        errors: {},
        load: (again = false) => {
          if (again || model.catalog === null || 'error' in model.catalog) void load()
        },
        run: (npm, action) => void run(npm, action),
        open: name => void window.open(`https://nuxt.com/modules/${encodeURIComponent(name)}`, '_blank', 'noopener')
      })
      const view = codelet.window.createComponentView(VIEW, () => h(ModulesView, { model }))
      context.subscriptions.push(view)

      // Installed is what the project says: a dependency in package.json, or an
      // entry in nuxt.config.ts's `modules`, which also covers a hand-added one.
      function installed() {
        const names = new Set<string>()
        try {
          const pkg = JSON.parse(files.read('/package.json'))
          for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) names.add(name)
        } catch { /* missing or mid-edit */ }
        const config = files.exists(CONFIG) ? files.read(CONFIG) : ''
        return (model.catalog && 'modules' in model.catalog ? model.catalog.modules : [])
          .filter(m => names.has(m.npm) || config.includes(`'${m.npm}'`) || config.includes(`"${m.npm}"`))
          .map(m => m.npm)
      }

      /** The first nuxt.config in `dir` of the editor's files, or ''. */
      const localConfig = (dir: string) => {
        const path = CONFIG_EXTENSIONS.map(ext => `${dir}/nuxt.config.${ext}`).find(p => files.exists(p))
        return path ? files.read(path) : ''
      }
      /** A file of the VM's node_modules, which the editor's files leave out; null when missing. */
      async function vmFile(path: string) {
        try {
          return await project.readFile(path)
        } catch {
          return null // the VM is not running yet
        }
      }
      /**
       * Each module a nuxt.config names, with the layer that names it: the project's own
       * config, then its layers' configs, local (layers/*, `extends: ['./base']`) or
       * installed (`extends: ['some-layer']`); a layer's own layers are not followed.
       */
      async function configModules() {
        const root = localConfig('')
        const found: { entry: string, layer: string | null }[] = []
        const add = (source: string, layer: string | null) => {
          for (const entry of configEntries(source, 'modules')) if (entry) found.push({ entry, layer })
        }
        add(root, null)
        const layers = new Set(files.stat('/layers') === 'directory' ? files.readDirectory('/layers').filter(e => e.type === 'directory').map(e => `layers/${e.name}`) : [])
        for (const entry of configEntries(root, 'extends')) if (entry?.startsWith('./')) layers.add(entry.slice(2).replace(/\/$/, ''))
        for (const dir of layers) add(localConfig(`/${dir}`), dir)
        for (const entry of configEntries(root, 'extends')) {
          const name = entry && packageName(entry)
          if (!name) continue
          for (const ext of CONFIG_EXTENSIONS) {
            const source = await vmFile(`/node_modules/${name}/nuxt.config.${ext}`)
            if (source !== null) {
              add(source, name)
              break
            }
          }
        }
        return found
      }

      // npm's answer for a package that is not in node_modules, once per package.
      const registry = new Map<string, Promise<{ version: string | null, description: string }>>()
      function fromRegistry(name: string) {
        if (!registry.has(name)) {
          registry.set(name, fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`)
            .then(res => res.ok ? res.json() : {})
            .then((pkg: { version?: string, description?: string }) => ({ version: pkg.version ?? null, description: pkg.description ?? '' }))
            .catch(() => ({ version: null, description: '' })))
        }
        return registry.get(name)!
      }

      /** The config's packages the catalog leaves out, read from node_modules, else npm. */
      async function unlisted() {
        if (!model.catalog || !('modules' in model.catalog)) return []
        const listed = new Set(model.catalog.modules.map(m => m.npm))
        const seen = new Set<string>()
        const result: UnlistedModule[] = []
        for (const { entry, layer } of await configModules()) {
          const npm = packageName(entry)
          // Paths, aliases and the catalog's modules are left out, and each package once.
          if (!npm || listed.has(npm) || seen.has(npm)) continue
          seen.add(npm)
          const text = await vmFile(`/node_modules/${npm}/package.json`)
          let pkg: { version?: string, description?: string } | null = null
          try {
            pkg = text === null ? null : JSON.parse(text)
          } catch { /* mid-install */ }
          const info = pkg ? { version: pkg.version ?? null, description: pkg.description ?? '' } : await fromRegistry(npm)
          result.push({ npm, ...info, installed: Boolean(pkg), layer })
        }
        return result
      }

      // Updates overlap (each change reads node_modules): only the latest one lands.
      let generation = 0
      async function update() {
        const at = ++generation
        model.installed = installed()
        const extra = await unlisted()
        if (at !== generation) return
        model.unlisted = extra
        const count = model.installed.length + extra.length
        view.description = count ? `${count} installed` : undefined
      }

      let loading = false
      async function load() {
        if (loading) return
        loading = true
        model.catalog = null
        void update()
        try {
          const res = await fetch('/api/modules')
          if (!res.ok) throw new Error(`nuxt.com answered ${res.status}`)
          const data = await res.json() as { modules: (Omit<Module, 'downloads' | 'stars'> & { stats?: { downloads?: number, stars?: number } })[] }
          model.catalog = {
            modules: data.modules
              .map(m => ({ name: m.name, npm: m.npm, description: m.description, category: m.category, type: m.type, icon: m.icon || null, downloads: m.stats?.downloads ?? 0, stars: m.stats?.stars ?? 0 }))
              // Most entries have no download count yet: stars order those.
              .sort((a, b) => b.downloads - a.downloads || b.stars - a.stars)
          }
        } catch (e) {
          model.catalog = { error: e instanceof Error ? e.message : String(e) }
        }
        loading = false
        void update()
      }

      async function run(npm: string, action: 'install' | 'uninstall') {
        if (model.busy) return
        model.busy = { npm, action }
        delete model.errors[npm]
        const name = (model.catalog && 'modules' in model.catalog ? model.catalog.modules.find(m => m.npm === npm)?.name : undefined) ?? npm
        const id = `module-${action}-${npm}`
        const step = (description: string) => toast.update(id, { description, duration: 0 })
        const installing = action === 'install'
        // Started after toast.promise has shown the toast, which step() then rewrites.
        const work = Promise.resolve().then(async () => {
          // The CLI edits nuxt.config.ts, which restarts nuxt dev; it says so just
          // before, so the restart is watched from there.
          let restart: ReturnType<Project['restarted']> | undefined
          const summary = await cli(action, npm, (line) => {
            if (/^(?:Adding|Removing) \S+ (?:to|from) the modules$/.test(line)) restart ??= project.restarted()
            step(line)
          })
          if (!restart) return [summary, installing ? 'It was already in nuxt.config.ts.' : 'It was not in nuxt.config.ts.']
          step('Restarting Nuxt…')
          const restarted = await restart
          if (restarted?.error) throw new Error(`Nuxt failed to restart: ${restarted.error}`)
          return [
            summary,
            installing ? 'Added to modules in nuxt.config.ts.' : 'Removed from modules in nuxt.config.ts.',
            restarted ? `Nuxt restarted in ${(restarted.took / 1000).toFixed(1)} s.` : 'Nuxt is still restarting: see the terminal.'
          ]
        })
        // The editor's types are loading until the install and the restart are done.
        project.whileSettling(work)
        const openConfig = { label: 'nuxt.config.ts', color: 'neutral' as const, variant: 'outline' as const, onClick: () => void vscode.window.showTextDocument(vscode.Uri.file(CONFIG)) }
        void toast.promise(work, {
          loading: { id, title: `${installing ? 'Installing' : 'Uninstalling'} ${npm}`, description: `Running ${commandLine(action, npm)}…` },
          success: details => ({
            title: `${installing ? 'Installed' : 'Uninstalled'} ${npm}`,
            description: details.join(' '),
            color: 'success',
            icon: 'i-lucide-circle-check',
            actions: installing
              ? [{ label: 'Docs', color: 'neutral', variant: 'outline', onClick: () => model.open(name) }, openConfig]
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
          model.errors[npm] = e instanceof Error ? e.message : String(e)
        }
        model.busy = null
      }
      /** The line of a failure that says why; the card under the module keeps the rest. */
      function reason(e: unknown) {
        const message = e instanceof Error ? e.message : String(e)
        // pnpm's own error, which the CLI prints under its own ■ line, says the most.
        const why = message.match(/\[ERR_PNPM_\w+\] (.+)/)?.[1] ?? message.match(/^■\s+(.+)$/m)?.[1] ?? message.split('\n')[0]!
        return why.slice(0, 200)
      }
      /**
       * Runs the Nuxt CLI, passing each step it reports to `onStep`; resolves with what
       * it installed or uninstalled, such as "Installed @pinia/nuxt@1.0.3 and its
       * required peer pinia@^3."
       */
      async function cli(action: 'install' | 'uninstall', pkg: string, onStep: (line: string) => void) {
        let done = false
        let unusedPeers: string[] = []
        const { code, output } = await project.exec('nuxt', [...ARGS[action], pkg], (line, reply, stop) => {
          // @nuxt/cli 4.1.0 does not exit after answering a prompt (Node in a terminal
          // neither): it says its work is done 5 s later, so it is stopped there.
          if (line.includes('is complete but the process is still running')) {
            done = true
            stop()
            return
          }
          const now = cliStep(line.trim())
          if (!now) return
          // `nuxt module remove` asks whether to remove the peers nothing else uses,
          // which `nuxt module add` installed with it: yes, so Uninstall undoes Install,
          // unless they include the project's own packages, as they do for any module
          // that peers on nuxt. The question covers them all, so then: no, and the rest
          // are removed below.
          const unused = now.match(/no longer used by any other dependency: (.+)$/)?.[1]
          if (unused) unusedPeers = unused.split(', ').map(peer => peer.replace(/ \(peer of [^)]+\)$/, ''))
          if (now === 'Do you also want to remove them?' || now === 'Do you also want to remove it?') reply(unusedPeers.some(peer => PROJECT_PACKAGES.has(peer)) ? 'n' : 'y')
          // Nuxt 5 nightly is a prerelease of 5.0.0, which falls below a module's
          // `^5.0.0`, so the CLI asks whether to install the module anyway: yes, as asked.
          else if (now === 'Do you want to continue installing incompatible version?') reply('y')
          else onStep(now
            .replace(/(peer dependenc(?:y|ies)(?: are no longer used by any other dependency:)? )(.+)$/, (_, head: string, list: string) => head + few(list.replace(/ \(peer of [^)]+\)/g, '')))
            .replace(/^(Uninstalling )(.+)( dependenc(?:y|ies))$/, (_, head: string, list: string, tail: string) => head + few(list) + tail))
        })
        // Its last lines say what went wrong; the rest is its progress.
        if (code !== 0 && !done) throw new Error(`${commandLine(action, pkg)} exited with ${code}\n${output.trim().split('\n').slice(-12).join('\n')}`)
        const added = output.match(/Installing (\S+) as a/)?.[1]
        const peers = output.match(/Also installing required peer dependenc(?:y|ies) (.+)/)?.[1]?.trim()
        let removed = output.match(/Uninstalling (.+?) dependenc/)?.[1]
        const leftover = unusedPeers.some(peer => PROJECT_PACKAGES.has(peer)) ? unusedPeers.filter(peer => !PROJECT_PACKAGES.has(peer)) : []
        if (leftover.length) {
          onStep(`Uninstalling ${few(leftover.join(', '))}`)
          const result = await project.exec('pnpm', ['remove', ...leftover])
          if (result.code !== 0) throw new Error(`pnpm remove ${leftover.join(' ')} exited with ${result.code}\n${result.output.trim().split('\n').slice(-12).join('\n')}`)
          removed = [removed, ...leftover].filter(Boolean).join(', ')
        }
        if (added) return `Installed ${added}${peers ? ` and its required ${peers.includes(',') ? 'peers' : 'peer'} ${few(peers)}` : ''}.`
        if (removed) return `Uninstalled ${few(removed)}.`
        return `${commandLine(action, pkg)} finished.`
      }

      // package.json and the nuxt.configs change under the view: the CLI writes them in
      // the VM, and someone may edit them by hand. A file or directory that comes or goes
      // may be a layer: deleting or renaming one reports only the directory itself.
      // node_modules too: an install in the terminal lands there after package.json changes.
      const off = files.onDidChange((changes) => {
        if (changes.some(({ type, path }) => type !== 'changed' || path === '/package.json' || CONFIG_EXTENSIONS.some(ext => path.endsWith(`/nuxt.config.${ext}`)))) void update()
      })
      let settle: ReturnType<typeof setTimeout> | undefined
      const unwatch = project.watchGenerated((path) => {
        if (!path.startsWith('/node_modules/')) return
        clearTimeout(settle)
        settle = setTimeout(() => void update(), 500)
      })
      context.subscriptions.push({ dispose: off }, { dispose: () => { unwatch(); clearTimeout(settle) } })
    }
  })
}

