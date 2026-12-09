<script setup lang="ts">
// A file's Seti glyph (VS Code's default icon theme), or a plain page.
import { computed } from 'vue'
import { fileStroke } from './fileIcons.ts'

const props = defineProps<{ name: string }>()
const icon = computed(() => fileStroke(props.name))
</script>

<template>
  <svg v-if="icon" viewBox="0 0 32 32" class="size-[1em] shrink-0" :fill="icon.color" aria-hidden="true">
    <path :d="icon.path" />
  </svg>
  <UIcon v-else name="i-lucide-file" class="shrink-0 opacity-70" />
</template>
