<script setup lang="ts">
import { STARTERS, type StarterId } from '#shared/starters'
import { FORGES, importName } from '#shared/imports'
import { usePreviewColorMode } from './colormode'
import type { ToastProps } from '@nuxt/ui'

const { starter, source, imported, nuxtVersion, differsFromStarter, switchStarter, leave, phase, error, timings, download, logs, previewUrl, previewLoaded, previewPath, serving, restarting, fs, layout, setLayout, project, changed, restored, installRestored, start, openPreview, popOutPreview, share: shareLink, reset, save, isSaved } = usePlayground()
const toast = useToast()

const iframe = ref<HTMLIFrameElement | null>(null)
// Below lg one panel shows at a time, the preview first; from lg both sit side by side.
const view = ref('preview')
const terminalEl = ref<HTMLElement | null>(null)

// The shell starts in the terminal once the VM is up; xterm loads while it boots.
let destroyTerminal: (() => void) | undefined
// Wide mode gives the terminal more columns than the panel shows, scrolled sideways,
// so nuxt dev's dashboard does not cut its long log lines to the panel's width.
const TERMINAL_WIDE_KEY = 'playground-terminal-wide'
const terminalWide = ref(localStorage.getItem(TERMINAL_WIDE_KEY) === '1')
onMounted(() => start(iframe.value!, import('./terminal').then(({ mountTerminal }) => {
  const { term, setWide, destroy } = mountTerminal(terminalEl.value!, terminalWide.value)
  watch(terminalWide, (wide) => {
    localStorage.setItem(TERMINAL_WIDE_KEY, wide ? '1' : '0')
    setWide(wide)
  })
  destroyTerminal = destroy
  return term
})))
onBeforeUnmount(() => destroyTerminal?.())

// The editor mounts once the starter is restored: its tree is the VM's project.
// Its chunk starts loading now, alongside the VM's boot.
const editorModule = import('./components/PlaygroundEditor.vue')
const Editor = defineAsyncComponent(() => editorModule)
const editor = ref<{ saveAll: () => void }>()
const vm = { save, isSaved }

// WebMCP tools for agents (./webmcp.ts), where the browser offers them.
const webmcp = new AbortController()
// From open_preview until the page it asked for has loaded.
let previewLoading = false
onMounted(() => {
  if (!('modelContext' in document)) return
  iframe.value!.addEventListener('load', () => { previewLoading = false }, { signal: webmcp.signal })
  void import('./webmcp').then(({ registerTools }) => registerTools({
    files: () => fs.value,
    save: path => save(path),
    share: shareLink,
    openPreview: (path) => {
      previewLoading = true
      openPreview(path)
    },
    status() {
      // The preview is same-origin; an error page (Nuxt's or Nitro's) is sent with its status.
      let doc: Document | null | undefined
      try { doc = iframe.value?.contentDocument } catch { /* a browser error page */ }
      const status = (doc?.defaultView?.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.responseStatus
      return {
        nuxt: { major: Number(STARTERS[starter].major), version: nuxtVersion.value },
        import: imported.value ?? undefined,
        phase: phase.value,
        error: error.value,
        serving: serving.value,
        preview: { path: previewPath.value, loading: previewLoading, status, title: doc?.title, text: status && status >= 400 ? doc?.body?.innerText.slice(0, 2000) : undefined },
        terminal: logs.value.slice(-3000)
      }
    }
  }, webmcp.signal))
})
onBeforeUnmount(() => webmcp.abort())
// Below lg the code and the preview take turns, and a phone has no ⌘S: going to the
// preview saves what was edited, so it shows the edits.
watch(view, (shown) => {
  if (shown === 'preview') editor.value?.saveAll()
})

async function share() {
  const url = await shareLink()
  await navigator.clipboard?.writeText(url).catch(() => {})
  toast.add({ title: 'Share Link Copied', description: 'It holds the files you added, changed or deleted', color: 'success' })
}

// What was changed is kept in this browser and comes back on the next load, so the
// way back to the starter (or to the share link or import as it was opened) is Reset.
const onShareLink = location.hash.startsWith('#files=') || !!source
const resetOpen = ref(false)
const resetting = ref(false)
// Importing a repository leaves this page, whose draft keeps its changes.
const importOpen = ref(false)
const templateOpen = ref(false)
const here = location.hash.startsWith('#files=') ? 'this shared project' : source ? importName(source) : `the ${STARTERS[starter].label} starter`
function confirmReset() {
  resetting.value = true
  void reset()
}
const ago = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60000)
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  return minutes < 1 ? 'moments ago' : minutes < 60 ? format.format(-minutes, 'minute') : minutes < 1440 ? format.format(-Math.round(minutes / 60), 'hour') : format.format(-Math.round(minutes / 1440), 'day')
}
// What an import brought, in one line; Details lists what the playground changed to
// run it and what it left out.
const importDetailsOpen = ref(false)
watch(imported, (project) => {
  if (!project) return
  const counts = [`${project.files} files from ${project.forge} at ${project.sha.slice(0, 7)}`]
  if (project.notes.length) counts.push(`${project.notes.length} changed`)
  if (project.skipped.length) counts.push(`${project.skipped.length} left out`)
  const actions: ToastProps['actions'] = [{ label: `Open on ${project.forge}`, color: 'neutral', variant: 'outline', to: project.url, target: '_blank' }]
  if (counts.length > 1) actions.unshift({ label: 'Details', color: 'neutral', variant: 'outline', onClick: () => { importDetailsOpen.value = true } })
  toast.add({ title: `Imported ${project.name}`, description: counts.join(' · '), icon: 'i-lucide-git-branch', duration: 10000, actions })
})
watch(restored, (draft) => {
  if (!draft) return
  toast.add({
    title: 'Your Changes Are Back',
    description: `Saved in this browser ${ago(draft.savedAt)}${draft.starterUpdated ? ', and moved onto the updated starter' : ''}.`,
    icon: 'i-lucide-history',
    actions: [{ label: 'Reset', color: 'neutral', variant: 'outline', onClick: () => { resetOpen.value = true } }]
  })
})

