// The workbench's state and the bridge the extension host drives it through: what
// codelet's Shell.tsx held in Preact state, as one reactive store the Vue components share.
// One editor group and one tree: the playground has no floating windows, splits or
// workspace stacks. The editor writes the tree as the reader types, so there are no
// unsaved buffers either; the host's `Buffers` stays empty.
import { indentUnit } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { computed, inject, onScopeDispose, provide, reactive, ref, shallowRef, watch, type InjectionKey, type Ref } from 'vue'
import type { Cursor } from '../editor/select.ts'
import { blankInput, type InputSession, type QuickPickItem, type QuickPickSession } from '../extensions/api/quickpick.ts'
import type { Disposable } from '../extensions/api/disposable.ts'
import { isVirtual, uriOf } from '../extensions/api/uri.ts'
import type { Extension } from '../extensions/define.ts'
import { ExtensionHost } from '../extensions/host.ts'
import { isMobile, onMobileChange } from '../mobile.ts'
import type { Theme } from '../theme.ts'
import { Buffers } from './buffers.ts'
import { detectLanguageId } from './components/language.ts'
import type { FileSystem } from './fs/filesystem.ts'
import { basename, isInside, join } from './fs/path.ts'
import { Workspaces } from './workspace.ts'

export const EXPLORER = 'files'

export interface WorkbenchOptions {
  fs: FileSystem
  extensions: readonly Extension[]
  /** Files open when the workbench mounts, as tabs in this order. */
  open?: string[]
  /** The one of them shown; the first without one. */
  active?: string
  /** The sidebar's view container when it mounts, over the explorer; not on a phone, whose sidebar starts closed. */
  view?: string
  theme: Ref<Theme>
  themes: Ref<readonly Theme[]>
  /** The reader picked a theme, or the picker previews one. */
  onTheme: (theme: Theme) => void
  /** Mod-S on a file. */
  onSave?: (path: string, text: string) => void
}

/** A quick input the host or the shell is showing; `tick` moves when the host rewrites it. */
export type Quick =
  | { kind: 'pick', session: QuickPickSession, tick: number }
  | { kind: 'ask', session: InputSession, tick: number }

/** A document a provider serves (`codelet/readFile` for a package's .d.ts): its text, once read. */
export interface Served { text?: string, error?: string }

const KEY: InjectionKey<Workbench> = Symbol('workbench')

export type Workbench = ReturnType<typeof createWorkbench>

export const useWorkbench = () => inject(KEY)!

/** A host event as a ref that re-reads on it. */
export function useHostEvent<T>(event: (listener: () => void) => Disposable, read: () => T): Ref<T> {
  const value = shallowRef(read())
  const subscription = event(() => {
    value.value = read()
  })
  onScopeDispose(() => subscription.dispose())
  return value
}

