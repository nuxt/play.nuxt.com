<script setup lang="ts">
// The playground's editor: the workbench (app/codelet, a Vue port of codelet) over the
// editor's copy of the project, with the playground's extensions and themes.
import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { defineExtension, type Uri } from '~/codelet/extensions'
import { html } from '~/codelet/extensions/lsp/html'
import { json } from '~/codelet/extensions/lsp/json'
import { search } from '~/codelet/extensions/search'
import type { Theme } from '~/codelet/theme'
import type { FileSystem } from '~/codelet/workbench/fs/filesystem'
import Workbench from '~/codelet/workbench/Workbench.vue'
import { themeTokens } from '~/codelet/workbench/tokens'
import { tokenHex } from '~/color'
import type { Project } from '~/composables/usePlayground'
import { vue } from '~/lsp/vue'
import { modules } from '~/modules'
import { pages, type Preview } from '~/pages'
import { editorThemes, githubTheme } from '~/themes'

export interface SaveTarget {
  /** Sends a file's text to the VM, where nuxt dev picks it up. */
  save: (path: string) => void
  /** Whether a file holds what the VM holds. */
  isSaved: (path: string) => boolean
}

const props = defineProps<{ files: FileSystem, vm: SaveTarget, project: Project, preview: Preview }>()
const toast = useToast()
const { files, vm, project, preview } = props

const MATCH = 'Match the Playground'
const THEME_KEY = 'playground-editor-theme'

