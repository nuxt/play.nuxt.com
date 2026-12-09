<script setup lang="ts">
// A sidebar view an extension draws as a webview (registerWebviewViewProvider).
import { onBeforeUnmount, shallowRef } from 'vue'
import type { ViewContribution } from '../../extensions/define.ts'
import { useWorkbench } from '../shell.ts'
import WebviewFrame from './WebviewFrame.vue'

const props = defineProps<{ view: ViewContribution }>()
const { host } = useWorkbench()

const read = () => {
  const entry = host.webview(props.view.id)
  return entry && { entry, html: entry.html ?? '', options: entry.options }
}
const held = shallowRef(read())
host.setViewVisible(props.view.id, true)
const subscription = host.onDidChangeWebview((id) => {
  if (id === props.view.id) held.value = read()
})
onBeforeUnmount(() => {
  subscription.dispose()
  host.setViewVisible(props.view.id, false)
})
</script>

<template>
  <div class="flex-1 min-h-0">
    <WebviewFrame
      v-if="held"
      :channel="held.entry"
      :html="held.html"
      :scripts="held.options?.enableScripts"
      :forms="held.options?.enableForms"
      :commands="Boolean(held.options?.enableCommandUris)"
      :title="view.name"
    />
  </div>
</template>
