// codelet's workbench, imported dynamically by app.vue so it loads while the VM boots.
import { defineExtension, type Uri } from 'codelet/extensions'
import { html } from 'codelet/extensions/lsp/html'
import { json } from 'codelet/extensions/lsp/json'
import { typescript } from 'codelet/extensions/lsp/typescript'
import { search } from 'codelet/extensions/search'
import { rangiThemes } from 'codelet/themes'
import { Workbench, type FileSystem, type Theme } from 'codelet/workbench'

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
    const probe = document.body.appendChild(document.createElement('div'))
    // codelet appends alpha to some colors (`${bg}d9`), so each one has to be hex:
    // the token resolves to oklch, and a pixel painted with it reads back as sRGB.
    const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const read = (token: string) => {
      probe.style.color = `var(${token})`
      pixel.fillStyle = getComputedStyle(probe).color
      pixel.fillRect(0, 0, 1, 1)
      return `#${[...pixel.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(c => c.toString(16).padStart(2, '0')).join('')}`
    }
    theme = {
      ...syntax(dark ? 'GitHub Dark' : 'GitHub Light'),
      name: dark ? 'Nuxt Dark' : 'Nuxt Light',
      bg: read('--ui-bg'),
      panel: read('--ui-bg-muted'),
      line: read('--ui-border'),
      fg: read('--ui-text'),
      muted: read('--ui-text-muted'),
      accent: read('--ui-primary'),
      // CodeMirror draws the selection under the lines, so the active line has to be
      // see-through: these tints of --ui-bg are --ui-bg-elevated, and an opaque one hid
      // the selection on the cursor's line. The selection is --ui-secondary (blue), not a
      // grey a step off the background, and not the green that marks matches.
      hover: dark ? '#ffffff0d' : '#0000000a',
      selection: `${read('--ui-secondary')}${dark ? '59' : '40'}`
    }
    probe.remove()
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

/** Mounts the workbench over `files`; returns its teardown. */
export function mountWorkbench(parent: HTMLElement, files: FileSystem, vm: SaveTarget) {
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
  // The TypeScript server does not know Nuxt's auto-imports or generated types yet,
  // so every `ref` would be an error; ?ts=1 turns it on anyway. codelet 0.2.0's CSS
  // server also validates .gitignore as CSS, so it is left out.
  const ts = new URLSearchParams(location.search).has('ts') ? [typescript()] : []
  const workbench = new Workbench({
    parent,
    fs: files,
    open: ['/app/app.vue'],
    theme: currentTheme(),
    onSave: (path) => {
      vm.save(path)
      refresh([path])
    },
    extensions: [unsaved, search, html(), json(), ...ts]
  })
  // The color mode is the page's (UColorModeButton): follow its class on <html>.
  const observer = new MutationObserver(() => workbench.setTheme(currentTheme()))
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => {
    observer.disconnect()
    workbench.destroy()
  }
}
