<script setup lang="ts">
// The file tree: folders open and close, a click opens a file (a preview tab until it is
// edited or double-clicked), and each row's menu creates, renames, copies and deletes.
// Rows can be dragged onto folders, and files dropped from the desktop are added.
import type { ContextMenuItem } from '@nuxt/ui'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { uriOf } from '../../extensions/api/uri.ts'
import type { FileEntry } from '../fs/filesystem.ts'
import { basename, dirname, isInside, join } from '../fs/path.ts'
import { useTree, useWorkbench } from '../shell.ts'
import { useDecorations } from './decoration.ts'
import { menuGroups } from './menus.ts'
import { carriesFiles, filesFrom, maxFileSize, sizeOf, textOf } from './transfer.ts'
import FileIcon from './FileIcon.vue'

const props = defineProps<{ filtering: number, creating: number }>()

const workbench = useWorkbench()
const { fs, host, state } = workbench
const decoration = useDecorations()
const toast = useToast()

const tree = useTree(() => fs.tree())
const open = reactive(new Set<string>())
const filter = ref('')
const filterShown = ref(false)
const filterField = ref<{ inputRef?: HTMLInputElement }>()

/** The row being renamed, or the folder a new file or folder is being typed into. */
const editing = ref<{ kind: 'rename' | 'file' | 'folder', path: string, value: string }>()
const dragging = ref<string>()
const over = ref<string>()

// Folders holding the active file start open, and open again when it is revealed.
function openAbove(path: string) {
  for (let dir = dirname(path); dir !== '/'; dir = dirname(dir)) open.add(dir)
}
watch(() => state.active, (path) => {
  if (path && !path.includes(':')) openAbove(path)
}, { immediate: true })
watch(() => state.reveal.count, async () => {
  const { path } = state.reveal
  if (fs.stat(path) === 'directory') open.add(path)
  openAbove(path)
  await nextTick()
  const row = document.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)
  row?.scrollIntoView({ block: 'nearest' })
  row?.focus()
})
watch(() => props.filtering, () => {
  filterShown.value = !filterShown.value
  if (!filterShown.value) filter.value = ''
  else void nextTick(() => filterField.value?.inputRef?.focus())
})
watch(() => props.creating, () => startCreate('file', '/'))

interface Row { entry: FileEntry, depth: number }

// The tree flattened to the rows showing: open folders' children, or under a filter, every
// file whose name matches and the folders above it.
const rows = computed(() => {
  const needle = filter.value.trim().toLowerCase()
  const out: Row[] = []
  const matches = (entry: FileEntry): boolean => entry.type === 'file' ? entry.name.toLowerCase().includes(needle) : (entry.children ?? []).some(matches)
  const walk = (entry: FileEntry, depth: number) => {
    for (const child of entry.children ?? []) {
      if (needle && !matches(child)) continue
      out.push({ entry: child, depth })
      if (child.type === 'directory' && (needle || open.has(child.path))) walk(child, depth + 1)
    }
  }
  walk(tree.value, 0)
  return out
})

function toggle(entry: FileEntry) {
  if (open.has(entry.path)) open.delete(entry.path)
  else {
    open.add(entry.path)
    host.expandDirectory(entry.path)
  }
}

function activate(entry: FileEntry, preview = true) {
  if (entry.type === 'directory') return toggle(entry)
  workbench.open(entry.path, undefined, preview)
}

const editField = () => document.querySelector<HTMLInputElement>('.cl-explorer .cl-field')

async function startCreate(kind: 'file' | 'folder', dir: string) {
  if (dir !== '/') open.add(dir)
  editing.value = { kind, path: dir, value: '' }
  await nextTick()
  editField()?.focus()
}
async function startRename(entry: FileEntry) {
  editing.value = { kind: 'rename', path: entry.path, value: entry.name }
  await nextTick()
  const input = editField()
  input?.focus()
  const dot = entry.type === 'file' ? entry.name.lastIndexOf('.') : -1
  input?.setSelectionRange(0, dot > 0 ? dot : entry.name.length)
}
function commit() {
  const edit = editing.value
  editing.value = undefined
  const name = edit?.value.trim()
  if (!edit || !name || name.includes('..')) return
  if (edit.kind === 'rename') {
    const to = join(dirname(edit.path), name)
    if (to !== edit.path) void workbench.move(edit.path, to)
    return
  }
  const path = join(edit.path, name)
  if (fs.exists(path)) return void toast.add({ title: `${name} already exists`, color: 'warning', icon: 'i-lucide-triangle-alert' })
  for (let dir = dirname(path); dir !== '/'; dir = dirname(dir)) open.add(dir)
  if (edit.kind === 'folder') {
    open.add(path)
    void workbench.createFolder(path)
  } else void workbench.createFile(path)
}

const deleting = ref<string>()
async function confirmDelete() {
  const path = deleting.value
  deleting.value = undefined
  if (path) await workbench.remove(path)
}