// The starter's Nuxt version, switched from the menu by the title. Each starter keeps
// its own drafts, so switching loses nothing: a project that differs from its starter
// can come along (switchStarter) or stay where it is.
// Each starter's exact version, from its snapshot's metadata, for the menu.
const versions = reactive<Partial<Record<StarterId, string>>>({})
onMounted(() => {
  for (const id of Object.keys(STARTERS) as StarterId[]) {
    $fetch<{ nuxt: string }>(`/snapshots/nuxt-${id}.json`).then((meta) => { versions[id] = meta.nuxt }).catch(() => {})
  }
})
const switchingTo = ref<StarterId | null>(null)
const switching = ref<'carry' | 'starter' | null>(null)
function pickStarter(id: StarterId) {
  // On an import, either starter leaves it for the starter's page.
  if (id === starter && !source) return
  if (differsFromStarter()) switchingTo.value = id
  else void switchStarter(id, false)
}
function confirmSwitch(carry: boolean) {
  switching.value = carry ? 'carry' : 'starter'
  void switchStarter(switchingTo.value!, carry)
}
// The menu by the title: the starters, then the repository this page imports, if any,
// Import a Nuxt template and Import from URL, which open their dialogs. It shows the
// import on an import's page, whose item opens the import's details.
const menuValue = source ? 'import' : starter
const starterItems = computed(() => [
  ...(Object.keys(STARTERS) as StarterId[]).map(id => ({ label: STARTERS[id].label, value: id, description: versions[id], icon: 'i-simple-icons-nuxt' })),
  { type: 'separator' as const },
  ...source ? [{ label: importName(source), value: 'import', description: `${FORGES[source.forge].label}${source.ref ? ` at ${source.ref.slice(0, 12)}` : ''}, on ${STARTERS[starter].label}`, icon: FORGES[source.forge].icon }] : [],
  { label: 'Import a Nuxt template…', value: 'import-template', description: 'Pick a template from nuxt.com', icon: 'i-lucide-layout-template' },
  { label: 'Import from URL…', value: 'import-url', description: 'Paste a public repository’s link', icon: 'i-lucide-import' }
])
function pickMenu(value?: string) {
  if (value === 'import-template') templateOpen.value = true
  else if (value === 'import-url') importOpen.value = true
  else if (value === 'import' && imported.value) importDetailsOpen.value = true
  else if (value && value in STARTERS) pickStarter(value as StarterId)
}

