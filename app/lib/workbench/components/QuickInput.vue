<script setup lang="ts">
// Nuxt UI's command palette, as three things: the palette (files, or commands after `>`),
// a list an extension or the shell asks the reader to pick from (showQuickPick, the theme
// and language pickers), and a field an extension asks them to fill (showInputBox).
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import { computed, nextTick, ref, watch } from 'vue'
import { QuickPickItemKind } from '../../extensions/api/quickpick.ts'
import { basename, dirname } from '../fs/path.ts'
import { useWorkbench } from '../shell.ts'
import FileIcon from './FileIcon.vue'

const props = defineProps<{ portal?: HTMLElement }>()

const workbench = useWorkbench()
const { host, state, fs, quick } = workbench

const open = computed(() => state.palette !== undefined || quick.value !== undefined)
const term = ref('')
const answer = ref('')
const input = ref<{ inputRef?: HTMLInputElement }>()
/** Theme previews wait for the reader to move: the palette highlights its first row on open. */
let moved = false

watch(() => state.palette, (prefix) => {
  if (prefix !== undefined) term.value = prefix
})
// The caret after the prefix, as VS Code leaves it, so typing goes on from `>`; the modal
// selects the field's text when it focuses it.
function caretToEnd(event: FocusEvent) {
  const field = event.target as HTMLInputElement
  if (field.tagName !== 'INPUT' || quick.value) return
  requestAnimationFrame(() => field.setSelectionRange(field.value.length, field.value.length))
}

watch(() => quick.value?.session, async (session) => {
  moved = false
  if (!session) return
  if (quick.value?.kind === 'ask') {
    answer.value = session.value
    await nextTick()
    input.value?.inputRef?.focus()
    input.value?.inputRef?.select()
  } else term.value = session.value
}, { immediate: true })

function dismiss() {
  const held = quick.value
  if (held) {
    quick.value = undefined
    held.session.onHide()
  }
  state.palette = undefined
}

/** A subsequence match, scored like codelet's: a prefix and word starts count most. */
function match(text: string, needle: string) {
  if (!needle) return 0
  const lower = text.toLowerCase()
  let score = 0
  let next = 0
  for (const character of needle) {
    const found = lower.indexOf(character, next)
    if (found < 0) return undefined
    if (found === next) score += 2
    if (found === 0 || /[\W_]/.test(text[found - 1]!)) score += 3
    next = found + 1
  }
  return score - text.length / 100
}

const mode = computed(() => (term.value.startsWith('>') ? '>' : ''))
const needle = computed(() => term.value.slice(mode.value.length).trim().toLowerCase().replaceAll(' ', ''))

// Closing gives the focus back to where it was, unless what ran put it somewhere on purpose,
// such as Search: Find in Files focusing its box.
function onCloseAutoFocus(event: Event) {
  const focused = document.activeElement
  if (focused && focused !== document.body && !focused.closest('[role=dialog]')) event.preventDefault()
}

const run = (fn: () => void) => () => {
  state.palette = undefined
  fn()
}

function actions() {
  const active = state.active
  const builtIn: { label: string, kbds?: string[], run: () => void }[] = [
    { label: 'Go to File…', run: () => { state.palette = ''; term.value = '' } },
    ...(workbench.themes.value.length > 1 ? [{ label: 'Preferences: Color Theme', run: workbench.pickTheme }] : []),
    { label: 'View: Toggle Sidebar', run: () => workbench.showView(state.view ? '' : 'files') },
    { label: 'View: Toggle Problems', run: () => workbench.togglePanel() },
    ...(active
      ? [
          ...(active.includes(':') ? [] : [{ label: 'File: Save', run: () => void workbench.save() }]),
          { label: 'Change Language Mode', run: workbench.pickLanguage },
          ...([['Format Document', 'format', 'editor.action.formatDocument'], ['Rename Symbol', 'rename', 'editor.action.rename'], ['Quick Fix…', 'codeActions', 'editor.action.quickFix']] as const)
            .filter(([, kind]) => host.answers(active, kind))
            .map(([label, , command]) => ({ label, run: () => void host.executeCommand(command) })),
          { label: 'View: Close Editor', run: () => workbench.close([active]) }
        ]
      : []),
    ...(state.tabs.length ? [{ label: 'View: Close All Editors', run: () => workbench.close(state.tabs.slice()) }] : [])
  ]
  const contributed = host.commands().map(command => ({
    label: command.category ? `${command.category}: ${command.title}` : command.title,
    // The one contributed command the workbench binds a key to (Workbench.vue).
    kbds: command.command === 'workbench.action.findInFiles' ? ['meta', 'shift', 'F'] : undefined,
    run: () => void host.executeCommand(command.command)
  }))
  return [...builtIn, ...contributed]
}

