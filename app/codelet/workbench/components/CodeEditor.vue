<script setup lang="ts">
// One file in CodeMirror, wired to the extension host's language features: completions,
// hovers, diagnostics, go to definition, rename, formatting. Mounted per file (keyed on its
// path), so each one is built once and torn down with its tab.
import { StateEffect } from '@codemirror/state'
import { closeHoverTooltips, type EditorView } from '@codemirror/view'
import type { ContextMenuItem } from '@nuxt/ui'
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Editor } from '../../editor/editor.ts'
import { grammarOf } from '../../editor/grammars.ts'
import type { Cursor } from '../../editor/select.ts'
import type { CodeLens, Color, ColorInformation, CompletionContext, CompletionItem, DocumentLink, InlayHint, SignatureHelpContext } from '../../extensions/api/languages.ts'
import type { Position, Range } from '../../extensions/api/position.ts'
import type { DataTransfer } from '../../extensions/api/transfer.ts'
import type { Command } from '../../extensions/api/tree.ts'
import type { AskKind, GoToKind } from '../../extensions/host/languages.ts'
import { useWorkbench } from '../shell.ts'
import { languageServices, type LanguageServices } from './language.ts'

const props = defineProps<{ path: string, value: string, readOnly?: boolean, autoFocus?: boolean }>()

const workbench = useWorkbench()
const { host } = workbench
const parent = ref<HTMLElement>()
let editor: Editor | undefined
let gestures: Omit<ReturnType<typeof languageServices>, 'extension' | 'dispose'> | undefined
const cleanups: (() => void)[] = []
const menu = shallowRef<ContextMenuItem[][]>([])

// Undo history outlives the view, so switching tabs keeps it; it is only good for the same text.
const held = workbench.histories

const path = props.path
const services: LanguageServices = {
  goTo: (position: Position, signal: AbortSignal, kind: GoToKind) => host.goTo(path, position, signal, kind),
  showReferences: (position: Position, name: string) => {
    void host.referencesAt(path, position).then(found => host.showLocations(`References to ${name}`, found))
  },
  format: (range?: Range) => void host.format(path, range),
  rename: (position: Position) => void host.rename(path, position),
  codeActions: (range: Range) => void host.codeAction(path, range),
  codeActionsAt: async (range: Range, signal: AbortSignal) => {
    const covered = host.diagnostics(path).some(diagnostic => diagnostic.range.intersection(range) !== undefined)
    return covered && (await host.codeActionsAt(path, range, signal)).length > 0
  },
  hoverAt: (position: Position, signal: AbortSignal) => host.hoverAt(path, position, signal),
  completionsAt: (position: Position, context: CompletionContext, signal: AbortSignal) => host.completionsAt(path, position, context, signal),
  resolveCompletion: (item: CompletionItem, signal: AbortSignal) => host.resolveCompletion(item, signal),
  runCompletionCommand: (command: Command) => void host.executeCommand(command.command, ...(command.arguments ?? [])).catch(() => {}),
  completionTriggers: () => host.completionTriggers(path),
  signatureHelpAt: (position: Position, context: SignatureHelpContext, signal: AbortSignal) => host.signatureHelpAt(path, position, context, signal),
  signatureTriggers: () => host.signatureTriggers(path),
  documentHighlightsAt: (position: Position, signal: AbortSignal) => host.documentHighlightsAt(path, position, signal),
  foldingRanges: (signal: AbortSignal) => host.foldingRanges(path, signal),
  inlayHintsAt: (range: Range, signal: AbortSignal) => host.inlayHintsAt(path, range, signal),
  resolveInlayHint: (hint: InlayHint, signal: AbortSignal) => host.resolveInlayHint(hint, signal),
  codeLenses: (signal: AbortSignal) => host.codeLenses(path, signal),
  runCodeLens: (lens: CodeLens) => host.runCodeLens(lens),
  documentLinks: (signal: AbortSignal) => host.documentLinks(path, signal),
  openLink: (link: DocumentLink) => void host.openLink(link),
  documentColors: (signal: AbortSignal) => host.documentColors(path, signal),
  pickColor: (found: ColorInformation, color: Color) => void host.pickColor(path, found, color),
  selectionRangesAt: (position: Position, signal: AbortSignal) => host.selectionRangesAt(path, position, signal),
  onTypeFormat: (position: Position, ch: string) => void host.onTypeFormat(path, position, ch),
  onTypeFormattingTriggers: () => host.onTypeFormattingTriggers(path),
  wantsTransfer: (kind: 'paste' | 'drop', mimes: readonly string[]) => host.wantsTransfer(path, kind, mimes),
  pasteEdit: (ranges: readonly Range[], transfer: DataTransfer, signal: AbortSignal) => host.pasteEdit(path, ranges, transfer, signal),
  dropEdit: (position: Position, transfer: DataTransfer, signal: AbortSignal) => host.dropEdit(path, position, transfer, signal),
  onDidChangeProviders: (listener: () => void) => {
    const subscription = host.onDidChangeLanguageProviders(listener)
    return () => subscription.dispose()
  },
  open: (target: string, cursor: Cursor) => workbench.open(target, cursor, true),
  canOpen: (target: string) => host.canOpen(target),
  answers: (kind: AskKind) => host.answers(path, kind) && (kind !== 'references' || host.canShowLocations())
}

