<script setup lang="ts">
// One level of an extension's tree (a TreeDataProvider), loaded from getChildren, and the
// open rows' children below each.
import type { ContextMenuItem } from '@nuxt/ui'
import { ref, watch } from 'vue'
import { type TreeItem, TreeItemCollapsibleState } from '../../extensions/api/tree.ts'
import type { TreeDataProvider } from '../../extensions/api/types.ts'
import { basename } from '../fs/path.ts'
import { useWorkbench } from '../shell.ts'
import { colorOf, type RowDecoration } from './decoration.ts'
import FileIcon from './FileIcon.vue'
import Icon from './Icon.vue'

export interface TreeContext {
  viewId: string
  provider: TreeDataProvider<unknown>
  version: number
  open: Map<string, boolean>
  shut: boolean
  toggle: (key: string, open: boolean, element: unknown) => void
  menu: (item: TreeItem, element: unknown) => ContextMenuItem[][]
  decoration: (path: string) => RowDecoration | undefined
  onCount?: (count: number) => void
}

const props = defineProps<{ tree: TreeContext, parent?: unknown, parentKey: string, depth: number }>()

const { host, state, theme } = useWorkbench()
const rows = ref<{ element: unknown, item: TreeItem, key: string }[]>([])

function keyOf(item: TreeItem, parent: string, index: number) {
  if (item.id) return item.id
  const text = typeof item.label === 'string' ? item.label : item.label?.label
  return `${parent}/${item.resourceUri?.fsPath ?? text ?? index}`
}

watch(() => [props.tree.provider, props.parent, props.parentKey, props.tree.version] as const, async ([provider, parent, parentKey], _, onCleanup) => {
  let live = true
  onCleanup(() => {
    live = false
  })
  const elements = (await provider.getChildren(parent)) ?? []
  const loaded = await Promise.all(elements.map(async (element, index) => {
    const item = await provider.getTreeItem(element)
    return { element, item, key: keyOf(item, parentKey, index) }
  }))
  if (!live) return
  rows.value = loaded
  if (props.depth === 0) props.tree.onCount?.(loaded.length)
}, { immediate: true })

const isOpen = (item: TreeItem, key: string) => props.tree.open.get(key) ?? (!props.tree.shut && item.collapsibleState === TreeItemCollapsibleState.Expanded)

function parts(item: TreeItem) {
  const { label: text = '', highlights = [] } = typeof item.label === 'string' ? { label: item.label } : (item.label ?? {})
  const out: { text: string, hit: boolean }[] = []
  let at = 0
  for (const [from, to] of highlights) {
    if (from > at) out.push({ text: text.slice(at, from), hit: false })
    out.push({ text: text.slice(from, to), hit: true })
    at = to
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false })
  return out
}

function iconOf(item: TreeItem) {
  const named = typeof item.iconPath === 'string' ? undefined : (item.iconPath as { id?: string, color?: { id: string } } | undefined)
  const name = typeof item.iconPath === 'string' ? item.iconPath : named?.id
  return name ? { name, color: named?.color && colorOf(named.color.id, theme.value.dark) } : undefined
}

function tooltipOf(item: TreeItem) {
  const tooltip = item.tooltip as string | { value: string } | undefined
  return (typeof tooltip === 'string' ? tooltip : tooltip?.value) ?? (item.resourceUri && props.tree.decoration(item.resourceUri.fsPath)?.tooltip)
}

function click(row: { element: unknown, item: TreeItem, key: string }) {
  if (row.item.collapsibleState) props.tree.toggle(row.key, isOpen(row.item, row.key), row.element)
  const command = row.item.command
  if (command) void host.executeCommand(command.command, ...(command.arguments ?? []))
}
</script>

<template>
  <template v-for="row in rows" :key="row.key">
    <UContextMenu portal=".cl-shell" :items="tree.menu(row.item, row.element)" size="sm">
      <div
        role="treeitem"
        tabindex="0"
        :aria-expanded="row.item.collapsibleState ? isOpen(row.item, row.key) : undefined"
        :title="tooltipOf(row.item)"
        class="flex items-center gap-1.5 h-[22px] max-sm:h-8 pe-2 cursor-pointer select-none whitespace-nowrap outline-none hover:bg-elevated focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary"
        :class="row.item.resourceUri?.fsPath === state.active && !row.item.collapsibleState && 'bg-accented/60'"
        :style="{ paddingInlineStart: `${12 + depth * 12}px`, color: row.item.resourceUri && tree.decoration(row.item.resourceUri.fsPath)?.color }"
        @click="click(row)"
        @keydown.enter="click(row)"
      >
        <UIcon v-if="row.item.collapsibleState" name="i-lucide-chevron-right" class="size-3.5 shrink-0 text-muted transition-transform" :class="isOpen(row.item, row.key) && 'rotate-90'" />
        <FileIcon v-else-if="row.item.resourceUri" :name="basename(row.item.resourceUri.fsPath)" class="size-3.5" />
        <Icon v-else-if="iconOf(row.item)" :name="iconOf(row.item)!.name" class="size-3.5" :style="{ color: iconOf(row.item)!.color }" />
        <span class="truncate">
          <template v-for="(part, index) in parts(row.item)" :key="index"><mark v-if="part.hit" class="bg-primary/25 text-inherit rounded-xs">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template>
          <span v-if="typeof row.item.description === 'string'" class="text-muted ms-1.5">{{ row.item.description }}</span>
        </span>
      </div>
    </UContextMenu>
    <TreeLevel v-if="row.item.collapsibleState && isOpen(row.item, row.key)" :tree="tree" :parent="row.element" :parent-key="row.key" :depth="depth + 1" />
  </template>
</template>