const groups = computed<CommandPaletteGroup[]>(() => {
  const held = quick.value
  if (held?.kind === 'pick') {
    void held.tick
    const { session } = held
    const out: CommandPaletteGroup[] = [{ id: 'g0', items: [], ignoreFilter: true }]
    const query = term.value.trim().toLowerCase()
    for (const [index, item] of session.items.entries()) {
      if (item.kind === QuickPickItemKind.Separator) {
        out.push({ id: `g${index}`, label: item.label, items: [], ignoreFilter: true })
        continue
      }
      const against = [item.label, session.matchOnDescription ? item.description : '', session.matchOnDetail ? item.detail : ''].join(' ')
      if (query && !item.alwaysShow && match(against, query.replaceAll(' ', '')) === undefined) continue
      out.at(-1)!.items!.push({
        index,
        label: item.label.replace(/\$\([\w.-]+(?:~\w+)?\)\s*/g, ''),
        suffix: item.description,
        description: item.detail,
        onSelect: () => {
          session.onSelected([index])
          session.onAccept()
        }
      } as CommandPaletteItem)
    }
    return out.filter(group => group.items!.length > 0)
  }
  if (mode.value === '>') {
    const found = actions()
      .map(action => ({ action, score: match(action.label, needle.value) }))
      .filter(({ score }) => score !== undefined)
    if (needle.value) found.sort((a, b) => b.score! - a.score!)
    return [{ id: 'commands', ignoreFilter: true, items: found.map(({ action }) => ({ label: action.label, kbds: action.kbds, onSelect: run(action.run) })) }]
  }
  const files = fs.files()
    .map(path => ({ path, score: match(basename(path), needle.value) ?? (match(path, needle.value) !== undefined ? match(path, needle.value)! - 10 : undefined) }))
    .filter(({ score }) => score !== undefined)
    .sort((a, b) => Number(state.tabs.includes(b.path)) - Number(state.tabs.includes(a.path)) || b.score! - a.score!)
    .slice(0, 50)
  return [{
    id: 'files',
    ignoreFilter: true,
    items: files.map(({ path }) => ({ label: basename(path), suffix: dirname(path).slice(1), path, onSelect: run(() => workbench.open(path)) }) as CommandPaletteItem)
  }]
})

const placeholder = computed(() => {
  const held = quick.value
  if (held) return held.session.placeholder ?? held.session.title ?? ''
  return mode.value === '>' ? 'Run a command' : 'Go to file — type > for commands'
})

function onTerm(value: string) {
  term.value = value
  quick.value?.session.onValue(value)
}

function onHighlight(payload: { value: CommandPaletteItem } | undefined) {
  const held = quick.value
  const index = (payload?.value as { index?: number } | undefined)?.index
  if (held?.kind !== 'pick' || index === undefined || !moved) return
  held.session.onActive([index])
}

function onAsk(value: string) {
  answer.value = value
  quick.value?.session.onValue(value)
}
function accept() {
  quick.value?.session.onAccept()
}
const validation = computed(() => {
  const held = quick.value
  if (held?.kind !== 'ask') return undefined
  void held.tick
  const message = held.session.validationMessage
  return typeof message === 'string' ? message : message?.message
})
</script>

<template>
  <UModal
    :open="open"
    :portal="props.portal ?? true"
    :ui="{ overlay: 'z-40', content: 'z-50 sm:max-w-xl sm:top-12 sm:translate-y-0 max-sm:top-2 max-sm:translate-y-0' }"
    :title="quick?.session.title ?? 'Command palette'"
    :description="placeholder"
    :content="{ onCloseAutoFocus }"
    @update:open="!$event && dismiss()"
  >
    <template #content>
      <div v-if="quick?.kind === 'ask'" class="p-3 space-y-2">
        <p v-if="quick.session.title" class="text-sm text-highlighted">
          {{ quick.session.title }}
        </p>
        <UInput
          ref="input"
          :model-value="answer"
          :type="quick.session.password ? 'password' : 'text'"
          :placeholder="quick.session.placeholder"
          class="w-full"
          :color="validation ? 'error' : 'primary'"
          :highlight="!!validation"
          @update:model-value="onAsk(String($event))"
          @keydown.enter="accept"
        />
        <p class="text-xs" :class="validation ? 'text-error' : 'text-muted'">
          {{ validation ?? quick.session.prompt ?? 'Press Enter to confirm or Escape to cancel' }}
        </p>
      </div>
      <UCommandPalette
        v-else
        :search-term="term"
        :groups="groups"
        :placeholder="placeholder"
        :loading="quick?.session.busy"
        :fuse="{ resultLimit: 200 }"
        class="h-auto max-h-[60vh]"
        :ui="{ itemLabelSuffix: 'text-dimmed', itemLabel: 'text-[13px]', item: 'py-1' }"
        @update:search-term="onTerm"
        @highlight="onHighlight"
        @keydown="moved = moved || $event.key === 'ArrowDown' || $event.key === 'ArrowUp'"
        @pointermove="moved = true"
        @focusin="caretToEnd"
      >
        <template #item-leading="{ item }">
          <FileIcon v-if="(item as { path?: string }).path" :name="(item as { path: string }).path" class="size-4" />
        </template>
        <template #empty>
          <p class="py-6 text-center text-sm text-muted">
            {{ quick ? 'No matching items' : mode === '>' ? 'No matching commands' : 'No matching files' }}
          </p>
        </template>
      </UCommandPalette>
    </template>
  </UModal>
</template>
