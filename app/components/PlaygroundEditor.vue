<script setup lang="ts">
// The playground's editor: the workbench (app/lib, a Vue port of codelet) over the
// editor's copy of the project, with the playground's extensions and themes.
import { onBeforeUnmount, shallowRef } from 'vue'
import { defineExtension, type Uri } from '~/lib/extensions'
import { html } from '~/lib/extensions/lsp/html'
import { json } from '~/lib/extensions/lsp/json'
import { search } from '~/lib/extensions/search'
import type { Theme } from '~/lib/theme'
import type { FileSystem } from '~/lib/workbench/fs/filesystem'
import Workbench from '~/lib/workbench/Workbench.vue'
import { themeTokens } from '~/lib/workbench/tokens'
import { tokenHex } from '~/color'
import type { Project } from '~/composables/usePlayground'
import { vue } from '~/lib/lsp/vue'
import { modules } from '~/modules'
import { pages, type Preview } from '~/pages'
import { tracing } from '~/tracing'
import { editorThemes, githubTheme } from '~/themes'
import type { Layout } from '#shared/links'

export interface SaveTarget {
  /** Sends a file's text to the VM, where nuxt dev picks it up. */
  save: (path: string) => void
  /** Whether a file holds what the VM holds. */
  isSaved: (path: string) => boolean
}

// `layout`: the tabs and sidebar view it opens on, from the share link or the draft.
const props = defineProps<{ files: FileSystem, vm: SaveTarget, project: Project, preview: Preview, layout: Layout }>()
const emit = defineEmits<{ layout: [layout: Layout] }>()
const toast = useToast()
const { files, vm, project, preview } = props

const THEME_KEY = 'playground-editor-theme'
// What paintPage set on <html>, which nuxt.config.ts's head script puts back before the
// app starts, so the page has the theme's colors before this chunk has loaded.
const PAINT_KEY = 'playground-editor-paint'

// The playground's own themes, Playground Dark and Playground Light: the workbench's chrome is
// Nuxt UI's own, and the editor's colors are read off its semantic tokens in that color mode.
// Syntax colors are GitHub's light and dark pair: codelet's own light theme leaves tags,
// attributes and functions uncolored.
function playgroundTheme(dark: boolean): Theme {
  // Read in that mode's tokens, with the page's class on <html> switched for the read.
  const { classList } = document.documentElement
  const was = { dark: classList.contains('dark'), light: classList.contains('light') }
  classList.toggle('dark', dark)
  classList.toggle('light', !dark)
  try {
    // The editor appends alpha to some colors (`${bg}d9`), so each one has to be hex.
    return {
      ...githubTheme(dark),
      name: dark ? 'Playground Dark' : 'Playground Light',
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
  } finally {
    classList.toggle('dark', was.dark)
    classList.toggle('light', was.light)
  }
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
const extensions = [unsaved, search, pagesView.extension, modules(files, project, toast), tracing(files, project, preview), html(), json(), ...lspOn]

// The theme picker ("Preferences: Color Theme", and the activity bar's palette button) is the
// one place the page's look is chosen: it previews the row it is on, puts back the theme it
// opened on when dismissed, and reports each through @theme, so the last one is the choice.
// Every theme paints the whole page, not only the workbench: the playground's own keep Nuxt
// UI's tokens, an editor theme sets them on <html> from its colors (themeTokens, which keeps
// Nuxt green), and either way the page's color mode follows the theme's light or dark.
const colorMode = useColorMode()
const root = document.documentElement
const playground = [playgroundTheme(true), playgroundTheme(false)]
const themes = shallowRef<Theme[]>([...playground, ...editorThemes])
const theme = shallowRef(themes.value.find(t => t.name === localStorage.getItem(THEME_KEY)) ?? playground[colorMode.value === 'light' ? 1 : 0]!)
// Starting from what the head script set, so a theme change clears those too.
let painted: string[] = Object.keys(JSON.parse(localStorage.getItem(PAINT_KEY) ?? '{}'))

function paintPage(t: Theme) {
  for (const property of painted) root.style.removeProperty(property)
  // --editor-popover: the editor's tooltips and find widget are painted opaque in main.css, in this color.
  const tokens = { ...themeTokens(t), '--editor-popover': t.panel }
  painted = Object.keys(tokens)
  for (const [property, value] of Object.entries(tokens)) root.style.setProperty(property, value)
  localStorage.setItem(PAINT_KEY, JSON.stringify(tokens))
  const mode = t.dark ? 'dark' : 'light'
  if (colorMode.preference !== mode) colorMode.preference = mode
}
paintPage(theme.value)
onBeforeUnmount(() => {
  for (const property of painted) root.style.removeProperty(property)
})

function onTheme(t: Theme) {
  theme.value = t
  paintPage(t)
  localStorage.setItem(THEME_KEY, t.name)
}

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
    :open="layout.open?.map(path => `/${path}`)"
    :active="layout.active && `/${layout.active}`"
    :view="layout.view"
    :theme="theme"
    :themes="themes"
    :source="{ url: 'https://github.com/nuxt/play.nuxt.com', label: 'Source code on GitHub' }"
    @theme="onTheme"
    @save="path => save([path])"
    @layout="({ open, active, view }) => emit('layout', { open: open.map(path => path.slice(1)), active: active.slice(1), view })"
  />
</template>