function menu(entry: FileEntry): ContextMenuItem[][] {
  const folder = entry.type === 'directory'
  const dir = folder ? entry.path : dirname(entry.path)
  const contributed = menuGroups(host.explorerActions(entry.path, folder), command => void host.executeCommand(command, uriOf(entry.path)))
  return [
    [
      { label: 'New File…', icon: 'i-lucide-file-plus', onSelect: () => void startCreate('file', dir) },
      { label: 'New Folder…', icon: 'i-lucide-folder-plus', onSelect: () => void startCreate('folder', dir) }
    ],
    [
      { label: 'Copy Path', onSelect: () => void navigator.clipboard?.writeText(entry.path.slice(1)) },
      { label: 'Duplicate', onSelect: () => void duplicate(entry) }
    ],
    [
      { label: 'Rename…', kbds: ['F2'], onSelect: () => void startRename(entry) },
      { label: 'Delete', kbds: ['delete'], color: 'error', onSelect: () => { deleting.value = entry.path } }
    ],
    ...contributed
  ]
}

function duplicate(entry: FileEntry) {
  const dot = entry.type === 'file' ? entry.name.lastIndexOf('.') : -1
  const [stem, ext] = dot > 0 ? [entry.name.slice(0, dot), entry.name.slice(dot)] : [entry.name, '']
  let to = join(dirname(entry.path), `${stem} copy${ext}`)
  for (let n = 2; fs.exists(to); n++) to = join(dirname(entry.path), `${stem} copy ${n}${ext}`)
  return workbench.copy(entry.path, to)
}

function onKey(event: KeyboardEvent, entry: FileEntry) {
  if (event.key === 'F2') startRename(entry)
  else if (event.key === 'Delete' || (event.key === 'Backspace' && event.metaKey)) deleting.value = entry.path
  else if (event.key === 'Enter') activate(entry, false)
  else if (event.key === 'ArrowRight' && entry.type === 'directory' && !open.has(entry.path)) toggle(entry)
  else if (event.key === 'ArrowLeft' && entry.type === 'directory' && open.has(entry.path)) toggle(entry)
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const all = [...document.querySelectorAll<HTMLElement>('.cl-explorer [data-path]')]
    all[all.indexOf(event.currentTarget as HTMLElement) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
  } else return
  event.preventDefault()
}

// Drag a row onto a folder (or the empty space below the tree, the root) to move it there;
// drop files from the desktop to add them.
const targetOf = (entry?: FileEntry) => (!entry ? '/' : entry.type === 'directory' ? entry.path : dirname(entry.path))
function onDragOver(event: DragEvent, entry?: FileEntry) {
  const target = targetOf(entry)
  if (dragging.value ? target === dirname(dragging.value) || isInside(dragging.value, target) : !carriesFiles(event.dataTransfer)) return
  event.preventDefault()
  event.stopPropagation()
  over.value = target
}
async function onDrop(event: DragEvent, entry?: FileEntry) {
  const target = targetOf(entry)
  over.value = undefined
  event.preventDefault()
  event.stopPropagation()
  const moving = dragging.value
  dragging.value = undefined
  if (moving) {
    if (target !== dirname(moving) && !isInside(moving, target)) await workbench.move(moving, join(target, basename(moving)))
    return
  }
  if (!event.dataTransfer) return
  const dropped = await filesFrom(event.dataTransfer)
  const refused: string[] = []
  for (const { path, file } of dropped) {
    const to = join(target, path)
    if (!file) {
      if (!fs.exists(to)) await workbench.createFolder(to)
      continue
    }
    if (file.size > maxFileSize) {
      refused.push(`${path} (${sizeOf(file.size)}, over the ${sizeOf(maxFileSize)} limit)`)
      continue
    }
    await host.willCreateFiles([to])
    fs.write(to, await textOf(file))
  }
  if (target !== '/') open.add(target)
  if (refused.length) toast.add({ title: refused.length === 1 ? 'A file was not added' : `${refused.length} files were not added`, description: refused.join('; '), color: 'warning' })
  else if (dropped.length === 1 && dropped[0]!.file) workbench.open(join(target, dropped[0]!.path))
}
</script>