export function createWorkbench(options: WorkbenchOptions) {
  const { fs } = options
  const workspaces = new Workspaces(fs)
  const buffers = new Buffers()

  const state = reactive({
    tabs: [] as string[],
    active: '',
    /** The preview tab, replaced by the next file opened from a single click. */
    preview: '',
    /** The sidebar's view container; '' hides it. */
    view: isMobile() ? '' : options.view || EXPLORER,
    /** The panel's container (Problems), when it shows. */
    panel: undefined as string | undefined,
    /** The command palette's prefix ('' files, '>' commands), while it is open. */
    palette: undefined as string | undefined,
    /** Readonly tabs: files an extension locked. */
    locked: new Set<string>(),
    served: {} as Record<string, Served>,
    /** A file the explorer should scroll to and select, and how many times it was asked. */
    reveal: { path: '', count: 0 },
    mobile: isMobile(),
    /** A close the host asked the reader to confirm. */
    deleting: undefined as string | undefined
  })
  const quick = shallowRef<Quick>()
  /** Bumped on every change to the tree, which is not reactive. */
  const version = ref(0)
  const cursors: Record<string, Cursor> = {}
  /** The CodeMirror view showing the active file, while one does. */
  let shown: { path: string, view: EditorView } | undefined

  const stopMobile = onMobileChange((mobile) => {
    state.mobile = mobile
    if (mobile) state.view = ''
  })

  function open(path: string, cursor?: Cursor, preview = false) {
    if (cursor) cursors[path] = cursor
    if (state.tabs.includes(path)) {
      if (!preview && state.preview === path) state.preview = ''
    } else if (preview && state.preview && state.tabs.includes(state.preview)) {
      state.tabs.splice(state.tabs.indexOf(state.preview), 1, path)
      state.preview = path
    } else {
      state.tabs.push(path)
      if (preview) state.preview = path
    }
    state.active = path
    if (state.mobile) state.view = ''
    if (cursor) cursorChanged.value++
  }
  /** A cursor set from outside (go to definition, a search result) for the file showing. */
  const cursorChanged = ref(0)

  function close(paths: readonly string[]) {
    const dropping = new Set(paths)
    const at = state.tabs.indexOf(state.active)
    state.tabs = state.tabs.filter(tab => !dropping.has(tab))
    if (dropping.has(state.active)) state.active = state.tabs[Math.min(at, state.tabs.length - 1)] ?? ''
    if (dropping.has(state.preview)) state.preview = ''
    for (const path of paths) {
      if (isVirtual(path)) {
        host.closeDocument(path)
        delete state.served[path]
      }
    }
  }

  async function save(path = state.active) {
    if (!path || isVirtual(path) || fs.stat(path) !== 'file') return false
    await host.saveDocument(path, '')
    options.onSave?.(path, fs.read(path))
    return true
  }

  const pick = (session: QuickPickSession) => {
    quick.value = { kind: 'pick', session, tick: 0 }
    return {
      refresh: () => {
        if (quick.value?.session === session) quick.value = { ...quick.value, tick: quick.value.tick + 1 }
      },
      close: () => {
        if (quick.value?.session === session) quick.value = undefined
      }
    }
  }
  const ask = (session: InputSession) => {
    quick.value = { kind: 'ask', session, tick: 0 }
    return {
      refresh: () => {
        if (quick.value?.session === session) quick.value = { ...quick.value, tick: quick.value.tick + 1 }
      },
      close: () => {
        if (quick.value?.session === session) quick.value = undefined
      }
    }
  }

  function togglePanel(container?: string) {
    state.panel = container ?? (state.panel ? undefined : 'problems')
    if (state.panel && state.mobile) state.view = ''
  }

  function showView(id: string) {
    state.view = id
    state.palette = undefined
  }

  function revealFile(path: string) {
    state.view = EXPLORER
    state.reveal = { path, count: state.reveal.count + 1 }
  }

  const host = new ExtensionHost({
    workspaces,
    buffers,
    open: (path, cursor, preview) => open(path, cursor, preview),
    closeTabs: (paths) => {
      close(paths)
      return Promise.resolve(true)
    },
    markSaved: () => {},
    save: (_workspace, path) => save(path),
    edit: (_workspace, path, changes) => {
      if (!shown || shown.path !== path || state.locked.has(path)) return false
      if (changes.some(change => change.to > shown!.view.state.doc.length)) return false
      shown.view.dispatch({ changes: [...changes], userEvent: 'input.extension' })
      return true
    },
    setReadonly: (_workspace, path, readonly) => {
      if (readonly) state.locked.add(path)
      else state.locked.delete(path)
    },
    pick,
    ask,
    reveal: container => showView(container),
    explore: revealFile,
    panel: container => togglePanel(container),
    secondary: () => {},
    float: () => {},
    detect: detectLanguageId,
    indent: () => {
      const editorState = shown?.view.state
      const unit = editorState?.facet(indentUnit) ?? '  '
      const insertSpaces = !unit.includes('\t')
      return { insertSpaces, tabSize: insertSpaces ? unit.length : (editorState?.tabSize ?? 4) }
    }
  }, options.extensions)

  // The tree is not reactive: count its changes, and close the tabs of deleted files.
  const stopFs = fs.onDidChange((changes) => {
    version.value++
    if (changes.some(change => change.type === 'deleted')) {
      const gone = state.tabs.filter(tab => !isVirtual(tab) && !fs.exists(tab))
      if (gone.length) close(gone)
    }
  })

  watch(() => [state.tabs.slice(), state.active, state.preview] as const, ([tabs, active, preview]) => {
    host.setTabs([{ id: '', active: true, tabs: tabs.map(path => ({ path, active: path === active, preview: path === preview })) }])
  }, { immediate: true })
  watch(() => state.active, (active) => {
    host.setActiveEditor(active || undefined, cursors[active])
  })
  watch(options.theme, theme => host.setTheme(theme), { immediate: true })

  host.activate()
  for (const path of options.open ?? []) if (fs.exists(path)) open(path)
  const active = [options.active, ...options.open ?? []].find(path => path && state.tabs.includes(path))
  if (active) state.active = active

  onScopeDispose(() => {
    stopMobile()
    stopFs()
    host.dispose()
  })

  /** A list the shell asks the reader to choose from: the language and the theme pickers. */
  function choose(items: readonly QuickPickItem[], placeholder: string, answer: (index?: number) => void, moved?: (index: number) => void) {
    let settled = false
    const done = (index?: number) => {
      if (settled) return
      settled = true
      answer(index)
    }
    const session: QuickPickSession = {
      ...blankInput(),
      placeholder,
      items,
      canSelectMany: false,
      matchOnDescription: false,
      matchOnDetail: false,
      selected: [],
      active: items.length ? [0] : [],
      onValue: (value) => {
        session.value = value
      },
      onActive: (indexes) => {
        session.active = indexes
        if (indexes[0] !== undefined) moved?.(indexes[0])
      },
      onSelected: (indexes) => {
        session.selected = indexes
      },
      onAccept: () => {
        done(session.selected[0])
        quick.value = undefined
      },
      onButton: () => {},
      onItemButton: () => {},
      onHide: () => done(undefined)
    }
    quick.value = { kind: 'pick', session, tick: 0 }
  }

  function pickTheme() {
    const themes = options.themes.value
    const held = options.theme.value
    state.palette = undefined
    choose(
      themes.map(theme => ({ label: theme.name, description: theme === held ? 'current' : undefined })),
      'Select Color Theme',
      index => options.onTheme(index === undefined ? held : themes[index]!),
      // A previewed theme is applied on the next frame: repainting the whole workbench
      // inside the picker's own highlight handler made it re-highlight, in a loop.
      index => requestAnimationFrame(() => {
        if (quick.value?.kind === 'pick' && quick.value.session.placeholder === 'Select Color Theme') options.onTheme(themes[index]!)
      })
    )
  }

  function pickLanguage() {
    const path = state.active
    if (!path) return
    const label = (id: string) => host.languageLabel(id)
    const ids = host.languageIds().sort((a, b) => label(a).localeCompare(label(b)))
    const current = host.languageOf(path)
    state.palette = undefined
    choose(
      [{ label: 'Auto Detect', description: 'what the name says, or the text looks like' }, ...ids.map(id => ({ label: label(id), description: id === current ? 'current' : undefined }))],
      'Select Language Mode',
      (index) => {
        if (index !== undefined) host.setLanguage(path, index === 0 ? undefined : ids[index - 1])
      }
    )
  }

  // Explorer gestures, through the host so extensions hear onWill*/onDid* about them.
  async function createFile(path: string) {
    if (fs.exists(path)) return
    await host.willCreateFiles([path])
    if (fs.exists(path)) return
    fs.write(path, '')
    open(path)
  }
  async function createFolder(path: string) {
    if (fs.exists(path)) return
    await host.willCreateFiles([path])
    if (!fs.exists(path)) fs.createDirectory(path)
  }
  async function move(path: string, to: string) {
    if (to === path || fs.exists(to) || isInside(path, to)) return
    await host.willRenameFiles([{ from: path, to }])
    if (!fs.exists(path) || fs.exists(to)) return
    fs.rename(path, to)
    const moved = (file: string) => (isInside(path, file) ? to + file.slice(path.length) : file)
    state.tabs = state.tabs.map(moved)
    state.active = moved(state.active)
    state.preview = moved(state.preview)
    for (const [file, cursor] of Object.entries(cursors)) {
      if (!isInside(path, file)) continue
      delete cursors[file]
      cursors[moved(file)] = cursor
    }
  }
  async function remove(path: string) {
    await host.willDeleteFiles([path])
    if (!fs.exists(path)) return
    fs.delete(path)
  }
  async function copy(path: string, to: string) {
    if (!fs.exists(path) || fs.exists(to) || isInside(path, to)) return
    await host.willCreateFiles([to])
    const walk = (from: string, into: string) => {
      if (fs.stat(from) === 'file') return fs.write(into, fs.read(from))
      fs.createDirectory(into)
      for (const child of fs.readDirectory(from)) walk(child.path, join(into, child.name))
    }
    walk(path, to)
  }

  const workbench = {
    host,
    fs,
    state,
    quick,
    version,
    cursors,
    cursorChanged,
    /** Each file's undo history, kept across its tab's editor being torn down. */
    histories: new Map<string, { history: unknown, doc: string }>(),
    theme: options.theme,
    themes: options.themes,
    open,
    close,
    save,
    showView,
    togglePanel,
    revealFile,
    pickTheme,
    pickLanguage,
    createFile,
    createFolder,
    move,
    remove,
    copy,
    /** The editor showing a file reports its view here, for an extension's edits. */
    setShown(path: string, view: EditorView | undefined) {
      if (view) shown = { path, view }
      else if (shown?.path === path) shown = undefined
    },
    setCursor(path: string, cursor: Cursor) {
      cursors[path] = cursor
      if (path === state.active) host.setEditorSelection(cursor)
    },
    /** Reads a document a provider serves into a readonly tab. */
    serve(path: string) {
      if (state.served[path]) return
      state.served[path] = {}
      host.openDocument(uriOf(path)).then(
        (text) => { state.served[path] = { text } },
        (error: unknown) => { state.served[path] = { error: error instanceof Error ? error.message : String(error) } }
      )
    },
    label: (path: string) => basename(path)
  }
  return workbench
}