/** Loads a chunk the first time its source has something to show, then keeps it painted. */
function paint<T>(read: () => readonly T[], listen: (listener: () => void) => () => void, load: () => Promise<(view: EditorView, items: readonly T[]) => void>) {
  const view = editor!.view
  let show: ((view: EditorView, items: readonly T[]) => void) | undefined
  let loading = false
  let live = true
  const push = () => {
    const items = read()
    if (show) return show(view, items)
    if (loading || items.length === 0) return
    loading = true
    void load().then((loaded) => {
      if (!live) return
      show = loaded
      show(view, read())
    })
  }
  push()
  const stop = listen(push)
  cleanups.push(() => {
    live = false
    stop()
  })
}

onMounted(() => {
  const kept = held.get(path)
  editor = new Editor({
    parent: parent.value!,
    doc: props.value,
    lang: grammarOf(host.languageOf(path)),
    theme: workbench.theme.value,
    readOnly: props.readOnly,
    cursor: workbench.cursors[path],
    history: kept?.doc === props.value ? kept.history : undefined,
    onChange: (next) => {
      if (!props.readOnly) workbench.fs.write(path, next)
    },
    onCursor: cursor => workbench.setCursor(path, cursor)
  })
  const { view } = editor
  workbench.setShown(path, view)
  const { extension, dispose, ...asks } = languageServices(services)
  view.dispatch({ effects: StateEffect.appendConfig.of(extension) })
  gestures = asks
  cleanups.push(dispose)

  paint(() => host.diagnostics(path), (listener) => {
    const changed = host.onDidChangeDiagnostics((changedPath) => {
      if (changedPath === path) listener()
    })
    return () => changed.dispose()
  }, () => import('./diagnostics.ts').then(module => module.showDiagnostics))

  paint(() => host.editorDecorations(path), (listener) => {
    const changed = host.onDidChangeEditorDecorations((changedPath) => {
      if (changedPath === path) listener()
    })
    return () => changed.dispose()
  }, () => import('./editorDecorations.ts').then(module => (view, items) => module.showEditorDecorations(view, items, workbench.theme.value.dark)))

  // The file's language can change (Change Language Mode) without a remount.
  const language = host.onDidChangeLanguage((changedPath) => {
    if (changedPath === path) editor?.setLang(grammarOf(host.languageOf(path)))
  })
  cleanups.push(() => language.dispose())

  if (props.autoFocus) view.focus()
})

onBeforeUnmount(() => {
  for (const cleanup of cleanups) cleanup()
  if (editor) {
    held.set(path, { history: editor.history, doc: editor.value })
    workbench.setShown(path, undefined)
    editor.destroy()
  }
})

