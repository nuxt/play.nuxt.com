<script setup lang="ts">
// An icon by codelet's name or VS Code's (`$(github)`, a ThemeIcon id), drawn from Lucide like
// the rest of the page. A name Lucide has no match for keeps codelet's own stroke.
import { computed } from 'vue'
import { iconNameOf, iconStroke } from './icons.ts'

const props = defineProps<{ name: string }>()

const LUCIDE: Record<string, string> = {
  'codelet': 'i-lucide-code',
  'files': 'i-lucide-files',
  'sidebar': 'i-lucide-panel-left',
  'search': 'i-lucide-search',
  'command': 'i-lucide-command',
  'filter': 'i-lucide-list-filter',
  'add': 'i-lucide-plus',
  'file': 'i-lucide-file',
  'folder': 'i-lucide-folder',
  'chevron': 'i-lucide-chevron-right',
  'chevron-down': 'i-lucide-chevron-down',
  'chevron-left': 'i-lucide-chevron-left',
  'chevron-up': 'i-lucide-chevron-up',
  'back': 'i-lucide-arrow-left',
  'collapse': 'i-lucide-list-collapse',
  'close': 'i-lucide-x',
  'dock': 'i-lucide-panel-bottom',
  'more': 'i-lucide-ellipsis',
  'sun': 'i-lucide-sun',
  'moon': 'i-lucide-moon',
  'check': 'i-lucide-check',
  'error': 'i-lucide-circle-x',
  'warning': 'i-lucide-triangle-alert',
  'info': 'i-lucide-info',
  'loading': 'i-lucide-loader-circle',
  'extensions': 'i-lucide-blocks',
  'lock': 'i-lucide-lock',
  'preview': 'i-lucide-eye',
  'palette': 'i-lucide-palette',
  'run': 'i-lucide-play',
  'debug-alt': 'i-lucide-bug',
  'activity': 'i-lucide-activity',
  'live': 'i-lucide-radio',
  'live-share': 'i-lucide-share-2',
  'terminal': 'i-lucide-square-terminal',
  'chat': 'i-lucide-message-square',
  'download': 'i-lucide-download',
  'refresh': 'i-lucide-refresh-cw',
  'discard': 'i-lucide-undo-2',
  'redo': 'i-lucide-redo-2',
  'save': 'i-lucide-save',
  'external': 'i-lucide-external-link',
  'copy': 'i-lucide-copy',
  'edit': 'i-lucide-pencil',
  'gear': 'i-lucide-settings',
  'account': 'i-lucide-circle-user',
  'plug': 'i-lucide-plug',
  'trash': 'i-lucide-trash-2',
  'signpost': 'i-lucide-signpost',
  'cloud-download': 'i-lucide-cloud-download',
  'github': 'i-simple-icons-github',
  'package': 'i-lucide-package',
  'star': 'i-lucide-star',
  'scm': 'i-lucide-git-branch',
  'word-wrap': 'i-lucide-wrap-text'
}

const name = computed(() => iconNameOf(props.name))
const lucide = computed(() => name.value && LUCIDE[name.value])
const stroke = computed(() => name.value && iconStroke(name.value))
</script>

<template>
  <UIcon v-if="lucide" :name="lucide" class="shrink-0" :class="name === 'loading' && 'animate-spin'" />
  <svg
    v-else-if="stroke"
    viewBox="0 0 24 24"
    class="size-[1em] shrink-0"
    :fill="stroke.filled ? 'currentColor' : 'none'"
    :stroke="stroke.filled ? 'none' : 'currentColor'"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="stroke.path" />
  </svg>
</template>
