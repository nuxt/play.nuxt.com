<script setup lang="ts">
// The workbench: a VS Code-shaped editor over a FileSystem, running VS Code-style extensions
// (codelet/extensions). Its chrome is Nuxt UI, painted from the editor theme in use, so an
// editor theme recolors the whole workbench and the default one matches the page.
import { computed, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue'
import { isVirtual } from '../extensions/api/uri.ts'
import type { Extension } from '../extensions/define.ts'
import type { Theme } from '../theme.ts'
import type { FileSystem } from './fs/filesystem.ts'
import { createWorkbench, provideWorkbench } from './shell.ts'
import { themeTokens } from './tokens.ts'
import ActivityBar from './components/ActivityBar.vue'
import EditorPane from './components/EditorPane.vue'
import ProblemsPanel from './components/ProblemsPanel.vue'
import QuickInput from './components/QuickInput.vue'
import SideBar from './components/SideBar.vue'
import StatusBar from './components/StatusBar.vue'

const props = defineProps<{
  fs: FileSystem
  extensions: readonly Extension[]
  open?: string[]
  /** The tab shown of `open`; the first without one. */
  active?: string
  /** The sidebar's view when it mounts, such as 'search'; the explorer without one. */
  view?: string
  theme: Theme
  themes: readonly Theme[]
  /** A link to the source code, at the far left of the status bar. */
  source?: { url: string, label: string }
}>()
const emit = defineEmits<{ theme: [theme: Theme], save: [path: string, text: string], layout: [layout: { open: string[], active: string, view: string }] }>()

const workbench = createWorkbench({
  fs: props.fs,
  extensions: props.extensions,
  open: props.open,
  active: props.active,
  view: props.view,
  theme: toRef(props, 'theme'),
  themes: toRef(props, 'themes'),
  onTheme: theme => emit('theme', theme),
  onSave: (path, text) => emit('save', path, text)
})
provideWorkbench(workbench)
const { host, state } = workbench
const root = ref<HTMLElement>()

// The tabs, the one shown and the sidebar's view, as they change.
watch(() => [state.tabs.filter(tab => !isVirtual(tab)), state.active, state.view] as const, ([open, active, view]) => {
  emit('layout', { open, active, view })
})

// Nuxt UI's tokens, from the theme: its components and the chrome read these.
const tokens = computed(() => themeTokens(props.theme))

// The page's shortcuts, while the focus is in the workbench (or nowhere).
function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented) return
  const focused = document.activeElement
  if (focused && focused !== document.body && !root.value?.contains(focused)) return
  if (event.altKey || !(event.metaKey || event.ctrlKey)) return
  const key = event.key.toLowerCase()
  if (key === 's' && !event.shiftKey) void workbench.save()
  else if (key === '`') workbench.togglePanel()
  else if (key === 'p' || key === 'k') state.palette = event.shiftKey || key === 'k' ? '>' : ''
  else return
  event.preventDefault()
  workbench.quick.value = undefined
}