// The default theme, "Match the Playground": the workbench's chrome is Nuxt UI's own, and
// the editor's colors are read off its semantic tokens in the current color mode. Syntax
// colors are GitHub's light and dark pair: codelet's own light theme leaves tags,
// attributes and functions uncolored. One object per mode: the editor caches the styles
// it builds on a theme's identity.
const cache = new Map<boolean, Theme>()
function playgroundTheme() {
  const dark = document.documentElement.classList.contains('dark')
  let theme = cache.get(dark)
  if (!theme) {
    // The editor appends alpha to some colors (`${bg}d9`), so each one has to be hex.
    theme = {
      ...githubTheme(dark),
      name: MATCH,
      page: true,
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
    cache.set(dark, theme)
  }
  return theme
}

// An edit only reaches the VM on Mod-S, so until then the file wears a ● on its tab and in
// the explorer, in Nuxt UI's info color. A file is unsaved while its text differs from the
// VM's, which also covers the VM's own changes coming back and an undo to the saved text.
let refresh: (paths: string[]) => void = () => {}
const unsaved = defineExtension({
  manifest: { name: 'unsaved' },
  activate(context, vscode) {
    const changed = new vscode.EventEmitter<Uri[]>()
    refresh = paths => changed.fire(paths.map(p => vscode.Uri.file(p)))
    const mark = new vscode.FileDecoration('●', `Unsaved: press ${/mac|iphone|ipad/i.test(navigator.platform) ? '⌘S' : 'Ctrl+S'} to save`, new vscode.ThemeColor('editorInfo.foreground'))
    context.subscriptions.push(changed, vscode.window.registerFileDecorationProvider({
      onDidChangeFileDecorations: changed.event,
      provideFileDecoration: uri => vm.isSaved(uri.path) ? undefined : mark
    }))
    const off = files.onDidChange(changes => queueMicrotask(() => refresh(changes.map(c => c.path))))
    context.subscriptions.push({ dispose: off })
  }
})

// Vue's language server (lsp/vue.ts), which reads Nuxt's generated .nuxt types:
// auto-imports, components and template checking. It costs the tab 0.6 GB on top of the
// VM's (Safari, Nov 2026), which a phone's Safari may answer by reloading the page, so
// touch screens go without it; ?lsp=1 and ?lsp=0 decide either way. codelet's CSS server
// validated .gitignore as CSS, so it was never used and is not copied.
const lspParam = new URLSearchParams(location.search).get('lsp')
const lspOn = (lspParam ? lspParam !== '0' : !matchMedia('(pointer: coarse)').matches) ? [vue(project)] : []
const pagesView = pages(files, project, preview)
const extensions = [unsaved, search, pagesView.extension, modules(files, project, toast), html(), json(), ...lspOn]

// More than two themes give the palette "Preferences: Color Theme", a picker that previews
// the row it is on and puts back the theme it opened on when dismissed; it reports each
// through @theme, so the last one is the choice. Its first row is this mode's playground
// theme, swapped when the mode changes. An editor theme paints the whole page, not only the
// workbench: Nuxt UI's tokens on <html> (themeTokens, which keeps Nuxt green), and the page's
// color mode set to the theme's light or dark. Toggling the mode (UColorModeButton) goes back
// to "Match the Playground" in that mode.
const colorMode = useColorMode()
const root = document.documentElement
let painted: string[] = []
/** Reads the page's own tokens, as if no editor theme painted it. */
function unpainted<T>(read: () => T) {
  const held = painted.map(property => [property, root.style.getPropertyValue(property)] as const)
  for (const property of painted) root.style.removeProperty(property)
  try {
    return read()
  } finally {
    for (const [property, value] of held) root.style.setProperty(property, value)
  }
}
const themes = shallowRef<Theme[]>([unpainted(playgroundTheme), ...editorThemes])
const theme = shallowRef(themes.value.find(t => t.name === localStorage.getItem(THEME_KEY)) ?? themes.value[0]!)
/** The reader's own color mode, which an editor theme borrows and the playground theme gives back. */
let ownMode = colorMode.preference
const modeOf = (t: Theme) => (t.dark ? 'dark' : 'light')

function paintPage(t: Theme) {
  for (const property of painted) root.style.removeProperty(property)
  const tokens = themeTokens(t)
  painted = Object.keys(tokens)
  for (const [property, value] of Object.entries(tokens)) root.style.setProperty(property, value)
  // The editor's tooltips and find widget are painted opaque in main.css, in this color.
  root.style.setProperty('--editor-popover', t.panel)
  if (t.page) {
    if (colorMode.preference !== ownMode) colorMode.preference = ownMode
  } else if (colorMode.preference !== modeOf(t)) colorMode.preference = modeOf(t)
}
paintPage(theme.value)
onBeforeUnmount(() => {
  for (const property of [...painted, '--editor-popover']) root.style.removeProperty(property)
})

function onTheme(t: Theme) {
  theme.value = t
  paintPage(t)
  if (t.name === MATCH) localStorage.removeItem(THEME_KEY)
  else localStorage.setItem(THEME_KEY, t.name)
}

// The reader toggled the mode: back to the playground theme, in the mode they chose.
watch(() => colorMode.preference, (preference) => {
  if (theme.value.page) {
    ownMode = preference
    return
  }
  if (preference === modeOf(theme.value)) return
  ownMode = preference
  onTheme(themes.value[0]!)
})

// The color mode is the page's: follow its class on <html> with this mode's playground theme.
const observer = new MutationObserver(() => {
  const match = unpainted(playgroundTheme)
  if (themes.value[0] === match) return
  themes.value = [match, ...editorThemes]
  if (theme.value.name !== MATCH) return
  theme.value = match
  paintPage(match)
})
observer.observe(root, { attributes: true, attributeFilter: ['class'] })
onBeforeUnmount(() => observer.disconnect())

function save(paths: string[]) {
  for (const path of paths) vm.save(path)
  refresh(paths)
  pagesView.saved(paths)
}

defineExpose({
  /** Saves every unsaved file, as going to the preview does on a phone. */
  saveAll: () => save(files.files().filter(path => !vm.isSaved(path)))
})
</script>

<template>
  <Workbench
    :fs="files"
    :extensions="extensions"
    :open="['/app/app.vue']"
    :theme="theme"
    :themes="themes"
    :source="{ url: 'https://github.com/nuxt/play.nuxt.com', label: 'Source code on GitHub' }"
    @theme="onTheme"
    @save="path => save([path])"
  />
</template>
