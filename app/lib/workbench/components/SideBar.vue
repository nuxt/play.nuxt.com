<script setup lang="ts">
// The sidebar: the explorer, or the views an extension contributed to the container showing.
import { computed, ref } from 'vue'
import { EXPLORER, useHostEvent, useViews, useWorkbench } from '../shell.ts'
import ExplorerView from './ExplorerView.vue'
import TreeView from './TreeView.vue'
import WebviewView from './WebviewView.vue'

const workbench = useWorkbench()
const { host, state } = workbench
const views = useViews()

const container = computed(() => views.value.find(view => view.id === state.view))
const contributed = computed(() => (state.view === EXPLORER ? undefined : host.viewsIn(state.view)))
const viewChanged = useHostEvent(listener => host.onDidChangeView(listener), () => Symbol())
const heading = computed(() => {
  void viewChanged.value
  const views = host.containers.find(({ container }) => container.id === state.view)?.views ?? []
  return {
    title: views.map(view => host.titleOf(view.id)).find(Boolean),
    description: views.map(view => host.descriptionOf(view.id)).filter(Boolean).join(' · ')
  }
})
// A `type: "component"` view draws the Vue component its extension registered.
const componentChanged = useHostEvent(listener => host.onDidChangeComponentView(listener), () => Symbol())
function componentOf(viewId: string) {
  void componentChanged.value
  return host.componentView(viewId)
}
const title = computed(() => (state.view === EXPLORER ? undefined : heading.value.title) || container.value?.title)

const filtering = ref(0)
const creating = ref(0)
</script>

<template>
  <aside v-if="container" class="cl-sidebar flex flex-col min-w-0 min-h-0 bg-muted" :aria-label="container.title">
    <header class="flex items-center gap-0.5 shrink-0 h-9 ps-3 pe-1.5">
      <h2 class="flex-1 min-w-0 truncate text-[11px] font-medium! uppercase tracking-wider text-muted font-sans!">
        {{ title }}<span v-if="state.view !== EXPLORER && heading.description" class="normal-case tracking-normal ms-1">{{ heading.description }}</span>
      </h2>
      <template v-if="state.view === EXPLORER">
        <UTooltip portal=".cl-shell" text="New File">
          <UButton icon="i-lucide-file-plus" color="neutral" variant="ghost" size="xs" square aria-label="New File" @click="creating++" />
        </UTooltip>
        <UTooltip portal=".cl-shell" v-if="!state.mobile" text="Filter Files">
          <UButton icon="i-lucide-list-filter" color="neutral" variant="ghost" size="xs" square aria-label="Filter Files" @click="filtering++" />
        </UTooltip>
      </template>
      <UButton v-if="state.mobile" icon="i-lucide-x" color="neutral" variant="ghost" size="xs" square aria-label="Close" @click="state.view = ''" />
    </header>
    <ExplorerView v-if="state.view === EXPLORER" :filtering="filtering" :creating="creating" />
    <template v-else>
      <template v-for="view in contributed" :key="view.id">
        <WebviewView v-if="view.type === 'webview'" :view="view" />
        <div v-else-if="view.type === 'component'" class="flex flex-col flex-1 min-h-0">
          <component :is="componentOf(view.id)" />
        </div>
        <TreeView v-else :view="view" />
      </template>
    </template>
  </aside>
</template>
