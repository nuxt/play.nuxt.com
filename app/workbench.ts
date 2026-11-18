// codelet's workbench, imported dynamically by app.vue so it loads while the VM boots.
import { defineExtension } from 'codelet/extensions'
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
      hover: read('--ui-bg-elevated'),
      selection: read('--ui-bg-accented')
    }
    probe.remove()
    themes.set(dark, theme)
  }
  return theme
}

/** Mounts the workbench over `files`; returns its teardown. */
export function mountWorkbench(parent: HTMLElement, files: FileSystem) {
  // Every change is already on its way to the VM and the preview, so nothing is ever
  // unsaved: without this, each edited tab wears the unsaved dot and asks before closing.
  const autosave = defineExtension({
    manifest: { name: 'autosave' },
    activate(context, _vscode, codelet) {
      const off = files.onDidChange(changes => queueMicrotask(() => {
        for (const { type, path } of changes) if (type !== 'deleted') codelet.workspace.markSaved(path)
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
    extensions: [autosave, search, html(), json(), ...ts]
  })
  // The color mode is the page's (UColorModeButton): follow its class on <html>.
  const observer = new MutationObserver(() => workbench.setTheme(currentTheme()))
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => {
    observer.disconnect()
    workbench.destroy()
  }
}