watch(() => props.value, value => editor?.setValue(value))
watch(() => props.readOnly, readOnly => editor?.setReadOnly(readOnly ?? false))
watch(workbench.theme, theme => editor?.setTheme(theme))
// A cursor set from outside: a search result or a definition in the file already open.
watch(workbench.cursorChanged, () => {
  const cursor = workbench.cursors[path]
  if (cursor && workbench.state.active === path) editor?.setCursor(cursor)
})

const GO_TO: readonly (readonly [GoToKind, string])[] = [
  ['definition', 'Go to Definition'],
  ['declaration', 'Go to Declaration'],
  ['type', 'Go to Type Definition'],
  ['implementation', 'Go to Implementations']
]
const mod = /mac|iphone|ipad/i.test(navigator.platform) ? '⌘' : 'Ctrl+'

// The document's menu, built on the right-click: what can be done with the text under the
// pointer, then what a language server answers for.
function onContextMenu(event: MouseEvent) {
  const view = editor?.view
  if (!view || (event.target as Element | null)?.closest('input, textarea')) return
  const at = view.posAtCoords({ x: event.clientX, y: event.clientY })
  const { from, to } = view.state.selection.main
  view.dispatch({ selection: at !== null && (at < from || at > to) ? { anchor: at } : undefined, effects: closeHoverTooltips })
  const selection = view.state.selection.main
  const selected = view.state.sliceDoc(selection.from, selection.to)
  const clipboard = globalThis.navigator?.clipboard
  const readOnly = props.readOnly ?? false
  const edit: ContextMenuItem[] = [
    { label: 'Cut', kbds: [mod, 'X'], disabled: readOnly || !selected || !clipboard, onSelect: () => void clipboard?.writeText(selected).then(() => {
      view.dispatch({ changes: { from: selection.from, to: selection.to }, userEvent: 'delete.cut' })
      view.focus()
    }) },
    { label: 'Copy', kbds: [mod, 'C'], disabled: !selected || !clipboard, onSelect: () => void clipboard?.writeText(selected) },
    { label: 'Paste', kbds: [mod, 'V'], disabled: readOnly || !clipboard?.readText, onSelect: () => void clipboard?.readText().then((text) => {
      view.dispatch({ changes: { from: selection.from, to: selection.to, insert: text }, selection: { anchor: selection.from + text.length }, scrollIntoView: true, userEvent: 'input.paste' })
      view.focus()
    }) }
  ]
  const word = !!gestures && !!view.state.wordAt(selection.from)
  const writable = (kind: AskKind) => !readOnly && !!gestures && host.answers(path, kind)
  const jumps: ContextMenuItem[] = [
    ...(word ? GO_TO.filter(([kind]) => services.answers(kind)) : []).map(([kind, label]) => ({ label, onSelect: () => gestures?.jump(view, selection.from, kind) })),
    ...(word && services.answers('references') ? [{ label: 'Go to References', onSelect: () => gestures?.references(view, selection.from) }] : [])
  ]
  const writes: ContextMenuItem[] = [
    ...(writable('format') ? [{ label: 'Format Document', onSelect: () => gestures?.format(view) }] : []),
    ...(writable('formatRange') && selected ? [{ label: 'Format Selection', onSelect: () => gestures?.format(view, selection) }] : []),
    ...(word && writable('rename') ? [{ label: 'Rename Symbol', kbds: ['F2'], onSelect: () => gestures?.rename(view, selection.from) }] : []),
    ...(writable('codeActions') ? [{ label: 'Quick Fix…', kbds: [mod, '.'], onSelect: () => gestures?.codeActions(view) }] : [])
  ]
  menu.value = [edit.filter(item => !item.disabled), jumps, writes].filter(group => group.length > 0)
  view.focus()
}
</script>

<template>
  <UContextMenu portal=".cl-shell" :items="menu" :modal="false" size="sm">
    <div class="cl-doc relative h-full select-text" @contextmenu.capture="onContextMenu">
      <div ref="parent" class="h-full" />
    </div>
  </UContextMenu>
</template>
