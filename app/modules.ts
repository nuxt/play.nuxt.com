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

/** The Nuxt CLI's command for each action; the toast and the cards show it. */
const ARGS = { install: ['module', 'add'], uninstall: ['module', 'remove'] }
const commandLine = (action: 'install' | 'uninstall', pkg: string) => ['nuxt', ...ARGS[action], pkg].join(' ')

/**
 * A step the CLI reports, without its symbol: "Installing @pinia/nuxt@1.0.3 as a
 * dependency", "Dependencies installed [11s]", "Adding @pinia/nuxt to the modules".
 * Undefined for the rest of its output: warnings, the package manager's own lines
 * (under a │ bar) and what nuxt prepare's modules print.
 */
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

/** What ModulesView draws, and what it can ask for. */
export interface ModulesModel {
  catalog: Catalog
  /** The npm names of the catalog's modules the project has. */
  installed: string[]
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

      function update() {
        model.installed = installed()
        view.description = model.installed.length ? `${model.installed.length} installed` : undefined
      }

      let loading = false
      async function load() {
        if (loading) return
        loading = true
        model.catalog = null
        update()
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
        update()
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
          // which `nuxt module add` installed with it: yes, so Uninstall undoes Install.
          if (now === 'Do you also want to remove them?' || now === 'Do you also want to remove it?') reply('y')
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
        const removed = output.match(/Uninstalling (.+?) dependenc/)?.[1]
        if (added) return `Installed ${added}${peers ? ` and its required ${peers.includes(',') ? 'peers' : 'peer'} ${few(peers)}` : ''}.`
        if (removed) return `Uninstalled ${few(removed)}.`
        return `${commandLine(action, pkg)} finished.`
      }

      // package.json and nuxt.config.ts change under the view: the CLI writes them in
      // the VM, and someone may edit them by hand.
      const off = files.onDidChange((changes) => {
        if (changes.some(({ path }) => path === '/package.json' || path === CONFIG)) update()
      })
      context.subscriptions.push({ dispose: off })
    }
  })
}