const phaseLabel: Record<string, string> = {
  idle: 'Waiting…', booting: 'Booting VM…', downloading: 'Downloading starter…', restoring: 'Restoring starter…', installing: 'Installing packages…',
  starting: 'Starting nuxt dev…', rendering: 'Rendering…', ready: 'Ready', error: 'Failed'
}
const phaseBadge = computed(() => phase.value === 'ready'
  ? { color: 'success' as const, icon: 'i-lucide-circle-check' }
  : phase.value === 'error'
    ? { color: 'error' as const, icon: 'i-lucide-circle-x' }
    : { color: 'warning' as const, icon: 'i-lucide-loader-circle', ui: { leadingIcon: 'motion-safe:animate-spin' } })

const views = [{ label: 'Code', value: 'code' }, { label: 'Preview', value: 'preview' }]

// The address bar: the preview's path, which Enter navigates to. It follows the
// preview's own navigations, and drops what was typed on blur.
const addressPath = ref(previewPath.value)
watch(previewPath, (path) => { addressPath.value = path })
function goTo() {
  const path = addressPath.value.trim()
  openPreview(path.startsWith('/') ? path : `/${path}`)
}
const previewLive = computed(() => phase.value === 'ready' && serving.value)
// What the editor's Pages view reads and drives.
const preview = { path: previewPath, live: previewLive, open: openPreview }
// Mobile shows the preview in a phone-width frame.
const device = ref<'desktop' | 'mobile'>('desktop')

// The app's own light, dark or system mode, for an app with @nuxtjs/color-mode
// (./colormode.ts). The playground's toggle keeps its preference under another key.
const { mode: appMode, set: setAppMode } = usePreviewColorMode(iframe)
const appModes = [
  { label: 'Light', value: 'light', icon: 'i-lucide-sun' },
  { label: 'Dark', value: 'dark', icon: 'i-lucide-moon' },
  { label: 'System', value: 'system', icon: 'i-lucide-sun-moon' }
]
const appModeItems = computed(() => appModes.map(({ label, value, icon }) => ({
  label, icon, type: 'checkbox' as const, checked: appMode.value?.preference === value,
  // A page with definePageMeta({ colorMode }) keeps its own until it is left.
  disabled: appMode.value?.forced,
  onUpdateChecked: () => setAppMode(value)
})))
const appModeIcon = computed(() => appModes.find(m => m.value === appMode.value?.preference)?.icon ?? 'i-lucide-palette')
const appModeTip = computed(() => {
  const mode = appMode.value
  if (!mode) return ''
  if (mode.forced) return `The app's color mode: ${mode.value}, set by this page`
  return `The app's color mode: ${mode.preference}${mode.preference === 'system' ? ` (${mode.value})` : ''}`
})

