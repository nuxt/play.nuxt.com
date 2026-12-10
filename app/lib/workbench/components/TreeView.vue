<script setup lang="ts">
// A view an extension draws as a tree (window.createTreeView), with the filter field, the
// message and the title actions its manifest asks for.
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import type { TreeDataProvider } from '../../extensions/api/types.ts'
import type { ViewContribution } from '../../extensions/define.ts'
import { useWorkbench } from '../shell.ts'
import { useDecorations } from './decoration.ts'
import { menuGroups } from './menus.ts'
import Icon from './Icon.vue'
import TreeLevel, { type TreeContext } from './TreeLevel.vue'

const props = defineProps<{ view: ViewContribution }>()

const { host, state } = useWorkbench()
const decoration = useDecorations()
const id = props.view.id

const provider = shallowRef<TreeDataProvider<unknown> | undefined>(host.treeDataProvider(id))
const version = ref(0)
const value = ref(host.filter(id)?.value ?? '')
const message = ref(host.treeView(id)?.message ?? '')
const open = reactive(new Map<string, boolean>())
const shut = ref(false)
const empty = ref(true)
const field = ref<{ inputRef?: HTMLInputElement }>()
const actions = ref(host.viewActions(id))

let providerChange: { dispose(): void } | undefined
function listen(next: TreeDataProvider<unknown> | undefined) {
  providerChange?.dispose()
  providerChange = next?.onDidChangeTreeData?.(() => version.value++)
}
listen(provider.value)

const subscriptions = [
  host.onDidChangeTreeDataProvider((changed) => {
    if (changed !== id) return
    provider.value = host.treeDataProvider(id)
    listen(provider.value)
  }),
  host.onDidChangeView((changed) => {
    if (changed !== id) return
    message.value = host.treeView(id)?.message ?? ''
    actions.value = host.viewActions(id)
  }),
  // An extension asked for the box (ViewFilter.focus), maybe with something new in it.
  host.onDidFocusFilter((changed) => {
    if (changed !== id) return
    value.value = host.filter(id)?.value ?? ''
    void nextTick(focusField)
  })
]
function focusField() {
  const input = field.value?.inputRef
  input?.focus({ preventScroll: true })
  input?.select()
}
host.setViewVisible(id, true)
host.treeRows(id)?.visibility(true)

onMounted(() => {
  if (props.view.filter && (props.view.filter.focus || !state.mobile)) focusField()
})
onBeforeUnmount(() => {
  host.treeRows(id)?.visibility(false)
  host.setViewVisible(id, false)
  for (const subscription of subscriptions) subscription.dispose()
  providerChange?.dispose()
})

const tree = (): TreeContext => ({
  viewId: id,
  provider: provider.value!,
  version: version.value,
  open,
  shut: shut.value,
  toggle: (key, isOpen, element) => {
    open.set(key, !isOpen)
    host.treeRows(id)?.expansion(element, !isOpen)
  },
  menu: (item, element) => menuGroups(host.viewItemActions(id, item.contextValue, item.resourceUri?.fsPath), command => void host.executeCommand(command, element)),
  decoration: decoration.value,
  onCount: (count) => {
    empty.value = count === 0
  }
})
</script>

<template>
  <div class="flex flex-col flex-1 min-h-0 text-[13px]">
    <div v-if="view.filter || actions.length || message" class="shrink-0 px-2 pb-1 space-y-1">
      <div v-if="view.filter || actions.length" class="flex items-center gap-1">
        <UInput
          v-if="view.filter"
          ref="field"
          v-model="value"
          :placeholder="view.filter.placeholder"
          size="sm"
          icon="i-lucide-search"
          class="flex-1"
          enterkeyhint="search"
          @update:model-value="host.setFilter(id, String($event))"
        />
        <UTooltip portal=".cl-shell" v-for="action in actions" :key="action.title" :text="action.title">
          <UButton color="neutral" variant="ghost" size="xs" square :aria-label="action.title" @click="action.command && host.executeCommand(action.command)">
            <Icon :name="action.icon ?? 'more'" class="size-4" />
          </UButton>
        </UTooltip>
      </div>
      <p v-if="message" class="px-1 text-xs text-muted">
        {{ message }}
      </p>
    </div>
    <div role="tree" :aria-label="view.name" class="flex-1 min-h-0 overflow-y-auto pb-4">
      <TreeLevel v-if="provider" :tree="tree()" parent-key="" :depth="0" />
    </div>
  </div>
</template>
