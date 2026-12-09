<script setup lang="ts">
// The activity bar: one button per sidebar container and the theme picker. A column on the
// left, or a labeled tab bar under the editor on a phone.
import { computed } from 'vue'
import { useHostEvent, useViews, useWorkbench } from '../shell.ts'
import Icon from './Icon.vue'

const workbench = useWorkbench()
const { host, state, themes } = workbench
const views = useViews()

const badges = useHostEvent(listener => host.onDidChangeView(listener), () => Object.fromEntries(host.containers.map(({ container }) => [container.id, host.badgeOf(container.id)])))

function choose(id: string) {
  workbench.showView(state.view === id ? '' : id)
}

const themeAction = computed(() => (themes.value.length > 1 ? 'Color Theme' : undefined))
const theme = () => workbench.pickTheme()
</script>

<template>
  <nav
    aria-label="Views"
    class="cl-activity flex shrink-0 bg-muted"
    :class="state.mobile ? 'order-last h-14 border-t border-default justify-around' : 'flex-col w-11 border-e border-default py-1'"
  >
    <template v-for="view in views" :key="view.id">
      <button
        v-if="state.mobile"
        type="button"
        :aria-pressed="state.view === view.id"
        class="relative flex flex-col items-center justify-center gap-0.5 flex-1 text-[11px]"
        :class="state.view === view.id ? 'text-highlighted' : 'text-muted'"
        @click="choose(view.id)"
      >
        <span v-if="state.view === view.id" class="absolute inset-x-2 top-0 h-0.5 bg-primary" />
        <Icon :name="view.icon" class="size-5" />
        {{ view.title }}
      </button>
      <UTooltip portal=".cl-shell" v-else :text="view.title" :content="{ side: 'right' }">
        <button
          type="button"
          :aria-label="view.title"
          :aria-pressed="state.view === view.id"
          class="relative grid place-items-center h-11 w-full"
          :class="state.view === view.id ? 'text-highlighted' : 'text-muted hover:text-highlighted'"
          @click="choose(view.id)"
        >
          <span v-if="state.view === view.id" class="absolute inset-y-1.5 start-0 w-0.5 rounded-full bg-primary" />
          <Icon :name="view.icon" class="size-5" />
          <span v-if="badges[view.id]" class="absolute top-1.5 end-1.5 min-w-4 h-4 px-1 rounded-full bg-primary text-inverted text-[10px] leading-4 text-center" :title="badges[view.id]!.tooltip">{{ badges[view.id]!.value }}</span>
        </button>
      </UTooltip>
    </template>
    <template v-if="themeAction">
      <button v-if="state.mobile" type="button" class="flex flex-col items-center justify-center gap-0.5 flex-1 text-[11px] text-muted" @click="theme">
        <UIcon name="i-lucide-palette" class="size-5" />
        Theme
      </button>
      <UTooltip portal=".cl-shell" v-else :text="themeAction" :content="{ side: 'right' }">
        <button type="button" :aria-label="themeAction" class="grid place-items-center h-11 w-full mt-auto text-muted hover:text-highlighted" @click="theme">
          <UIcon name="i-lucide-palette" class="size-5" />
        </button>
      </UTooltip>
    </template>
  </nav>
</template>