const fmt = (ms?: number) => ms === undefined ? '…' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`
const mb = (bytes: number) => (bytes / 1048576).toFixed(1)

// What the preview shows until nuxt dev answers with its loading screen: each step of the start, its state and how
// long it took. The runtime boot and the download run at the same time.
type StepState = 'pending' | 'active' | 'done' | 'failed'
const steps = computed(() => {
  const t = timings
  const span = (from?: number, to?: number) => from !== undefined && to !== undefined ? to - from : undefined
  // A step runs once the steps it needs are done; on an error, the running ones failed.
  const state = (done: unknown, ready: unknown): StepState =>
    done ? 'done' : ready ? (phase.value === 'error' ? 'failed' : 'active') : 'pending'
  const { loaded, total } = download.value
  const started = phase.value !== 'idle'
  // Only a project whose package.json differs from the starter's has this step.
  const install = t.install || phase.value === 'installing'
    ? [{ label: 'Install your packages', detail: installRestored.value ? `Restored from this browser's last install (${installRestored.value})` : (!t.install && lastLine.value) || 'pnpm install, for what package.json adds to the starter', state: state(t.install, t.restore), took: span(t.restore, t.install) }]
    : []
  // Only a page that imports a repository has this step, alongside the runtime's start.
  const importStep = source
    ? [{ label: `Import ${importName(source)}`, detail: imported.value ? `${imported.value.files} files from ${imported.value.forge} at ${imported.value.sha.slice(0, 7)}` : `From ${FORGES[source.forge].label}${source.ref ? ` at ${source.ref}` : ''}`, state: state(t.import, started), took: span(t.start, t.import) }]
    : []
  return [
    ...importStep,
    { label: 'Start the Node.js runtime', detail: 'Vivari, running in this tab', state: state(t.boot, started), took: span(t.start, t.boot) },
    {
      label: `Download the ${STARTERS[starter].label} starter`,
      detail: total ? `${mb(loaded)} of ${mb(total)} MB` : loaded ? `${mb(loaded)} MB` : 'Nuxt’s minimal starter, node_modules included',
      progress: !t.snapshot && total ? (loaded / total) * 100 : undefined,
      state: state(t.snapshot, started),
      took: span(t.start, t.snapshot)
    },
    { label: 'Restore the project files', detail: 'Into the runtime’s file system', state: state(t.restore, t.boot && t.snapshot), took: span(Math.max(t.boot ?? 0, t.snapshot ?? 0), t.restore) },
    ...install,
    // The terminal's latest line shows what nuxt dev is doing during its ~11 s.
    { label: 'Start nuxt dev', detail: (phase.value !== 'installing' && lastLine.value) || 'Vite and Nitro, on port 3000', state: state(t.serverReady, install.length ? t.install : t.restore), took: span(t.install ?? t.restore, t.serverReady) }
  ]
})
// On a terminal nuxt dev draws a dashboard and redraws its status line in place
// ("  STARTING   bundling app"), so that is read when it is there. Otherwise the
// last log line, without Nuxt CLI's bullets and its closing "press h + enter" hint.
const lastLine = computed(() => {
  const status = [...logs.value.slice(-4000).matchAll(/\bSTARTING {2,}(\S.*?)(?= {2,}|\n|$)/g)].pop()?.[1]
  if (status) return status
  return logs.value.split('\n').map(l => l.replace(/^[\s●✔ℹ⚠]+/, '').trim())
    .filter(l => l && !l.startsWith('press h')).pop() ?? ''
})
const stepIcon: Record<StepState, string> = {
  pending: 'i-lucide-circle', active: 'i-lucide-loader-circle', done: 'i-lucide-circle-check', failed: 'i-lucide-circle-x'
}
const stepColor: Record<StepState, string> = {
  pending: 'text-dimmed', active: 'text-primary motion-safe:animate-spin', done: 'text-success', failed: 'text-error'
}

const terminalOpen = ref(true)

