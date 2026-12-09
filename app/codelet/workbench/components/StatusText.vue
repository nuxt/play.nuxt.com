<script setup lang="ts">
// A status bar item's text, with its `$(icon)` references drawn as icons.
import { computed } from 'vue'
import Icon from './Icon.vue'

const props = defineProps<{ text: string }>()

const parts = computed(() => {
  const out: { text?: string, icon?: string }[] = []
  let at = 0
  for (const match of props.text.matchAll(/\$\(([\w.-]+(?:~\w+)?)\)/g)) {
    if (match.index > at) out.push({ text: props.text.slice(at, match.index) })
    out.push({ icon: match[1]! })
    at = match.index + match[0].length
  }
  if (at < props.text.length) out.push({ text: props.text.slice(at) })
  return out
})
</script>

<template>
  <template v-for="(part, index) in parts" :key="index">
    <Icon v-if="part.icon" :name="part.icon" class="size-3.5" />
    <span v-else-if="part.text?.trim()">{{ part.text.trim() }}</span>
  </template>
</template>