<template>
  <div
    class="cl-explorer flex flex-col flex-1 min-h-0"
    @dragover="onDragOver($event)"
    @dragleave="over = undefined"
    @drop="onDrop($event)"
  >
    <div v-if="filterShown || state.mobile" class="px-2 pb-1">
      <UInput ref="filterField" v-model="filter" placeholder="Filter files" size="sm" class="w-full" icon="i-lucide-list-filter" @keydown.escape="filter = ''" />
    </div>
    <div role="tree" aria-label="Files" class="flex-1 min-h-0 overflow-y-auto pb-6 text-[13px]" :class="over === '/' && 'bg-primary/5'">
      <div v-if="editing && editing.kind !== 'rename' && editing.path === '/'" class="flex items-center gap-1.5 h-7 ps-3 pe-2">
        <UIcon :name="editing.kind === 'folder' ? 'i-lucide-folder' : 'i-lucide-file'" class="size-3.5 shrink-0 text-muted" />
        <input v-model="editing.value" class="cl-field" :aria-label="editing.kind === 'folder' ? 'Folder name' : 'File name'" @keydown.enter.prevent="commit" @keydown.escape="editing = undefined" @blur="commit">
      </div>
      <template v-for="{ entry, depth } in rows" :key="entry.path">
        <div v-if="editing?.kind === 'rename' && editing.path === entry.path" class="flex items-center gap-1.5 h-7 pe-2" :style="{ paddingInlineStart: `${12 + depth * 12}px` }">
          <FileIcon v-if="entry.type === 'file'" :name="editing.value" class="size-3.5" />
          <UIcon v-else name="i-lucide-folder" class="size-3.5 shrink-0 text-muted" />
          <input v-model="editing.value" class="cl-field" aria-label="New name" @keydown.enter.prevent="commit" @keydown.escape="editing = undefined" @blur="commit">
        </div>
        <UContextMenu v-else portal=".cl-shell" :items="menu(entry)" size="sm">
          <div
            role="treeitem"
            tabindex="0"
            :data-path="entry.path"
            :aria-expanded="entry.type === 'directory' ? open.has(entry.path) : undefined"
            :aria-selected="entry.path === state.active"
            :title="decoration(entry.path)?.tooltip"
            draggable="true"
            class="cl-row group flex items-center gap-1.5 h-7 max-sm:h-9 pe-2 cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary"
            :class="[
              entry.path === state.active ? 'bg-accented/60 text-highlighted' : 'hover:bg-elevated',
              over === entry.path && entry.type === 'directory' && 'bg-primary/10'
            ]"
            :style="{ paddingInlineStart: `${12 + depth * 12}px`, color: decoration(entry.path)?.color }"
            @click="activate(entry)"
            @dblclick="entry.type === 'file' && activate(entry, false)"
            @keydown="onKey($event, entry)"
            @dragstart="dragging = entry.path; $event.dataTransfer?.setData('text/plain', entry.path)"
            @dragend="dragging = undefined; over = undefined"
            @dragover="onDragOver($event, entry)"
            @drop="onDrop($event, entry)"
          >
            <UIcon v-if="entry.type === 'directory'" :name="open.has(entry.path) || filter ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="size-3.5 shrink-0 text-muted" />
            <FileIcon v-else :name="entry.name" class="size-3.5" />
            <span class="flex-1 truncate">{{ entry.name }}</span>
            <span v-if="decoration(entry.path)?.badge === '●'" class="size-2 shrink-0 rounded-full bg-current" />
            <span v-else-if="decoration(entry.path)?.badge" class="shrink-0 text-[11px]">{{ decoration(entry.path)!.badge }}</span>
            <UDropdownMenu v-if="state.mobile" portal=".cl-shell" :items="menu(entry)" size="sm">
              <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" size="xs" square :aria-label="`Actions for ${entry.name}`" @click.stop />
            </UDropdownMenu>
          </div>
        </UContextMenu>
        <div v-if="editing && editing.kind !== 'rename' && editing.path === entry.path && entry.type === 'directory'" class="flex items-center gap-1.5 h-7 pe-2" :style="{ paddingInlineStart: `${24 + depth * 12}px` }">
          <UIcon :name="editing.kind === 'folder' ? 'i-lucide-folder' : 'i-lucide-file'" class="size-3.5 shrink-0 text-muted" />
          <input v-model="editing.value" class="cl-field" :aria-label="editing.kind === 'folder' ? 'Folder name' : 'File name'" @keydown.enter.prevent="commit" @keydown.escape="editing = undefined" @blur="commit">
        </div>
      </template>
    </div>

    <UModal portal=".cl-shell" :open="deleting !== undefined" :title="`Delete ${deleting ? basename(deleting) : ''}?`" :description="deleting && fs.stat(deleting) === 'directory' ? 'Everything in the folder goes with it. This cannot be undone.' : 'This cannot be undone.'" :ui="{ overlay: 'z-40', content: 'z-50', footer: 'justify-end' }" @update:open="!$event && (deleting = undefined)">
      <template #footer>
        <UButton label="Cancel" color="neutral" variant="outline" @click="deleting = undefined" />
        <UButton label="Delete" color="error" @click="confirmDelete" />
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.cl-field {
  flex: 1;
  min-width: 0;
  height: 1.375rem;
  padding: 0 0.375rem;
  border: 1px solid var(--ui-primary);
  border-radius: 0.25rem;
  background: var(--ui-bg);
  color: var(--ui-text-highlighted);
  font: inherit;
  outline: none;
}
</style>
