<script setup lang="ts">
// The editor area: the open files as tabs, the active file's path as breadcrumbs, and the
// file itself (CodeMirror, an extension's webview, or a picture for an image).
import type { ContextMenuItem } from '@nuxt/ui'
import { computed, nextTick, ref, watch } from 'vue'
import { isVirtual } from '../../extensions/api/uri.ts'
import { useHostEvent, useTree, useWorkbench } from '../shell.ts'
import { basename } from '../fs/path.ts'
import { useDecorations } from './decoration.ts'
import { binaryOf, sizeOf } from './transfer.ts'
import CodeEditor from './CodeEditor.vue'
import FileIcon from './FileIcon.vue'
import Icon from './Icon.vue'
import WebviewFrame from './WebviewFrame.vue'

const workbench = useWorkbench()
const { host, state, fs } = workbench
const decoration = useDecorations()

// Webview panels redraw when the host says so.
const frames = useHostEvent(listener => host.onDidChangeCustomEditor(listener), () => Symbol())

const active = computed(() => state.active)
const panel = computed(() => {
  void frames.value
  return active.value ? host.webviewPanel(active.value) : undefined
})
const virtual = computed(() => !panel.value && isVirtual(active.value))
const text = useTree(() => {
  const path = active.value
  if (!path || panel.value) return undefined
  if (isVirtual(path)) return state.served[path]?.text
  return fs.stat(path) === 'file' ? fs.read(path) : undefined
})
const binary = computed(() => (text.value === undefined ? undefined : binaryOf(text.value)))
const readOnly = computed(() => state.locked.has(active.value) || (virtual.value && !host.writesThrough(active.value)))

watch(active, (path) => {
  if (path && isVirtual(path) && !host.webviewPanel(path)) workbench.serve(path)
}, { immediate: true })

const tabLabel = (path: string) => host.webviewPanel(path)?.title ?? basename(isVirtual(path) ? decodeURIComponent(path) : path)
const tabTitle = (path: string) => decoration.value(path)?.tooltip ?? (isVirtual(path) ? decodeURIComponent(path) : path)

// Breadcrumbs: the folders above the file, each opening it in the explorer.
const crumbs = computed(() => {
  const path = active.value
  if (!path || panel.value || isVirtual(path)) return []
  const parts = path.split('/').filter(Boolean)
  return parts.map((name, index) => ({ name, path: `/${parts.slice(0, index + 1).join('/')}`, last: index === parts.length - 1 }))
})

const strip = ref<HTMLElement>()
watch(active, async () => {
  await nextTick()
  strip.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
})

function tabMenu(path: string): ContextMenuItem[][] {
  const others = state.tabs.filter(tab => tab !== path)
  const at = state.tabs.indexOf(path)
  return [
    [
      { label: 'Close', onSelect: () => workbench.close([path]) },
      { label: 'Close Others', disabled: others.length === 0, onSelect: () => workbench.close(others) },
      { label: 'Close to the Right', disabled: at === state.tabs.length - 1, onSelect: () => workbench.close(state.tabs.slice(at + 1)) },
      { label: 'Close All', onSelect: () => workbench.close(state.tabs.slice()) }
    ],
    ...(isVirtual(path) || host.webviewPanel(path)
      ? []
      : [[
          { label: 'Copy Path', onSelect: () => void navigator.clipboard?.writeText(path.slice(1)) },
          { label: 'Reveal in Explorer', onSelect: () => workbench.revealFile(path) }
        ]])
  ]
}

const image = computed(() => binary.value?.type.startsWith('image/') ? text.value : undefined)
</script>

