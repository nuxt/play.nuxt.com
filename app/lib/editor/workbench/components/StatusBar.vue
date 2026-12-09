<script setup lang="ts">
// The status bar: the source code link, the problem counts and what is running on the left;
// the file's length, language and the extensions' items on the right.
import { computed } from 'vue'
import { DiagnosticSeverity } from '../../extensions/api/languages.ts'
import { ProgressLocation } from '../../extensions/api/progress.ts'
import { type LanguageStatusItem, LanguageStatusSeverity, StatusBarAlignment, type StatusBarItem } from '../../extensions/api/status.ts'
import type { Command } from '../../extensions/api/tree.ts'
import { isVirtual } from '../../extensions/api/uri.ts'
import { useHostEvent, useProblems, useTree, useWorkbench } from '../shell.ts'
import { colorOf } from './decoration.ts'
import StatusText from './StatusText.vue'

defineProps<{ source?: { url: string, label: string } }>()

const workbench = useWorkbench()
const { host, state, fs, theme } = workbench

const items = useHostEvent(listener => host.onDidChangeStatusBar(listener), () => ({ items: host.statusBarItems(), language: host.languageStatusItems() }))
const left = computed(() => items.value.items.filter(item => item.alignment === StatusBarAlignment.Left))
const right = computed(() => items.value.items.filter(item => item.alignment === StatusBarAlignment.Right))
const running = useHostEvent(listener => host.onDidChangeProgress(listener), () => host.progress().find(entry => entry.location === ProgressLocation.Window))

const problems = useProblems()
const counts = computed(() => {
  let errors = 0
  let warnings = 0
  for (const [, found] of problems.value.files) {
    for (const { severity } of found) {
      if (severity === DiagnosticSeverity.Error) errors++
      else if (severity === DiagnosticSeverity.Warning) warnings++
    }
  }
  return { errors, warnings }
})
const countLabel = computed(() => `${counts.value.errors} error${counts.value.errors === 1 ? '' : 's'}, ${counts.value.warnings} warning${counts.value.warnings === 1 ? '' : 's'}`)

const languageChanged = useHostEvent(listener => host.onDidChangeLanguage(listener), () => Symbol())
const doc = useTree(() => {
  const path = state.active
  if (!path || host.webviewPanel(path)) return undefined
  if (isVirtual(path)) return state.served[path]?.text
  return fs.stat(path) === 'file' && !fs.read(path).startsWith('data:') ? fs.read(path) : undefined
})
const lines = computed(() => doc.value?.split('\n').length)
const language = computed(() => {
  void languageChanged.value
  return state.active ? host.languageLabel(host.languageOf(state.active)) : ''
})
const readOnly = computed(() => !!state.active && (state.locked.has(state.active) || (isVirtual(state.active) && !host.webviewPanel(state.active) && !host.writesThrough(state.active))))

function run(command: string | Command) {
  if (typeof command === 'string') void host.executeCommand(command)
  else void host.executeCommand(command.command, ...(command.arguments ?? []))
}
const tooltipOf = (item: StatusBarItem) => (typeof item.tooltip === 'string' ? item.tooltip : item.tooltip?.value) || item.name
function paintOf(item: StatusBarItem) {
  const background = item.backgroundColor && colorOf(item.backgroundColor.id, theme.value.dark)
  const color = (typeof item.color === 'string' ? item.color : item.color && colorOf(item.color.id, theme.value.dark)) ?? (background && '#fff')
  return { color, background }
}
const SEVERITY_BACKGROUND: Record<LanguageStatusSeverity, string | undefined> = {
  [LanguageStatusSeverity.Information]: undefined,
  [LanguageStatusSeverity.Warning]: 'statusBarItem.warningBackground',
  [LanguageStatusSeverity.Error]: 'statusBarItem.errorBackground'
}
function languagePaint(item: LanguageStatusItem) {
  const id = SEVERITY_BACKGROUND[item.severity]
  const background = id && colorOf(id, theme.value.dark)
  return { background, color: background && '#fff' }
}
</script>

<template>
  <footer class="cl-status flex items-center gap-3 shrink-0 min-w-0 h-6 px-2 border-t border-default bg-muted text-xs text-muted whitespace-nowrap overflow-hidden">
    <UTooltip portal=".cl-shell" v-if="source" :text="source.label">
      <a :href="source.url" target="_blank" rel="noopener" :aria-label="source.label" class="cl-status-button">
        <UIcon name="i-simple-icons-github" class="size-3.5" />
      </a>
    </UTooltip>
    <button v-if="problems.seen" type="button" class="cl-status-button" :title="countLabel" :aria-label="countLabel" @click="workbench.togglePanel(state.panel === 'problems' ? undefined : 'problems')">
      <UIcon name="i-lucide-circle-x" class="size-3.5" />{{ counts.errors }}
      <UIcon name="i-lucide-triangle-alert" class="size-3.5 ms-1" />{{ counts.warnings }}
    </button>
    <span v-if="running" role="status" aria-live="polite" class="flex items-center gap-1 min-w-0" :title="[running.title, running.message].filter(Boolean).join(': ')">
      <UIcon name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
      <span class="truncate max-w-56">{{ [running.title, running.message].filter(Boolean).join(': ') }}</span>
    </span>
    <template v-for="(item, index) in left" :key="`l${index}`">
      <component :is="item.command ? 'button' : 'span'" :type="item.command ? 'button' : undefined" :class="item.command ? 'cl-status-button' : 'cl-status-item'" :title="tooltipOf(item)" :style="paintOf(item)" @click="item.command && run(item.command)">
        <StatusText :text="item.text" />
      </component>
    </template>

    <span class="flex-1" />

    <span v-if="readOnly" class="cl-status-item"><UIcon name="i-lucide-lock" class="size-3.5" />Read-only</span>
    <template v-if="lines !== undefined">
      <span class="cl-status-item tabular-nums">{{ lines }} lines</span>
      <button type="button" class="cl-status-button" title="Select Language Mode" @click="workbench.pickLanguage()">
        {{ language }}
      </button>
    </template>
    <template v-for="item in items.language" :key="item.id">
      <component :is="item.command ? 'button' : 'span'" :type="item.command ? 'button' : undefined" :class="item.command ? 'cl-status-button' : 'cl-status-item'" :title="[item.name, item.detail].filter(Boolean).join(': ') || undefined" :style="languagePaint(item)" @click="item.command && run(item.command)">
        <UIcon v-if="item.busy" name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
        <StatusText :text="item.text" />
      </component>
    </template>
    <template v-for="(item, index) in right" :key="`r${index}`">
      <component :is="item.command ? 'button' : 'span'" :type="item.command ? 'button' : undefined" :class="item.command ? 'cl-status-button' : 'cl-status-item'" :title="tooltipOf(item)" :style="paintOf(item)" @click="item.command && run(item.command)">
        <StatusText :text="item.text" />
      </component>
    </template>
  </footer>
</template>

<style scoped>
@reference "../../../../assets/css/main.css";

.cl-status-item,
.cl-status-button {
  @apply inline-flex items-center gap-1 self-stretch rounded px-1.5 -mx-1.5;
}
.cl-status-button {
  @apply hover:bg-elevated hover:text-highlighted cursor-pointer;
}
</style>
