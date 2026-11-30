// codelet's workbench, imported dynamically by app.vue so it loads while the VM boots.
import type { useToast } from '@nuxt/ui/composables'
import { defineExtension, type Uri } from 'codelet/extensions'
import { html } from 'codelet/extensions/lsp/html'
import { json } from 'codelet/extensions/lsp/json'
import { search } from 'codelet/extensions/search'
import { rangiThemes } from 'codelet/themes'
import { Workbench, type FileSystem, type Theme } from 'codelet/workbench'
import { tokenHex } from './color'
import type { Project } from './composables/usePlayground'
import { modules } from './modules'
import { pages, type Preview } from './pages'
import { vue } from './lsp/vue'

// A codelet theme is plain colors, so its chrome is read off Nuxt UI's semantic tokens
// as they resolve in the current color mode. Syntax colors are GitHub's light and dark
// pair: codelet's own light theme leaves tags, attributes and functions uncolored.
// One object per mode: codelet caches the styles it builds on a theme's identity.
const syntax = (name: string) => rangiThemes.find(t => t.name === name)!
const themes = new Map<boolean, Theme>()
function currentTheme() {
  const dark = document.documentElement.classList.contains('dark')
  let theme = themes.get(dark)
  if (!theme) {
    // codelet appends alpha to some colors (`${bg}d9`), so each one has to be hex.
    theme = {
      ...syntax(dark ? 'GitHub Dark' : 'GitHub Light'),
      name: dark ? 'Nuxt Dark' : 'Nuxt Light',
      bg: tokenHex('--ui-bg'),
      panel: tokenHex('--ui-bg-muted'),
      line: tokenHex('--ui-border'),
      fg: tokenHex('--ui-text'),
      muted: tokenHex('--ui-text-muted'),
      accent: tokenHex('--ui-primary'),
      // CodeMirror draws the selection under the lines, so the active line has to be
      // see-through: these tints of --ui-bg are --ui-bg-elevated, and an opaque one hid
      // the selection on the cursor's line. The selection is --ui-secondary (blue), not a
      // grey a step off the background, and not the green that marks matches.
      hover: dark ? '#ffffff0d' : '#0000000a',
      selection: `${tokenHex('--ui-secondary')}${dark ? '59' : '40'}`
    }
    themes.set(dark, theme)
  }
  return theme
}

export interface SaveTarget {
  /** Sends a file's text to the VM, where nuxt dev picks it up. */
  save: (path: string) => void
  /** Whether a file holds what the VM holds. */
  isSaved: (path: string) => boolean
}

/** Mounts the workbench over `files`, the editor's copy of `project`; returns what saves every unsaved file, and its teardown. */
export function mountWorkbench(parent: HTMLElement, files: FileSystem, vm: SaveTarget, project: Project, preview: Preview, toast: ReturnType<typeof useToast>) {
  // An edit only reaches the VM on Mod-S, so until then the file wears a ● on its tab
  // and in the explorer. That is a decoration rather than codelet's own unsaved dot:
  // in codelet 0.2.0, deleting a selection in a tab it holds unsaved loops the editor
  // between the old and new text forever, so every write is marked saved there, as
  // before. A file is unsaved while its text differs from the VM's, which also covers
  // the VM's own changes coming back and an undo to the saved text.
  let refresh: (paths: string[]) => void = () => {}
  const unsaved = defineExtension({
    manifest: { name: 'unsaved' },
    activate(context, vscode, codelet) {
      const changed = new vscode.EventEmitter<Uri[]>()
      refresh = paths => changed.fire(paths.map(p => vscode.Uri.file(p)))
      // No color: codelet only paints from its own table, so main.css gives it Nuxt UI's info.
      const mark = new vscode.FileDecoration('●', `Unsaved: press ${/mac|iphone|ipad/i.test(navigator.platform) ? '⌘S' : 'Ctrl+S'} to save`)
      context.subscriptions.push(changed, vscode.window.registerFileDecorationProvider({
        onDidChangeFileDecorations: changed.event,
        provideFileDecoration: uri => vm.isSaved(uri.path) ? undefined : mark
      }))
      const off = files.onDidChange(changes => queueMicrotask(() => {
        for (const { type, path } of changes) if (type !== 'deleted') codelet.workspace.markSaved(path)
        refresh(changes.map(c => c.path))
      }))
      context.subscriptions.push({ dispose: off })
    }
  })
  // Vue's language server (lsp/vue.ts), which reads Nuxt's generated .nuxt types:
  // auto-imports, components and template checking. It costs the tab 0.6 GB on top
  // of the VM's (Safari, Nov 2026), which a phone's Safari may answer by reloading
  // the page, so touch screens go without it; ?lsp=1 and ?lsp=0 decide either way.
  // codelet 0.2.0's CSS server validates .gitignore as CSS, so it is left out.
  const lspParam = new URLSearchParams(location.search).get('lsp')
  const lspOn = (lspParam ? lspParam !== '0' : !matchMedia('(pointer: coarse)').matches) ? [vue(project)] : []
  const pagesView = pages(files, project, preview)
  const workbench = new Workbench({
    parent,
    fs: files,
    open: ['/app/app.vue'],
    theme: currentTheme(),
    onSave: path => save([path]),
    extensions: [unsaved, search, pagesView.extension, modules(files, project, toast), html(), json(), ...lspOn]
  })
  // The color mode is the page's (UColorModeButton): follow its class on <html>.
  const observer = new MutationObserver(() => workbench.setTheme(currentTheme()))
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  function save(paths: string[]) {
    for (const path of paths) vm.save(path)
    refresh(paths)
    pagesView.saved(paths)
  }
  return {
    saveAll: () => save(files.files().filter(path => !vm.isSaved(path))),
    destroy() {
      observer.disconnect()
      workbench.destroy()
    }
  }
}