// Mod+Shift+F opens Search (workbench.action.findInFiles), wherever the focus is on the page.
// In the capture phase, so it runs before the terminal, which would send it to the shell as ^F.
const APPLE = /mac|iphone|ipad/i.test(navigator.platform)
function onFindInFiles(event: KeyboardEvent) {
  if (!event.shiftKey || event.altKey || event.key.toLowerCase() !== 'f') return
  if (!(APPLE ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return
  event.preventDefault()
  event.stopPropagation()
  state.palette = undefined
  workbench.quick.value = undefined
  void host.executeCommand('workbench.action.findInFiles')
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('keydown', onFindInFiles, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('keydown', onFindInFiles, true)
})

// What extensions say (showInformationMessage and its siblings): a toast, or a dialog when
// they ask for a modal one.
const toast = useToast()
const shown = new Set<number>()
const modal = ref<{ id: number, message: string, detail?: string, items: readonly string[], severity: string }>()
const COLOR = { info: 'info', warning: 'warning', error: 'error' } as const
const ICON = { info: 'i-lucide-info', warning: 'i-lucide-triangle-alert', error: 'i-lucide-circle-x' } as const
const notified = host.onDidChangeNotifications(() => {
  const live = new Set<number>()
  for (const entry of host.notifications()) {
    live.add(entry.id)
    if (shown.has(entry.id)) continue
    shown.add(entry.id)
    if (entry.modal) {
      modal.value = entry
      continue
    }
    toast.add({
      id: `codelet-${entry.id}`,
      title: entry.message,
      description: entry.detail,
      color: COLOR[entry.severity as keyof typeof COLOR] ?? 'info',
      icon: ICON[entry.severity as keyof typeof ICON] ?? 'i-lucide-info',
      duration: entry.items.length ? 0 : undefined,
      actions: entry.items.map(item => ({ label: item, color: 'neutral', variant: 'outline', onClick: () => host.closeNotification(entry.id, item) })),
      'onUpdate:open': (open: boolean) => {
        if (!open) host.closeNotification(entry.id)
      }
    })
  }
  for (const id of shown) {
    if (live.has(id)) continue
    shown.delete(id)
    toast.remove(`codelet-${id}`)
    if (modal.value?.id === id) modal.value = undefined
  }
})
onBeforeUnmount(() => notified.dispose())

// The sidebar's width, dragged by its edge.
const width = ref(Number(localStorage.getItem('codelet-sidebar-width')) || 240)
watch(width, value => localStorage.setItem('codelet-sidebar-width', String(value)))
function resize(event: PointerEvent) {
  const start = event.clientX
  const from = width.value
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  const move = (moved: PointerEvent) => {
    width.value = Math.min(520, Math.max(160, from + moved.clientX - start))
  }
  const up = () => {
    target.removeEventListener('pointermove', move)
    target.removeEventListener('pointerup', up)
    document.body.removeAttribute('data-dragging')
  }
  document.body.setAttribute('data-dragging', 'true')
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', up)
}

defineExpose({ host, state, open: workbench.open })
</script>

<template>
  <div
    ref="root"
    class="cl-shell flex flex-col size-full overflow-hidden bg-default text-default text-[13px] leading-normal"
    :style="tokens"
    @contextmenu="($event.target as Element | null)?.closest('input, textarea, .cl-doc') || $event.preventDefault()"
  >
    <div class="flex flex-1 min-h-0" :class="state.mobile && 'flex-col relative'">
      <ActivityBar v-if="!state.mobile" />
      <template v-if="!state.mobile && state.view">
        <SideBar :style="{ width: `${width}px` }" class="shrink-0 border-e border-default" />
        <div role="separator" aria-orientation="vertical" aria-label="Resize sidebar" class="relative z-10 w-1 -mx-0.5 shrink-0 cursor-col-resize hover:bg-primary/40 active:bg-primary/60 transition-colors" @pointerdown="resize" />
      </template>
      <div class="flex flex-col flex-1 min-w-0 min-h-0">
        <EditorPane class="flex-1" />
        <ProblemsPanel v-if="state.panel" class="h-[40%] max-h-80 shrink-0" />
      </div>
      <Transition enter-active-class="transition duration-200 ease-out" enter-from-class="translate-y-4 opacity-0" leave-active-class="transition duration-150 ease-in" leave-to-class="translate-y-4 opacity-0">
        <SideBar v-if="state.mobile && state.view" class="absolute inset-x-0 top-0 bottom-0 z-20 shadow-lg" />
      </Transition>
    </div>
    <StatusBar :source="source" />
    <ActivityBar v-if="state.mobile" />
    <QuickInput :portal="root" />
    <UModal :open="!!modal" :portal="root" :title="modal?.message" :description="modal?.detail ?? ' '" :ui="{ overlay: 'z-40', content: 'z-50', footer: 'justify-end' }" @update:open="!$event && modal && host.closeNotification(modal.id)">
      <template #footer>
        <UButton label="Cancel" color="neutral" variant="outline" @click="modal && host.closeNotification(modal.id)" />
        <UButton v-for="(item, index) in modal?.items" :key="item" :label="item" :color="index === 0 ? 'primary' : 'neutral'" :variant="index === 0 ? 'solid' : 'outline'" @click="modal && host.closeNotification(modal.id, item)" />
      </template>
    </UModal>
  </div>
</template>

<style>
/* Menus and tooltips are portalled into the shell, so they wear its theme; above the
   phone's sidebar sheet. */
.cl-shell [data-reka-popper-content-wrapper] {
  z-index: 50 !important;
}
</style>