export function provideWorkbench(workbench: Workbench) {
  provide(KEY, workbench)
}

export interface ViewEntry { id: string, title: string, icon: string, order?: number }

const byOrder = (a: { order?: number }, b: { order?: number }) =>
  Number(a.order === undefined) - Number(b.order === undefined) || (a.order ?? 0) - (b.order ?? 0)

/** The activity bar's containers: the explorer, then what extensions contribute, by order. */
export function useViews() {
  const { host, version } = useWorkbench()
  const changed = ref(0)
  const bump = () => changed.value++
  const subscriptions = [host.onDidChangeExtensions(bump), host.onDidChangeView(bump)]
  onScopeDispose(() => subscriptions.forEach(subscription => subscription.dispose()))
  return computed<ViewEntry[]>(() => {
    void changed.value
    void version.value
    const contributed = host.containers
      .filter(({ container }) => host.contributorActive(container.id) && host.containerShowing(container.id))
      .map(({ container }) => container)
    return [{ id: EXPLORER, title: 'Explorer', icon: 'files', order: 0 }, ...contributed].sort(byOrder)
  })
}

/** Every file's diagnostics, and whether any extension has published some yet. */
export function useProblems() {
  const { host } = useWorkbench()
  const problems = shallowRef({ files: host.allDiagnostics(), seen: host.allDiagnostics().length > 0 })
  const read = () => {
    problems.value = { files: host.allDiagnostics(), seen: true }
  }
  const subscription = host.onDidChangeDiagnostics(read)
  onScopeDispose(() => subscription.dispose())
  return problems
}

/** Re-renders a computed whenever the tree changes. */
export function useTree<T>(read: () => T) {
  const { version } = useWorkbench()
  return computed(() => {
    void version.value
    return read()
  })
}