// The terminal's height, dragged from its top edge as the panels' widths are from
// theirs, and kept across reloads like them. Double-click resets it.
const TERMINAL_HEIGHT = { default: 288, min: 120, key: 'playground-terminal-height' }
const terminalPanel = ref<HTMLElement | null>(null)
const terminalHeight = ref(Number(localStorage.getItem(TERMINAL_HEIGHT.key)) || TERMINAL_HEIGHT.default)
const terminalDragging = ref(false)
// Up to the height the panel leaves the preview, which its max-height also enforces.
function setTerminalHeight(height: number) {
  const max = terminalPanel.value!.parentElement!.clientHeight - 160
  terminalHeight.value = Math.round(Math.max(TERMINAL_HEIGHT.min, Math.min(height, max)))
  localStorage.setItem(TERMINAL_HEIGHT.key, String(terminalHeight.value))
}
function onTerminalResizeStart(e: PointerEvent) {
  const handle = e.currentTarget as HTMLElement
  const startY = e.clientY
  const startHeight = terminalPanel.value!.getBoundingClientRect().height
  // The capture keeps the drag on the handle while the pointer crosses the preview.
  handle.setPointerCapture(e.pointerId)
  terminalDragging.value = true
  const move = (ev: PointerEvent) => setTerminalHeight(startHeight + startY - ev.clientY)
  const end = () => {
    terminalDragging.value = false
    handle.removeEventListener('pointermove', move)
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', end, { once: true })
  handle.addEventListener('pointercancel', end, { once: true })
}
function onTerminalResizeKey(e: KeyboardEvent) {
  const step = e.shiftKey ? 64 : 16
  if (e.key === 'ArrowUp') setTerminalHeight(terminalHeight.value + step)
  else if (e.key === 'ArrowDown') setTerminalHeight(terminalHeight.value - step)
  else return
  e.preventDefault()
}
</script>

<template>
  <UApp>
    <UDashboardGroup unit="%" storage="local" storage-key="playground">
      <!-- min-h-0 drops Nuxt UI's min-h-svh: Arc on iOS reports 100svh as 894 px of an
           818 px viewport, and the group would cut the panels' bottom 76 px, the
           terminal's last rows. -->
      <UDashboardPanel id="code" resizable :default-size="55" :min-size="30" :max-size="75" class="min-h-0" :class="view !== 'code' && 'max-lg:hidden'">
        <UDashboardNavbar :toggle="false" :ui="{ root: 'px-4 sm:px-4' }">
          <template #left>
            <a href="https://nuxt.com" aria-label="Nuxt home" class="me-1">
              <NuxtLogo class="h-5 w-auto" />
            </a>
            <h1 class="sr-only">Nuxt Playground</h1>
            <!-- Its value stays the page's starter or import: picking another loads the page again.
                 It and the badge sit a few px below the navbar's center, in line with the wordmark. -->
            <USelect
              :model-value="menuValue" :items="starterItems" size="xs" color="neutral" variant="subtle"
              :content="{ align: 'start' }" :ui="{ content: 'min-w-64', base: 'py-0.5 max-sm:pe-2', trailing: 'max-sm:hidden' }" class="mt-[5px] min-w-0" aria-label="Nuxt version or import" data-testid="starter"
              @update:model-value="pickMenu"
            >
              <span v-if="source" class="flex items-center gap-1.5 min-w-0" :title="`${importName(source)} on ${FORGES[source.forge].label}, on ${STARTERS[starter].label}`">
                <UIcon :name="FORGES[source.forge].icon" class="size-3.5 shrink-0" />
                <!-- On a phone the repository's name alone, so the version stays in view. -->
                <span class="truncate max-w-24 sm:max-w-48"><span class="max-sm:hidden">{{ source.owner }}/</span>{{ source.name }}</span>
                <span class="shrink-0 text-muted">v{{ STARTERS[starter].major }}</span>
              </span>
              <template v-else>v{{ STARTERS[starter].major }}</template>
            </USelect>
            <UBadge
              variant="subtle" :color="phaseBadge.color" :icon="phaseBadge.icon" :ui="phaseBadge.ui" class="mt-1 max-sm:hidden" data-testid="phase"
              :title="phase === 'ready' && timings.hydrated ? `Ready in ${fmt(timings.hydrated)}` : undefined"
            >
              {{ phaseLabel[phase] }}
            </UBadge>
          </template>
          <template #right>
            <UTabs v-model="view" :items="views" :content="false" color="neutral" size="xs" class="lg:hidden" />
          </template>
        </UDashboardNavbar>

        <div class="relative flex-1 min-h-0">
          <Editor v-if="fs" ref="editor" :files="fs" :vm="vm" :project="project" :preview="preview" :layout="layout" class="absolute inset-0" data-testid="workbench" @layout="setLayout" />
          <div v-if="!fs" class="absolute inset-0 grid place-items-center text-sm text-muted">
            Loading files…
          </div>
        </div>
      </UDashboardPanel>

      <UDashboardPanel id="preview" class="min-h-0" :class="view !== 'preview' && 'max-lg:hidden'">
        <UDashboardNavbar :toggle="false" :ui="{ root: 'px-2 sm:px-2', left: 'flex-1', right: 'gap-1' }">
          <template #left>
            <h2 class="sr-only">Preview</h2>
            <!-- An address bar, after the one nuxt.com's templates frame their demos with:
                 whether the server answers, its host, then the path to edit. -->
            <form class="flex-1 min-w-0 max-w-xl flex items-center gap-1 h-8 px-2.5 rounded-md bg-elevated/50 focus-within:ring-2 focus-within:ring-inverted" @submit.prevent="goTo">
              <span class="size-2 shrink-0 rounded-full" :class="previewLive ? 'bg-success' : 'bg-(--ui-text-dimmed)'" :title="previewLive ? 'Live' : 'Not running'">
                <span class="sr-only">{{ previewLive ? 'Live' : 'Not running' }}</span>
              </span>
              <span class="font-mono text-sm text-muted ps-1 max-sm:hidden">localhost:3000</span>
              <UInput
                v-model="addressPath" variant="none" size="sm" aria-label="Preview path" spellcheck="false" autocomplete="off"
                :disabled="!previewLive" class="flex-1 min-w-0" :ui="{ base: 'px-0 font-mono text-highlighted' }"
                @blur="addressPath = previewPath"
              />
            </form>
          </template>
          <template #right>
            <UTooltip text="Reload from the server">
              <UButton icon="i-lucide-rotate-cw" color="neutral" variant="ghost" size="sm" aria-label="Reload preview" :disabled="!previewLive" @click="openPreview()" />
            </UTooltip>
            <div class="flex items-center max-sm:hidden" role="group" aria-label="Preview width">
              <UTooltip text="Desktop">
                <UButton
                  icon="i-lucide-monitor" color="neutral" :variant="device === 'desktop' ? 'soft' : 'ghost'" size="sm"
                  aria-label="Desktop width" :aria-pressed="device === 'desktop'" @click="device = 'desktop'"
                />
              </UTooltip>
              <UTooltip text="Mobile">
                <UButton
                  icon="i-lucide-smartphone" color="neutral" :variant="device === 'mobile' ? 'soft' : 'ghost'" size="sm"
                  aria-label="Mobile width" :aria-pressed="device === 'mobile'" @click="device = 'mobile'"
                />
              </UTooltip>
            </div>
            <UDropdownMenu v-if="appMode" :items="appModeItems" :content="{ align: 'end' }">
              <UTooltip :text="appModeTip">
                <UButton :icon="appModeIcon" color="neutral" variant="ghost" size="sm" aria-label="App color mode" data-testid="app-color-mode" />
              </UTooltip>
            </UDropdownMenu>
            <UTooltip text="Open in a new tab">
              <UButton icon="i-lucide-arrow-up-right" color="neutral" variant="ghost" size="sm" aria-label="Open preview in a new tab" :disabled="!previewLive" @click="popOutPreview" />
            </UTooltip>
            <UTabs v-model="view" :items="views" :content="false" color="neutral" size="xs" class="lg:hidden" />
            <UTooltip :text="changed ? 'Discard your changes' : 'Nothing to reset: no changes yet'">
              <!-- The span keeps the tooltip on a disabled button, which gets no pointer events. -->
              <span>
                <UButton icon="i-lucide-rotate-ccw" label="Reset" color="neutral" variant="ghost" :ui="{ label: 'max-sm:sr-only' }" :disabled="!changed" data-testid="reset" @click="resetOpen = true" />
              </span>
            </UTooltip>
            <UButton icon="i-lucide-share-2" label="Share" color="neutral" :ui="{ label: 'max-sm:sr-only' }" :disabled="phase === 'error'" @click="share" />
          </template>
        </UDashboardNavbar>

        <UAlert
          v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" class="rounded-none"
          title="The Playground Failed to Start" :description="`${error}. Reload the page to try again.`"
        />

        <!-- The preview is a plain browser tab whatever the playground's color mode: an app
             with no body styles renders on the iframe's white, and one that sets
             color-scheme: dark differs from the iframe's light, so the browser paints it an
             opaque dark canvas. -->
        <div class="relative flex-1 min-h-0" :class="device === 'mobile' && 'sm:bg-muted'">
          <!-- 390 px is an iPhone's CSS width. Below sm, where the toggles hide, the
               preview is about that wide already. -->
          <iframe
            ref="iframe" :src="previewUrl ?? undefined" title="Preview" class="absolute inset-0 size-full border-0 bg-white [color-scheme:light]"
            :class="device === 'mobile' && 'sm:inset-y-4 sm:mx-auto sm:w-[390px] sm:max-w-[calc(100%-2rem)] sm:h-[calc(100%-2rem)] sm:rounded-lg sm:ring sm:ring-default'"
          />
          <!-- Stays up on error too, so the failed step shows where the start stopped. -->
          <div v-if="!previewLoaded" class="absolute inset-0 overflow-auto grid place-items-center bg-default p-6">
            <ol class="w-full max-w-sm flex flex-col gap-4" data-testid="loading-steps">
              <li v-for="step in steps" :key="step.label" class="flex gap-3" :data-state="step.state">
                <UIcon :name="stepIcon[step.state]" class="size-5 shrink-0" :class="stepColor[step.state]" />
                <div class="flex-1 min-w-0">
                  <div class="flex items-baseline justify-between gap-3">
                    <p class="text-sm font-medium" :class="step.state === 'pending' ? 'text-muted' : 'text-highlighted'">{{ step.label }}</p>
                    <span v-if="step.state === 'done'" class="text-xs text-muted tabular-nums">{{ fmt(step.took) }}</span>
                  </div>
                  <p class="text-xs text-muted truncate" :class="['Install your packages', 'Start nuxt dev'].includes(step.label) && step.state === 'active' && 'font-mono'" :title="step.detail">{{ step.detail }}</p>
                  <UProgress v-if="step.progress !== undefined" :model-value="step.progress" class="mt-2" />
                </div>
              </li>
            </ol>
          </div>
          <!-- nuxt dev run again listens about 3 s before it answers with its loading screen. -->
          <div v-else-if="restarting" class="absolute inset-0 grid place-items-center bg-default p-6 text-center" data-testid="restarting">
            <div class="flex flex-col items-center gap-2">
              <UIcon name="i-lucide-loader-circle" class="size-6 text-primary motion-safe:animate-spin" />
              <p class="text-sm font-medium text-highlighted">Starting nuxt dev</p>
              <p class="text-xs text-muted">The preview opens on Nuxt’s loading screen once it answers.</p>
            </div>
          </div>
          <div v-else-if="!serving" class="absolute inset-0 grid place-items-center bg-default p-6 text-center" data-testid="stopped">
            <div class="flex flex-col items-center gap-2">
              <UIcon name="i-lucide-circle-pause" class="size-6 text-muted" />
              <p class="text-sm font-medium text-highlighted">nuxt dev is not running</p>
              <p class="text-xs text-muted">Run <code class="font-mono text-highlighted">nuxt dev</code> in the terminal to start it again.</p>
            </div>
          </div>
        </div>

        <div
          ref="terminalPanel" class="relative shrink-0 border-t border-default flex flex-col max-h-[calc(100%-10rem)]"
          :style="terminalOpen ? { height: `${terminalHeight}px` } : undefined" :data-dragging="terminalDragging"
        >
          <div
            v-if="terminalOpen" role="separator" aria-orientation="horizontal" aria-label="Resize terminal" aria-controls="terminal"
            :aria-valuenow="terminalHeight" :aria-valuemin="TERMINAL_HEIGHT.min" tabindex="0"
            class="absolute inset-x-0 -top-1.5 h-3 z-10 touch-none select-none cursor-ns-resize focus-visible:outline-none focus-visible:after:absolute focus-visible:after:inset-x-0 focus-visible:after:top-1/2 focus-visible:after:h-0.5 focus-visible:after:bg-primary"
            @pointerdown="onTerminalResizeStart" @keydown="onTerminalResizeKey" @dblclick="setTerminalHeight(TERMINAL_HEIGHT.default)"
          />
          <button
            type="button" class="h-10 shrink-0 flex items-center gap-2 px-4 text-sm font-medium text-highlighted hover:bg-elevated/50 focus-visible:outline-primary"
            :class="terminalOpen && 'border-b border-default'" :aria-expanded="terminalOpen" aria-controls="terminal" @click="terminalOpen = !terminalOpen"
          >
            <UIcon name="i-lucide-terminal" class="size-4 text-muted" />
            Terminal
            <UIcon name="i-lucide-chevron-down" class="ms-auto size-4 text-muted transition-transform" :class="!terminalOpen && 'rotate-180'" />
          </button>
          <UTooltip v-if="terminalOpen" :text="terminalWide ? 'Fit lines to the panel' : 'Show long lines whole, scrolled sideways'">
            <UButton
              :icon="terminalWide ? 'i-lucide-shrink' : 'i-lucide-move-horizontal'" size="xs" color="neutral"
              :variant="terminalWide ? 'soft' : 'ghost'" :aria-pressed="terminalWide" aria-label="Wide terminal"
              class="absolute top-2 end-10" @click="terminalWide = !terminalWide"
            />
          </UTooltip>
          <div v-show="terminalOpen" id="terminal" class="flex-1 min-h-0 py-2 ps-4 pe-1">
            <div ref="terminalEl" class="size-full" data-testid="terminal" />
          </div>
        </div>
      </UDashboardPanel>
    </UDashboardGroup>

    <TemplateDialog v-model:open="templateOpen" :changed="changed" :here="here" :leave="leave" />
    <ImportDialog v-model:open="importOpen" :changed="changed" :here="here" :leave="leave" />

    <UModal
      v-if="imported" v-model:open="importDetailsOpen" :title="`Imported ${imported.name}`"
      :description="`${imported.files} files from ${imported.forge} at ${imported.sha.slice(0, 7)}.`"
    >
      <template #body>
        <div class="flex flex-col gap-4 text-sm" data-testid="import-details">
          <section v-if="imported.notes.length">
            <h3 class="font-medium text-highlighted mb-1">Changed to run here</h3>
            <ul class="list-disc ps-5 text-muted">
              <li v-for="note in imported.notes" :key="note">{{ note }}</li>
            </ul>
          </section>
          <section v-if="imported.skipped.length">
            <h3 class="font-medium text-highlighted mb-1">Left out</h3>
            <ul class="max-h-72 overflow-y-auto">
              <li v-for="file in imported.skipped" :key="file.path" class="flex justify-between gap-4 py-0.5">
                <code class="truncate">{{ file.path }}</code><span class="text-muted shrink-0">{{ file.reason }}</span>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="resetOpen" title="Reset the Playground?"
      :description="onShareLink ? 'Your changes to this shared project are deleted from this browser, and the page reloads on the project as it was shared.' : `Your changes are deleted from this browser, and the page reloads on the ${STARTERS[starter].label} starter.`"
      :ui="{ footer: 'justify-end' }"
    >
      <template #footer>
        <UButton label="Cancel" color="neutral" variant="outline" @click="resetOpen = false" />
        <UButton label="Reset" color="error" :loading="resetting" data-testid="confirm-reset" @click="confirmReset" />
      </template>
    </UModal>

    <UModal
      :open="!!switchingTo" :title="source ? `Leave ${importName(source)}?` : `Switch to ${switchingTo && STARTERS[switchingTo].label}?`"
      :description="`${source ? 'This import, with your changes, stays saved in this browser.' : `${onShareLink ? 'This shared project' : 'Your project'} stays saved for ${STARTERS[starter].label} in this browser.`} Bring it along to ${switchingTo && STARTERS[switchingTo].label}, with the packages you added, or open the ${switchingTo && STARTERS[switchingTo].label} starter.`"
      :ui="{ footer: 'justify-end' }" @update:open="open => { if (!open && !switching) switchingTo = null }"
    >
      <template #footer>
        <UButton label="Cancel" color="neutral" variant="ghost" :disabled="!!switching" @click="switchingTo = null" />
        <UButton label="Open the starter" color="neutral" variant="outline" :loading="switching === 'starter'" :disabled="!!switching" data-testid="switch-starter" @click="confirmSwitch(false)" />
        <UButton :label="onShareLink ? 'Bring this project' : 'Bring my changes'" :loading="switching === 'carry'" :disabled="!!switching" data-testid="switch-carry" @click="confirmSwitch(true)" />
      </template>
    </UModal>
  </UApp>
</template>