<template>
  <section class="flex flex-col min-w-0 min-h-0 bg-default">
    <div v-if="state.tabs.length" class="flex items-stretch shrink-0 h-9 border-b border-default bg-muted">
      <div ref="strip" role="tablist" aria-label="Open editors" class="flex flex-1 min-w-0 overflow-x-auto no-scrollbar">
        <UContextMenu v-for="path in state.tabs" portal=".cl-shell" :key="path" :items="tabMenu(path)" size="sm">
          <div
            role="tab"
            :aria-selected="path === active"
            :title="tabTitle(path)"
            class="cl-tab group relative flex items-center gap-1.5 shrink-0 max-w-56 ps-3 pe-1.5 border-e border-default cursor-pointer select-none text-[13px]"
            :class="path === active ? 'bg-default text-highlighted' : 'text-muted hover:text-default'"
            :style="{ color: decoration(path)?.color }"
            @click="state.active = path"
            @dblclick="state.preview === path && (state.preview = '')"
            @auxclick.middle="workbench.close([path])"
          >
            <span v-if="path === active" class="absolute inset-x-0 top-0 h-px bg-primary" />
            <Icon v-if="host.webviewPanel(path)?.icon && typeof host.webviewPanel(path)!.icon === 'string'" :name="String(host.webviewPanel(path)!.icon)" class="size-3.5" />
            <FileIcon v-else :name="tabLabel(path)" class="size-3.5" />
            <span class="truncate" :class="state.preview === path && 'italic'">{{ tabLabel(path) }}</span>
            <span v-if="state.locked.has(path) || (isVirtual(path) && !host.webviewPanel(path) && !host.writesThrough(path))" class="text-dimmed" title="Read-only"><UIcon name="i-lucide-lock" class="size-3" /></span>
            <span class="relative grid place-items-center size-5">
              <span v-if="decoration(path)?.badge === '●'" class="size-2 rounded-full bg-current group-hover:hidden" />
              <span v-else-if="decoration(path)?.badge" class="text-[11px] group-hover:hidden">{{ decoration(path)!.badge }}</span>
              <button
                type="button"
                :aria-label="`Close ${path}`"
                class="absolute inset-0 grid place-items-center rounded text-muted hover:bg-accented hover:text-highlighted"
                :class="path === active && !decoration(path)?.badge ? '' : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'"
                @click.stop="workbench.close([path])"
              >
                <UIcon name="i-lucide-x" class="size-3.5" />
              </button>
            </span>
          </div>
        </UContextMenu>
      </div>
      <UTooltip portal=".cl-shell" v-if="state.mobile" text="Show explorer">
        <UButton icon="i-lucide-panel-left" color="neutral" variant="ghost" size="sm" square class="my-auto me-1" aria-label="Show explorer" @click="workbench.showView('files')" />
      </UTooltip>
    </div>

    <nav v-if="crumbs.length" aria-label="Breadcrumbs" class="flex items-center gap-0.5 shrink-0 h-6 px-3 text-xs text-muted overflow-hidden whitespace-nowrap">
      <template v-for="crumb in crumbs" :key="crumb.path">
        <button type="button" class="hover:text-highlighted truncate" :class="crumb.last && 'text-default'" @click="workbench.revealFile(crumb.path)">
          {{ crumb.name }}
        </button>
        <UIcon v-if="!crumb.last" name="i-lucide-chevron-right" class="size-3 shrink-0" />
      </template>
    </nav>

    <div class="relative flex-1 min-h-0">
      <WebviewFrame
        v-if="panel"
        :key="active"
        :channel="panel"
        :html="panel.html ?? ''"
        :scripts="panel.options.enableScripts"
        :forms="panel.options.enableForms"
        :commands="Boolean(panel.options.enableCommandUris)"
        :title="panel.title"
      />
      <div v-else-if="image" class="grid place-items-center size-full p-4 gap-2 content-center">
        <img :src="image" :alt="active" class="max-w-full max-h-[70%] object-contain [image-rendering:pixelated] bg-[repeating-conic-gradient(var(--ui-bg-accented)_0_25%,transparent_0_50%)] bg-[length:16px_16px]">
        <p class="text-xs text-muted">
          {{ binary!.type }} · {{ sizeOf(binary!.size) }}
        </p>
      </div>
      <div v-else-if="binary" class="grid place-items-center size-full text-sm text-muted">
        A binary file ({{ binary.type }}, {{ sizeOf(binary.size) }}) that the editor does not show.
      </div>
      <CodeEditor v-else-if="text !== undefined" :key="active" :path="active" :value="text" :read-only="readOnly" auto-focus class="absolute inset-0" />
      <div v-else-if="virtual" class="grid place-items-center size-full text-sm text-muted">
        {{ state.served[active]?.error ?? 'Opening…' }}
      </div>
    </div>
  </section>
</template>

<style scoped>
.no-scrollbar { scrollbar-width: none; }
</style>
