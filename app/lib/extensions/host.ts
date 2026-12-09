import type { Cursor } from "../editor/select.ts";
import type { Theme } from "../theme.ts";
import type { BufferChange } from "../workbench/buffers.ts";
import type { FileChange, FileEntry, FileSystem } from "../workbench/fs/filesystem.ts";
import { basename, glob, isInside } from "../workbench/fs/path.ts";
import type { Workspace } from "../workbench/workspace.ts";
import { ConfigurationTarget, Settings } from "./api/configuration.ts";
import {
  type DecorationRenderOptions,
  FileDecoration,
  type FileDecorationProvider,
  type TextEditorDecorationType,
  ThemeColor,
} from "./api/decoration.ts";
import { type DiffTab, diffOf, diffUri } from "./api/diff.ts";
import { Disposable, type Event, EventEmitter } from "./api/disposable.ts";
import {
  operationsOf,
  overlapping,
  TextEdit,
  type TextEditorEdit,
  WorkspaceEdit,
  type WorkspaceEditOperation,
} from "./api/edit.ts";
import { UIKind } from "./api/env.ts";
import {
  FileChangeType,
  FilePermission,
  FileSystemError,
  type FileSystemProvider,
  FileType,
} from "./api/filesystem.ts";
import {
  type CancellationToken,
  CancellationTokenSource,
  CodeAction,
  CodeActionKind,
  CodeActionTriggerKind,
  CodeLens,
  Color,
  ColorInformation,
  ColorPresentation,
  type CompletionContext,
  CompletionItem,
  CompletionItemKind,
  CompletionTriggerKind,
  ContributedLanguages,
  Diagnostic,
  DiagnosticRelatedInformation,
  DiagnosticSeverity,
  DiagnosticTag,
  DocumentDropEdit,
  DocumentDropOrPasteEditKind,
  DocumentHighlight,
  DocumentHighlightKind,
  DocumentLink,
  DocumentPasteEdit,
  DocumentPasteTriggerKind,
  type DocumentSelector,
  DocumentSymbol,
  FoldingRange,
  FoldingRangeKind,
  Hover,
  InlayHint,
  InlayHintKind,
  InlayHintLabelPart,
  Location,
  MarkdownString,
  SelectionRange,
  type SignatureHelp,
  type SignatureHelpContext,
  SignatureHelpTriggerKind,
  SymbolInformation,
  SymbolKind,
  SymbolTag,
} from "./api/languages.ts";
import { ExtensionMode, ExtensionState } from "./api/memento.ts";
import type { MessageOptions, MessageSeverity, Notification } from "./api/message.ts";
import { cursorOf, Position, Range, rangeOf, Selection } from "./api/position.ts";
import {
  type Progress,
  type ProgressEntry,
  ProgressLocation,
  type ProgressOptions,
  type ProgressStep,
} from "./api/progress.ts";
import {
  blankInput,
  type InputBox,
  type InputBoxOptions,
  InputBoxValidationSeverity,
  type InputSession,
  type QuickInputButton,
  QuickInputButtons,
  type QuickInputHandle,
  type QuickPick,
  type QuickPickItem,
  type QuickPickItemButtonEvent,
  QuickPickItemKind,
  type QuickPickOptions,
  type QuickPickSession,
  type WorkspaceFolderPickOptions,
} from "./api/quickpick.ts";
import type {
  SourceControl,
  SourceControlResourceGroup,
  SourceControlResourceState,
} from "./api/scm.ts";
import {
  type LanguageStatusItem,
  LanguageStatusSeverity,
  StatusBarAlignment,
  type StatusBarItem,
} from "./api/status.ts";
import {
  type Tab,
  type TabChangeEvent,
  type TabGroup,
  type TabGroupChangeEvent,
  type TabInput,
  TabInputCustom,
  TabInputTerminal,
  TabInputText,
  TabInputTextDiff,
  TabInputWebview,
} from "./api/tabs.ts";
import {
  CustomExecution,
  Task,
  type TaskEndEvent,
  type TaskExecution,
  type TaskFilter,
  TaskGroup,
  type TaskProvider,
  TaskScope,
  type TaskStartEvent,
} from "./api/tasks.ts";
import {
  type ExtensionTerminalOptions,
  type Terminal,
  TerminalExitReason,
  type TerminalExitStatus,
  TerminalProfile,
  type TerminalProfileProvider,
} from "./api/terminal.ts";
import { type ColorTheme, ColorThemeKind } from "./api/theme.ts";
// The codelet classes rather than the browser's, which is the name `DataTransfer` shadows.
import { DataTransfer, DataTransferItem, mimesOf, wanted } from "./api/transfer.ts";
import {
  ThemeIcon,
  TreeItem,
  TreeItemCheckboxState,
  TreeItemCollapsibleState,
} from "./api/tree.ts";
import {
  EndOfLine,
  type ExtensionContext,
  type FileCreateEvent,
  type FileDeleteEvent,
  type FileRenameEvent,
  type FileWillCreateEvent,
  type FileWillDeleteEvent,
  type FileWillRenameEvent,
  type TreeCheckboxChangeEvent,
  type ProviderResult,
  type TextDocument,
  type TextDocumentChangeEvent,
  type TextDocumentContentProvider,
  TextDocumentSaveReason,
  type TextDocumentWillSaveEvent,
  type TextEditor,
  type TextEditorSelectionChangeEvent,
  type TreeDataProvider,
  type TreeView,
  type TreeViewExpansionEvent,
  type TreeViewOptions,
  type TreeViewSelectionChangeEvent,
  type TreeViewVisibilityChangeEvent,
  type UriHandler,
  type ViewBadge,
  type VSCodeApi,
  type WorkspaceFolder,
} from "./api/types.ts";
import { isVirtual, pathOf, Uri, uriOf } from "./api/uri.ts";
import {
  type CustomReadonlyEditorProvider,
  ViewColumn,
  type WebviewOptions,
  type WebviewPanel,
  type WebviewViewProvider,
} from "./api/webview.ts";
import type {
  BrowserPanel,
  BrowserPanelOptions,
  CodeletApi,
  CommandContribution,
  ComponentPanel,
  ComponentPanelOptions,
  ComponentView,
  CustomEditorContribution,
  Extension,
  ExtensionInfo,
  Port,
  PortRegistration,
  ScmMenu,
  ShellRunner,
  ShellRunnerRegistration,
  SourceControlAction,
  SourceControlRegistration,
  StaticViewComponent,
  TerminalProfileRegistration,
  TerminalRegistration,
  TerminalTab,
  ViewComponent,
  ViewContribution,
  ViewFilter,
  ViewSelect,
  WelcomeFooterLine,
  WelcomeFooterProvider,
  WelcomeItem,
  WelcomeProvider,
  WorkspaceHandle,
} from "./define.ts";
import type { OpenGroup, OpenTab, TextChange, WorkbenchBridge } from "./host/bridge.ts";
import { sameTab } from "./host/bridge.ts";
import { contentChanges, fileWatcher, textDocument } from "./host/document.ts";
import {
  type AskKind,
  cancellation,
  diagnosticChanges,
  diagnosticCollection,
  type GoToKind,
  LanguageFeatures,
  register,
  score,
} from "./host/languages.ts";
import { Menus, type TitleAction, whenMatches } from "./host/menus.ts";
import { LOGS, outputChannel } from "./host/output.ts";
import { firstRow, mirror, refuses, validation } from "./host/quickpick.ts";
import { LANGUAGE_STATUS_WRITTEN, statusBarItem } from "./host/status.ts";
import {
  clipboard,
  forwarded,
  type Happened,
  inWorkspace,
  isThenable,
  promised,
  relative,
  reasonOf,
  watched,
} from "./host/util.ts";
import {
  byWelcome,
  type ComponentViewEntry,
  EXPLORER,
  type FooterRegistration,
  type RevealRows,
  type SectionRegistration,
  type TreeRows,
  type TreeViewEntry,
  treeMime,
  viewFilter,
  type ViewRegistration,
  type WelcomeRegistration,
  type WelcomeSection,
} from "./host/views.ts";
import {
  type CustomEditorRegistration,
  webviewEntry,
  type WebviewEntry,
  webviewPanelEntry,
  type WebviewPanelEntry,
  type WebviewServer,
} from "./host/webview.ts";

/**
 * A task in the air: the entry the chrome draws, and the token whoever presses its close
 * fires. The source is made whether or not the call asked to be cancellable — a token that
 * nothing can fire is what a task that did not ask for one gets, which is VSCode's answer too.
 */
interface Running {
  entry: ProgressEntry;
  cancel: CancellationTokenSource;
}

/**
 * A notification showing, the promise its `show*Message` call answers, and who raised it —
 * an extension stopped with one still up settles it rather than leaving the call open.
 */
interface Notified {
  entry: Notification;
  owner: Extension | undefined;
  answer: (item?: string) => void;
}

/** Every path one operation of a `WorkspaceEdit` names — a rename naming the two it is between. */
const resourcesOf = (operation: WorkspaceEditOperation): string[] =>
  operation.kind === "rename"
    ? [pathOf(operation.uri), pathOf(operation.target)]
    : [pathOf(operation.uri)];

/**
 * What a shell writes when the command it was given has finished: the head of VSCode's own
 * shell-integration report, `OSC 633 ; D ; <exit code> ST`. The one member of that protocol
 * codelet reads — the rest of it marks out a prompt, and nothing here is looking for one — and
 * the head of it rather than the whole, since there is nowhere in the tasks API for an exit code
 * to go: `TaskEndEvent` carries an execution and `exitStatus` belongs to the terminal.
 *
 * It is read off a task's terminal and nowhere else ({@link Workbench.#executeTask}), which is
 * what lets a task end while its tab stays: an extension with no rc file to inject into puts the
 * report on the end of the line it typed, and the build log outlives the build
 * ({@link ./npm.ts}).
 */
const FINISHED = "\u001b]633;D";

/** How much of a report can be left over the end of one write and into the next. */
const STRADDLE = FINISHED.length - 1;

/**
 * Whether that tree holds a file anywhere, which is the whole of what `workbenchState` asks. A
 * directory with nothing in it is not one: `contributes.directories` seeds a mount before
 * anything has connected, and a folder nobody has filled is an empty workspace.
 *
 * Exported for the one question asked before there is a host to ask: which view the shell opens
 * on, decided in the same render that builds one ({@link ../workbench/components/Shell.tsx}).
 */
export const hasFile = (entry: FileEntry): boolean =>
  !!entry.children?.some((child) => child.type === "file" || hasFile(child));

/**
 * How long an information toast with nothing to click stays up. Long enough to read a sentence
 * and look back at it, short enough that a page saying something in passing is not a card the
 * reader has to clear; a toast that is a question is not on this clock at all (see `#notify`).
 */
const NOTIFIED_MS = 5000;

/**
 * The first port nothing is thrown to the front for ({@link ./define.ts | PortOpen}). Five digits
 * is what a tool picks when it did not want to be looked at — a bundler's HMR socket, an
 * inspector, a test runner's ipc — and a server the reader started is a port they chose, which is
 * four. Listed either way, so the pane still reaches one.
 */
const INTERNAL_PORT = 10_000;

const NOWHERE = new Selection(new Position(0, 0), new Position(0, 0));

/** A `Cursor` as the selection an editor answers with; nowhere in particular when there is none. */
const selectionOf = (cursor: Cursor | undefined): Selection => {
  const at = cursor && rangeOf(cursor);
  return at ? new Selection(at.start, at.end) : NOWHERE;
};

/**
 * One decoration type's ranges in one file, with the appearance it was created with — what
 * {@link ExtensionHost.editorDecorations} answers and the editor showing that file draws.
 */
export interface EditorDecoration {
  key: string;
  options: DecorationRenderOptions;
  ranges: readonly Range[];
}

/** The tree holds text and `workspace.fs` speaks bytes; one of each is the whole conversion. */
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * One per workbench: the registries an extension writes into and the namespace it writes
 * through. Contributions are read at construction, so the server can render the activity
 * bar and the view titles; `activate()` is the client-only half.
 */
export class ExtensionHost {
  /** The activity bar's, readable without activating anything. */
  readonly containers: ViewRegistration[];

  /** The panel's, the same shape and read the same way — one tab along the panel's strip. */
  readonly panels: ViewRegistration[];

  /** The secondary side bar's: the same again, down the edge the editor does not share. */
  readonly secondaries: ViewRegistration[];

  #bridge: WorkbenchBridge;
  #active = false;
  /**
   * Set on the way into {@link dispose} rather than after it: what a teardown fires reaches
   * listeners the shell has not cleaned up yet — they are the same unmount — and one asking
   * for something back is what this answers no to.
   */
  #closed = false;
  /**
   * Built once at activation: one namespace per host, as VSCode's module is per window. The
   * three `show*Message` calls are the one thing bound per extension over it ({@link #start}),
   * a notification outliving whoever raised it being a promise nothing can settle.
   */
  #vscode: VSCodeApi | undefined;
  #extensions: readonly Extension[];
  /** Which of them the reader put here rather than the host ({@link install}) — the whole of
   * what {@link #allowedByHost} reads, and the only difference between the two that anything
   * acts on. Identity rather than name: an uninstall and a second install of the same id is a
   * second extension, and a name would carry the first one's provenance onto it. */
  #installed = new WeakSet<Extension>();
  #contexts = new Map<Extension, ExtensionContext>();
  #commands = new Map<string, (...args: any[]) => any>();
  #providers = new Map<string, TreeDataProvider<any>>();
  #filters = new Map<string, ReturnType<typeof viewFilter>>();
  #selects = new Map<string, ReturnType<typeof viewFilter>>();
  #views = new Map<string, ViewContribution>();
  /** What `setContext` has been told, which is VSCode's own way for an extension to drive its
   * own `when` clauses — its views, its menu items — over keys nothing else here knows. */
  #contextValues = new Map<string, string>();
  /** Every container by id, over all three places one can be declared in: `contributes.views`
   * is keyed by container id alone and never says which of the three it meant. */
  #byId = new Map<string, ViewRegistration>();
  /** Which extension contributed a container or a view, so a stopped one takes its own away. */
  #owners = new Map<string, Extension>();
  /** Every welcome contributed to a view, in the order they render — a view stacks them. */
  #welcomes = new Map<string, WelcomeRegistration[]>();
  /** Every `contributes.welcome` column, in the order the screen draws them. */
  #welcomeSections: SectionRegistration[] = [];
  /** What a provider last answered for a section, which is what its rows are while it holds. */
  #welcomeItems = new Map<string, readonly WelcomeItem[]>();
  /** The provider behind one, so a replacement and a dispose can tell two apart. */
  #welcomeProviders = new Map<string, { provider: WelcomeProvider; stop: () => void }>();
  /** Every `contributes.welcomeFooter` line, in the order the foot of the screen reads them. */
  #welcomeFooter: FooterRegistration[] = [];
  /** What a provider last answered for one, which is what it says while the provider holds. */
  #welcomeFooterLines = new Map<string, WelcomeFooterLine | null>();
  /** The provider behind one, so a replacement and a dispose can tell two apart. */
  #welcomeFooterProviders = new Map<
    string,
    { provider: WelcomeFooterProvider; stop: () => void }
  >();
  #contributed = new Map<string, CommandContribution>();
  #treeViews = new Map<string, TreeViewEntry>();
  /**
   * The drag in hand, while one is, whichever view's rows it started from — a drop is as
   * often in another view as in that one. The transfer is here the moment the drag starts and
   * `ready` is what says its own controller has finished adding to it.
   */
  #treeDrag?: { transfer: DataTransfer; ready: Promise<void>; cancel: () => void };
  #webviewProviders = new Map<string, WebviewViewProvider>();
  /** And the third kind: what a `type: "component"` view is drawn with, held rather than
   * resolved — there is nothing to resolve, the component being the whole of it. */
  #componentViews = new Map<string, ComponentViewEntry>();
  /** And what one is drawn with before that — a component an extension carries beside its
   * manifest, read where the manifests are and so the half a server has. */
  #staticComponents = new Map<string, StaticViewComponent>();
  /** Keyed by the profile id a manifest declared, which is the whole of the handshake. */
  #terminalProfiles = new Map<string, TerminalProfileProvider>();
  /** And the same shell's other face, keyed the same way: one that can run a command line and
   * report on it rather than only draw a screen ({@link ../extensions/shell.ts}). Both halves of
   * this are codelet's, VSCode having no API for the producing one. */
  #shellRunners = new Map<string, ShellRunner>();
  /** The terminals `window.createTerminal` made, in the order they were made, and how many
   * there have been — an id being what the extension drawing them keys a tab by. The `Terminal`
   * rides along: it is one object per terminal for the life of it, so `window.terminals` and
   * every event carrying one are all the same identity an extension held on to. */
  #terminals: (TerminalRegistration & { readonly terminal: Terminal })[] = [];
  #terminalsOpened = 0;
  /** Which of them the reader is typing in, said by the extension drawing the tabs — nothing
   * else knows, and a workbench drawing none leaves it undefined. */
  #terminalActive: string | undefined;
  /** And what the extension drawing them says it is showing, which is neither that list nor the
   * profiles: held rather than asked for, the one thing that knows being the one that pushes. */
  #terminalTabs: readonly TerminalTab[] = [];
  /** How many extensions are holding back the terminal's own first tab, tabs of their own being
   * on the way. A count rather than a flag: two of them claiming is not one of them releasing. */
  #terminalExpected = 0;
  /** Every `tasks.registerTaskProvider`, with the type it was registered for: what `fetchTasks`
   * asks and the whole of what a filter is read against. */
  #taskProviders: { readonly type: string; readonly provider: TaskProvider }[] = [];
  /** The tasks running, which is one terminal each — a task ends when its terminal does, so
   * this is that list with the ones nobody executed left out. */
  #taskExecutions: TaskExecution[] = [];
  /** Which terminal each of them is in. Beside the list rather than on a `TaskExecution`, whose
   * two members are VSCode's own and stay them ({@link CodeletApi.tasks}). */
  #taskTerminals = new WeakMap<TaskExecution, Terminal>();
  #webviews = new Map<string, WebviewEntry>();
  /** The manifests' custom editors, in declaration order. */
  #customEditors: CustomEditorRegistration[] = [];
  #customProviders = new Map<string, CustomReadonlyEditorProvider>();
  /**
   * The frames open on them, by the editor group showing each and then by path — **an editor's
   * rather than a file's**, as VSCode has it. A file a manifest claimed is a file first, so it
   * may be open in the pane and in a window at once, and each of those is its own editor: its
   * own `resolveCustomEditor` call, its own `WebviewPanel`, its own frame. One entry between
   * them would be two iframes over one channel, both answering the extension and it talking to
   * both. The outer key is the shell's own id for the pane, which names the tree as well as the
   * group, so one file open in two workspaces is two editors too.
   */
  #frames = new Map<string, Map<string, WebviewPanelEntry>>();
  /** The tabs `createWebviewPanel` opened, by the id each was given, and how many there have been. */
  #panelTabs = new Map<string, WebviewPanelEntry>();
  #opened = 0;
  /**
   * Every menu place a manifest can write to, which owns itself ({@link ./host/menus.ts}):
   * eleven registries of `contributes.menus` items and the one resolution they share. What
   * the host keeps is the keys they are read against and who is still running.
   */
  #menus = new Menus({
    window: () => this.#windowKeys(),
    resource: (path, editor) => this.#contextKeys(path, editor),
    active: (extension) => this.#extensionActive(extension),
    declared: (command) => this.#contributed.get(command),
    panel: (path) => this.#panelTabs.get(path),
    execute: (command, argument) => void this.executeCommand(command, argument),
    changed: () => this.#extensionChange.fire(),
  });
  /** Every source control `vscode.scm.createSourceControl` made, oldest first. Each is hung on
   * its extension's own context, so stopping one takes its controls with it — a provider's
   * files showing with nothing left running to explain them would be worse than none. */
  #sourceControls: SourceControlRegistration[] = [];
  /** Every port `codelet.ports.register` was told about, oldest first, and hung on its own
   * extension's context the way a source control is: a row pointing at a machine nothing is
   * left running to explain is worse than no row. */
  #ports: Port[] = [];
  #shown = new Set<string>();
  #editor: TextEditor | undefined;
  /**
   * What the shell says is open in the tree showing: the groups in the order they are drawn,
   * each with its strip in the order that strip draws it. Seeded with the group every tree has
   * before anything is opened in it, so `activeTabGroup` is a group from the first read rather
   * than after the shell's first push.
   */
  #openGroups: readonly OpenGroup[] = [{ id: "", active: true, tabs: [] }];
  /** One `Tab` per path **per group**, made when the tab opens and dropped when it closes: an
   * object read through rather than rebuilt, so `tab === activeTab` is a question an extension
   * can ask and a closed tab in an event is the very one that was open. Two panes onto one file
   * are two tabs, as they are in VSCode — `Tab.group` is what tells them apart. */
  #tabs = new Map<string, Map<string, Tab>>();
  /** Which of those tabs are documents, and the tree they are documents of — the tree rather
   * than its id, since what closes when a workspace opens over another has to be read out of
   * the one it was open in. */
  #documents: { tree: Workspace; paths: readonly string[] } | undefined;
  /** One `TabGroup` per group, built when it appears and read through the same way. */
  #groups = new Map<string, TabGroup>();
  /** Where that editor is looking, kept apart from it so the caret can move without one being
   * built again — `activeTextEditor.selection` reads this, which is what makes a command run
   * from the document's own menu see the word that was clicked. */
  #selection = NOWHERE;
  /** What the shell last said it is painted in ({@link setTheme}), which is the one fact here
   * that could not be worked out from anything the host holds. Dark until it says: the shell
   * pushes it ahead of `activate()`, so nothing that could read this has read it yet. */
  #colorTheme: ColorTheme = { kind: ColorThemeKind.Dark };

  /** Who a link is for, by the extension id its authority names ({@link handleUri}). One per
   * extension, as VSCode has: a second registration would be a link nobody could route. */
  #uriHandlers = new Map<string, UriHandler>();

  /** One provider per scheme, and the text each has served for a document still open. */
  #fileSystems = new Map<string, FileSystemProvider>();
  /** The other half of a scheme: text rather than a filesystem, and readonly by construction. */
  #contentProviders = new Map<string, TextDocumentContentProvider>();
  #served = new Map<string, string>();
  /** Which of those schemes take a write, VSCode's own default being that a provider does.
   * A readonly one is a tab the editor refuses every edit to ({@link writesThrough}). */
  #writableSchemes = new Set<string>();

  /** What decorates a row, and what each path asked about has been answered with. A path is
   * in the map once it has been asked for, `undefined` and all: nothing is asked twice. */
  #decorators: FileDecorationProvider[] = [];
  #decorations = new Map<string, FileDecoration | undefined>();

  /**
   * The other decoration: what an extension draws inside a document. Every type created, in
   * creation order — which is the order they are drawn in — and the ranges each holds per
   * path.
   *
   * Keyed by path rather than by editor, where VSCode's `setDecorations` is a `TextEditor`
   * method: codelet exposes only the active editor, so a path is the honest name for what was
   * decorated, and it is also the one thing that survives `<CodeEditor key={active}>` being
   * remounted on every tab switch.
   */
  #decorationTypes = new Map<string, DecorationRenderOptions>();
  #decorated = new Map<string, Map<string, readonly Range[]>>();
  #decorationTypesMade = 0;

  #collections = new Set<ReturnType<typeof diagnosticCollection>>();
  /**
   * The thirty-odd language provider registries and every gesture that reads one back, which
   * own themselves ({@link ./host/languages.ts}): they are register-then-query, so the only
   * things they need of the host are the ones below — a document at a path, an edit written,
   * a gesture put to the reader, and the places a command or a link ends up. The public
   * methods further down are this object under the names the workbench already calls.
   */
  #lang = new LanguageFeatures({
    document: (path) => (this.#text(path) === undefined ? undefined : this.#document(path)),
    apply: (edit) => this.#applied(edit),
    indent: () => this.#bridge.indent(),
    diagnostics: (path) => this.diagnostics(path),
    execute: (command, ...rest) => this.executeCommand(command, ...rest),
    input: (options) => this.#showInputBox(options),
    choose: (items, options) => this.#showQuickPick(items, options),
    dragged: () => this.#treeDrag,
    follow: (target) => this.#follow(target),
    changed: () => this.#languageProviderChange.fire(),
  });
  #statusItems = new Set<ReturnType<typeof statusBarItem>>();
  /** And the language's own, in the order they were made. What shows is a read away — the
   * selector is against the document showing, which is not this registry's to remember. */
  #languageStatus = new Set<LanguageStatusItem>();
  /** What is running and saying so, by the id its own `withProgress` call was given. */
  #progress = new Map<number, Running>();
  #lastProgress = 0;
  /** What is showing in the corner, oldest first, and the promise each of them answers. */
  #notifications = new Map<number, Notified>();
  #lastNotification = 0;

  /** The language a file was set to, and the one guessed for a file whose name said nothing. */
  #languages = new Map<string, string>();
  #guessed = new Map<string, string | undefined>();
  /** The built-in table and what the manifests added to it, and what each of them added, to
   * take it out again. This host's own: a manifest is a workbench's rather than a page's. */
  #known = new ContributedLanguages();
  #languageContributions = new Map<Extension, () => void>();
  /** And the same for what a manifest declared its settings are: held per extension so an
   * uninstall takes exactly its own defaults away again. */
  #configurations = new Map<Extension, () => void>();
  /** Those defaults and the reader's own layer over them ({@link ./api/configuration.ts}), one
   * per host: settings are the window's rather than a tree's, so a workspace opened over the
   * reader's own is read with the same ones. */
  #settings: Settings;
  /** And what each extension has written down for itself ({@link ./api/memento.ts}) — its
   * mementos and its secrets, held here rather than on a context so a stop and a start is not
   * an extension whose own state was emptied under it. */
  #storage: ExtensionState;

  #providerChange = new EventEmitter<string>();
  #viewChange = new EventEmitter<string>();
  #extensionChange = new EventEmitter<void>();
  #webviewChange = new EventEmitter<string>();
  #componentChange = new EventEmitter<string>();
  #welcomeChange = new EventEmitter<void>();
  #frameChange = new EventEmitter<string>();
  /** The path that changed, in the tree it changed in: a publish into a workspace opened over
   * the reader's own is nothing to the shell showing theirs, nor to an extension pinned home. */
  #diagnosticsChange = new EventEmitter<Happened<string>>();
  #statusChange = new EventEmitter<void>();
  #progressChange = new EventEmitter<void>();
  #notificationChange = new EventEmitter<void>();
  #decorationChange = new EventEmitter<void>();
  #editorDecorationChange = new EventEmitter<string>();
  /** A folding or inlay-hint provider said its answers moved, or one came or went. The two
   * gestures nothing asks again by itself: an editor holding either has to be told. */
  #languageProviderChange = new EventEmitter<void>();
  #languageChange = new EventEmitter<string>();
  #activeChange = new EventEmitter<TextEditor | undefined>();
  #themeChange = new EventEmitter<ColorTheme>();
  #tabChange = new EventEmitter<TabChangeEvent>();
  #tabGroupChange = new EventEmitter<TabGroupChangeEvent>();
  #selectionChange = new EventEmitter<TextEditorSelectionChangeEvent>();
  #documentChange = new EventEmitter<Happened<TextDocumentChangeEvent>>();
  #documentSave = new EventEmitter<Happened<TextDocument>>();
  /** Fired before the mark, and one of the four events here whose listeners are waited for. */
  #documentWillSave = new EventEmitter<Happened<TextDocumentWillSaveEvent>>();
  /** A tab onto a document opened or went — {@link #syncDocuments} is where both are worked
   * out, the strip being the whole of what "open" means here. */
  #documentOpen = new EventEmitter<Happened<TextDocument>>();
  #documentClose = new EventEmitter<Happened<TextDocument>>();
  /** What happened to files, off the tree's own change feed: one event per batch, and a delete
   * beside the create it was paired with is the one thing a watcher could never say. */
  #filesCreated = new EventEmitter<Happened<FileCreateEvent>>();
  #filesDeleted = new EventEmitter<Happened<FileDeleteEvent>>();
  #filesRenamed = new EventEmitter<Happened<FileRenameEvent>>();
  /** And the moment before each, which is a gesture's rather than the feed's: nothing can be
   * held open in a write that has already landed. */
  #willCreateFiles = new EventEmitter<Happened<FileWillCreateEvent>>();
  #willDeleteFiles = new EventEmitter<Happened<FileWillDeleteEvent>>();
  #willRenameFiles = new EventEmitter<Happened<FileWillRenameEvent>>();
  /** Whether a participant's own edits are being applied: what one of them creates or renames
   * is not a gesture to ask the participants about again, which is a loop with nothing to end
   * it. */
  #participating = false;
  #directoryExpand = new EventEmitter<string>();
  /** Anything about a source control moved — one registered or gone, a group's rows written,
   * the commit box typed in. Fired at whoever is drawing them, which is an extension here. */
  #scmChange = new EventEmitter<void>();
  /** Anything about a running server moved — one registered or gone, or an address rewritten.
   * Fired at whoever is drawing them, which is an extension here as the pane above is. */
  #portChange = new EventEmitter<void>();
  /** A terminal was made or went. Fired at the extension drawing them, not at the reader. */
  #terminalChange = new EventEmitter<void>();
  /** That terminal asked to be shown, `Terminal.show()` being the only way to say so, and whether
   * the maker asked for the keyboard with it. */
  #terminalShow = new EventEmitter<{ id: string; preserveFocus: boolean }>();
  /** And `Terminal.hide()`, which only means anything to whoever knows what is showing. */
  #terminalHide = new EventEmitter<string>();
  /** VSCode's own three about one terminal: it was made, the reader moved into or out of it,
   * and something was typed into it for the first time. */
  #terminalOpen = new EventEmitter<Terminal>();
  #terminalActiveChange = new EventEmitter<Terminal | undefined>();
  #terminalState = new EventEmitter<Terminal>();
  /** And the tabs themselves moved, which only the extension drawing them can say. */
  #terminalTabChange = new EventEmitter<void>();
  /** Nothing is holding the first tab back any more, whoever was. */
  #terminalExpecting = new EventEmitter<void>();
  /** VSCode's own, and the half the extension holding a pty needs: its tab has gone. */
  #terminalClose = new EventEmitter<Terminal>();
  /** A task was executed, and its terminal ended. Both are VSCode's own and both are about the
   * one terminal underneath: nothing else here is a task. */
  #taskStart = new EventEmitter<TaskStartEvent>();
  #taskEnd = new EventEmitter<TaskEndEvent>();
  /** Which extension opened a tree. Stopping it closes them: one showing with nothing left
   * running to explain it would be a reader whose own files are nowhere. */
  #openedBy = new Map<string, Extension>();
  #workspaceChange = new EventEmitter<void>();
  /** One subscription per open tree, so a change carries which of them it happened in. */
  #unwatch = new Map<string, () => void>();
  /** And one to the stack itself, which is what says a tree has been opened or closed. */
  #unstack: (() => void) | undefined;
  /** One more to the buffers, which are the workbench's rather than a tree's and so are watched
   * once for every tree at a time ({@link #typed}). */
  #untyped: (() => void) | undefined;
  #watchers = new Set<ReturnType<typeof fileWatcher>>();

  /** What {@link #windowKeys} last worked out, and the tree it was worked out from: a menu
   * opened over a row would otherwise walk the whole workspace once per item. */
  #state = { id: "", version: -1, empty: true };

  /** Fires the view id whose tree data provider came or went, so a mounted view re-reads. */
  readonly onDidChangeTreeDataProvider: Event<string> = this.#providerChange.event;

  /**
   * Fires the view id whose view object was created, disposed, or written to — a `TreeView`
   * or the `WebviewView` a frame's provider was handed, both carrying the chrome around them.
   */
  readonly onDidChangeView: Event<string> = this.#viewChange.event;

  /** Fires the view id whose webview provider came or went, or wrote another document. */
  readonly onDidChangeWebview: Event<string> = this.#webviewChange.event;

  /** Fires the view id whose component came or went, so a mounted pane draws the other one. */
  readonly onDidChangeComponentView: Event<string> = this.#componentChange.event;

  /** Fires when a welcome section's rows moved — a provider registered, answered, or went. */
  readonly onDidChangeWelcome: Event<void> = this.#welcomeChange.event;

  /** Fires the path of a custom editor tab whose frame has something else to show. The path
   * alone: a pane hearing about a file it is showing re-reads its own frame, and two panes onto
   * one file waking each other costs a render and asks nobody anything. */
  readonly onDidChangeCustomEditor: Event<string> = this.#frameChange.event;

  /** Fires when an extension was stopped or started, so the chrome re-reads what is there. */
  readonly onDidChangeExtensions: Event<void> = this.#extensionChange.event;

  /** Fires the path whose diagnostics changed, so an editor showing that file re-reads. The
   * tree showing alone, that being the only one the shell has anything drawn for. */
  readonly onDidChangeDiagnostics: Event<string> = inWorkspace(
    this.#diagnosticsChange.event,
    () => this.workspace,
  );

  /** Fires whenever the status bar has something else to show; the bar re-reads all of it. */
  readonly onDidChangeStatusBar: Event<void> = this.#statusChange.event;

  /** The same for what is running: one began, said something, or settled. */
  readonly onDidChangeProgress: Event<void> = this.#progressChange.event;

  /** And for the corner: one was raised or answered. The stack re-reads all of them. */
  readonly onDidChangeNotifications: Event<void> = this.#notificationChange.event;

  /** Fires the path whose language was set or given back, so whatever shows it re-reads. */
  readonly onDidChangeLanguage: Event<string> = this.#languageChange.event;

  /**
   * Fires when where a file folds or what is written into its lines may have changed —
   * a provider saying so, or one registering or going away. No payload: the editor showing a
   * file asks about that file, and there is only ever one showing.
   */
  readonly onDidChangeLanguageProviders: Event<void> = this.#languageProviderChange.event;

  /** Fires when a decoration landed or went; every row showing re-reads its own, as the
   * status bar re-reads all of its items. No payload: a propagated colour makes one file's
   * answer the answer of every directory above it. */
  readonly onDidChangeFileDecorations: Event<void> = this.#decorationChange.event;

  /** Fires the path whose editor decorations changed, so an editor showing it re-reads —
   * the shape {@link onDidChangeDiagnostics} has, and read by the shell the same way. */
  readonly onDidChangeEditorDecorations: Event<string> = this.#editorDecorationChange.event;

  /** Fires when anything about a source control moved. The pane reads it through
   * `codelet.scm.onDidChangeSources`; the shell reads it for the one thing that is the
   * workbench's own rather than an extension's — the quick diff gutter
   * ({@link originalText}), which a re-base and a row moving both invalidate. */
  readonly onDidChangeSourceControls: Event<void> = this.#scmChange.event;

  /** An extension opened a tree over the reader's own, or closed one: the shell is showing
   * another workspace and everything it holds per tree is another one's. */
  readonly onDidChangeWorkspace: Event<void> = this.#workspaceChange.event;


  constructor(bridge: WorkbenchBridge, extensions: readonly Extension[] = []) {
    this.#bridge = bridge;
    this.#extensions = extensions;
    // Before the first render reads a `when` off them ({@link WorkbenchBridge.context}).
    for (const [key, value] of Object.entries(bridge.context ?? {})) {
      this.#contextValues.set(key, String(value));
    }
    this.#settings = new Settings(bridge.settings);
    this.#storage = new ExtensionState(bridge.state);
    this.containers = [];
    this.panels = [];
    this.secondaries = [];
    // Three passes over the list rather than one, and each is a pass a runtime install runs on
    // its own ({@link install}): a view may land in a container a later extension declared, and
    // a welcome may name a view a later one contributed.
    for (const extension of extensions) this.#contribute(extension);
    for (const extension of extensions) this.#contributeViews(extension);
    for (const extension of extensions) this.#contributeWelcomes(extension);
    for (const extension of extensions) this.#contributeSections(extension);
  }

  /** The containers, commands, menus and custom editors of one manifest. */
  #contribute(extension: Extension): void {
    const { manifest } = extension;
    const where = [
      ["activitybar", this.containers],
      ["panel", this.panels],
      ["secondary", this.secondaries],
    ] as const;
    for (const [side, into] of where) {
      for (const container of manifest.contributes?.viewsContainers?.[side] ?? []) {
        // First declaration wins, as it does for a command: a second one of the same id
        // would otherwise be a container in the list that no view could ever reach.
        if (this.#byId.has(container.id)) continue;
        const registration: ViewRegistration = { container, views: [] };
        this.#byId.set(container.id, registration);
        this.#owners.set(container.id, extension);
        into.push(registration);
      }
    }
    for (const command of manifest.contributes?.commands ?? []) {
      if (!this.#contributed.has(command.command)) this.#contributed.set(command.command, command);
    }
    this.#menus.contribute(extension);
    // Held per extension so an uninstall takes exactly its own away ({@link #uninstall}), and
    // read here with the rest of the static contributions rather than at activation: what a
    // file is written in is in the markup a server renders.
    const languages = manifest.contributes?.languages;
    if (languages?.length && !this.#languageContributions.has(extension)) {
      this.#languageContributions.set(extension, this.#known.add(languages));
    }
    // Read here for the reason the languages are: what a setting means is a manifest's, so a
    // key has a default before anything has activated and keeps it after one is stopped.
    const configuration = manifest.contributes?.configuration;
    if (configuration && !this.#configurations.has(extension)) {
      this.#configurations.set(extension, this.#settings.declare(configuration));
    }
    for (const contribution of manifest.contributes?.customEditors ?? []) {
      // First declaration wins here as everywhere, and a file matching two of them is the
      // first that claimed it: VSCode orders those by priority and then asks the reader,
      // and what asks here is "Reopen Editor With…" after the fact.
      if (this.#customEditors.some((held) => held.contribution.viewType === contribution.viewType))
        continue;
      this.#customEditors.push({
        extension,
        contribution,
        matches: contribution.selector.map(({ filenamePattern }) => glob(filenamePattern)),
      });
    }
  }

  /** Its views, into whichever of the three registries holds the container they name. One
   * naming a container nobody declared has nowhere to render and is dropped. */
  #contributeViews(extension: Extension): void {
    for (const [id, views] of Object.entries(extension.manifest.contributes?.views ?? {})) {
      const registration = this.#byId.get(id);
      if (!registration) continue;
      registration.views.push(...views);
      for (const view of views) {
        this.#owners.set(view.id, extension);
        this.#views.set(view.id, view);
        if (view.filter) this.#filters.set(view.id, viewFilter());
        // The first option, which is what the dropdown is drawn on: a view declaring one that
        // narrows nothing would open already narrowed, and nothing said it had.
        const first = view.select?.options[0];
        if (first) this.#selects.set(view.id, viewFilter(first.value));
      }
    }
    // What a component view is drawn with before anything has activated, read here with the
    // rest of the static contributions so the server has it. Its own extension's views only:
    // an owner is set for every view that landed in a container, and one drawing another
    // extension's pane is a component that pane never asked for.
    for (const [viewId, component] of Object.entries(extension.components ?? {})) {
      if (this.#owners.get(viewId) === extension) this.#staticComponents.set(viewId, component);
    }
  }

  /** Stacked rather than first-wins, which is what a `when` makes worth doing: a view renders
   * every welcome contributed to it that is true right now, in group order. The one view a
   * manifest may name without having declared it is the explorer. */
  #contributeWelcomes(extension: Extension): void {
    for (const welcome of extension.manifest.contributes?.viewsWelcome ?? []) {
      const view = welcome.view === "explorer" ? EXPLORER : welcome.view;
      if (view !== EXPLORER && !this.#views.has(view)) continue;
      const [group, order] = (welcome.group ?? "").split("@");
      const held = this.#welcomes.get(view) ?? [];
      held.push({
        extension,
        contents: welcome.contents,
        when: welcome.when,
        group: group || undefined,
        order: Number(order) || 0,
      });
      // Stable, so two of one group render in the order their manifests were passed in.
      held.sort(byWelcome);
      this.#welcomes.set(view, held);
    }
  }

  /**
   * The welcome screen's own columns, which are not a view's and stack across the page rather
   * than down one pane, and the lines under them ({@link ../../.agents/workbench/welcome.md}).
   *
   * First declaration of a section id wins, as a container's does: the second would be a column
   * a provider could never reach, `registerWelcomeSection` naming an id and not a manifest. A
   * footer line has no id and no provider, so nothing about it can collide.
   */
  #contributeSections(extension: Extension): void {
    for (const contribution of extension.manifest.contributes?.welcome ?? []) {
      if (this.#welcomeSections.some((held) => held.contribution.id === contribution.id)) continue;
      const [group, order] = (contribution.group ?? "").split("@");
      this.#welcomeSections.push({
        extension,
        contribution,
        group: group || undefined,
        order: Number(order) || 0,
      });
    }
    this.#welcomeSections.sort(byWelcome);
    for (const contribution of extension.manifest.contributes?.welcomeFooter ?? []) {
      const [group, order] = (contribution.group ?? "").split("@");
      this.#welcomeFooter.push({
        extension,
        contribution,
        group: group || undefined,
        order: Number(order) || 0,
      });
    }
    // No id and nothing to reach one by, so no first-wins here: two manifests saying the same
    // thing are two lines, which is what a foot of contributed lines is.
    this.#welcomeFooter.sort(byWelcome);
  }

  /**
   * The tree the reader is looking at: the last one an extension opened, and the workbench's
   * own until one is. Everything the shell asks the host about is about this one.
   */
  get workspace(): Workspace {
    return this.#bridge.workspaces.showing;
  }

  /** The reader's own, whatever is open over it. */
  get home(): Workspace {
    return this.#bridge.workspaces.home;
  }

  /**
   * Which tree an extension speaks to. Its own is the first answer: one that opened a
   * workspace is in that one from the moment it did, whatever has opened over it since —
   * a mirror filling its tree must go on filling that tree and not the one a session put in
   * front of it. The manifest decides the rest: the one showing, or the reader's own for
   * anything that is the reason a tree holds what it holds.
   *
   * The last it opened, walked from the top, there being nothing to stop one opening two.
   */
  #tree(extension?: Extension): Workspace {
    if (extension && this.#openedBy.size > 0) {
      const all = this.#bridge.workspaces.all;
      for (let at = all.length - 1; at > 0; at--) {
        const one = all[at]!;
        if (this.#openedBy.get(one.id) === extension) return one;
      }
    }
    return extension?.manifest.workspace === "home" ? this.home : this.workspace;
  }

  /** The tree showing — every read the shell makes, and the host's own. */
  get #fs(): FileSystem {
    return this.workspace.fs;
  }

  /** That tree, where it is still open: a caller naming one by id is one holding an id from
   * before a workspace closed. */
  #workspaceOf(id: string): Workspace | undefined {
    return this.#bridge.workspaces.all.find((one) => one.id === id);
  }

  /**
   * A subscription per open tree, and the caches that were about the one showing. Run whenever
   * the stack moves, so a tree opened by an extension is watched from the moment it exists and
   * a closed one stops being reported to anybody.
   *
   * What was worked out from a file's text is about the tree it was read in, so it goes; what
   * the reader chose — a language mode — is theirs and stays, a path meaning one thing in two
   * trees being a mode rather than a mistake.
   */
  #syncWorkspaces(): void {
    const open = new Map(this.#bridge.workspaces.all.map((one) => [one.id, one]));
    for (const [id, unwatch] of this.#unwatch) {
      if (open.has(id)) continue;
      unwatch();
      this.#unwatch.delete(id);
    }
    for (const [id, workspace] of open) {
      if (this.#unwatch.has(id)) continue;
      this.#unwatch.set(
        id,
        workspace.fs.onDidChange((changes) => this.#changed(workspace, changes)),
      );
    }
    // A tree that has gone takes what was said about it: a collection holds one map per tree
    // it has published in, and closing a workspace has to cost the reader nothing.
    for (const entry of this.#collections) entry.forget(new Set(open.keys()));
    this.#guessed.clear();
    this.#decorations.clear();
    this.#decorated.clear();
    this.#decorationChange.fire();
    this.#workspaceChange.fire();
  }

  /** One tree's changes, said to whoever is in that tree and to nobody else. */
  #changed(workspace: Workspace, changes: readonly FileChange[]): void {
    for (const change of changes) {
      // A copy: a watcher disposing itself from its own handler must not cut the round short.
      for (const entry of Array.from(this.#watchers)) entry.notify(workspace.id, change);
      // A gone path has no document to report, and a directory never had one. What is cached
      // about a path is about the tree showing, so a delete in one behind it is nothing to
      // forget.
      if (change.type === "deleted") {
        if (workspace === this.workspace) this.#forget(change.path);
        continue;
      }
      if (workspace.fs.stat(change.path) !== "file") continue;
      // A file with unsaved text over it: the document did not change, whatever the file did.
      //
      // Two writes arrive here and this is the whole of what tells them apart from the
      // document's side. One is the reader's own save, which writes the buffer into the tree
      // and drops it after — heard here while the buffer is still over the file, so the edit
      // it reports has already been reported as it was typed. The other is somebody else's
      // write to a file being edited, and there the buffer simply wins: the reader goes on
      // looking at their own text, the tab stays dirty, and saving is what settles it. VSCode
      // asks about that case; a workbench with no disk under it has nothing to ask about, the
      // other writer being an extension in the same page.
      if (this.#bridge.buffers.has(workspace.id, change.path)) continue;
      this.#documentChange.fire({
        workspace: workspace.id,
        value: {
          document: this.#document(change.path, workspace),
          // A created file was nothing a moment ago, so the whole of it is the insert.
          contentChanges: contentChanges(change.before ?? "", workspace.fs.read(change.path)),
        },
      });
    }
    this.#operations(workspace, changes);
  }

  /**
   * And the other half of the same report: the reader typing, which reaches the buffers rather
   * than the tree ({@link ../workbench/buffers.ts}). One tree or another — the buffers are the
   * workbench's and hold every open workspace's, as the tree watchers above do.
   *
   * A save fires nothing here on purpose: it writes into the tree, and the skip above is what
   * keeps that from being read as an edit. A discard does fire, the document going back to what
   * the file holds being a change like any other.
   */
  #typed(change: BufferChange): void {
    const workspace = this.#workspaceOf(change.workspace);
    if (!workspace || workspace.fs.stat(change.path) !== "file") return;
    const text = this.#text(change.path, workspace);
    if (text === undefined || text === change.before) return;
    this.#documentChange.fire({
      workspace: workspace.id,
      value: {
        document: this.#document(change.path, workspace),
        contentChanges: contentChanges(change.before, text),
      },
    });
  }

  /**
   * And the same round read as file operations — `onDidCreateFiles` and the two beside it. What
   * makes a rename one is the batch it arrived in: `FileSystem.rename` is the only call that
   * emits two changes together, a delete of where the file was followed by the create of where
   * it went, so a pair in that order is the move it was and everything else is what it says.
   *
   * One event per batch rather than per path, which is what VSCode's `files` array is for, and
   * three events at most however many changes there were.
   */
  #operations(workspace: Workspace, changes: readonly FileChange[]): void {
    const created: Uri[] = [];
    const deleted: Uri[] = [];
    const renamed: { oldUri: Uri; newUri: Uri }[] = [];
    for (let at = 0; at < changes.length; at++) {
      const change = changes[at]!;
      const next = changes[at + 1];
      if (change.type === "deleted" && next?.type === "created") {
        renamed.push({ oldUri: Uri.file(change.path), newUri: Uri.file(next.path) });
        at++;
      } else if (change.type === "deleted") deleted.push(Uri.file(change.path));
      else if (change.type === "created") created.push(Uri.file(change.path));
    }
    const id = workspace.id;
    if (created.length) this.#filesCreated.fire({ workspace: id, value: { files: created } });
    if (deleted.length) this.#filesDeleted.fire({ workspace: id, value: { files: deleted } });
    if (renamed.length) this.#filesRenamed.fire({ workspace: id, value: { files: renamed } });
  }

  /**
   * A tree of that extension's own, shown until it is closed. The workbench makes it — see
   * {@link WorkbenchBridge.workspaces} — and the extension reaches it through the
   * `vscode.workspace` it already holds, this being what makes that namespace mean another tree
   * from here on.
   */
  #openWorkspace(extension: Extension): WorkspaceHandle {
    const workspace = this.#bridge.workspaces.open();
    this.#openedBy.set(workspace.id, extension);
    return { id: workspace.id, dispose: () => this.#closeWorkspace(workspace.id) };
  }

  /** Closed, and the reader is back in whatever was under it. Twice is once, and the reader's
   * own is nobody's to close. */
  #closeWorkspace(id: string): void {
    if (!this.#openedBy.delete(id)) return;
    this.#bridge.workspaces.close(id);
  }

  /** Client-only, and once: activation touches nothing the server could have rendered. */
  activate(): void {
    if (this.#active) return;
    this.#active = true;
    // Every tree there is now, and every one opened or closed from here on — an extension's own
    // is watched from the moment it exists.
    this.#syncWorkspaces();
    this.#unstack = this.#bridge.workspaces.onDidChange(() => this.#syncWorkspaces());
    this.#untyped = this.#bridge.buffers.onDidChange((change) => this.#typed(change));
    this.#vscode = this.#namespace();
    // One per container, ahead of any extension's own: `workbench.view.extension.<id>` is
    // built in, as VSCode's is, so a status bar item or a menu can reveal a sidebar the same
    // way a click on its activity bar icon already does.
    for (const { container } of this.containers) {
      this.#commands.set(`workbench.view.extension.${container.id}`, () =>
        this.#bridge.reveal(container.id),
      );
    }
    // The same command for a container in the panel, which is where it opens instead.
    for (const { container } of this.panels) {
      this.#commands.set(`workbench.view.extension.${container.id}`, () =>
        this.#bridge.panel(container.id),
      );
    }
    // And for one down the other edge, which is the third place the same command means.
    for (const { container } of this.secondaries) {
      this.#commands.set(`workbench.view.extension.${container.id}`, () =>
        this.#bridge.secondary(container.id),
      );
    }
    // VSCode's own way of driving a `when`, and the one built-in command that writes rather
    // than reveals: an extension turns its own views and menu items on and off with it. The
    // chrome re-reads on the same event a stopped extension fires, both being "the contributed
    // set changed" — a `when` is read in the render, so one nudge is the whole of it.
    this.#commands.set("setContext", (key: string, value: unknown) => {
      const held = value === undefined || value === null ? undefined : String(value);
      if (held === undefined) this.#contextValues.delete(key);
      else this.#contextValues.set(key, held);
      this.#extensionChange.fire();
    });
    // VSCode's own id for "open this", which an extension calls rather than reaching for
    // `showTextDocument` — the same thing a click on a row does.
    this.#commands.set("vscode.open", async (uri: Uri) => {
      const path = pathOf(uri);
      if (isVirtual(path)) await this.openDocument(uri);
      this.#bridge.open(path);
    });
    // And VSCode's own id for "open these two beside one another", with its own signature. A
    // tab of the workbench's own ({@link ./api/diff.ts}), so nothing is read here: the address
    // is the whole of the comparison, and the shell is what resolves it to two documents and
    // draws them ({@link ../workbench/components/DiffEditor.tsx}).
    this.#commands.set("vscode.diff", (left: Uri, right: Uri, title?: string) => {
      this.#bridge.open(pathOf(diffUri(left, right, title)));
    });
    // VSCode's own, and the other half of what an item in the footer needs: a view that knows
    // it is showing has this to close it with, which is the whole of a toggle.
    this.#commands.set("workbench.action.togglePanel", () => this.#bridge.panel());
    this.#commands.set("workbench.action.toggleAuxiliaryBar", () => this.#bridge.secondary());
    // VSCode's own two for taking an editor out of the pane. A page has one window, so what
    // they open is a group floating over the shell rather than a second browser window — the
    // gesture is the same one and so is what the reader ends up looking at.
    this.#commands.set("workbench.action.moveEditorToNewWindow", () => this.#bridge.float());
    this.#commands.set("workbench.action.copyEditorToNewWindow", () => this.#bridge.float(true));
    // A path rather than a view, and VSCode's own id for it: the tree, unfolded down to the
    // file or the directory and focused on its row. What a directory is opened with, there
    // being no tab to show one in.
    this.#commands.set("revealInExplorer", (uri: Uri) => this.#bridge.explore(pathOf(uri)));
    // The four gestures whose answer is an edit, under the ids VSCode calls them by: each is
    // about the file showing and where the caret is in it, which is what an `editor.action.`
    // means. A document a provider served is nobody's to write, so none of them is about one.
    const editing = () => {
      const path = this.#editor && pathOf(this.#editor.document.uri);
      return path !== undefined && !isVirtual(path) ? path : undefined;
    };
    this.#commands.set("editor.action.formatDocument", async () => {
      const path = editing();
      if (path) await this.format(path);
    });
    this.#commands.set("editor.action.formatSelection", async () => {
      const path = editing();
      // The caret alone is no selection to format, and the whole file is not what was asked.
      if (path && !this.#selection.isEmpty) await this.format(path, this.#selection);
    });
    this.#commands.set("editor.action.rename", async () => {
      const path = editing();
      if (path) await this.rename(path, this.#selection.active);
    });
    this.#commands.set("editor.action.quickFix", async () => {
      const path = editing();
      if (path) await this.codeAction(path, this.#selection);
    });
    for (const extension of this.#extensions) this.#start(extension);
  }

  /** One activation, with the codelet half built for that extension alone. */
  #start(extension: Extension): void {
    /** Which tree this one is in, read per call: its manifest decides, and an extension that
     * opens a workspace is in that one from the moment it does. */
    const tree = () => this.#tree(extension);
    const name = extension.manifest.name;
    const started = () => this.#contexts.has(extension);
    const context: ExtensionContext = {
      subscriptions: [],
      // The three bags are the host's rather than this activation's, so an extension stopped
      // and started again reads what it wrote ({@link ./api/memento.ts}).
      globalState: this.#storage.globalState(name),
      workspaceState: this.#storage.workspaceState(name, tree),
      secrets: this.#storage.secrets(name),
      // The one way an extension is started here, there being no development path to launch
      // one from and no test host to run one in.
      extensionMode: ExtensionMode.Production,
      extension: {
        id: name,
        packageJSON: extension.manifest,
        // Live, as VSCode's is: an extension holding its context reads what it is now.
        get isActive() {
          return started();
        },
      },
    };
    this.#contexts.set(extension, context);
    const codelet: CodeletApi = {
      window: {
        // The register half is the create half read as the `Disposable` it already is: a
        // `ComponentView` is one, so there is one registration path rather than two.
        registerComponentView: (viewId, component) => this.#createComponentView(viewId, component),
        createComponentView: (viewId, component) => this.#createComponentView(viewId, component),
        registerWelcomeSection: (sectionId, provider) =>
          this.#registerWelcomeSection(sectionId, provider),
        registerWelcomeFooter: (itemId, provider) => this.#registerWelcomeFooter(itemId, provider),
        registerLocationsView: (show) => this.#lang.registerLocations(show),
        registerMenuItems: (submenuId, items) =>
          this.#menus.registerItems(submenuId, extension, items),
        createBrowserPanel: (url, title, options) => {
          const panel = this.#createBrowserPanel(url, title, options);
          // Hung on the context as well as handed over, as an opened workspace is: an
          // extension stopped leaves nothing behind that only it could have closed.
          context.subscriptions.push(new Disposable(() => panel.dispose()));
          return panel;
        },
        createComponentPanel: (title, component, options) => {
          const panel = this.#createComponentPanel("component", title, component, options);
          // Hung on the context as well as handed over, as a browser panel is: an extension
          // stopped leaves no tab behind that only it could have drawn.
          context.subscriptions.push(new Disposable(() => panel.dispose()));
          return panel;
        },
        floatEditor: (spot) => this.#bridge.float(false, spot),
        decorationOf: (path) => this.decorationOf(path),
        onDidChangeFileDecorations: this.onDidChangeFileDecorations,
      },
      views: {
        filter: (viewId) => this.filter(viewId),
        select: (viewId) => this.select(viewId),
      },
      workspace: {
        onDidExpandDirectory: this.#directoryExpand.event,
        // In this extension's own tree, as everything else it does with a path is: a mark or a
        // lock put on the workspace showing by something pinned home would be chrome about a
        // file its owner cannot even see.
        markSaved: (path, saved) => this.#bridge.markSaved(tree().id, path, saved),
        setReadonly: (path, readonly) => this.#bridge.setReadonly(tree().id, path, readonly),
        // Nothing to say to one pinned home: its tree is the same tree it always was.
        onDidChangeWorkspace: (listener, thisArgs, disposables) =>
          extension.manifest.workspace === "home"
            ? new Disposable(() => {})
            : this.#workspaceChange.event(listener, thisArgs, disposables),
        open: () => {
          const handle = this.#openWorkspace(extension);
          // Hung on the context as well as handed over: an extension stopped without closing
          // its own workspace would leave the reader in a tree with nothing behind it.
          context.subscriptions.push(new Disposable(() => handle.dispose()));
          return handle;
        },
      },
      terminal: {
        profiles: () => this.terminalProfiles(),
        runners: () => this.shellRunners(),
        // Against the id of a profile the same extension declared, so a shell is one thing with
        // two faces rather than two registrations a host has to keep in step. Unchecked, as
        // `registerTerminalProfileProvider` is and for the same reason.
        registerShellRunner: (profile, runner) => {
          this.#shellRunners.set(profile, runner);
          return new Disposable(() => {
            if (this.#shellRunners.get(profile) === runner) this.#shellRunners.delete(profile);
          });
        },
        terminals: () => this.#terminals,
        onDidChangeTerminals: this.#terminalChange.event,
        onDidShowTerminal: this.#terminalShow.event,
        tabs: () => this.#terminalTabs,
        onDidChangeTabs: this.#terminalTabChange.event,
        editor: (title, component) => {
          const tab = this.#createComponentPanel("terminal", title, component);
          // Hung on the context as well as handed over, as a browser panel is: an extension
          // stopped leaves no tab behind that only it could have drawn.
          context.subscriptions.push(new Disposable(() => tab.dispose()));
          return tab;
        },
        present: (tabs) => {
          this.#terminalTabs = tabs;
          this.#terminalTabChange.fire();
        },
        expect: () => {
          this.#terminalExpected++;
          // Twice is once, as every `dispose` here is: a claim released on the answer and again
          // when the session ends must not take a second extension's with it.
          let held = true;
          return new Disposable(() => {
            if (!held) return;
            held = false;
            if (--this.#terminalExpected === 0) this.#terminalExpecting.fire();
          });
        },
        expecting: () => this.#terminalExpected > 0,
        onDidChangeExpecting: this.#terminalExpecting.event,
        onDidHideTerminal: this.#terminalHide.event,
        focus: (id) => {
          if (this.#terminalActive === id) return;
          this.#terminalActive = id;
          this.#terminalActiveChange.fire(this.#activeTerminal());
        },
      },
      tasks: {
        terminalOf: (execution) => this.#taskTerminals.get(execution),
      },
      scm: {
        sources: () => this.#sourceControls,
        onDidChangeSources: this.#scmChange.event,
        actions: (menu, control, group, state) => this.scmActions(menu, control, group, state),
        // The gutter's own reader, which is where the left side of a patch comes from either
        // way: the workbench asks this about the file showing, and `git diff` asks it about a row.
        original: (path) => this.originalText(path),
      },
      // What is running and where to reach it, per extension for the reason `vscode.scm` is:
      // a port is hung on the context that registered it ({@link #portsApi}).
      ports: this.#portsApi(context),
      extensions: {
        setActive: (id, active) => {
          // Its own id is the one call nothing could return from: the view being clicked in
          // is the view this would dispose, mid-gesture.
          if (id !== extension.manifest.name) this.setExtensionActive(id, active);
        },
        // Not hung on this context: what the reader installed outlives whoever installed it.
        install: (installed) => this.install(installed),
      },
    };
    // The host's namespace, with the three `show*Message` calls bound to this extension: a
    // shallow layer over the one object rather than a second namespace, so everything else in
    // it is the same closure its neighbours hold.
    //
    // The layer is a prototype and not a spread, which is the whole of why: `activeTextEditor`
    // is a getter, and spreading an object reads every one of them once — so a copy would hand
    // every extension whatever was showing at the moment it activated, forever. Nothing is
    // showing then, so that is `undefined` for the life of the workbench.
    const window: VSCodeApi["window"] = Object.assign(
      Object.create(this.#vscode!.window) as VSCodeApi["window"],
      this.#messages(extension),
      {
        // Both about this extension rather than about the workbench: which tree its one folder
        // is, and which links are its own — a link names an extension by id, and the shared
        // object has none to answer for.
        showWorkspaceFolderPick: (options?: WorkspaceFolderPickOptions) =>
          this.#pickWorkspaceFolder(tree, options),
        registerUriHandler: (handler: UriHandler) => {
          const registration = this.#registerUriHandler(extension.manifest.name, handler);
          // Hung on the context as well as handed over, as a browser panel is: a stopped
          // extension still taking links would be a handler nothing could explain.
          context.subscriptions.push(registration);
          return registration;
        },
      },
    );
    // And `workspace` and `languages` for the tree this one is in, which is the whole of what
    // it can see a file through — what it says about one included. Plain objects rather than a
    // prototype layer as `window` is: nothing in either is a getter, and every one of their own
    // is built against `tree` rather than read once.
    const vscode: VSCodeApi = {
      ...this.#vscode!,
      window,
      languages: this.#languagesApi(tree),
      workspace: this.#workspace(tree),
      // Not about the tree, but about this context: a source control it registers is disposed
      // when this extension stops ({@link #scmApi}).
      scm: this.#scmApi(context),
    };
    extension.activate(context, vscode, codelet);
  }

  /**
   * Every shell there is to open: a `contributes.terminal.profiles` entry of an extension that
   * is running, paired with the provider registered for its id. Both halves are required and
   * both are that extension's — a declaration nothing answers for would be a menu entry that
   * opens nothing, and a provider nothing declared is a shell nobody was offered.
   *
   * VSCode's workbench reads its own registry here; codelet's terminal is an extension, so
   * this is what it is handed. Walked rather than held: stopping one from the Extensions view
   * takes its shells out of the menu, and starting it again puts them back.
   */
  /**
   * The shells that can be *asked* something, paired with the profiles they run, and read the way
   * {@link terminalProfiles} is: off the manifests, so an extension stopped from the Extensions
   * view takes its runner with it, and a runner registered for an id nobody declared is a shell
   * nothing offers rather than one nobody can find.
   */
  shellRunners(): ShellRunnerRegistration[] {
    const found: ShellRunnerRegistration[] = [];
    for (const extension of this.#extensions) {
      if (!this.#contexts.has(extension)) continue;
      for (const profile of extension.manifest.contributes?.terminal?.profiles ?? []) {
        const runner = this.#shellRunners.get(profile.id);
        if (!runner) continue;
        found.push({
          profile: profile.id,
          extension: extension.manifest.name,
          open: (how) => runner.open(how),
        });
      }
    }
    return found;
  }

  terminalProfiles(): TerminalProfileRegistration[] {
    const found: TerminalProfileRegistration[] = [];
    for (const extension of this.#extensions) {
      if (!this.#contexts.has(extension)) continue;
      for (const profile of extension.manifest.contributes?.terminal?.profiles ?? []) {
        const provider = this.#terminalProfiles.get(profile.id);
        if (!provider) continue;
        found.push({
          ...profile,
          extension: extension.manifest.name,
          provide: async () => (await provider.provideTerminalProfile()) ?? undefined,
        });
      }
    }
    return found;
  }

  /** The terminal the extension drawing the tabs last said the reader was in, if it is still
   * one — a tab that has gone leaves the id naming nothing, which is `undefined` either way. */
  #activeTerminal(): Terminal | undefined {
    return this.#terminals.find((one) => one.id === this.#terminalActive)?.terminal;
  }

  /**
   * `window.createTerminal`, and what a task runs in: the pty goes in the list the terminal
   * extension draws from, and what comes back is the maker's handle on it.
   *
   * `ended` is the maker's own, and only {@link #executeTask} passes one — a caller that has to
   * hear the end of the very terminal it is making cannot listen for it, `onDidCloseTerminal`
   * being an event the pty could fire inside `open()` before there was anything to subscribe.
   */
  #createTerminal(options: ExtensionTerminalOptions, ended?: () => void): Terminal {
    const id = String(++this.#terminalsOpened);
    // Everything a terminal is beyond the pty behind it. `name` follows the pty, `state`
    // is one object mutated in place as VSCode's is, and `code` is what `onDidClose`
    // carried — held apart from `exitStatus` so the reason can be worked out where the
    // end actually happened.
    let name = options.name;
    let code: number | undefined;
    let exitStatus: TerminalExitStatus | undefined;
    const state = { isInteractedWith: false, shell: undefined };
    const terminal: Terminal = {
      get name() {
        return name;
      },
      // Nothing here has a process, which is the answer VSCode also gives for a pty.
      processId: Promise.resolve(undefined),
      get exitStatus() {
        return exitStatus;
      },
      state,
      // What the reader would have typed, newline and all — VSCode's own default for the
      // second argument, and the whole of what `sendText` is over a pty. Through `typed`
      // rather than at the pty, an extension sending text being an interaction as much as
      // a keystroke is.
      sendText: (text, shouldExecute = true) => typed(shouldExecute ? `${text}\n` : text),
      show: (preserveFocus) =>
        this.#terminalShow.fire({ id, preserveFocus: preserveFocus === true }),
      hide: () => this.#terminalHide.fire(id),
      dispose: () => gone(TerminalExitReason.Extension),
    };
    /** Every path into the shell, which is what makes this the one place that can say the
     * terminal has been interacted with: the reader typing in the pane, a session
     * mirroring the tab, and `sendText` all arrive here. */
    const typed = (data: string) => {
      if (!state.isInteractedWith) {
        state.isInteractedWith = true;
        this.#terminalState.fire(terminal);
      }
      options.pty.handleInput?.(data);
    };
    // The reader closing the tab, the maker disposing it and the shell ending on its own
    // are one end told apart by a reason: the pty is closed once — never by the shell that
    // has already ended — the list loses it, and the maker hears about it either way.
    const gone = (reason: TerminalExitReason) => {
      const at = this.#terminals.findIndex((one) => one.id === id);
      if (at < 0) return;
      this.#terminals.splice(at, 1);
      closed?.dispose();
      renamed?.dispose();
      exitStatus = { code, reason };
      if (reason !== TerminalExitReason.Process) options.pty.close();
      if (this.#terminalActive === id) {
        this.#terminalActive = undefined;
        this.#terminalActiveChange.fire(undefined);
      }
      this.#terminalChange.fire();
      this.#terminalClose.fire(terminal);
      ended?.();
    };
    // Listened to here as well as by whoever drew a tab: a shell that ends is a terminal
    // that is gone, in a workbench showing it and in one that never did.
    const closed = options.pty.onDidClose?.((value) => {
      code = typeof value === "number" ? value : undefined;
      gone(TerminalExitReason.Process);
    });
    const renamed = options.pty.onDidChangeName?.((next) => {
      name = next;
    });
    this.#terminals.push({
      id,
      get name() {
        return name;
      },
      // The maker's pty with one call of ours over it — see {@link TerminalRegistration}.
      pty: {
        onDidWrite: forwarded(options.pty, options.pty.onDidWrite)!,
        onDidClose: forwarded(options.pty, options.pty.onDidClose),
        onDidChangeName: forwarded(options.pty, options.pty.onDidChangeName),
        onDidOverrideDimensions: forwarded(options.pty, options.pty.onDidOverrideDimensions),
        open: (dimensions) => options.pty.open(dimensions),
        close: () => options.pty.close(),
        handleInput: options.pty.handleInput && typed,
        setDimensions:
          options.pty.setDimensions && ((dimensions) => options.pty.setDimensions!(dimensions)),
      },
      dispose: () => gone(TerminalExitReason.User),
      terminal,
    });
    this.#terminalChange.fire();
    this.#terminalOpen.fire(terminal);
    return terminal;
  }

  /**
   * `tasks.executeTask`: the callback is asked for the terminal the task will run in and the
   * panel is shown on it, which is VSCode's own default presentation and the one move this
   * workbench has ({@link ./api/tasks.ts}). A task is a terminal like any other from there —
   * `window.terminals` holds it, `onDidOpenTerminal` fires for it, and the reader closes its
   * tab the way they close a shell's.
   *
   * The end is whichever came first — the shell reporting the command finished, or the terminal
   * going — and it is the one thing here the terminal does not decide on its own: a task whose
   * shell speaks {@link FINISHED} ends with the script and leaves the tab as it is, which is the
   * whole reason to read it. The start is fired before the terminal exists, so a pty that ends
   * inside its own `open()` is a task that ended after it started rather than one that never
   * began.
   */
  async #executeTask(task: Task): Promise<TaskExecution> {
    // Nothing to run rather than a call that is not answered: a task with no execution is
    // what VSCode also throws for, there being no terminal to open over it.
    if (!task.execution) throw new Error(`the task '${task.name}' has nothing to run`);
    const pty = await task.execution.callback(task.definition);
    let terminal: Terminal | undefined;
    const execution: TaskExecution = { task, terminate: () => terminal?.dispose() };
    // Once, whichever end got here: a tab closed under a running script is the end as much as
    // the script is, and a script that finished in a tab the reader then closes is not a second.
    let reading: Disposable | undefined;
    const end = () => {
      const at = this.#taskExecutions.indexOf(execution);
      if (at < 0) return;
      this.#taskExecutions.splice(at, 1);
      reading?.dispose();
      this.#taskEnd.fire({ execution });
    };
    this.#taskExecutions.push(execution);
    this.#taskStart.fire({ execution });
    // Subscribed before there is a terminal, since a tab is what calls `open` and a pty is free
    // to write from inside one. Nothing is taken out of the stream: an OSC the terminal has no
    // handler for is one xterm parses and drops, so the report is already invisible.
    let tail = "";
    reading = pty.onDidWrite((data) => {
      const seen = tail + data;
      if (seen.includes(FINISHED)) end();
      else tail = seen.slice(-STRADDLE);
    });
    terminal = this.#createTerminal({ name: task.name, pty }, end);
    this.#taskTerminals.set(execution, terminal);
    terminal.show();
    return execution;
  }

  /**
   * `tasks.fetchTasks`: every provider's answer, in the order they registered. The filter is
   * read twice over — the type a provider registered for and the type each task says it is —
   * since a provider is free to answer with a kind it never registered for, and VSCode's own
   * filter is about the task rather than the registration.
   */
  async #fetchTasks(filter?: TaskFilter): Promise<Task[]> {
    const { token, done } = cancellation();
    const found: Task[] = [];
    try {
      for (const registered of Array.from(this.#taskProviders)) {
        if (filter?.type && filter.type !== registered.type) continue;
        let some;
        try {
          some = await registered.provider.provideTasks(token);
        } catch {
          continue;
        }
        for (const task of some ?? []) {
          if (!filter?.type || task.definition.type === filter.type) found.push(task);
        }
      }
      return found;
    } finally {
      done();
    }
  }

  /**
   * An extension the workbench was not built with, added to the one that is running: its
   * manifest read the way the constructor read everyone else's, then started where the rest
   * are. What comes back removes it again — its chrome, its contributions and its context —
   * so an install is a thing the reader can take back rather than a page they have to reload.
   *
   * **Nothing here persists it.** The window holds it and a reload is an empty workbench again,
   * which is the whole of what "temporarily" means: there is no store, and a host that wanted
   * one would keep the archive rather than anything this returns.
   *
   * Client-side only in practice — a server render has no `install` to reach — so unlike every
   * static contribution this one arrives after the markup was written. That is what
   * {@link onDidChangeExtensions} is for: the shell re-reads the three registries on it, and
   * the new container is in the bar the same way a stopped one leaves it.
   */
  install(extension: Extension): Disposable {
    const { name } = extension.manifest;
    if (this.#closed) throw new Error(`${name}: this workbench is closed`);
    if (this.#extensions.some((held) => held.manifest.name === name))
      throw new Error(`${name} is already installed`);
    this.#extensions = [...this.#extensions, extension];
    // Marked before anything can run: `#start` below is where an `activate` could already ask
    // for a session, and one arriving ahead of this would be asked about as the host's own.
    this.#installed.add(extension);
    this.#contribute(extension);
    this.#contributeViews(extension);
    this.#contributeWelcomes(extension);
    this.#contributeSections(extension);
    if (this.#active) {
      // The built-in command per container, which `activate()` registered for everything it was
      // built with: a container that arrives later is reachable the same way or it is not
      // reachable at all.
      for (const [held, reveal] of [
        [this.containers, (id: string) => this.#bridge.reveal(id)],
        [this.panels, (id: string) => this.#bridge.panel(id)],
        [this.secondaries, (id: string) => this.#bridge.secondary(id)],
      ] as const) {
        for (const { container } of held) {
          if (this.#owners.get(container.id) !== extension) continue;
          this.#commands.set(`workbench.view.extension.${container.id}`, () =>
            reveal(container.id),
          );
        }
      }
      // A throw out of `activate` leaves nothing behind: an extension that could not start is
      // an icon in the bar onto a pane nothing will ever fill, so the install is taken back and
      // the reason is the caller's to report.
      try {
        this.#start(extension);
      } catch (error) {
        this.#uninstall(extension);
        throw error;
      }
    }
    this.#extensionChange.fire();
    return new Disposable(() => this.#uninstall(extension));
  }

  /**
   * The other half of {@link install}: stopped, and then every registry it was read into walked
   * for what it put there. Ownership is what each one is keyed on — the container and view
   * maps hold it already, and the three that did not now carry the extension itself — because
   * an id is not enough: two manifests may name one command, and the one that lost the race
   * must not be taken away with the one that won.
   *
   * Twice is once, as every `dispose` here is.
   */
  #uninstall(extension: Extension): void {
    if (!this.#extensions.includes(extension)) return;
    this.setExtensionActive(extension.manifest.name, false);
    this.#extensions = this.#extensions.filter((held) => held !== extension);
    // Backwards, so a splice does not step over the next one.
    for (const held of [this.containers, this.panels, this.secondaries]) {
      for (let at = held.length - 1; at >= 0; at--) {
        const id = held[at]?.container.id;
        if (!id || this.#owners.get(id) !== extension) continue;
        held.splice(at, 1);
        this.#byId.delete(id);
        this.#commands.delete(`workbench.view.extension.${id}`);
      }
    }
    // Its views wherever they landed, which may be a container somebody else declared — and
    // its containers, whose owner is the same entry in the same map.
    const owned: string[] = [];
    for (const [id, owner] of this.#owners) {
      if (owner === extension) owned.push(id);
    }
    for (const id of owned) {
      this.#owners.delete(id);
      this.#views.delete(id);
      this.#filters.delete(id);
      this.#selects.delete(id);
      this.#staticComponents.delete(id);
      for (const { views } of this.#byId.values()) {
        const at = views.findIndex((view) => view.id === id);
        if (at >= 0) views.splice(at, 1);
      }
    }
    for (const [view, held] of this.#welcomes) {
      const left = held.filter((welcome) => welcome.extension !== extension);
      if (left.length) this.#welcomes.set(view, left);
      else this.#welcomes.delete(view);
    }
    for (let at = this.#welcomeSections.length - 1; at >= 0; at--) {
      const held = this.#welcomeSections[at];
      if (!held || held.extension !== extension) continue;
      this.#welcomeSections.splice(at, 1);
      // The rows a provider answered go with the column they were for; the provider itself is
      // its own extension's `Disposable` and was stopped above.
      this.#welcomeItems.delete(held.contribution.id);
      this.#welcomeProviders.delete(held.contribution.id);
    }
    for (let at = this.#welcomeFooter.length - 1; at >= 0; at--) {
      const held = this.#welcomeFooter[at];
      if (!held || held.extension !== extension) continue;
      this.#welcomeFooter.splice(at, 1);
      // What a provider answered goes with the line it was for, as a column's rows do.
      if (held.contribution.id) this.#welcomeFooterLines.delete(held.contribution.id);
    }
    for (const [command, contribution] of this.#contributed) {
      // Identity rather than the id: the manifest that won the first-wins race is the one
      // holding this object, and a namesake that lost never entered the map.
      if (extension.manifest.contributes?.commands?.includes(contribution))
        this.#contributed.delete(command);
    }
    this.#menus.remove(extension);
    this.#customEditors = this.#customEditors.filter((held) => held.extension !== extension);
    // Its languages leave the pair with it, so a file that resolved through one goes back to
    // what its name said before. Whoever is showing it re-reads on the change below, the shell
    // reading `languageOf` in its render.
    this.#languageContributions.get(extension)?.();
    this.#languageContributions.delete(extension);
    // Its settings go the same way: a key nobody declares any more has no default to find,
    // which is what an extension that is no longer here is worth to whoever reads one.
    this.#configurations.get(extension)?.();
    this.#configurations.delete(extension);
    this.#extensionChange.fire();
  }

  /**
   * Stop one extension or start it again, the rest staying as they are — `deactivate()` and
   * everything it hung on its context, which takes its views, its commands and its providers
   * with them, and its unanswered notifications. Starting it again is a fresh context over
   * the namespace its neighbours hold. codelet's own: VSCode has no API for this, an
   * extension there being enabled by chrome no extension can reach.
   */
  setExtensionActive(id: string, active: boolean): void {
    if (!this.#active) return;
    const extension = this.#extensions.find(({ manifest }) => manifest.name === id);
    if (!extension) return;
    const context = this.#contexts.get(extension);
    if (active === !!context) return;
    if (!context) {
      this.#start(extension);
      this.#extensionChange.fire();
      return;
    }
    extension.deactivate?.();
    for (const subscription of context.subscriptions) subscription.dispose();
    // Its toasts go with its views: a button answering into a stopped extension is worse than
    // one that was never there, and the call behind it is settled rather than left open. What
    // it asked of a provider and never had answered goes the same way.
    this.#closeNotifications(extension);
    this.#contexts.delete(extension);
    this.#extensionChange.fire();
  }

  dispose(): void {
    this.#closed = true;
    for (const [extension, context] of this.#contexts) {
      extension.deactivate?.();
      for (const subscription of context.subscriptions) subscription.dispose();
    }
    this.#active = false;
    this.#vscode = undefined;
    this.#contexts.clear();
    for (const entry of this.#webviews.values()) entry.dispose();
    this.#webviews.clear();
    this.#webviewProviders.clear();
    this.#componentViews.clear();
    this.#terminalProfiles.clear();
    this.#shellRunners.clear();
    // As the terminals below: every source control was hung on the context that made it, and
    // this pass has already run them — what is left is the list.
    this.#sourceControls = [];
    // Whoever made one closed it with their own subscriptions, this being the pass that ran
    // them: what is left is the list.
    this.#terminals = [];
    this.#terminalTabs = [];
    this.#terminalExpected = 0;
    this.#terminalActive = undefined;
    // The terminals went with the pass above and a task is one of them: what is left is the
    // list and the providers that would have answered for more.
    this.#taskProviders = [];
    this.#taskExecutions = [];
    for (const open of this.#frames.values()) for (const entry of open.values()) entry.dispose();
    this.#frames.clear();
    for (const entry of this.#panelTabs.values()) entry.dispose();
    this.#panelTabs.clear();
    this.#customProviders.clear();
    this.#commands.clear();
    this.#providers.clear();
    this.#treeViews.clear();
    this.endTreeDrag();
    this.#shown.clear();
    this.#unstack?.();
    this.#unstack = undefined;
    this.#untyped?.();
    this.#untyped = undefined;
    // The store's own subscription, where it had one: settings outlive this host, and a page
    // with two workbenches on it must not have one telling the other's listeners.
    this.#settings.dispose();
    // What an extension kept in the page goes with the page: the mementos are the store's and
    // are already written, and the secrets were never anywhere else.
    this.#storage.dispose();
    for (const unwatch of this.#unwatch.values()) unwatch();
    this.#unwatch.clear();
    // Every extension has been stopped, and stopping one closes what it opened — what is left
    // here is the list.
    this.#openedBy.clear();
    for (const entry of this.#watchers) entry.dispose();
    this.#watchers.clear();
    this.#collections.clear();
    this.#fileSystems.clear();
    this.#contentProviders.clear();
    this.#uriHandlers.clear();
    this.#served.clear();
    this.#lang.clear();
    for (const { stop } of this.#welcomeProviders.values()) stop();
    this.#welcomeProviders.clear();
    this.#welcomeItems.clear();
    for (const { stop } of this.#welcomeFooterProviders.values()) stop();
    this.#welcomeFooterProviders.clear();
    this.#welcomeFooterLines.clear();
    this.#statusItems.clear();
    this.#languageStatus.clear();
    // Cancelled and not only forgotten: a task reporting into a corner nothing draws any more
    // is one still on a clock of its own.
    for (const { cancel } of this.#progress.values()) cancel.cancel();
    this.#progress.clear();
    // Before the emitter goes: whoever is awaiting one is answered nothing, as VSCode answers
    // a notification the window closed under.
    this.#closeNotifications();
    this.#decorators = [];
    this.#decorations.clear();
    this.#decorationTypes.clear();
    this.#decorated.clear();
    for (const filter of this.#filters.values()) filter.dispose();
    for (const select of this.#selects.values()) select.dispose();
    this.#providerChange.dispose();
    this.#diagnosticsChange.dispose();
    this.#statusChange.dispose();
    this.#progressChange.dispose();
    this.#notificationChange.dispose();
    this.#decorationChange.dispose();
    this.#editorDecorationChange.dispose();
    this.#languageProviderChange.dispose();
    this.#languageChange.dispose();
    this.#viewChange.dispose();
    this.#webviewChange.dispose();
    this.#frameChange.dispose();
    this.#extensionChange.dispose();
    this.#scmChange.dispose();
    this.#portChange.dispose();
    this.#terminalChange.dispose();
    this.#terminalShow.dispose();
    this.#terminalHide.dispose();
    this.#terminalOpen.dispose();
    this.#terminalActiveChange.dispose();
    this.#terminalState.dispose();
    this.#terminalTabChange.dispose();
    this.#terminalExpecting.dispose();
    this.#terminalClose.dispose();
    this.#taskStart.dispose();
    this.#taskEnd.dispose();
    this.#activeChange.dispose();
    this.#themeChange.dispose();
    this.#selectionChange.dispose();
    this.#documentChange.dispose();
    this.#documentSave.dispose();
    this.#documentWillSave.dispose();
    this.#directoryExpand.dispose();
  }

  /**
   * Whether the extension that contributed this container or view is running, which is what
   * decides whether the chrome shows it at all — a stopped extension takes its icon out of
   * the bar as VSCode's does, rather than leaving one onto an empty pane.
   *
   * Everything answers true before `activate()`: that is the server, and the client's first
   * render, and the two have to write the same markup. Nothing built-in has an owner, so the
   * explorer and the Problems panel answer true always.
   */
  contributorActive(id: string): boolean {
    const owner = this.#owners.get(id);
    return !owner || this.#extensionActive(owner);
  }

  /**
   * The views of a container that are showing right now — their extension running and their
   * `when` true — wherever that container is, the three registries being one question here.
   * `undefined` where nothing declared it, which is a built-in: the explorer, Problems, and
   * the panes the shell draws itself.
   */
  viewsIn(containerId: string): ViewContribution[] | undefined {
    const registration = [...this.containers, ...this.panels, ...this.secondaries].find(
      ({ container }) => container.id === containerId,
    );
    return registration?.views.filter(
      (view) => this.contributorActive(view.id) && whenMatches(view.when, this.#windowKeys()),
    );
  }

  /**
   * Whether the chrome draws that container at all: an icon in the activity bar, a tab along
   * the panel's strip, a pane on the far edge. **A container is its views** — VSCode's rule —
   * so one whose every view is `when`-ed away goes with them rather than opening onto nothing,
   * and an id nothing declared is the shell's own and is not a container's to hide.
   *
   * Read in the render and not held, unlike the extension's own half: these keys are the
   * tree's, so a mirror that has just connected takes a bar the reader was looking at and adds
   * to it. The server draws the same bar from the same tree, so the first client pass agrees;
   * everything after is a change the reader watched happen.
   */
  containerShowing(containerId: string): boolean {
    const views = this.viewsIn(containerId);
    return views === undefined || (views.length > 0 && this.contributorActive(containerId));
  }

  /** Everything is running before `activate()`, that being the server and the first render. */
  #extensionActive(extension: Extension): boolean {
    return !this.#active || this.#contexts.has(extension);
  }

  /** What renders a view's rows, once its extension has registered one. */
  treeDataProvider(viewId: string): TreeDataProvider<unknown> | undefined {
    return this.#providers.get(viewId);
  }

  /** The `TreeView` an extension created for a view, if it created one rather than just a provider. */
  treeView(viewId: string): TreeView | undefined {
    return this.#treeViews.get(viewId)?.view;
  }

  /** The pane's half of the same view, for the one component that draws its rows. */
  treeRows(viewId: string): TreeRows | undefined {
    return this.#treeViews.get(viewId)?.rows;
  }

  /** A row's checkbox was flipped. What redraws it is the provider's own change event. */
  setCheckbox(viewId: string, element: unknown, state: TreeItemCheckboxState): void {
    this.#treeViews.get(viewId)?.check(element, state);
  }

  /**
   * A drag started from a view's rows. The tree's own mime type is put on the transfer here
   * — `application/vnd.code.tree.<viewid>`, carrying the elements themselves — and the
   * controller is asked for whatever else it wants on it.
   *
   * Nothing is awaited: a browser's drag begins the moment the handler returns, so what
   * `handleDrag` adds arrives while the pointer is moving and is waited for at the drop.
   */
  startTreeDrag(viewId: string, source: readonly unknown[]): void {
    const controller = this.#treeViews.get(viewId)?.drag;
    if (!controller) return;
    this.endTreeDrag();
    const transfer = new DataTransfer();
    transfer.set(treeMime(viewId), new DataTransferItem([...source]));
    const dragging = new AbortController();
    const { token, done } = cancellation(dragging.signal);
    const ready = Promise.resolve(controller.handleDrag?.(source, transfer, token))
      .catch(() => undefined)
      .then(() => done());
    this.#treeDrag = { transfer, ready, cancel: () => dragging.abort() };
  }

  /**
   * Whether that view would take a drop carrying these mime types. The drag in hand is read
   * with them: a row dragged inside the page carries its tree's mime type on a transfer of
   * the workbench's own, which is nothing the browser's list would say.
   */
  treeTakesDrop(viewId: string, mimes: readonly string[]): boolean {
    const controller = this.#treeViews.get(viewId)?.drag;
    if (!controller?.handleDrop) return false;
    const held = this.#treeDrag;
    return wanted(controller.dropMimeTypes, held ? [...mimes, ...mimesOf(held.transfer)] : mimes);
  }

  /**
   * A drop carried out. What the browser handed over is the transfer; anything the drag in
   * hand put on its own goes over the top of it, so an element dropped between two views is
   * the very object the provider handed over rather than a copy of it.
   */
  async dropOnTree(viewId: string, target: unknown, carried: DataTransfer): Promise<void> {
    const controller = this.#treeViews.get(viewId)?.drag;
    if (!controller?.handleDrop) return;
    const held = this.#treeDrag;
    if (held) {
      await held.ready;
      for (const [mime, item] of held.transfer) carried.set(mime, item);
    }
    const { token, done } = cancellation();
    try {
      await controller.handleDrop(target, carried, token);
    } catch {
      // A controller that threw is the extension's own to see; the drag is still over.
    } finally {
      done();
    }
  }

  /** The drag is over, however it ended — a drop, or the reader letting go of nothing. */
  endTreeDrag(): void {
    this.#treeDrag?.cancel();
    this.#treeDrag = undefined;
  }

  /**
   * The chrome a view carries, from whichever of the three kinds is filling it — the `TreeView`
   * an extension created, the `WebviewView` its frame's provider was handed, or the
   * `ComponentView` a `createComponentView` answered with.
   */
  #viewChrome(
    viewId: string,
  ): { title?: string; description?: string; badge?: ViewBadge } | undefined {
    return (
      this.#treeViews.get(viewId)?.view ??
      this.#webviews.get(viewId)?.view ??
      this.#componentViews.get(viewId)?.view
    );
  }

  /**
   * What a view calls itself, where its extension has renamed it — a `TreeView.title` or a
   * `WebviewView.title` written over the name the manifest declared. Nothing where neither
   * has: a container's heading is its own until one of its views says otherwise, and a
   * `TreeView`'s title starts as that manifest name rather than as nothing.
   */
  titleOf(viewId: string): string | undefined {
    const title = this.#viewChrome(viewId)?.title;
    return title === this.#views.get(viewId)?.name ? undefined : title;
  }

  /** What a view says beside its container's heading, as VSCode reads a view's `description`. */
  descriptionOf(viewId: string): string | undefined {
    return this.#viewChrome(viewId)?.description;
  }

  /**
   * What a container's icon carries: its views' badges added up, since a container shows one
   * mark for everything under it. The tooltip is the first that said anything.
   */
  badgeOf(containerId: string): ViewBadge | undefined {
    const registration = [...this.containers, ...this.panels, ...this.secondaries].find(
      ({ container }) => container.id === containerId,
    );
    let value = 0;
    let tooltip = "";
    for (const view of registration?.views ?? []) {
      const badge = this.#viewChrome(view.id)?.badge;
      if (!badge) continue;
      value += badge.value;
      tooltip ||= badge.tooltip;
    }
    return value > 0 ? { value, tooltip: tooltip || String(value) } : undefined;
  }

  /**
   * What a view shows while it is empty: every welcome contributed to it whose `when` holds,
   * in group order, joined as the paragraphs they already are. Manifests and the tree are all
   * it reads, so the server renders it — a view whose extension has not activated yet is
   * empty, which is exactly the state a welcome is for.
   */
  welcome(viewId: string): string | undefined {
    const held = this.#welcomes.get(viewId);
    if (!held) return undefined;
    const keys = this.#windowKeys();
    const showing = held.filter(({ when }) => whenMatches(when, keys)).map((one) => one.contents);
    return showing.length > 0 ? showing.join("\n\n") : undefined;
  }

  /**
   * The welcome screen's columns as it draws them: every `contributes.welcome` whose `when`
   * holds and whose extension is running, its rows being whatever a provider last answered or
   * the manifest's own where none has.
   *
   * A column with no rows is dropped rather than drawn empty — a heading over nothing says
   * less than the space it takes. Which is also what keeps the server honest: a section whose
   * rows are all a fetch away is no column in the markup and appears when it has something,
   * rather than being a heading the first client render would have had to remove.
   */
  welcomeSections(): readonly WelcomeSection[] {
    if (this.#welcomeSections.length === 0) return [];
    const keys = this.#windowKeys();
    const out: WelcomeSection[] = [];
    for (const { extension, contribution } of this.#welcomeSections) {
      if (!this.#extensionActive(extension)) continue;
      if (!whenMatches(contribution.when, keys)) continue;
      const items = this.#welcomeItems.get(contribution.id) ?? contribution.items ?? [];
      if (items.length > 0) out.push({ id: contribution.id, title: contribution.title, items });
    }
    return out;
  }

  /**
   * The lines under those columns: every `contributes.welcomeFooter` whose `when` holds and
   * whose extension is running, in `group@order`, saying whatever a provider last answered for
   * it or what the manifest wrote where none has.
   *
   * Read in the render as the columns are, and for the same reason — `when` is read off a tree
   * that moves without anything firing. A line with no text is not drawn, which is what lets a
   * manifest reserve a place for something only the page can measure: the server writes no line,
   * and the first client render agrees with it until a provider answers.
   */
  welcomeFooter(): readonly WelcomeFooterLine[] {
    if (this.#welcomeFooter.length === 0) return [];
    const keys = this.#windowKeys();
    const out: WelcomeFooterLine[] = [];
    for (const { extension, contribution } of this.#welcomeFooter) {
      if (!this.#extensionActive(extension)) continue;
      if (!whenMatches(contribution.when, keys)) continue;
      const said = contribution.id ? this.#welcomeFooterLines.get(contribution.id) : undefined;
      // `null` is a provider taking the line away; `undefined` is one that has not answered.
      if (said === null) continue;
      const line = said ?? contribution;
      if (line.text) out.push({ text: line.text, target: line.target, icon: line.icon });
    }
    return out;
  }

  /**
   * The page's half of one of those lines: asked now, and again on every `onDidChangeLine`.
   *
   * A line nobody declared is registered all the same — the map is keyed on the id and
   * `welcomeFooter` reads it only for a line that exists — so an extension landing in a
   * workbench that carries no welcome screen is not an extension that has to check.
   */
  #registerWelcomeFooter(itemId: string, provider: WelcomeFooterProvider): Disposable {
    this.#welcomeFooterProviders.get(itemId)?.stop();
    const ask = () => {
      const settle = (line: WelcomeFooterLine | undefined | null) => {
        // Undefined is a provider with nothing to say and leaves the manifest's own text; null
        // is one saying there is no line, which a measurement that came out empty needs.
        if (this.#welcomeFooterProviders.get(itemId)?.provider !== provider || line === undefined)
          return;
        this.#welcomeFooterLines.set(itemId, line);
        this.#welcomeChange.fire();
      };
      const failed = (error: unknown) =>
        console.warn(`the welcome footer '${itemId}' asked its provider, which ${reasonOf(error)}`);
      try {
        void Promise.resolve(provider.line()).then(settle, failed);
      } catch (error) {
        failed(error);
      }
    };
    const changed = provider.onDidChangeLine?.(ask);
    const stop = () => {
      changed?.dispose();
      if (this.#welcomeFooterProviders.get(itemId)?.provider !== provider) return;
      this.#welcomeFooterProviders.delete(itemId);
      this.#welcomeFooterLines.delete(itemId);
      this.#welcomeChange.fire();
    };
    this.#welcomeFooterProviders.set(itemId, { provider, stop });
    ask();
    return new Disposable(stop);
  }

  /**
   * The dynamic half of a column: asked now, and again on every `onDidChangeItems`.
   *
   * A section nobody declared is registered all the same — the map is keyed on the id, and
   * `welcomeSections` reads it only for a column that exists — so an extension landing in a
   * workbench that carries no welcome screen is not an extension that has to check.
   */
  #registerWelcomeSection(sectionId: string, provider: WelcomeProvider): Disposable {
    // A second registration replaces the first, as a component view's does.
    this.#welcomeProviders.get(sectionId)?.stop();
    const ask = () => {
      // Both halves said rather than thrown: a feed that did not answer is a column with the
      // manifest's own rows in it, and not a reason to take the screen down.
      const settle = (items: readonly WelcomeItem[] | undefined | null) => {
        if (this.#welcomeProviders.get(sectionId)?.provider !== provider || !items) return;
        this.#welcomeItems.set(sectionId, items);
        this.#welcomeChange.fire();
      };
      const failed = (error: unknown) =>
        console.warn(
          `the welcome section '${sectionId}' asked its provider, which ${reasonOf(error)}`,
        );
      try {
        void Promise.resolve(provider.items()).then(settle, failed);
      } catch (error) {
        failed(error);
      }
    };
    const changed = provider.onDidChangeItems?.(ask);
    const stop = () => {
      changed?.dispose();
      if (this.#welcomeProviders.get(sectionId)?.provider !== provider) return;
      this.#welcomeProviders.delete(sectionId);
      // Back to whatever the manifest wrote, where this had put something else there.
      if (this.#welcomeItems.delete(sectionId)) this.#welcomeChange.fire();
    };
    this.#welcomeProviders.set(sectionId, { provider, stop });
    ask();
    return new Disposable(stop);
  }

  /**
   * What a workbench with no files in it says, which is the explorer's welcome drawn where the
   * reader is actually looking: the empty editor pane, in the middle of the page, rather than
   * down the side in a tree that is empty for the same reason. The two states are one state —
   * a workspace with no file has nothing to open either — so nothing is ever hidden behind a
   * document by this, and the pane's own `Open a file` is what it says once there is one.
   *
   * The contributions are still VSCode's, written against `explorer` and read as
   * {@link EXPLORER}: a manifest says what an empty workspace is offered and each workbench
   * draws it where it has the room.
   */
  get emptyWelcome(): string | undefined {
    return this.workspaceEmpty ? this.welcome(EXPLORER) : undefined;
  }

  /**
   * What every frame reads the workbench through — one object rather than one per entry, this
   * being the same two calls whichever kind of webview is asking.
   */
  #webviewServer: WebviewServer = {
    read: (uri) => this.#readResource(uri),
    // Said rather than thrown: a link in a document naming a command nobody registered is the
    // document's own mistake, and an unhandled rejection out of a click is not what it is worth.
    run: (command, args) =>
      void this.executeCommand(command, ...args).catch((error: unknown) =>
        console.warn(`a webview link ran ${command}, which ${reasonOf(error)}`),
      ),
  };

  /**
   * One file's bytes, wherever it is: a document some provider serves — an installed
   * extension's own files are that — or the tree showing, whose files are text and are
   * encoded on the way out. The read behind `Webview.asWebviewUri`, and the only one here
   * that answers bytes.
   */
  async #readResource(uri: Uri): Promise<Uint8Array> {
    const provider = this.#fileSystems.get(uri.scheme);
    if (provider) return provider.readFile(uri);
    if (uri.scheme !== "file") throw new Error(`no file system provider for '${uri.scheme}:'`);
    return encoder.encode(this.#fs.read(uri.path));
  }

  /**
   * `WebviewView.show()`: whichever bar this view's container is in, opened onto it — the same
   * thing a click on its activity bar icon does and what `workbench.view.extension.<id>`
   * already ran. Nothing for a view no container holds.
   */
  #showView(viewId: string): void {
    const places = [
      [this.containers, (id: string) => this.#bridge.reveal(id)],
      [this.panels, (id: string) => this.#bridge.panel(id)],
      [this.secondaries, (id: string) => this.#bridge.secondary(id)],
    ] as const;
    for (const [registrations, open] of places) {
      const found = registrations.find(({ views }) => views.some((view) => view.id === viewId));
      if (found) return open(found.container.id);
    }
  }

  /**
   * The frame's side of a webview view, resolved the first time one is asked for: a provider
   * builds its document when the view mounts rather than at activation, as VSCode's does.
   * Nothing for a view no provider was registered for, which is what leaves the welcome up.
   */
  webview(viewId: string): WebviewEntry | undefined {
    const provider = this.#webviewProviders.get(viewId);
    if (!provider) return undefined;
    const held = this.#webviews.get(viewId);
    if (held) return held;
    const entry = webviewEntry(
      viewId,
      () => this.#shown.has(viewId),
      () => this.#webviewChange.fire(viewId),
      () => this.#viewChange.fire(viewId),
      () => this.#showView(viewId),
      this.#webviewServer,
    );
    this.#webviews.set(viewId, entry);
    void provider.resolveWebviewView(entry.view);
    return entry;
  }

  /**
   * What a `type: "component"` view is drawn with: what its extension registered, or the one
   * it carries beside its manifest until it does. Nothing for a view with neither, which is
   * what leaves the welcome up.
   *
   * Read in the pane's render rather than in an effect, which the static half is what makes
   * possible: this answers the same before anything has activated, so the server's markup and
   * the first client pass agree by construction.
   *
   * One type for both halves ({@link ./define.ts | StaticViewComponent}): a registered component
   * takes nothing and is handed the same {@link ./define.ts | StaticView} regardless, which is
   * what keeps this one view drawn two ways rather than two things to look up.
   */
  componentView(viewId: string): StaticViewComponent | undefined {
    return this.#componentViews.get(viewId)?.component ?? this.#staticComponents.get(viewId);
  }

  /**
   * Every extension the workbench was given, as `vscode.extensions.all` answers it — one object
   * per read, `isActive` being a live answer rather than something to write down.
   *
   * Public because a static component is drawn by the workbench rather than by an extension
   * with an api of its own ({@link ./define.ts | StaticView}), and the pane that lists what is
   * running is read off exactly this.
   */
  listed(): ExtensionInfo[] {
    return this.#extensions.map((extension) => ({
      id: extension.manifest.name,
      isActive: this.#contexts.has(extension),
      packageJSON: extension.manifest,
    }));
  }

  /** The renderer's half of `TreeView.visible`: a view is visible while its pane is mounted. */
  setViewVisible(viewId: string, visible: boolean): void {
    if (visible) this.#shown.add(viewId);
    else this.#shown.delete(viewId);
    this.#webviews.get(viewId)?.visibilityChanged();
  }

  /**
   * Which extension shows this file itself, if a manifest claimed it — the one thing the
   * workbench asks before it decides a tab is a frame rather than a document. Static, and so
   * the same answer on a server as in a browser, which is what keeps the markup hydratable.
   *
   * A document a `FileSystemProvider` serves is never claimed: a custom editor opens a file,
   * and what those carry is a scheme rather than a path in the tree.
   */
  customEditorOf(path: string): CustomEditorContribution | undefined {
    if (isVirtual(path)) return undefined;
    const name = relative(path);
    return this.#customEditors.find(({ matches }) => matches.some((match) => match.test(name)))
      ?.contribution;
  }

  /**
   * The frame's side of one custom editor tab, built the first time it is asked for and kept
   * for as long as that tab is open. Nothing for a file no manifest claimed — that is a
   * document, and the editor is what shows it.
   *
   * `group` is which editor is asking ({@link #frames}): a second pane onto the same file gets
   * a frame of its own and its own `resolveCustomEditor`, which is what VSCode does.
   *
   * An entry exists before anything has resolved one and before a provider has even been
   * registered: contributions are static where activation is not, so the tab is a frame from
   * the first render on either side of a hydration and what fills it arrives after.
   */
  customEditor(path: string, group: string): WebviewPanelEntry | undefined {
    const contribution = this.customEditorOf(path);
    if (!contribution) return undefined;
    const held = this.#frames.get(group)?.get(path);
    if (held) return held;
    // Nothing new once this host is going: what asks is a shell being unmounted around it,
    // through a listener whose own cleanup has not run yet, and a frame built here would be
    // one nothing could ever resolve or take down again.
    if (this.#closed) return undefined;
    // Named after the file it is showing, as VSCode names a custom editor's panel.
    const entry = webviewPanelEntry(
      contribution.viewType,
      basename(path),
      () => this.#frameChange.fire(path),
      {
        // That editor's tab as well: a pane in the background revealing its own frame is
        // asking to be looked at, where the same call with no group would open a second
        // editor onto the file in whichever pane the reader was last in.
        reveal: () => this.#bridge.open(path, undefined, undefined, group),
        // That editor's tab and not the file's: an extension disposing one panel is closing
        // one editor, where a panel it opened for itself has one home and closes wherever it
        // is showing ({@link #createWebviewPanel}). Through `close` rather than `closeTabs`,
        // which is the reader's own gesture and asks about anything unsaved: a frame has
        // nothing to save, and the file under a claimed tab may still be wearing a dot.
        dispose: () => this.#bridge.close(path, group),
      },
      this.#webviewServer,
    );
    const open = this.#frames.get(group) ?? new Map<string, WebviewPanelEntry>();
    this.#frames.set(group, open.set(path, entry));
    this.#resolveCustomEditor(path, group, entry);
    return entry;
  }

  /**
   * Asked and not waited on, as a view's provider is: what it produces reaches the frame
   * through the entry, and what it fails with reaches the tab the same way. Called again when
   * a provider registers, which is what fills a tab that was open before its extension was.
   */
  #resolveCustomEditor(path: string, group: string, entry: WebviewPanelEntry): void {
    const provider = this.#customProviders.get(entry.panel.viewType);
    if (!provider) return;
    entry.taken();
    void (async () => {
      const opened = await provider.openCustomDocument(uriOf(path));
      // The tab may have closed, or the provider gone, while it was being answered.
      if (this.#frames.get(group)?.get(path) !== entry) return opened.dispose();
      entry.hold(opened);
      await provider.resolveCustomEditor(opened, entry.panel);
    })().catch((error: unknown) => {
      if (this.#frames.get(group)?.get(path) === entry) entry.fail(reasonOf(error));
    });
  }

  /**
   * A tab closing takes its frame with it, as it takes a document a provider served — that
   * editor's alone, so closing one of two panes onto a claimed file takes one frame and leaves
   * the other drawing.
   */
  closeCustomEditor(path: string, group: string): void {
    const open = this.#frames.get(group);
    const entry = open?.get(path);
    if (!open || !entry) return;
    open.delete(path);
    if (open.size === 0) this.#frames.delete(group);
    entry.dispose();
  }

  /** And a whole pane going — a window closed, or emptied and dropped — taking every frame it
   * was drawing with it, there being no editor left for one to belong to. */
  closeGroup(group: string): void {
    const open = this.#frames.get(group);
    if (!open) return;
    this.#frames.delete(group);
    for (const entry of open.values()) entry.dispose();
  }

  /**
   * What the buttons at the right of the tab bar are for the tab showing: every `editor/title`
   * item in the `navigation` group whose `when` holds and whose extension is running, against
   * the command's own title and icon.
   *
   * A tab an extension opened for itself is a frame over no file, so what a `when` reads there
   * is the one thing such a tab is: `activeWebviewPanelId`, VSCode's own key for which webview
   * has the editor, and none of the five a file would set. This is the way back from a preview
   * to the thing being previewed, which is a button no resource could have carried.
   *
   * Read in the render on both sides of a hydration, and so from manifests alone: a command
   * nothing went on to register is still drawn, where the palette leaves one out. Contributions
   * are what the server has, and a button appearing after activation would be markup the first
   * client pass did not write — clicking one nothing answers is the error `executeCommand` is.
   *
   * `floating` is which bar is asking — a window over the shell, or the pane below it — and sets
   * `isAuxiliaryWindow`, VSCode's own key for a window that is not the main one. It is the whole
   * of what a `when` can say about the box a button is drawn in, and what lets an item about the
   * workbench rather than about the file stay out of a window with no room for it
   * ({@link ./chat/index.ts}).
   */
  titleActions(path: string, floating = false): TitleAction[] {
    return this.#menus.titleActions(path, "bar", floating);
  }

  /**
   * And what the `…` at the end of that bar holds: the same items in any other group. VSCode's
   * overflow, and the reason a manifest may write one — a second and third action over the file
   * showing are a button each in a row that is also the file's path, and the crumbs are what
   * gives way when they outrun it.
   */
  titleOverflow(path: string, floating = false): TitleAction[] {
    return this.#menus.titleActions(path, "overflow", floating);
  }

  /**
   * The same for a view: every `view/title` item in the `navigation` group whose `when` holds
   * of this view — `view == logs.output`, which is the one key VSCode writes those against —
   * and whose extension is running. Read from manifests in the render, as the bar's are.
   */
  viewActions(viewId: string): TitleAction[] {
    return this.#menus.viewActions(viewId, "bar");
  }

  /** And the `…` beside them, which is that view's overflow for the reason the bar's is. */
  viewOverflow(viewId: string): TitleAction[] {
    return this.#menus.viewActions(viewId, "overflow");
  }

  /**
   * Both halves at once, in group order: what a view puts behind its `…` where it draws no
   * contributed buttons at all. The explorer is the one such view — its heading already carries
   * the shell's own plus and funnel, and a built-in workbench adds three more beside them
   * ({@link ../workbench/components/Sidebar.tsx}).
   */
  viewMenu(viewId: string): TitleAction[] {
    return this.#menus.viewActions(viewId);
  }

  /**
   * And the gear at the foot of the activity bar: every `globalActivity` item whose `when`
   * holds and whose extension is running, in group order. The one menu with no resource at
   * all — VSCode reads its items against the window and so does this, which is what makes it
   * the place a gesture about the workbench goes rather than one about a file. A command run
   * from it is handed nothing, there being nothing it could be about.
   *
   * Read in the render, as the two title bars are and for the same reason: contributions are
   * static, so the server's markup already holds whatever a manifest put here.
   *
   * Everything but {@link manageButtons} below, which is the split a title bar already makes:
   * a `navigation` item with a glyph is drawn in the bar rather than behind the gear, and one
   * without a glyph stays a row here — a button in this bar *is* its glyph.
   */
  manageActions(): TitleAction[] {
    return this.#menus.manageActions();
  }

  /**
   * And the items of the bar itself, above the accounts and the gear: `globalActivity`'s
   * `navigation` group, read against the same nothing the rows are. VSCode's own rule for
   * every other menu place — `navigation` is the buttons and the rest is the menu at the end
   * of them — in the one place VSCode has no buttons to make of it, and the whole of why it is
   * here: a gesture a reader is meant to *find* is a mark on the bar, where a row behind the
   * gear is one they already knew was there.
   *
   * A glyph is what makes one: an item that declared none has nothing to draw, so it is left
   * to {@link manageActions} rather than drawn as a blank square.
   */
  manageButtons(): TitleAction[] {
    return this.#menus.manageButtons();
  }

  /**
   * The same again for a row of the explorer: every `explorer/context` item whose `when` holds
   * of the file or directory clicked and whose extension is running, in group order. Read on
   * the click rather than in a render, a menu existing only once there is a row under it, and
   * from the manifests all the same: what a `title` is read off is a declaration, and a
   * command that was never registered is the error `executeCommand` is, here as in the bar.
   */
  explorerActions(path: string, folder: boolean): TitleAction[] {
    return this.#menus.explorerActions(path, folder);
  }

  /**
   * And for a tab of the strip: `editor/title/context`, read on the right-click as the
   * explorer's is and against the file that tab stands for rather than the file showing — the
   * one the reader clicked is the one they meant, whichever of them has the editor.
   *
   * A tab an extension opened for itself is no file and gets none, as it gets no button in the
   * bar above it: there is no resource for a `when` to be true of.
   */
  tabActions(path: string): TitleAction[] {
    return this.#menus.tabActions(path);
  }

  /**
   * And what a tab draws *inside* itself: `editor/tab`, codelet's own place and the one menu
   * VSCode has nowhere to put — read against the file that tab stands for, as the right-click
   * above is, so every matching tab of the strip carries the button at once rather than only
   * whichever has the editor. It is where a gesture about *a* file goes, the bar beside it
   * being where a gesture about *the* file does ({@link titleActions}).
   *
   * A command run from one is handed that tab's `Uri`, as a context menu's is: a button in the
   * third tab is about the third file, whatever the pane is showing ({@link tabArgument}).
   *
   * A tab an extension opened for itself has no resource, and here — unlike the right-click,
   * which draws rows about a file — it is read all the same, against what such a tab is
   * ({@link panelKeys}), as the bar reads it ({@link titleActions}). Every key this place sets
   * is about the tab rather than about the editor, `resourceLangId` included, so VSCode's name
   * for the panel one is read here as "the panel this tab is showing". It is what puts a
   * preview's way back to its file, and the HTML preview's lock, in the preview's own tab
   * rather than in a bar over whichever of them has the editor.
   *
   * No overflow — a tab is one row of text and cannot grow a `…` — so every group draws, in
   * `group@order` order, and a manifest putting three items here has put three icons in every
   * tab it matched.
   */
  tabButtons(path: string): TitleAction[] {
    return this.#menus.tabButtons(path);
  }

  /**
   * What a button in that tab hands the command it runs: the tab's own `Uri`, which is what
   * VSCode hands a menu item drawn on a resource — or, for a tab an extension opened for
   * itself, the `WebviewPanel` it is showing, that being the whole of what such a tab is.
   *
   * The panel rather than nothing, because the point of this place is that a button is about
   * the tab it is in: two previews open is two tabs each carrying their own way back, and a
   * command handed the panel acts on the one that was clicked rather than on whichever of them
   * happens to be visible.
   */
  tabArgument(path: string): Uri | WebviewPanel {
    return this.#panelTabs.get(path)?.panel ?? uriOf(path);
  }

  /**
   * And for the document itself: `editor/context`, read on the right-click as the other two
   * are and against the file showing — this is the one menu whose resource *is* the editor,
   * so `editorLangId` is set and a `when` may be written the way an `editor/title` item's is.
   *
   * Only over a document: a tab holding a frame is drawing no text and opens no menu of this
   * kind, so there is nothing to ask about.
   */
  editorActions(path: string): TitleAction[] {
    return this.#menus.editorActions(path);
  }

  /**
   * And for a row of a contributed tree: `view/item/context`, read on the right-click as the
   * explorer's is, and the one context menu whose resource may be no file at all. What a `when`
   * names is the view and the row — `viewItem` being the `contextValue` that view's provider
   * gave the item, which is VSCode's own key and the whole of what a row of an arbitrary tree
   * is. A row carrying a `resourceUri` is a resource as well, so the four keys an explorer row
   * sets are under it and one item may be written to cover both trees.
   */
  viewItemActions(viewId: string, contextValue?: string, path?: string): TitleAction[] {
    return this.#menus.viewItemActions(viewId, contextValue, path);
  }

  /**
   * And the four places a source control has — the one set an extension draws rather than the
   * chrome. The pane is a `type: "component"` view ({@link ./define.ts | ViewComponent}), which
   * gets none of a tree's chrome and so has to be handed its own menus; everything else about
   * the resolution is what the other places get.
   *
   * The keys are VSCode's own, each read off the object it is about: `scmProvider` is the
   * source control's id, `scmResourceGroup` a group's, and `scmResourceGroupState` and
   * `scmResourceState` whatever `contextValue` the provider wrote on either
   * ({@link ./api/scm.ts}). A place further in sets the ones outside it, so a row's `when` may
   * name the group it is in as git's own menus do.
   *
   * `run` is bound here rather than handed back as an id, because the argument is the half the
   * pane could not supply: VSCode runs a command from one of these with the object it was drawn
   * on, and the object nearest in is that one.
   */
  /**
   * `vscode.scm.createSourceControl`, whose registry VSCode's workbench is and codelet's host
   * has to be: the pane that draws these is an extension, so what it reads is
   * `codelet.scm.sources()` and both halves speak the one list.
   *
   * The object is VSCode's own with `groups` added — the reading half of the same seam
   * `codelet.terminal.profiles()` is, since VSCode's workbench holds the groups itself and has
   * nothing to mirror ({@link ./define.ts | SourceControlRegistration}).
   *
   * Disposing it takes the pane's section, its status bar items and its badge with it, as
   * disposing one in VSCode does; twice is once.
   */
  #createSourceControl(id: string, label: string, rootUri?: Uri): SourceControl {
    const changed = () => this.#scmChange.fire();
    const groups: SourceControlResourceGroup[] = [];
    let live = true;
    const control: SourceControlRegistration = watched(
      {
        id,
        label,
        rootUri,
        inputBox: watched(
          { value: "", placeholder: "", enabled: true, visible: true },
          ["value", "placeholder", "enabled", "visible"],
          changed,
        ),
        count: undefined,
        quickDiffProvider: undefined,
        commitTemplate: undefined,
        acceptInputCommand: undefined,
        statusBarCommands: undefined,
        groups,
        createResourceGroup: (groupId: string, groupLabel: string) => {
          const group: SourceControlResourceGroup = watched(
            {
              id: groupId,
              label: groupLabel,
              hideWhenEmpty: false,
              contextValue: undefined,
              resourceStates: [] as SourceControlResourceState[],
              dispose() {
                const at = groups.indexOf(group);
                if (at < 0) return;
                groups.splice(at, 1);
                changed();
              },
            },
            ["label", "hideWhenEmpty", "contextValue", "resourceStates"],
            changed,
          );
          groups.push(group);
          changed();
          return group;
        },
        dispose: () => {
          if (!live) return;
          live = false;
          const at = this.#sourceControls.indexOf(control);
          if (at >= 0) this.#sourceControls.splice(at, 1);
          changed();
        },
      },
      ["count", "quickDiffProvider", "commitTemplate", "acceptInputCommand", "statusBarCommands"],
      changed,
    );
    this.#sourceControls.push(control);
    changed();
    return control;
  }

  /** The `scm` half of the namespace, per extension for the one reason `workspace` is: what it
   * registers is hung on that extension's context, so stopping it takes the source control
   * away. The shared one owns nothing, being the shape rather than anybody's. */
  #scmApi(context?: ExtensionContext): VSCodeApi["scm"] {
    return {
      createSourceControl: (id, label, rootUri) => {
        const control = this.#createSourceControl(id, label, rootUri);
        context?.subscriptions.push(new Disposable(() => control.dispose()));
        return control;
      },
    };
  }

  scmActions(
    menu: ScmMenu,
    control: SourceControl,
    group?: SourceControlResourceGroup,
    state?: SourceControlResourceState,
  ): SourceControlAction[] {
    return this.#menus.scmActions(menu, control, group, state);
  }

  /**
   * `codelet.ports.register`, whose registry is the host's for the reason the source controls'
   * is: the pane that draws these is an extension, so both halves have to speak one list
   * ({@link ./define.ts | CodeletApi.ports}).
   *
   * **The policy is decided here and read back**, which is the whole of why a producer asks
   * rather than deciding ({@link ./define.ts | PortOpen}): five digits is what a tool picks when
   * it did not want to be looked at — an HMR socket, an inspector, a test runner's ipc — and a
   * server the reader started is a port they chose, which is four. Every producer that wants a
   * window reads {@link Port.open} instead of carrying that number, so a setting per port later
   * is a change in this line alone.
   *
   * The four members a producer writes are watched, so a dev server that came back at another
   * address repaints the pane with nothing else to call ({@link ./host/util.ts | watched}).
   */
  #registerPort(registration: PortRegistration): Port {
    const changed = () => this.#portChange.fire();
    let live = true;
    const port: Port = watched(
      {
        ...registration,
        open: registration.port < INTERNAL_PORT ? ("preview" as const) : ("silent" as const),
        dispose: () => {
          if (!live) return;
          live = false;
          const at = this.#ports.indexOf(port);
          if (at >= 0) this.#ports.splice(at, 1);
          changed();
        },
      },
      ["address", "label", "show", "stop"],
      changed,
    );
    this.#ports.push(port);
    changed();
    return port;
  }

  /** The `ports` half of the namespace, per extension for the reason `scm` is: what it registers
   * is hung on that extension's context, so stopping it takes its ports away. */
  #portsApi(context?: ExtensionContext): CodeletApi["ports"] {
    return {
      register: (registration) => {
        const port = this.#registerPort(registration);
        context?.subscriptions.push(new Disposable(() => port.dispose()));
        return port;
      },
      servers: () => this.#ports,
      onDidChangeServers: this.#portChange.event,
    };
  }












  /**
   * The keys that are about the window rather than about a resource, and VSCode's own two:
   * `workbenchState` is `empty` until the tree showing holds a file and `folder` once it does,
   * with `workspaceFolderCount` saying the same thing as the number VSCode counts there. A
   * seeded directory is neither — `contributes.directories` is a folder before anything has
   * connected, and an empty window is exactly what a mirror that has not connected is.
   *
   * Worked out from the tree in the render and never from an activation, which is what keeps
   * the server's markup and the first client render one thing: a key an extension could only
   * set once it was running would be a welcome the server drew and the client took away.
   */
  #windowKeys(): Record<string, string> {
    const folder = !this.workspaceEmpty;
    return {
      // An extension's own first and the workbench's over them: `workbenchState` is what this
      // window is, and no `setContext` gets to say otherwise.
      ...Object.fromEntries(this.#contextValues),
      workbenchState: folder ? "folder" : "empty",
      workspaceFolderCount: folder ? "1" : "0",
    };
  }

  /**
   * The same question the keys are written from, for the chrome that has to ask it in its own
   * words: the explorer shows its welcome exactly where `workbenchState` is `empty`, so the
   * pane and the expression cannot say different things about one tree. A seeded directory is
   * a row and not a file, which is the case the two would otherwise part company over.
   *
   * **A tree still being filled is not empty**, whatever it holds right now
   * ({@link WorkbenchBridge.filling}): the workbench was told the files are coming, so the
   * window is the folder they will make rather than the nothing it is between two frames. The
   * server is told the same thing and renders from it, which is what puts the whole bar in the
   * markup — a `when` answered off the tree alone would take Search out of it and hand it back
   * the moment a tarball landed, and a welcome for an empty workspace would be drawn over files
   * on their way in. The reader's own tree alone: a workspace an extension opened over it is
   * somebody else's and arrives when it arrives.
   */
  get workspaceEmpty(): boolean {
    const { id, fs } = this.workspace;
    if (this.#state.id !== id || this.#state.version !== fs.version) {
      this.#state = { id, version: fs.version, empty: !hasFile(fs.tree()) };
    }
    // Not cached with the rest: the flag turns off on its own turn rather than on a version.
    return this.#state.empty && !(id === "" && this.#bridge.filling?.() === true);
  }

  /**
   * What a `when` is read against: the file it is about, as VSCode names the same five things.
   * `editorLangId` is the editor's own and is set only where that file is the one showing — an
   * explorer row is a resource and no editor, which is what VSCode reads there too.
   * Everything else a VSCode expression could name is unset, which is a state VSCode has too.
   */
  #contextKeys(path: string, editor = true): Record<string, string> {
    const language = this.languageOf(path);
    const name = basename(path);
    const dot = name.lastIndexOf(".");
    return {
      // One editor group, so the file showing is the resource and the editor both.
      ...(editor && { editorLangId: language }),
      resourceLangId: language,
      resourceFilename: name,
      resourceExtname: dot > 0 ? name.slice(dot) : "",
      resourceScheme: uriOf(path).scheme,
    };
  }

  /**
   * The frame's side of a tab an extension opened for itself, if this tab is one. A lookup
   * and no more: a panel exists because something created it, where a custom editor's is
   * built on being asked for.
   */
  webviewPanel(path: string): WebviewPanelEntry | undefined {
    return this.#panelTabs.get(path);
  }

  /** As {@link closeCustomEditor} is for the other kind: the tab closing disposes the panel. */
  closeWebviewPanel(path: string): void {
    const entry = this.#panelTabs.get(path);
    if (!entry) return;
    this.#panelTabs.delete(path);
    entry.dispose();
  }

  /**
   * A tab of the extension's own. The id is the workbench's rather than a file's — nothing in
   * the tree is showing here — and it carries a scheme, so it can never be read as a path.
   */
  #createWebviewPanel(viewType: string, title: string, options?: WebviewOptions): WebviewPanel {
    const path = `webview-panel:/${++this.#opened}`;
    const entry: WebviewPanelEntry = webviewPanelEntry(
      viewType,
      title,
      () => this.#frameChange.fire(path),
      { reveal: () => this.#bridge.open(path), dispose: () => this.#bridge.close(path) },
      this.#webviewServer,
    );
    if (options) entry.panel.webview.options = options;
    this.#panelTabs.set(path, entry);
    // Nobody is going to resolve this one: the extension that opened it is what fills it, so
    // the tab waits rather than reading as a frame nothing answers for.
    entry.taken();
    this.#bridge.open(path);
    return entry.panel;
  }

  /**
   * The same tab over a page somebody else is serving ({@link CodeletApi.window}). A scheme of
   * its own, so a reader looking at a tab list can tell the two apart, and the same `#panelTabs`
   * either way: the strip, the title, the close and the disposal are a frame tab's whichever
   * kind of document it holds.
   */
  #createBrowserPanel(url: string, title: string, options?: BrowserPanelOptions): BrowserPanel {
    const path = `browser:/${++this.#opened}`;
    const entry: WebviewPanelEntry = webviewPanelEntry(
      "codelet.browser",
      title,
      () => this.#frameChange.fire(path),
      { reveal: () => this.#bridge.open(path), dispose: () => this.#bridge.close(path) },
      this.#webviewServer,
      options,
    );
    entry.setUrl(url);
    this.#panelTabs.set(path, entry);
    entry.taken();
    this.#bridge.open(path);
    return {
      get url() {
        return entry.url ?? url;
      },
      set url(next: string) {
        entry.setUrl(next);
      },
      reload: () => entry.reload(),
      reveal: () => entry.panel.reveal(),
      dispose: () => entry.panel.dispose(),
      onDidDispose: entry.panel.onDidDispose,
    };
  }

  /**
   * A tab the pane mounts a component in rather than a frame — `codelet.window.createComponentPanel`
   * and, with `terminal` for its scheme, `codelet.terminal.editor`. The same `#panelTabs` as the
   * two frames above and a scheme of its own again, so it is told apart in a tab list and can
   * never be read as a path — what differs is only what fills it, which is the workbench's own
   * tree rather than an iframe.
   *
   * The scheme is what {@link #tabInput} reads: a shell is `TabInputTerminal`, VSCode's own name
   * for the same tab, and everything else is a `TabInputWebview` under a `viewType` nobody asked
   * for and nobody can usefully read back.
   */
  #createComponentPanel(
    kind: "terminal" | "component",
    title: string,
    component: ViewComponent,
    options?: ComponentPanelOptions,
  ): ComponentPanel {
    const path = `${kind}:/${++this.#opened}`;
    const entry: WebviewPanelEntry = webviewPanelEntry(
      `codelet.${kind}`,
      title,
      () => this.#frameChange.fire(path),
      { reveal: () => this.#bridge.open(path), dispose: () => this.#bridge.close(path) },
      this.#webviewServer,
      // Neither kind has a filename to read a glyph off, and the strip would otherwise draw the
      // plain page a title nothing recognises falls back to. A shell's is the terminal's own
      // stroke and no caller's business; anything else says what it is wearing or wears that.
      { icon: kind === "terminal" ? "terminal" : options?.icon },
    );
    entry.setComponent(component);
    this.#panelTabs.set(path, entry);
    entry.taken();
    this.#bridge.open(path);
    return {
      get title() {
        return entry.title;
      },
      set title(next: string) {
        entry.panel.title = next;
      },
      reveal: () => entry.panel.reveal(),
      dispose: () => entry.panel.dispose(),
      onDidDispose: entry.panel.onDidDispose,
    };
  }

  /**
   * Whether opening that would land anywhere: a file the tree holds, or — carrying a scheme —
   * a document some provider is registered to serve. Synchronous, being the question a
   * gesture has to answer before it opens a tab; whether the provider then has that document
   * is its own answer, which {@link openDocument} asks and the tab reports.
   */
  canOpen(path: string): boolean {
    if (!isVirtual(path)) return this.#fs.stat(path) === "file";
    // A comparison is the workbench's own tab and needs nobody registered for it: what it is
    // made of is in the address, and each side answers for itself when the tab is opened.
    if (diffOf(path)) return true;
    const { scheme } = uriOf(path);
    return this.#fileSystems.has(scheme) || this.#contentProviders.has(scheme);
  }

  /**
   * Whether that tab is a comparison, and of what — the one question the shell asks of a
   * `diff:` path, and `undefined` for every other path in the workbench.
   */
  diffTab(path: string): DiffTab | undefined {
    return diffOf(path);
  }

  /**
   * Both sides of one, read. What the shell shows a diff tab out of
   * ({@link ../workbench/components/DiffEditor.tsx}) — the same call `openDocument` is for a
   * tab over one document, and it rejects the same way: a side that could not be read is a
   * comparison that would be a lie, so the tab says which and why rather than showing half of
   * it.
   *
   * A snapshot, as a served document is: the two sides are read when the tab opens and the
   * pair does not follow either file afterwards. Closing the tab and running the command again
   * is a fresh read of both.
   */
  async openDiff(path: string): Promise<{ original: string; modified: string }> {
    const tab = diffOf(path);
    if (!tab) throw new Error(`${path} is not a comparison`);
    const [original, modified] = await Promise.all([this.#side(tab.left), this.#side(tab.right)]);
    return { original, modified };
  }

  /**
   * One side of a comparison: a file of the tree read as it stands, or a document a provider
   * serves — the two `workspace.openTextDocument` answers for, which is what lets a side be
   * another extension's document, a provider's `HEAD` version of a file being exactly that.
   *
   * The served one is dropped again unless something is showing it in a tab of its own, as the
   * quick diff's original is ({@link originalText}): a base that moves per revision must not
   * pile revisions up in the cache.
   */
  async #side(uri: Uri): Promise<string> {
    const path = pathOf(uri);
    if (!isVirtual(path)) return this.#text(path) ?? "";
    const showing = this.#served.has(path);
    try {
      return await this.openDocument(uri);
    } finally {
      if (!showing && !this.#everyTab().some((tab) => tab.path === path)) this.closeDocument(path);
    }
  }

  /**
   * The text a provider serves for one document, read once and held while something is
   * showing it. Nothing of it reaches the filesystem: a provider's document is no part of the
   * tree, so the explorer, `findFiles` and a search never see one, and nothing may write to it.
   *
   * Rejects rather than answering an empty document when there is no provider for the scheme,
   * when the provider says it is not a file, or when the provider itself fails — a tab that
   * opened onto nothing at all would read as the editor breaking.
   */
  async openDocument(uri: Uri): Promise<string> {
    const path = pathOf(uri);
    const held = this.#served.get(path);
    if (held !== undefined) return held;
    // A content provider answers with the text itself, so there is no stat and no decode.
    const content = this.#contentProviders.get(uri.scheme);
    if (content) {
      const { token, done } = cancellation();
      try {
        const text = await content.provideTextDocumentContent(uri, token);
        if (text === undefined || text === null) throw new Error(`no document at ${path}`);
        this.#served.set(path, text);
        this.#syncDocuments();
        return text;
      } finally {
        done();
      }
    }
    const provider = this.#fileSystems.get(uri.scheme);
    if (!provider) throw new Error(`no provider for '${uri.scheme}:'`);
    const stat = await provider.stat(uri);
    // A bitmask: a symbolic link to a file carries `File` alongside `SymbolicLink`.
    if (!(stat.type & FileType.File)) throw new Error(`${path} is not a file`);
    const text = new TextDecoder().decode(await provider.readFile(uri));
    this.#served.set(path, text);
    // The tab was there before the text was: until this landed the host could answer nothing
    // about that path, so this is the moment its document opened.
    this.#syncDocuments();
    return text;
  }

  /**
   * What that file looked like before it was worked in — the whole of what the quick diff
   * gutter is drawn from ({@link ../workbench/components/quickDiff.ts}). The first source
   * control whose `quickDiffProvider` answers a `Uri` is the one it is drawn against, which is
   * VSCode's own reading of a workspace with two of them.
   *
   * The original is read through {@link openDocument}, the same call the diff tab makes: a
   * provider's original is a document like any other, and one already open on a `vscode.diff`
   * tab is the same read. Nothing is left held for it — a document nothing is showing is not
   * one this keeps, so a base that moves per revision does not pile revisions up in the cache.
   *
   * `undefined` is every honest way of having no gutter: no provider, no source control that
   * answers for this file, a served document — there is nothing under a patch to diff — or a
   * provider that failed, which is a bar that would be a guess.
   */
  async originalText(path: string): Promise<string | undefined> {
    if (!path || isVirtual(path)) return undefined;
    const uri = uriOf(path);
    for (const control of this.#sourceControls) {
      const provider = control.quickDiffProvider;
      if (!provider?.provideOriginalResource) continue;
      const { token, done } = cancellation();
      let original: Uri | undefined | null;
      try {
        original = await provider.provideOriginalResource(uri, token);
      } catch {
        return undefined;
      } finally {
        done();
      }
      if (!original) continue;
      const at = pathOf(original);
      const showing = this.#served.has(at);
      try {
        return await this.openDocument(original);
      } catch {
        return undefined;
      } finally {
        if (!showing && !this.#everyTab().some((tab) => tab.path === at)) this.closeDocument(at);
      }
    }
    return undefined;
  }

  /** A tab closing takes its document with it: nothing here holds one nobody is showing. */
  closeDocument(path: string): void {
    if (!this.#served.delete(path)) return;
    this.#syncDocuments();
  }

  /**
   * Whether a tab onto that document takes edits: a provider registered without VSCode's
   * `isReadonly` ({@link VSCodeApi.workspace.registerFileSystemProvider}). Synchronous and
   * asked in a render, being what says whether the editor showing it is readonly.
   */
  writesThrough(path: string): boolean {
    if (!isVirtual(path)) return false;
    const scheme = uriOf(path).scheme;
    return this.#fileSystems.has(scheme) && this.#writableSchemes.has(scheme);
  }

  /**
   * That document holds this now: the text a provider is serving, written back to it. The
   * editor's own call for a served tab, which is where the tree's `FileSystem.write` goes for
   * a file — and `workspace.fs.writeFile` over a writable scheme lands here too, so a
   * provider is asked once however the text arrived.
   *
   * Held before it is handed over, and the change fired with it: everything that reads a
   * document synchronously — a completion, a hover, a diagnostic — reads {@link #text}, and a
   * provider settling in its own time must not leave those a keystroke behind.
   */
  async writeDocument(path: string, text: string): Promise<void> {
    const uri = uriOf(path);
    const provider = this.#fileSystems.get(uri.scheme);
    if (!provider || !this.#writableSchemes.has(uri.scheme)) {
      throw new Error(`'${uri.scheme}:' is readonly`);
    }
    const before = this.#served.get(path) ?? "";
    this.#served.set(path, text);
    // The tree showing, a served document being no part of any of them: whoever opened this
    // tab is looking at it, and a workspace opened over the reader's own carries the tab.
    this.#documentChange.fire({
      workspace: this.workspace.id,
      value: { document: this.#document(path), contentChanges: contentChanges(before, text) },
    });
    await provider.writeFile(uri, encoder.encode(text), { create: true, overwrite: true });
  }

  /**
   * The one answer to what a file is written in: what it was set to, else what its name
   * says, else what its text looks like, else plain. Every reading of a language goes
   * through here — the `languageId` a provider is selected on, the grammar the editor
   * highlights with, the label the status bar shows — so the three cannot disagree.
   *
   * The table and every `contributes.languages` beside it are one answer here, which is why
   * this reads the pair rather than the module. A name neither holds is a language nonetheless,
   * rather than the file extension that is passed through for want of anything better: an
   * unknown file is plain, as VSCode has it, unless the text says otherwise.
   */
  languageOf(path: string): string {
    const chosen = this.#languages.get(path);
    if (chosen !== undefined) return chosen;
    const named = this.#known.idOf(path);
    return this.#known.has(named) ? named : (this.#guess(path) ?? "plaintext");
  }

  /**
   * Every language there is to choose, and what each is called — the built-in table and what
   * the manifests added, which is why they are asked of the host rather than of the module
   * that holds the table ({@link ./api/languages.ts | ContributedLanguages}). What the footer
   * shows and what its picker lists.
   */
  languageIds(): string[] {
    return this.#known.ids();
  }

  languageLabel(id: string): string {
    return this.#known.labelOf(id);
  }

  /**
   * Set the language of a file, or hand it back to its name with no id at all. What reads it
   * hears through {@link onDidChangeLanguage}; an extension hears the document change, which
   * is what carries the new id to a language server.
   */
  setLanguage(path: string, languageId?: string): void {
    const before = this.languageOf(path);
    if (languageId === undefined) this.#languages.delete(path);
    else this.#languages.set(path, languageId);
    if (this.languageOf(path) === before) return;
    // The other half of the same match: a selector naming a language follows the file's own.
    this.#languageStatusChanged();
    this.#languageChange.fire(path);
    if (this.#text(path) !== undefined) {
      // Nothing of the text moved: what changed is what it is read as.
      this.#documentChange.fire({
        workspace: this.workspace.id,
        value: { document: this.#document(path), contentChanges: [] },
      });
    }
  }

  /**
   * What every collection has to say about one file, in the order they were created. Empty
   * for all but the file an editor is showing, which is the only one that ever asks — that
   * being why the tree defaults to the one showing, as everything else the shell reads does.
   */
  diagnostics(path: string, tree: Workspace = this.workspace): readonly Diagnostic[] {
    const found: Diagnostic[] = [];
    for (const entry of this.#collections) found.push(...(entry.entries(tree.id)?.get(path) ?? []));
    return found;
  }

  /**
   * What every decoration type has to say about one file, in the order the types were created,
   * which is the order they are drawn in. Empty for all but a file something decorated.
   */
  editorDecorations(path: string): readonly EditorDecoration[] {
    const held = this.#decorated.get(path);
    if (!held) return [];
    const found: EditorDecoration[] = [];
    for (const [key, options] of this.#decorationTypes) {
      const ranges = held.get(key);
      if (ranges) found.push({ key, options, ranges });
    }
    return found;
  }

  /**
   * `TextEditor.setDecorations`, reached through the editor the extension is holding — which
   * is what knows the path. Replacing rather than adding, as VSCode's is, and no ranges is
   * the type taken off this file.
   */
  #setEditorDecorations(
    path: string,
    type: TextEditorDecorationType,
    ranges: readonly Range[],
  ): void {
    // A disposed type draws nothing rather than coming back with its ranges: nothing holds
    // its appearance any more, so there would be nothing to draw them in.
    if (!this.#decorationTypes.has(type.key)) return;
    const held = this.#decorated.get(path) ?? new Map<string, readonly Range[]>();
    if (ranges.length === 0) held.delete(type.key);
    else held.set(type.key, [...ranges]);
    if (held.size === 0) this.#decorated.delete(path);
    else this.#decorated.set(path, held);
    this.#editorDecorationChange.fire(path);
  }

  /**
   * The same, for the whole workspace: every file some collection has something to say about,
   * in path order, each file's own in the order the collections were created. What the
   * Problems panel is, and the one read no editor could stand in for — a file with nothing
   * open on it is exactly the one nothing else would show.
   *
   * A file every collection has since emptied is left out rather than listed with no rows:
   * `set(uri, [])` is a server saying nothing is wrong here, which is nothing to report.
   */
  allDiagnostics(
    tree: Workspace = this.workspace,
  ): [path: string, diagnostics: readonly Diagnostic[]][] {
    const byPath = new Map<string, Diagnostic[]>();
    for (const entry of this.#collections) {
      for (const [path, found] of entry.entries(tree.id) ?? []) {
        if (found.length === 0) continue;
        const held = byPath.get(path);
        if (held) held.push(...found);
        else byPath.set(path, [...found]);
      }
    }
    return [...byPath].sort(([a], [b]) => a.localeCompare(b));
  }

  /**
   * What a row wears beside a file's name. Synchronous, since that is how a row renders: a
   * provider answering outright is answered here, and one answering with a promise leaves the
   * row plain until it settles and {@link onDidChangeFileDecorations} asks for it again.
   *
   * A directory has none of its own — it takes the colour of a decoration under it that asked
   * to propagate, from among the paths a provider has already answered for. Which is why an
   * extension fires the event with the files it changed, as VSCode's own documentation says
   * to: a child nobody has unfolded onto is a row nothing would otherwise ask about.
   */
  decorationOf(path: string): FileDecoration | undefined {
    if (!this.#decorations.has(path)) this.#decorate(path);
    return this.#decorations.get(path) ?? this.#propagatedTo(path);
  }

  /** The first answer there is; a promise only where nothing was answered outright. */
  #decorate(path: string): void {
    const uri = uriOf(path);
    const { token, done } = cancellation();
    let answer: FileDecoration | undefined;
    const waiting: PromiseLike<FileDecoration | null | undefined>[] = [];
    for (const provider of this.#decorators) {
      let result: ProviderResult<FileDecoration>;
      // A provider that throws decorates nothing, rather than leaving the tree unrendered.
      try {
        result = provider.provideFileDecoration(uri, token);
      } catch {
        continue;
      }
      if (isThenable(result)) waiting.push(result);
      else if (result) {
        answer = result;
        break;
      }
    }
    done();
    this.#decorations.set(path, answer);
    if (answer || waiting.length === 0) return;
    void Promise.all(waiting.map((held) => Promise.resolve(held).catch(() => undefined))).then(
      (settled) => {
        const late = settled.find(Boolean);
        // Nothing to report is the answer the row is already showing, and a path dropped in
        // the meantime is one nothing is asking about.
        if (!late || !this.#decorations.has(path)) return;
        this.#decorations.set(path, late);
        this.#decorationChange.fire();
      },
    );
  }

  /** The colour a directory takes from a child. The badge stays the file's own. */
  #propagatedTo(path: string): FileDecoration | undefined {
    for (const [at, decoration] of this.#decorations) {
      if (!decoration?.propagate || at === path || !isInside(path, at)) continue;
      return new FileDecoration(undefined, decoration.tooltip, decoration.color);
    }
    return undefined;
  }

  /**
   * What a provider says has changed, or everything it has ever answered for when it says
   * nothing. Asked again here rather than left to the next render: a decoration that only
   * ever propagates upwards belongs to a row that may be folded away.
   */
  #refreshDecorations(uris?: Uri | Uri[]): void {
    const paths =
      uris === undefined
        ? [...this.#decorations.keys()]
        : (Array.isArray(uris) ? uris : [uris]).map(pathOf);
    for (const path of paths) this.#decorations.delete(path);
    for (const path of paths) this.#decorate(path);
    this.#decorationChange.fire();
  }

  /**
   * What the status bar shows: the left group then the right, higher priority ahead within
   * each, as VSCode orders them. Ties keep the order they were created in.
   */
  statusBarItems(): readonly StatusBarItem[] {
    return [...this.#statusItems]
      .filter((entry) => entry.visible)
      .map((entry) => entry.item)
      .sort((a, b) => a.alignment - b.alignment || (b.priority ?? 0) - (a.priority ?? 0));
  }

  /**
   * And the language's own: the items whose selector matches the document showing, loudest
   * first so a server that failed is not behind a version number. No editor is none of them —
   * an item is about a file, and there is no file.
   */
  languageStatusItems(): readonly LanguageStatusItem[] {
    if (this.#languageStatus.size === 0) return [];
    const document = this.#editor?.document;
    if (!document) return [];
    return [...this.#languageStatus]
      .filter((item) => score(item.selector, document) > 0)
      .sort((a, b) => b.severity - a.severity);
  }

  /** What the bar shows is worked out per read, so anything moving the match repaints it. */
  #languageStatusChanged(): void {
    if (this.#languageStatus.size > 0) this.#statusChange.fire();
  }

  /**
   * One item, in the bar from the moment it is made and held until it is disposed. The seven
   * writable members go through accessors the way a status bar item's six do, so an extension
   * setting text repaints and nothing else has to be told.
   */
  #languageStatusItem(id: string, selector: DocumentSelector): LanguageStatusItem {
    const held: Record<string, unknown> = {
      selector,
      severity: LanguageStatusSeverity.Information,
      text: "",
      busy: false,
    };
    const item = {
      id,
      dispose: () => {
        if (this.#languageStatus.delete(item as LanguageStatusItem)) this.#statusChange.fire();
      },
    } satisfies Pick<LanguageStatusItem, "id" | "dispose">;
    for (const key of LANGUAGE_STATUS_WRITTEN) {
      Object.defineProperty(item, key, {
        enumerable: true,
        get: () => held[key],
        set: (next: unknown) => {
          if (next === held[key]) return;
          held[key] = next;
          this.#statusChange.fire();
        },
      });
    }
    this.#languageStatus.add(item as LanguageStatusItem);
    this.#statusChange.fire();
    return item as LanguageStatusItem;
  }

  /**
   * One item in the bar, held until it is disposed. Shared by `createStatusBarItem` and the
   * `setStatusBarMessage` that is sugar over it — the list is the same list either way.
   */
  #statusBarItem(id: string, alignment: StatusBarAlignment, priority?: number): StatusBarItem {
    const entry: ReturnType<typeof statusBarItem> = statusBarItem(
      id,
      alignment,
      priority,
      () => this.#statusChange.fire(),
      () => this.#statusItems.delete(entry),
    );
    this.#statusItems.add(entry);
    return entry.item;
  }

  /**
   * Everything running, oldest first — which is the order the footer would show them in, and
   * the order the corner stacks them. One list for both ends: `location` is what each of them
   * reads its own out by ({@link ../workbench/components/Notifications.tsx}).
   */
  progress(): readonly ProgressEntry[] {
    return [...this.#progress.values()].map(({ entry }) => entry);
  }

  /**
   * `window.withProgress`, and the workbench's own way in as well — the drop into the
   * explorer is not an extension and still has something to say while it works, and two
   * registries would be two spinners in one footer.
   *
   * The entry is gone whichever way the task settles, the failure being the caller's to
   * report: a line that stayed behind after a throw would be a workbench that looks busy
   * forever, which is worse than one that says nothing.
   */
  async withProgress<R>(
    options: ProgressOptions,
    task: (progress: Progress<ProgressStep>, token: CancellationToken) => PromiseLike<R>,
  ): Promise<R> {
    const id = ++this.#lastProgress;
    // `percent` stays absent until something says otherwise: a bar drawn at nought and a bar
    // nobody is filling look the same, and only one of them is honest.
    const cancel = new CancellationTokenSource();
    const entry: ProgressEntry = {
      id,
      // The corner is asked for by name and everything else is the footer. Which is a rule
      // rather than a read because the enum an installed archive is handed carries VSCode's
      // third ({@link ./vsix/shim.ts}), and there is no SCM view here to badge — a line at the
      // foot is where something running with nowhere of its own to be belongs, and a task drawn
      // nowhere at all is a workbench that looks idle while it works.
      location:
        options.location === ProgressLocation.Notification
          ? ProgressLocation.Notification
          : ProgressLocation.Window,
      title: options.title,
      cancellable: options.cancellable,
    };
    this.#progress.set(id, { entry, cancel });
    this.#progressChange.fire();
    try {
      return await task(
        {
          report: ({ message, increment }) => {
            const running = this.#progress.get(id);
            if (!running) return;
            const held = running.entry;
            const percent =
              increment === undefined
                ? held.percent
                : Math.min(100, Math.max(0, (held.percent ?? 0) + increment));
            running.entry = { ...held, message: message ?? held.message, percent };
            this.#progressChange.fire();
          },
        },
        cancel.token,
      );
    } finally {
      this.#progress.delete(id);
      cancel.dispose();
      this.#progressChange.fire();
    }
  }

  /**
   * The reader pressed the close on a card. The token fires and the card stays: what is still
   * running is the task's to end, and a card taken away under a task still working would be
   * the workbench answering a question it did not ask. Cancelling twice is once, the source's
   * own rule.
   */
  cancelProgress(id: number): void {
    this.#progress.get(id)?.cancel.cancel();
  }

  /** Everything the reader has not answered, oldest first — the order the stack draws them. */
  notifications(): readonly Notification[] {
    return [...this.#notifications.values()].map(({ entry }) => entry);
  }

  /**
   * `window.showInformationMessage` and its two siblings. The queue is the host's rather than
   * the shell's for the reason the progress list is: a toast has to outlive whatever the
   * chrome does with it — a re-render, a theme, a workbench remounted around the same host —
   * and the promise is settled once, by the reader or by {@link closeNotification}.
   *
   * `owner` is who to settle it for: an extension stopped with a notification still up would
   * otherwise leave a call open that nothing left running could ever answer.
   *
   * **An information toast carrying no buttons takes itself away** ({@link NOTIFIED_MS}), as
   * VSCode's does and for VSCode's reason: there is nothing there to answer. A card with items
   * is a question and stays until the reader has answered it, and a warning or an error stays
   * because what it says is not something to have missed. The timer is here rather than in the
   * chrome so the promise settles on the same clock whether or not anything is drawing it.
   *
   * **A modal is the same call and the same queue**, drawn as a dialog rather than a card
   * ({@link ../workbench/components/Notifications.tsx}). Nothing about it is on a clock: a
   * question that took itself away would be one answered by whoever was not looking.
   */
  #notify(
    severity: MessageSeverity,
    message: string,
    items: readonly string[],
    owner?: Extension,
    options?: MessageOptions,
  ): Promise<string | undefined> {
    const id = ++this.#lastNotification;
    return new Promise((resolve) => {
      this.#notifications.set(id, {
        entry: { id, severity, message, items, modal: options?.modal, detail: options?.detail },
        owner,
        answer: resolve,
      });
      if (severity === "info" && items.length === 0 && !options?.modal) {
        setTimeout(() => this.closeNotification(id), NOTIFIED_MS);
      }
      this.#notificationChange.fire();
    });
  }

  /**
   * The reader answered that one — the item clicked, or nothing for the close and every other
   * way out, which is what VSCode answers a dismissed notification with. Answering one that
   * has already gone is nothing: a second click on a button whose toast is on its way out.
   */
  closeNotification(id: number, item?: string): void {
    const held = this.#notifications.get(id);
    if (!held) return;
    this.#notifications.delete(id);
    held.answer(item);
    this.#notificationChange.fire();
  }

  /** Everything one extension raised, or everything at all, answered with nothing. */
  #closeNotifications(owner?: Extension): void {
    let closed = false;
    for (const [id, held] of this.#notifications) {
      if (owner && held.owner !== owner) continue;
      this.#notifications.delete(id);
      held.answer(undefined);
      closed = true;
    }
    if (closed) this.#notificationChange.fire();
  }

  /**
   * What the palette lists: every command a manifest declared and its extension went on to
   * register, minus whatever `commandPalette` took out of it. One declared and never registered
   * is left out rather than listed as a dead row.
   */
  commands(): CommandContribution[] {
    const hidden = this.#hiddenFromPalette();
    return [...this.#contributed.values()].filter(
      ({ command }) => this.#commands.has(command) && !hidden.has(command),
    );
  }

  /** The palette's own place, read on the open rather than held: `setContext` is exactly the
   * thing a `commandPalette` item is written against ({@link ./host/menus.ts}). */
  #hiddenFromPalette(): Set<string> {
    return this.#menus.hiddenFromPalette(this.#editor && pathOf(this.#editor.document.uri));
  }

  /**
   * What the workbench asks about a language, which is {@link LanguageFeatures} under the
   * names its callers already hold. The registries, the rules and the reasons are there
   * ({@link ./host/languages.ts}); the run below is only the host being one object.
   */
  answers(path: string, kind: AskKind = "definition"): boolean {
    return this.#lang.answers(path, kind);
  }

  goTo(
    path: string,
    position: Position,
    signal?: AbortSignal,
    kind: GoToKind = "definition",
  ): Promise<Location | undefined> {
    return this.#lang.goTo(path, position, signal, kind);
  }

  referencesAt(path: string, position: Position, signal?: AbortSignal): Promise<Location[]> {
    return this.#lang.referencesAt(path, position, signal);
  }

  canShowLocations(): boolean {
    return this.#lang.canShowLocations();
  }

  showLocations(title: string, locations: readonly Location[]): void {
    this.#lang.showLocations(title, locations);
  }

  documentSymbols(path: string, signal?: AbortSignal): Promise<DocumentSymbol[]> {
    return this.#lang.documentSymbols(path, signal);
  }

  workspaceSymbols(query: string, signal?: AbortSignal): Promise<SymbolInformation[]> {
    return this.#lang.workspaceSymbols(query, signal);
  }

  hoverAt(path: string, position: Position, signal?: AbortSignal): Promise<Hover | undefined> {
    return this.#lang.hoverAt(path, position, signal);
  }

  documentHighlightsAt(
    path: string,
    position: Position,
    signal?: AbortSignal,
  ): Promise<readonly DocumentHighlight[]> {
    return this.#lang.documentHighlightsAt(path, position, signal);
  }

  foldingRanges(path: string, signal?: AbortSignal): Promise<readonly FoldingRange[]> {
    return this.#lang.foldingRanges(path, signal);
  }

  inlayHintsAt(path: string, range: Range, signal?: AbortSignal): Promise<readonly InlayHint[]> {
    return this.#lang.inlayHintsAt(path, range, signal);
  }

  resolveInlayHint(hint: InlayHint, signal?: AbortSignal): Promise<InlayHint> {
    return this.#lang.resolveInlayHint(hint, signal);
  }

  codeLenses(path: string, signal?: AbortSignal): Promise<readonly CodeLens[]> {
    return this.#lang.codeLenses(path, signal);
  }

  runCodeLens(lens: CodeLens): void {
    this.#lang.runCodeLens(lens);
  }

  documentLinks(path: string, signal?: AbortSignal): Promise<readonly DocumentLink[]> {
    return this.#lang.documentLinks(path, signal);
  }

  openLink(link: DocumentLink, signal?: AbortSignal): Promise<boolean> {
    return this.#lang.openLink(link, signal);
  }

  /**
   * Where a link resolved to, opened the one way it can be: a tab where the workbench can
   * reach it, and a second window where it is somebody else's page — the same call
   * `env.openExternal` is.
   */
  async #follow(target: Uri): Promise<boolean> {
    const path = pathOf(target);
    if (!this.canOpen(path)) return !!globalThis.open?.(target.toString(), "_blank");
    if (isVirtual(path)) await this.openDocument(target);
    this.#bridge.open(path, undefined, true);
    return true;
  }

  documentColors(path: string, signal?: AbortSignal): Promise<readonly ColorInformation[]> {
    return this.#lang.documentColors(path, signal);
  }

  pickColor(
    path: string,
    found: ColorInformation,
    color: Color,
    signal?: AbortSignal,
  ): Promise<boolean> {
    return this.#lang.pickColor(path, found, color, signal);
  }

  selectionRangesAt(
    path: string,
    position: Position,
    signal?: AbortSignal,
  ): Promise<readonly Range[]> {
    return this.#lang.selectionRangesAt(path, position, signal);
  }

  onTypeFormat(
    path: string,
    position: Position,
    ch: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    return this.#lang.onTypeFormat(path, position, ch, signal);
  }

  onTypeFormattingTriggers(path: string): readonly string[] {
    return this.#lang.onTypeFormattingTriggers(path);
  }

  wantsTransfer(path: string, kind: "paste" | "drop", mimes: readonly string[]): boolean {
    return this.#lang.wantsTransfer(path, kind, mimes);
  }

  pasteEdit(
    path: string,
    ranges: readonly Range[],
    transfer: DataTransfer,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    return this.#lang.pasteEdit(path, ranges, transfer, signal);
  }

  dropEdit(
    path: string,
    position: Position,
    transfer: DataTransfer,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    return this.#lang.dropEdit(path, position, transfer, signal);
  }

  completionsAt(
    path: string,
    position: Position,
    context: CompletionContext,
    signal?: AbortSignal,
  ): Promise<{ items: CompletionItem[]; incomplete: boolean }> {
    return this.#lang.completionsAt(path, position, context, signal);
  }

  resolveCompletion(item: CompletionItem, signal?: AbortSignal): Promise<CompletionItem> {
    return this.#lang.resolveCompletion(item, signal);
  }

  completionTriggers(path: string): readonly string[] {
    return this.#lang.completionTriggers(path);
  }

  signatureHelpAt(
    path: string,
    position: Position,
    context: SignatureHelpContext,
    signal?: AbortSignal,
  ): Promise<SignatureHelp | undefined> {
    return this.#lang.signatureHelpAt(path, position, context, signal);
  }

  signatureTriggers(path: string): readonly string[] {
    return this.#lang.signatureTriggers(path);
  }

  format(path: string, range?: Range, signal?: AbortSignal): Promise<boolean> {
    return this.#lang.format(path, range, signal);
  }

  rename(path: string, position: Position, signal?: AbortSignal): Promise<boolean> {
    return this.#lang.rename(path, position, signal);
  }

  codeActionsAt(path: string, range: Range, signal?: AbortSignal): Promise<CodeAction[]> {
    return this.#lang.codeActionsAt(path, range, signal);
  }

  codeAction(path: string, range: Range, signal?: AbortSignal): Promise<boolean> {
    return this.#lang.codeAction(path, range, signal);
  }

  /**
   * Whatever the edit turns out to be, applied: the same path `workspace.applyEdit` takes, so a
   * format and a rename land in the view showing as one transaction and `Mod-Z` undoes the
   * gesture rather than a piece of it.
   *
   * Answers whether anything was written. An edit that cannot be applied — a resource the tree
   * does not hold, two spans that overlap — is refused whole rather than half-applied, and a
   * gesture is what the reader made rather than a call anything could report an error to.
   */
  #applied(edit: WorkspaceEdit): boolean {
    try {
      return this.#applyEdit(this.workspace, edit);
    } catch {
      return false;
    }
  }

  /** Present only for a view whose manifest asked for a filter box. */
  filter(viewId: string): ViewFilter | undefined {
    return this.#filters.get(viewId)?.filter;
  }

  /** Present only for a view whose manifest asked for a dropdown, and on an option of its own. */
  select(viewId: string): ViewSelect | undefined {
    return this.#selects.get(viewId)?.filter;
  }

  /** The workbench's half of `select`. */
  setSelect(viewId: string, value: string): void {
    this.#selects.get(viewId)?.set(value);
  }

  /** The workbench's half of `filter`. A view without one ignores it. */
  setFilter(viewId: string, value: string): void {
    this.#filters.get(viewId)?.set(value);
  }

  /**
   * The explorer unfolded that directory. Fired on the way open only — a fold is nothing an
   * extension filling a level at a time could act on, and nothing it should undo.
   */
  expandDirectory(path: string): void {
    this.#directoryExpand.fire(path);
  }

  /** The shell says which file is showing; `window.activeTextEditor` is derived from it. */
  setActiveEditor(path: string | undefined, cursor?: Cursor): void {
    // Written rather than moved through `setEditorSelection`: there is no editor to name in a
    // selection event until the line below builds one, and a tab switch is not a caret moving
    // in an editor — it is `onDidChangeActiveTextEditor`, which carries the new editor and the
    // selection it is already reading.
    this.#selection = selectionOf(cursor);
    this.#editor = path && this.#text(path) !== undefined ? this.#textEditor(path) : undefined;
    // A language status item is about the file showing, so the tab switch is what moves it.
    this.#languageStatusChanged();
    this.#activeChange.fire(this.#editor);
  }

  /**
   * And what the whole of it is painted in — `window.activeColorTheme`. The seam {@link setTabs}
   * is: the shell pushes what only it holds, and it pushes this before `activate()` runs, so an
   * extension reading the theme from inside its own `activate` reads the one showing.
   *
   * The `Theme` goes no further than its `dark` flag. What VSCode hands over is a kind and
   * nothing else — its palette is a table of ids a theme file registered colours against, where
   * a codelet theme is an object a host passed in — so a kind is the whole of what there is to
   * say, and a light theme swapped for another light one fires nothing.
   */
  setTheme(theme: Theme): void {
    const kind = theme.dark ? ColorThemeKind.Dark : ColorThemeKind.Light;
    if (kind === this.#colorTheme.kind) return;
    this.#colorTheme = { kind };
    this.#themeChange.fire(this.#colorTheme);
  }

  /**
   * And what is open around it, in the order the strip draws them — `window.tabGroups`, which
   * is the whole of what an extension can read the strip through. The tree showing, as the
   * active editor is: a workspace opened over the reader's own brings its own tabs with it.
   *
   * What each tab is *showing* is worked out here rather than said: which files a manifest
   * claimed and which tabs are frames are the host's own registries, so the shell says what
   * only it knows — the order, the reader's choices, and the unsaved marks.
   */
  setTabs(open: readonly OpenGroup[]): void {
    const before = this.#openGroups;
    this.#openGroups = open;
    const opened: Tab[] = [];
    const changed: Tab[] = [];
    const closed: Tab[] = [];
    const groupsOpened: TabGroup[] = [];
    const groupsChanged: TabGroup[] = [];
    const groupsClosed: TabGroup[] = [];
    for (const group of open) {
      const held = before.find((one) => one.id === group.id);
      if (!held) groupsOpened.push(this.#tabGroup(group.id));
      // What a `TabGroup` reads is which tab it is showing and whether the reader is in it, so
      // those two are the whole of what can change about one that stayed.
      else if (
        !!held.active !== !!group.active ||
        held.tabs.find((one) => one.active)?.path !== group.tabs.find((one) => one.active)?.path
      ) {
        groupsChanged.push(this.#tabGroup(group.id));
      }
      // Which frame the reader is working in — `WebviewPanel.active`, which is `visible` and
      // this. The pane itself never decides: it is drawing its own tab either way, and whether
      // it is the pane with the reader is one question with one answer, which is this.
      const editor = `${this.workspace.id}:${group.id}`;
      for (const one of group.tabs) {
        const frame = this.#frames.get(editor)?.get(one.path) ?? this.#panelTabs.get(one.path);
        frame?.setActive(Boolean(group.active && one.active));
        const was = held?.tabs.find((tab) => tab.path === one.path);
        if (!was) opened.push(this.#tab(group.id, one.path));
        else if (!sameTab(was, one)) changed.push(this.#tab(group.id, one.path));
      }
    }
    for (const group of before) {
      const now = open.find((one) => one.id === group.id);
      const held = this.#tabs.get(group.id);
      for (const one of group.tabs) {
        if (now?.tabs.some((tab) => tab.path === one.path)) continue;
        const tab = held?.get(one.path);
        if (!tab) continue;
        // Handed over before it is forgotten: a listener reading `input` off a tab this had
        // already dropped would be asking about a path nothing here holds any more.
        closed.push(tab);
        held?.delete(one.path);
      }
      // A group that has gone takes its tabs with it, every one of them already closed above.
      if (now) continue;
      const gone = this.#groups.get(group.id);
      if (gone) groupsClosed.push(gone);
      this.#groups.delete(group.id);
      this.#tabs.delete(group.id);
    }
    this.#syncDocuments();
    if (groupsOpened.length || groupsClosed.length || groupsChanged.length) {
      this.#tabGroupChange.fire({
        opened: groupsOpened,
        closed: groupsClosed,
        changed: groupsChanged,
      });
    }
    if (!opened.length && !closed.length && !changed.length) return;
    this.#tabChange.fire({ opened, closed, changed });
  }

  /** Every open tab of every group, in the order the strips are drawn. A file showing in two
   * panes is here twice — everything reading this asks about the path rather than the tab, so
   * the first answer is the answer. */
  #everyTab(): readonly OpenTab[] {
    return this.#openGroups.flatMap((one) => one.tabs);
  }

  /**
   * The same strip said as documents — `workspace.textDocuments` and the two events either side
   * of it. A tab is a document where the host can answer for its text: a file of the tree's, or
   * one a provider has served, which is the same question {@link setActiveEditor} asks. A frame
   * is neither, so a panel an extension opened is no document and never was one.
   *
   * Read whenever the strip moves and whenever a served document lands, that read being a tab
   * that opened before there was anything behind it. The tree is compared by identity rather
   * than the paths alone: a workspace opened over the reader's own with the same file open is
   * that document closed and another one opened, not a tab that stayed put.
   */
  #syncDocuments(): void {
    const tree = this.workspace;
    const held = this.#documents;
    // Deduped: a file open in two panes is two tabs and one document, and `textDocuments`
    // is the documents.
    const paths = [...new Set(this.#everyTab().map(({ path }) => path))].filter(
      (path) => this.#text(path, tree) !== undefined,
    );
    const same = held?.tree === tree;
    this.#documents = { tree, paths };
    if (held) {
      for (const path of held.paths) {
        if (same && paths.includes(path)) continue;
        // Handed over before it is forgotten, as a closed `Tab` is: what a listener reads off
        // the document is what the file held when the tab went.
        this.#documentClose.fire({
          workspace: held.tree.id,
          value: this.#document(path, held.tree),
        });
      }
    }
    for (const path of paths) {
      if (same && held?.paths.includes(path)) continue;
      this.#documentOpen.fire({ workspace: tree.id, value: this.#document(path, tree) });
    }
  }

  /** One group and the tabs in it — both read through rather than rebuilt, so an extension
   * holding a `Tab` is holding the tab and not a copy of how it looked. */
  #tabGroup(id: string): TabGroup {
    const made = this.#groups.get(id);
    if (made) return made;
    const of = () => this.#openGroups.find((one) => one.id === id);
    const tabs = () => (of()?.tabs ?? []).map((one) => this.#tab(id, one.path));
    const group: TabGroup = {
      get isActive() {
        return of()?.active ?? false;
      },
      get tabs() {
        return tabs();
      },
      get activeTab() {
        return tabs().find((tab) => tab.isActive);
      },
    };
    // A group nothing holds any more is not put in the table: a closed `Tab` handed to a
    // listener can still be asked which group it was in, and the answer is an empty group
    // rather than an entry that outlives the pane.
    if (of()) this.#groups.set(id, group);
    return group;
  }

  /** The group the reader is in, which every gesture naming none is about. The first group is
   * the answer before the shell has said — it is the one every tree starts with. */
  #activeGroup(): TabGroup {
    const active = this.#openGroups.find((one) => one.active) ?? this.#openGroups[0];
    return this.#tabGroup(active?.id ?? "");
  }

  #tab(group: string, path: string): Tab {
    let strip = this.#tabs.get(group);
    if (!strip) this.#tabs.set(group, (strip = new Map()));
    const held = strip.get(path);
    if (held) return held;
    /** What the shell last said about this tab. A closed one is no longer in the list and
     * reads as none of the three, which is what a tab that is gone is. */
    const of = () =>
      this.#openGroups.find((one) => one.id === group)?.tabs.find((one) => one.path === path);
    const label = () => this.webviewPanel(path)?.title ?? basename(uriOf(path).path);
    const inGroup = () => this.#tabGroup(group);
    const input = () => this.#tabInput(path);
    const tab: Tab = {
      // A panel is named by whoever opened it; everything else by the file it is showing.
      get label() {
        return label();
      },
      get group() {
        return inGroup();
      },
      get input() {
        return input();
      },
      get isActive() {
        return of()?.active ?? false;
      },
      get isDirty() {
        return of()?.dirty ?? false;
      },
      get isPreview() {
        return of()?.preview ?? false;
      },
      // No tab here is: the strip has no pin.
      isPinned: false,
    };
    strip.set(path, tab);
    return tab;
  }

  /**
   * What that tab is showing. Read per access rather than held: an extension that starts
   * while its file is open is a document that becomes a frame, and a tab reopened as text —
   * "Reopen Editor With…" — is the same file read the other way.
   */
  #tabInput(path: string): TabInput {
    const panel = this.webviewPanel(path);
    // A tab the pane draws rather than frames is a shell where the scheme says so
    // ({@link CodeletApi.terminal.editor}), which is VSCode's own name for that tab and the one
    // thing an extension reading this could tell from a `viewType` it has no way to know. Every
    // other component tab ({@link CodeletApi.window.createComponentPanel}) is a webview to
    // whoever is reading tabs: an extension opened it and fills it itself, which is the whole of
    // what the answer says either way.
    if (panel) {
      return panel.component && path.startsWith("terminal:")
        ? new TabInputTerminal()
        : new TabInputWebview(panel.panel.viewType);
    }
    // Before the claim below, which never answers for a path carrying a scheme anyway: a
    // comparison is what its address says it is and nothing may take the tab from it.
    const diff = diffOf(path);
    if (diff) return new TabInputTextDiff(diff.left, diff.right);
    const uri = uriOf(path);
    const claimed = this.#everyTab().find((one) => one.path === path)?.asText
      ? undefined
      : this.customEditorOf(path);
    return claimed ? new TabInputCustom(uri, claimed.viewType) : new TabInputText(uri);
  }

  /**
   * The caret moved in it — `window.onDidChangeTextEditorSelection`, and only where there is
   * an editor for the event to name. Deduped on the selection itself: the shell writes this
   * on every cursor change and the same one arriving twice is not a move.
   */
  setEditorSelection(cursor: Cursor | undefined): void {
    const next = selectionOf(cursor);
    const before = this.#selection;
    if (next.anchor.isEqual(before.anchor) && next.active.isEqual(before.active)) return;
    this.#selection = next;
    const textEditor = this.#editor;
    if (textEditor) this.#selectionChange.fire({ textEditor, selections: [next] });
  }

  /**
   * The reader saved: the two events, and the write between them. A file with nothing unsaved
   * still saves — the mark on a tab says what changed since the last one, not what may be saved
   * again — and there the write is simply a buffer that was not there. Nothing a provider
   * served is one, `fs` never having heard of it.
   *
   * Two events in order, and the write belongs between them: `onWillSaveTextDocument` first,
   * whose listeners may hand over edits — format on save being the case — and
   * `onDidSaveTextDocument` once those are in the file. So this answers a promise the shell
   * awaits before it puts the buffer in the tree, which is what makes what a formatter left the
   * text that saves rather than the text it was handed.
   *
   * The tree showing unless a caller names another, which is what `workspace.save` does: a save
   * an extension asked for happens in that extension's own tree, and an extension pinned home
   * hears nothing of a save in a visitor's workspace either way.
   */
  async saveDocument(path: string, tree?: string): Promise<void> {
    const workspace = tree === undefined ? this.workspace : this.#workspaceOf(tree);
    if (!workspace || workspace.fs.stat(path) !== "file") return;
    await this.#willSave(workspace, path);
    // Read again: the document that saved is the one the edits above left, and the tree may
    // have lost the file while a listener was thinking about it.
    if (workspace.fs.stat(path) !== "file") return;
    // The write, and the only one there is. Here rather than in the shell so it lands between
    // the two events: a listener on `onDidSaveTextDocument` reads the file and finds what it
    // was told saved, where a commit made after the fire would have it read the text before
    // this save — `codelet/extensions/remote` pushing what the reader saved is the case.
    //
    // The tree first and the buffer after it, never the other way. The write is heard while the
    // buffer is still over the file, which is what tells {@link #changed} it is a save being
    // written rather than an edit being made ({@link ../workbench/buffers.ts | commit}).
    const text = this.#bridge.buffers.get(workspace.id, path);
    if (text !== undefined) workspace.fs.write(path, text);
    this.#bridge.buffers.commit(workspace.id, path);
    this.#documentSave.fire({ workspace: workspace.id, value: this.#document(path, workspace) });
  }

  /**
   * The moment before the mark. Every listener is called once and synchronously, as VSCode
   * calls them, and `waitUntil` is the only way one asks for longer — a call after the listener
   * has returned is refused, there being nothing left to wait for it. What each resolves with
   * is applied in the order they subscribed, so the second formatter is looking at what the
   * first one left; anything it throws or times out on is that listener doing nothing.
   */
  async #willSave(workspace: Workspace, path: string): Promise<void> {
    const waiting: Promise<readonly TextEdit[]>[] = [];
    let inside = true;
    const event: TextDocumentWillSaveEvent = {
      document: this.#document(path, workspace),
      // The only reason there is: a workbench has no auto-save to delay a save and no window
      // for it to lose the focus of.
      reason: TextDocumentSaveReason.Manual,
      waitUntil: (thenable) => {
        if (!inside) return;
        waiting.push(
          Promise.race([
            Promise.resolve(thenable),
            // A listener that never resolves is a save that never happens: VSCode caps this at
            // a second and a half, and so does this.
            new Promise<readonly TextEdit[]>((resolve) => setTimeout(() => resolve([]), 1500)),
          ]).catch(() => []),
        );
      },
    };
    try {
      this.#documentWillSave.fire({ workspace: workspace.id, value: event });
    } catch {
      // A listener that threw where it stands is one that said nothing: the save is the
      // reader's and goes on, where a throw out of here is a tab that never drops its dot.
    }
    inside = false;
    for (const promised of waiting) {
      const edits = await promised;
      // Anything but a list of edits is the other call VSCode declares — a save waiting on
      // work that changes no text — which is a wait and nothing to apply.
      if (!Array.isArray(edits) || edits.length === 0) continue;
      const edit = new WorkspaceEdit();
      // Applied one list at a time rather than gathered: each is in the coordinates of the
      // document as that listener read it, which is what the one before it has just left.
      edit.set(uriOf(path), edits);
      this.#applied(edit);
    }
  }

  /**
   * The moment before a file operation, and the three calls the workbench makes it through:
   * `onWillCreateFiles` and the two beside it, whose listeners may hand over a `WorkspaceEdit`
   * that is in the tree before the operation happens — a language server fixing the imports of
   * a file the reader is moving being the whole reason the trio exists.
   *
   * Awaited by the caller, so the gesture itself is what waits. The tree showing: these are the
   * reader's own gestures, and an extension pinned home hears nothing of one made in a
   * visitor's workspace.
   */
  willCreateFiles(paths: readonly string[]): Promise<void> {
    return this.#willCreate(this.workspace, paths.map(uriOf));
  }

  willDeleteFiles(paths: readonly string[]): Promise<void> {
    return this.#willDelete(this.workspace, paths.map(uriOf));
  }

  willRenameFiles(moves: readonly { from: string; to: string }[]): Promise<void> {
    const files = moves.map(({ from, to }) => ({ oldUri: uriOf(from), newUri: uriOf(to) }));
    return this.#willRename(this.workspace, files);
  }

  #willCreate(tree: Workspace, files: readonly Uri[]): Promise<void> {
    return this.#willFiles(tree, (waitUntil) =>
      this.#willCreateFiles.fire({ workspace: tree.id, value: { files, waitUntil } }),
    );
  }

  #willDelete(tree: Workspace, files: readonly Uri[]): Promise<void> {
    return this.#willFiles(tree, (waitUntil) =>
      this.#willDeleteFiles.fire({ workspace: tree.id, value: { files, waitUntil } }),
    );
  }

  #willRename(tree: Workspace, files: readonly { oldUri: Uri; newUri: Uri }[]): Promise<void> {
    return this.#willFiles(tree, (waitUntil) =>
      this.#willRenameFiles.fire({ workspace: tree.id, value: { files, waitUntil } }),
    );
  }

  /**
   * What an edit is about to do, asked before it does it — the second thing VSCode fires these
   * for, and the one that is an extension's rather than the reader's. The operations in one
   * edit are one gesture, so each kind is one event however many files it names, and the text
   * edits beside them are no file operation at all.
   */
  async #willEdit(workspace: Workspace, edit: WorkspaceEdit): Promise<void> {
    const operations = operationsOf(edit);
    // The check {@link #applyEdit} opens with: an edit naming a scheme is refused whole, so
    // nothing is about to happen for anyone to participate in.
    if (operations.some((operation) => resourcesOf(operation).some(isVirtual))) return;
    const created = operations.filter((one) => one.kind === "create").map(({ uri }) => uri);
    const deleted = operations.filter((one) => one.kind === "delete").map(({ uri }) => uri);
    const renamed = operations
      .filter((one) => one.kind === "rename")
      .map(({ uri, target }) => ({ oldUri: uri, newUri: target }));
    if (created.length) await this.#willCreate(workspace, created);
    if (deleted.length) await this.#willDelete(workspace, deleted);
    if (renamed.length) await this.#willRename(workspace, renamed);
  }

  /**
   * One of those events fired and its listeners waited for, which is {@link #willSave}'s shape
   * over a `WorkspaceEdit` rather than a list of edits: called once and synchronously, a
   * `waitUntil` after the listener has returned refused, each edit applied on its own and in
   * subscription order, and a listener that throws or has not answered in a second and a half
   * doing nothing — a gesture that never happens is worse than one nobody participated in.
   *
   * What a participant's own edit creates or renames asks nobody: `#participating` is what
   * stops a listener that answers with a rename from being asked about its own.
   */
  async #willFiles(
    workspace: Workspace,
    fire: (waitUntil: (thenable: PromiseLike<WorkspaceEdit>) => void) => void,
  ): Promise<void> {
    if (this.#participating) return;
    const waiting: Promise<WorkspaceEdit | undefined>[] = [];
    let inside = true;
    try {
      fire((thenable) => {
        if (!inside) return;
        waiting.push(
          Promise.race([
            Promise.resolve(thenable),
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1500)),
          ]).catch(() => undefined),
        );
      });
    } catch {
      // A listener that threw where it stands said nothing, as one that threw at a save did.
    }
    inside = false;
    this.#participating = true;
    try {
      for (const promised of waiting) {
        const edit = await promised;
        if (!edit) continue;
        // Applied one at a time: each was written against what the one before it left, and an
        // edit this refuses — overlapping ranges, a path outside the tree — is that participant
        // doing nothing rather than the gesture failing.
        try {
          this.#applyEdit(workspace, edit);
        } catch {
          // As above: a participant is not the gesture.
        }
      }
    } finally {
      this.#participating = false;
    }
  }

  /** Rejects when nothing registered the command, as VSCode's own does. */
  executeCommand<T = unknown>(command: string, ...rest: any[]): Promise<T> {
    return promised(() => {
      const handler = this.#commands.get(command);
      if (!handler) throw new Error(`command '${command}' not found`);
      return handler(...rest) as T;
    });
  }

  /**
   * The Logs panel, when a workbench was handed one. Answers whether it took the call, which
   * is what leaves a channel somewhere to write when nothing is showing its lines.
   */
  #toLogs(command: string, ...rest: unknown[]): boolean {
    if (!this.#commands.has(command)) return false;
    void this.executeCommand(command, ...rest);
    return true;
  }

  /**
   * Guessed once and kept: what a file is written in is not something typing in it changes,
   * and a grammar that flipped halfway through an edit would read as the editor breaking.
   */
  #guess(path: string): string | undefined {
    if (this.#guessed.has(path)) return this.#guessed.get(path);
    const text = this.#text(path);
    const found = text === undefined ? undefined : this.#bridge.detect?.(text);
    this.#guessed.set(path, found);
    return found;
  }

  /**
   * What the host can answer for: a file in the tree, or a document a provider served and
   * something is still showing. Synchronous, and the one place the three are read as one —
   * every path that asks whether a document exists asks this.
   *
   * **The buffer over the file, and not the file.** This is the `TextDocument` read, so it is
   * what the reader is looking at: an unsaved edit is in it, and a language server hearing
   * `onDidChangeTextDocument` is being told about the same string. `workspace.fs.readFile` is
   * the other read and goes nowhere near here ({@link #fileSystem}) — it answers with the file,
   * which is what a shell, an exporter and an agent's file tool each want.
   *
   * The tree still says whether there is a document at all: a buffer over a path the tree has
   * lost is an editor about to be closed ({@link ../workbench/components/Shell.tsx}), not a
   * file, and nothing may be told it is one.
   */
  #text(path: string, tree: Workspace = this.workspace): string | undefined {
    const held = this.#served.get(path);
    if (held !== undefined) return held;
    const { fs } = tree;
    if (fs.stat(path) !== "file") return undefined;
    return this.#bridge.buffers.get(tree.id, path) ?? fs.read(path);
  }

  /** A gone path takes its language with it, and a gone directory everything under it too. */
  #forget(path: string): void {
    for (const known of [...this.#languages.keys(), ...this.#guessed.keys()]) {
      if (!isInside(path, known)) continue;
      this.#languages.delete(known);
      this.#guessed.delete(known);
    }
    // Its decoration as well, which a path coming back would otherwise be asked about with
    // the old answer already in hand.
    // Deleting the entry being read is what a `Map` iterator is defined to allow.
    for (const known of this.#decorations.keys()) {
      if (isInside(path, known)) this.#decorations.delete(known);
    }
    // And what was drawn in it. No event: nothing is showing a file that has gone, and a
    // rename arrives here as the delete of the old path, so the new one starts undecorated.
    for (const known of this.#decorated.keys()) {
      if (isInside(path, known)) this.#decorated.delete(known);
    }
  }

  /** Re-read on every access: the file behind an open editor keeps changing. */
  #document(path: string, tree: Workspace = this.workspace): TextDocument {
    const open = this.#documents;
    // The tree's version and the buffers' together stand in for a per-document one — it only
    // has to change whenever the document does, and both of them only ever climb, so their sum
    // does too. Neither alone would do: a file typed in moves the buffers and not the tree, and
    // one an extension wrote moves the tree and not the buffers. What a provider served never
    // changes at all.
    return textDocument(
      uriOf(path),
      this.#text(path, tree) ?? "",
      tree.fs.version + this.#bridge.buffers.version,
      this.languageOf(path),
      {
        // The dot is the shell's and it only says it of the tree showing: a workspace behind
        // that one has no tabs for anything of its to be unsaved in.
        isDirty:
          tree === this.workspace &&
          (this.#everyTab().find((one) => one.path === path)?.dirty ?? false),
        // A document is open exactly while it is one of `workspace.textDocuments`, which is what
        // {@link #syncDocuments} holds — and it is written before either event fires, so the one
        // handed to `onDidCloseTextDocument` reads closed and the one before it did not.
        isClosed: open?.tree !== tree || !open.paths.includes(path),
        save: () => this.#bridge.save(tree.id, path),
      },
    );
  }

  /** Shared by `registerTreeDataProvider` and `createTreeView` — both bind one to a view. */
  #registerProvider(viewId: string, provider: TreeDataProvider<any>): Disposable {
    this.#providers.set(viewId, provider);
    this.#providerChange.fire(viewId);
    return new Disposable(() => {
      if (this.#providers.get(viewId) !== provider) return;
      this.#providers.delete(viewId);
      this.#providerChange.fire(viewId);
    });
  }

  /**
   * The other half of it is the pane's ({@link TreeRows}): a selection, an unfolded row and a
   * `reveal` are all about rows, and the rows are drawn by a component that is only there
   * while the view is showing. So this holds what an extension reads and fires what it
   * listens to, and the pane is what says any of it happened.
   */
  #createTreeView<T>(viewId: string, options: TreeViewOptions<T>): TreeView<T> {
    const registration = this.#registerProvider(viewId, options.treeDataProvider);
    const shown = this.#shown;
    const fire = () => this.#viewChange.fire(viewId);
    const checked = new EventEmitter<TreeCheckboxChangeEvent<T>>();
    const picked = new EventEmitter<TreeViewSelectionChangeEvent<T>>();
    const showing = new EventEmitter<TreeViewVisibilityChangeEvent>();
    const opened = new EventEmitter<TreeViewExpansionEvent<T>>();
    const shut = new EventEmitter<TreeViewExpansionEvent<T>>();
    let selection: readonly T[] = [];
    let reveal: RevealRows | undefined;
    let message: string | undefined;
    let description: string | undefined;
    let badge: ViewBadge | undefined;
    // The title starts as the manifest's, as VSCode's does; writing it replaces that.
    let title = this.#views.get(viewId)?.name;
    const view: TreeView<T> = {
      get message() {
        return message;
      },
      set message(next) {
        message = next;
        fire();
      },
      get title() {
        return title;
      },
      set title(next) {
        title = next;
        fire();
      },
      get description() {
        return description;
      },
      set description(next) {
        description = next;
        fire();
      },
      get badge() {
        return badge;
      },
      set badge(next) {
        badge = next;
        fire();
      },
      get visible() {
        return shown.has(viewId);
      },
      get selection() {
        return selection;
      },
      onDidChangeSelection: picked.event,
      onDidChangeVisibility: showing.event,
      onDidExpandElement: opened.event,
      onDidCollapseElement: shut.event,
      onDidChangeCheckboxState: checked.event,
      // VSCode's own three defaults, filled in here so the pane is handed an answer rather
      // than an option. Nothing at all where no pane is mounted: there is nowhere else the
      // rows above one are unfolded, and a view that cannot show it cannot reveal it.
      reveal: async (element, options) => {
        await reveal?.(element, { select: true, focus: false, expand: false, ...options });
      },
      dispose: () => {
        registration.dispose();
        for (const emitter of [checked, picked, showing, opened, shut]) emitter.dispose();
        if (this.#treeViews.get(viewId)?.view !== view) return;
        this.#treeViews.delete(viewId);
        fire();
      },
    };
    this.#treeViews.set(viewId, {
      view,
      check: (element, state) => checked.fire({ items: [[element as T, state]] }),
      drag: options.dragAndDropController,
      rows: {
        showCollapseAll: options.showCollapseAll ?? false,
        canSelectMany: options.canSelectMany ?? false,
        draggable: options.dragAndDropController !== undefined,
        // A pane taken away has nothing picked out: the rows were where a selection was.
        visibility: (visible) => {
          if (!visible && selection.length > 0) {
            selection = [];
            picked.fire({ selection });
          }
          showing.fire({ visible });
        },
        select: (elements) => {
          selection = elements as readonly T[];
          picked.fire({ selection });
        },
        expansion: (element, expanded) =>
          (expanded ? opened : shut).fire({ element: element as T }),
        attach: (run) => {
          reveal = run;
          return new Disposable(() => {
            if (reveal === run) reveal = undefined;
          });
        },
      },
    });
    fire();
    return view;
  }

  /**
   * The third kind of view, and the one call behind both halves of it: `registerComponentView`
   * hands back the same object read as the `Disposable` it is, so a caller with nothing to
   * write beside the heading pays for nothing and there is one path to keep right.
   *
   * The two events it fires are the two things that moved — the component the pane draws
   * ({@link onDidChangeComponentView}) and the chrome around it ({@link onDidChangeView}) —
   * which is the split a `WebviewView`'s `description` is already written on: rebuilding the
   * pane to change a count would throw whatever it is holding away.
   */
  #createComponentView(viewId: string, component: ViewComponent): ComponentView {
    const fire = () => this.#viewChange.fire(viewId);
    let description: string | undefined;
    let badge: ViewBadge | undefined;
    const view: ComponentView = {
      get description() {
        return description;
      },
      set description(next) {
        description = next;
        fire();
      },
      get badge() {
        return badge;
      },
      set badge(next) {
        badge = next;
        fire();
      },
      dispose: () => {
        // The one that is there, never a later one: a second registration replaced this, and
        // disposing what this extension hung on its context must not take that away.
        if (this.#componentViews.get(viewId)?.view !== view) return;
        this.#componentViews.delete(viewId);
        this.#componentChange.fire(viewId);
        fire();
      },
    };
    this.#componentViews.set(viewId, { component, view });
    this.#componentChange.fire(viewId);
    fire();
    return view;
  }

  /**
   * `workspace.fs`, over the two places a document comes from. A `file:` URI is the tree
   * itself, and every error it answers with is the one `FileSystem` throws for that call;
   * anything carrying a scheme is the provider registered for it, which is readonly — a
   * mutation of one throws, as it does in VSCode against a readonly provider.
   */
  #fileSystem(tree: () => Workspace): VSCodeApi["workspace"]["fs"] {
    // Read per call and never held: which tree an extension is in is not settled when its
    // namespace is built — one that opens a workspace is in it from that moment on.
    const at = () => tree().fs;
    /** The provider serving that, or nothing where the path is the tree's own. */
    const served = (uri: Uri) => {
      if (!isVirtual(pathOf(uri))) return undefined;
      const provider = this.#fileSystems.get(uri.scheme);
      if (!provider) throw new Error(`no file system provider for '${uri.scheme}:'`);
      return provider;
    };
    /** A provider that takes writes, the path where the tree is what is being written, and a
     * throw for the third case — a scheme registered readonly, which is what VSCode throws
     * for too. */
    const writable = (uri: Uri) => {
      const provider = served(uri);
      if (!provider) return { path: pathOf(uri) };
      if (!this.#writableSchemes.has(uri.scheme)) throw new Error(`'${uri.scheme}:' is readonly`);
      return { provider };
    };
    const fs: VSCodeApi["workspace"]["fs"] = {
      stat: async (uri) => {
        const provider = served(uri);
        if (provider) return provider.stat(uri);
        const path = pathOf(uri);
        const type = at().stat(path);
        if (!type) throw new Error(`ENOENT: no such file or directory, stat '${path}'`);
        // Times nobody has: the tree is an object in memory and was never on a disk.
        return {
          type: type === "file" ? FileType.File : FileType.Directory,
          ctime: 0,
          mtime: 0,
          size: type === "file" ? encoder.encode(at().read(path)).length : 0,
        };
      },
      readDirectory: async (uri) => {
        const provider = served(uri);
        if (provider) return provider.readDirectory(uri);
        return at()
          .readDirectory(pathOf(uri))
          .map(({ name, type }) => [name, type === "file" ? FileType.File : FileType.Directory]);
      },
      readFile: async (uri) => {
        const provider = served(uri);
        return provider ? provider.readFile(uri) : encoder.encode(at().read(pathOf(uri)));
      },
      // `mkdirp`, as VSCode's is: one already there is no error, where the tree's own call
      // says `EEXIST`. A file of that name still is one — that is a directory that cannot be.
      createDirectory: async (uri) => {
        const { provider, path } = writable(uri);
        if (provider) return provider.createDirectory(uri);
        if (at().stat(path) !== "directory") at().createDirectory(path);
      },
      writeFile: async (uri, content) => {
        const { provider, path } = writable(uri);
        if (provider) return this.writeDocument(pathOf(uri), decoder.decode(content));
        at().write(path, decoder.decode(content));
      },
      // Recursive, the workbench's own delete being recursive and a provider's own option
      // having nothing here to say otherwise.
      delete: async (uri) => {
        const { provider, path } = writable(uri);
        if (provider) return provider.delete(uri, { recursive: true });
        at().delete(path);
      },
      // Both ends of a rename are one filesystem's: a path out of the tree and into a
      // provider's scheme is two of them, which is neither's to answer.
      rename: async (source, target) => {
        const from = writable(source);
        const to = writable(target);
        if (from.provider || to.provider) {
          if (from.provider !== to.provider) {
            throw new Error("a rename crosses a file system provider");
          }
          return from.provider?.rename(source, target, { overwrite: false });
        }
        at().rename(pathOf(source), pathOf(target));
      },
      /**
       * Read and written back through the four calls above, so a directory copies a file at a
       * time and neither end is a case of its own: the tree, a provider's scheme, and a
       * provider that has a `copy` of its own all go the same way. Recursive, as VSCode's is,
       * and `overwrite` is honoured rather than dropped — the default is false, which is a
       * target already there refused before anything is written.
       */
      copy: async (source, target, options) => {
        const provider = served(source);
        // A provider's own is the whole gesture where it has one and the two ends are its
        // own; anything else is the read and the write below, which is VSCode's fallback too.
        if (provider && provider === served(target) && provider.copy) {
          writable(target);
          return provider.copy(source, target, { overwrite: options?.overwrite ?? false });
        }
        if (!options?.overwrite) {
          let taken = true;
          try {
            await fs.stat(target);
          } catch {
            taken = false;
          }
          if (taken) throw FileSystemError.FileExists(target.toString());
        }
        const one = async (from: Uri, to: Uri): Promise<void> => {
          const { type } = await fs.stat(from);
          if ((type & FileType.Directory) === 0) return fs.writeFile(to, await fs.readFile(from));
          await fs.createDirectory(to);
          for (const [name] of await fs.readDirectory(from)) {
            await one(Uri.joinPath(from, name), Uri.joinPath(to, name));
          }
        };
        await one(source, target);
      },
    };
    return fs;
  }

  /**
   * A file's edits resolved to offsets against the document as it is — every range in one call
   * being in those coordinates rather than in the ones the edit before it would have left.
   * `offsetAt` is that arithmetic, clamping included. Sorted ascending afterwards, they are one
   * `ChangeSet` and no edit has to be adjusted for another.
   */
  #changesOf(document: TextDocument, edits: readonly TextEdit[]): TextChange[] {
    return edits
      .map((edit) => ({
        from: document.offsetAt(edit.range.start),
        to: document.offsetAt(edit.range.end),
        insert: edit.newText,
      }))
      .sort((a, b) => a.from - b.from || a.to - b.to);
  }

  /**
   * One file's changes: one transaction where a view is showing it, and the same text composed
   * and written into the buffer where nothing is. Either way the file wears the unsaved dot and
   * `onDidChangeTextDocument` fires once for it, off the buffers' own change feed rather than
   * per edit in the call.
   *
   * **Where it lands depends on whether the reader could ever save it.** An edit to a file with
   * a tab on it is an edit: into the buffer, wearing the dot, and the reader's `Mod-S` is what
   * writes it — the same answer for the tab in the background as for the one on screen, since
   * both are a save away and only one of them has a view. An edit to a file nothing has open is
   * written into the tree instead. There is no unopened dirty document here: a buffer nothing
   * has a tab for is one no gesture could ever commit, so leaving one would be a rename that
   * silently dropped the imports it had just fixed.
   *
   * A file already being typed in is the first case whatever else is true — an edit on top of
   * the reader's own unsaved text must not be written round it, and must not throw it away.
   */
  #applyChanges(workspace: Workspace, path: string, changes: readonly TextChange[]): void {
    if (this.#bridge.edit(workspace.id, path, changes)) return;
    // The document rather than the file: another edit in this same call may already be in the
    // buffer, and these offsets were resolved against what that one left.
    const text = this.#text(path, workspace) ?? "";
    let out = "";
    let at = 0;
    for (const change of changes) {
      out += text.slice(at, change.from) + change.insert;
      at = change.to;
    }
    const next = out + text.slice(at);
    // The playground's editor writes the tree as the reader types (no buffers), so an
    // extension's edit to a file without a view is a write too.
    workspace.fs.write(path, next);
  }

  /**
   * `workspace.applyEdit`, over one tree. The operations run in the order they were made, so a
   * file created by one is there for the edits of the next and a file edited before it is
   * renamed is edited where it still is.
   *
   * Two things it refuses rather than half-applies: a `Uri` that is not a `file:` path in this
   * tree, checked before anything is written, and two edits to one file that touch the same
   * span, which is an error here as it is in VSCode. Everything else that cannot happen — a
   * create over a file, a delete of nothing, a rename onto something — stops there and answers
   * `false`, having applied what came before it.
   */
  #applyEdit(workspace: Workspace, edit: WorkspaceEdit): boolean {
    const operations = operationsOf(edit);
    if (operations.some((operation) => resourcesOf(operation).some(isVirtual))) return false;
    for (const operation of operations) {
      if (operation.kind === "text" && overlapping(operation.edits)) {
        throw new Error(`overlapping ranges in the edit to '${pathOf(operation.uri)}'`);
      }
    }
    const { fs } = workspace;
    for (const operation of operations) {
      const path = pathOf(operation.uri);
      if (operation.kind === "text") {
        if (fs.stat(path) !== "file") return false;
        const changes = this.#changesOf(this.#document(path, workspace), operation.edits);
        this.#applyChanges(workspace, path, changes);
      } else if (operation.kind === "create") {
        if (fs.exists(path) && !operation.options?.overwrite) {
          if (!operation.options?.ignoreIfExists) return false;
        } else fs.write(path, "");
      } else if (operation.kind === "delete") {
        if (!fs.exists(path)) {
          if (!operation.options?.ignoreIfNotExists) return false;
        } else fs.delete(path);
      } else {
        const target = pathOf(operation.target);
        if (fs.exists(target)) {
          if (!operation.options?.ignoreIfExists) return false;
        } else if (!fs.exists(path)) return false;
        else fs.rename(path, target);
      }
    }
    return true;
  }

  /**
   * `TextEditor.edit`, which is the same thing over the one document — the builder is filled,
   * and what it holds is applied together and in the coordinates it was written in.
   */
  #editDocument(path: string, fill: (builder: TextEditorEdit) => void): boolean {
    const edits: TextEdit[] = [];
    fill({
      // A `Position` is the empty range at it, which is what an insert there is.
      replace: (location, value) => {
        const range = location instanceof Position ? new Range(location, location) : location;
        edits.push(TextEdit.replace(range, value));
      },
      insert: (position, value) => {
        edits.push(TextEdit.insert(position, value));
      },
      delete: (range) => {
        edits.push(TextEdit.delete(range));
      },
    });
    const workspace = this.workspace;
    if (workspace.fs.stat(path) !== "file") return false;
    if (overlapping(edits)) throw new Error(`overlapping ranges in the edit to '${path}'`);
    this.#applyChanges(workspace, path, this.#changesOf(this.#document(path, workspace), edits));
    return true;
  }

  /** The editor showing reads its selection live; one `showTextDocument` answers with is the
   * one it asked for, that editor being a moment rather than the thing the reader is in. */
  #textEditor(path: string, selection?: Range): TextEditor {
    const fixed = selection && new Selection(selection.start, selection.end);
    const document = () => this.#document(path);
    const at = () => fixed ?? this.#selection;
    return {
      get document() {
        return document();
      },
      get selection() {
        return at();
      },
      get selections() {
        return [at()];
      },
      setDecorations: (type, ranges) => this.#setEditorDecorations(path, type, ranges),
      // The tree showing, as everything else about this editor is: what an extension holds one
      // of is the file the reader is looking at, whichever tree that is.
      edit: (callback) => promised(() => this.#editDocument(path, callback)),
    };
  }

  /**
   * The three `show*Message` calls, bound to whoever is about to hold them. The one part of
   * the namespace built per extension: everything else there is answered while it runs, and a
   * notification is the one thing that can still be waiting after it has stopped.
   *
   * Two overloads and one implementation, which is how VSCode declares these as well: the
   * options are the second argument or they are not there, and an item is a string — so the
   * one is told from the other by what it is rather than by where it is.
   */
  #messages(
    owner?: Extension,
  ): Pick<
    VSCodeApi["window"],
    "showInformationMessage" | "showWarningMessage" | "showErrorMessage"
  > {
    const show =
      (severity: MessageSeverity) =>
      <T extends string>(
        message: string,
        ...rest: (T | MessageOptions)[]
      ): Promise<T | undefined> => {
        const options = typeof rest[0] === "object" ? rest[0] : undefined;
        const items = (options ? rest.slice(1) : rest) as T[];
        return this.#notify(severity, message, items, owner, options) as Promise<T | undefined>;
      };
    return {
      showInformationMessage: show("info"),
      showWarningMessage: show("warning"),
      showErrorMessage: show("error"),
    };
  }

  /**
   * `vscode.languages`, over one tree — the register half is the workbench's whichever tree
   * asked ({@link ./host/languages.ts}) and the rest is not: a collection is written in the
   * tree its publisher was in, and read back in the tree its reader is in. Built per extension
   * in {@link #start} for that alone, the way {@link #workspace} is and read per call for the
   * same reason.
   */
  #languagesApi(tree: () => Workspace): VSCodeApi["languages"] {
    return {
      ...this.#lang.api(),
      // Beside the status bar's own registry rather than in this file's language half: what a
      // selector decides here is when the item shows, not what it answers.
      createLanguageStatusItem: (id, selector) => this.#languageStatusItem(id, selector),
      // The host's, so an extension is told about the languages its neighbours contributed as
      // well as the built-in table's — which is what VSCode answers here.
      getLanguages: () => promised(() => this.languageIds()),
      setTextDocumentLanguage: (document, languageId) =>
        promised(() => {
          const path = pathOf(document.uri);
          this.setLanguage(path, languageId);
          return this.#document(path);
        }),
      // One implementation behind VSCode's two signatures, which nothing an object literal can
      // hold is written as. A copy either way: what a collection holds is the publisher's.
      getDiagnostics: ((resource?: Uri) =>
        resource
          ? [...this.diagnostics(pathOf(resource), tree())]
          : this.allDiagnostics(tree()).map(([path, found]) => [
              uriOf(path),
              [...found],
            ])) as VSCodeApi["languages"]["getDiagnostics"],
      onDidChangeDiagnostics: diagnosticChanges(inWorkspace(this.#diagnosticsChange.event, tree)),
      createDiagnosticCollection: (name) => {
        const entry: ReturnType<typeof diagnosticCollection> = diagnosticCollection(
          name ?? "",
          () => tree().id,
          (workspace, path) => this.#diagnosticsChange.fire({ workspace, value: path }),
          () => this.#collections.delete(entry),
        );
        this.#collections.add(entry);
        return entry.collection;
      },
    };
  }

  /**
   * `vscode.workspace`, over one tree — the whole of what an extension sees a file through, and
   * so the whole of what a workspace opened over the reader's own has to mean. Everything that
   * reads or writes the tree is here; `registerFileSystemProvider` is not, a scheme of an
   * extension's own being no part of any workspace.
   *
   * Built per extension in {@link #start}, where `tree` is that extension's own — its manifest
   * says whether that is the workspace showing or the reader's own, and it is read per call
   * rather than closed over, an extension that opens a workspace being in it from then on.
   */
  #workspace(tree: () => Workspace): VSCodeApi["workspace"] {
    /** What is open in that tree, which is the strip where it is the one showing and nothing
     * anywhere else: a tab is the whole of what opens a document here. */
    const documents = (at: Workspace) =>
      this.#documents?.tree === at
        ? this.#documents.paths.map((path) => this.#document(path, at))
        : [];
    return {
      fs: this.#fileSystem(tree),
      // The one place an extension's own gesture goes through the `onWill*Files` trio, VSCode's
      // second source for them: what the participants hand back is in the tree before the
      // operations here run.
      applyEdit: async (edit) => {
        const at = tree();
        await this.#willEdit(at, edit);
        return this.#applyEdit(at, edit);
      },
      get name() {
        return tree().name || undefined;
      },
      // One entry forever, and built per read for the reason nothing else here is held: which
      // tree this is answering about is not settled when the namespace is made. A tree the host
      // named nothing is a folder called after its root, a folder having to be called something.
      get workspaceFolders() {
        return [{ uri: Uri.file("/"), name: tree().name || "/", index: 0 }];
      },
      // The one folder, for anything of the tree; a served document belongs to no workspace.
      getWorkspaceFolder: (uri) =>
        isVirtual(pathOf(uri))
          ? undefined
          : { uri: Uri.file("/"), name: tree().name || "/", index: 0 },
      // A document a provider serves is no part of the tree, so it is already the whole answer.
      asRelativePath: (pathOrUri, includeWorkspaceFolder) => {
        const path = typeof pathOrUri === "string" ? pathOrUri : pathOf(pathOrUri);
        if (isVirtual(path)) return path;
        // An unnamed tree puts `""` in front of a `/`-rooted path, which is the path itself.
        return includeWorkspaceFolder ? `${tree().name}/${relative(path)}` : relative(path);
      },
      findFiles: (include, exclude, maxResults) =>
        promised(() => {
          const included = glob(include);
          const excluded = exclude ? glob(exclude) : undefined;
          const found: Uri[] = [];
          for (const path of tree().fs.files()) {
            if (maxResults !== undefined && found.length >= maxResults) break;
            const name = relative(path);
            if (included.test(name) && !excluded?.test(name)) found.push(Uri.file(path));
          }
          return found;
        }),
      openTextDocument: async (uri) => {
        const path = pathOf(uri);
        if (isVirtual(path)) await this.openDocument(uri);
        return this.#document(path, tree());
      },
      // What is open, and only ever of the tree this extension is in: the strip is the tree
      // showing's, so an extension pinned home while a visitor's workspace is up has nothing
      // open — which is what every event beside this one already says to it.
      get textDocuments() {
        return documents(tree());
      },
      onDidOpenTextDocument: inWorkspace(this.#documentOpen.event, tree),
      onDidCloseTextDocument: inWorkspace(this.#documentClose.event, tree),
      onDidChangeTextDocument: inWorkspace(this.#documentChange.event, tree),
      onDidSaveTextDocument: inWorkspace(this.#documentSave.event, tree),
      onWillSaveTextDocument: inWorkspace(this.#documentWillSave.event, tree),
      onDidCreateFiles: inWorkspace(this.#filesCreated.event, tree),
      onDidDeleteFiles: inWorkspace(this.#filesDeleted.event, tree),
      onDidRenameFiles: inWorkspace(this.#filesRenamed.event, tree),
      onWillCreateFiles: inWorkspace(this.#willCreateFiles.event, tree),
      onWillDeleteFiles: inWorkspace(this.#willDeleteFiles.event, tree),
      onWillRenameFiles: inWorkspace(this.#willRenameFiles.event, tree),
      // The mark rather than a write, as `onDidSaveTextDocument` is: the shell's own gesture,
      // so what an extension asks for here is the one the reader makes with `Mod-S` — the dot
      // dropped, the text behind "Don't Save" forgotten, and the host told.
      save: async (uri) => {
        const path = pathOf(uri);
        const at = tree();
        if (isVirtual(path) || at.fs.stat(path) !== "file") return undefined;
        return (await this.#bridge.save(at.id, path)) ? uri : undefined;
      },
      // Every tab of that tree with something unsaved in it. `includeUntitled` is read and
      // means nothing, there being no document here that is not a file.
      saveAll: async () => {
        const at = tree();
        if (at !== this.workspace) return true;
        const unsaved = [
          ...new Set(
            this.#everyTab()
              .filter(({ path, dirty }) => dirty && !isVirtual(path) && at.fs.stat(path) === "file")
              .map(({ path }) => path),
          ),
        ];
        const saved = await Promise.all(unsaved.map((path) => this.#bridge.save(at.id, path)));
        return saved.every(Boolean);
      },
      createFileSystemWatcher: (pattern, ignoreCreate, ignoreChange, ignoreDelete) => {
        const entry: ReturnType<typeof fileWatcher> = fileWatcher(
          tree,
          pattern,
          ignoreCreate ?? false,
          ignoreChange ?? false,
          ignoreDelete ?? false,
          () => this.#watchers.delete(entry),
        );
        this.#watchers.add(entry);
        return entry.watcher;
      },
      // Not per tree, where everything above it is: what a reader has set is the window's, and
      // a workspace opened over their own is read with the same settings.
      getConfiguration: (section) => this.#settings.configuration(section),
      onDidChangeConfiguration: this.#settings.onDidChange,
      // `file:` is the workbench's own tree and is never handed over; a second provider for
      // a scheme is what VSCode throws for too. Both are a mistake nothing could report
      // later — a provider registered where it will never be asked would simply do nothing.
      registerFileSystemProvider: (scheme, provider, options) => {
        if (scheme === "file") throw new Error("the 'file' scheme is the workbench's own");
        if (this.#fileSystems.has(scheme)) {
          throw new Error(`a file system provider for '${scheme}:' is already registered`);
        }
        this.#fileSystems.set(scheme, provider);
        // VSCode's default: a provider that said nothing takes writes.
        if (options?.isReadonly !== true) this.#writableSchemes.add(scheme);
        return new Disposable(() => {
          if (this.#fileSystems.get(scheme) !== provider) return;
          this.#fileSystems.delete(scheme);
          this.#writableSchemes.delete(scheme);
        });
      },
      registerTextDocumentContentProvider: (scheme, provider) => {
        if (scheme === "file") throw new Error("the 'file' scheme is the workbench's own");
        if (this.#contentProviders.has(scheme) || this.#fileSystems.has(scheme)) {
          throw new Error(`a provider for '${scheme}:' is already registered`);
        }
        this.#contentProviders.set(scheme, provider);
        return new Disposable(() => {
          if (this.#contentProviders.get(scheme) !== provider) return;
          this.#contentProviders.delete(scheme);
        });
      },
    };
  }

  /**
   * `window.createQuickPick`: the field an extension holds rather than awaits. Everything it
   * draws is one session object the bridge is handed once ({@link WorkbenchBridge.pick}) and
   * written in place from here on, so pushing a hundred items into an open list is a redraw
   * rather than a second field.
   *
   * Nothing here closes on an answer. `onDidAccept` says the reader pressed Enter and no more;
   * hiding is `hide()`, which is the caller's, and every other way out of the field arrives as
   * `onHide` and is `onDidHide` — the one event that fires whichever end it was.
   */
  #quickPick<T extends QuickPickItem>(): QuickPick<T> {
    const typed = new EventEmitter<string>();
    const accepted = new EventEmitter<void>();
    const hidden = new EventEmitter<void>();
    const pressed = new EventEmitter<QuickInputButton>();
    const rowPressed = new EventEmitter<QuickPickItemButtonEvent<T>>();
    const activeChange = new EventEmitter<readonly T[]>();
    const selectionChange = new EventEmitter<readonly T[]>();
    let showing: QuickInputHandle | undefined;
    const refresh = () => showing?.refresh();
    // Indices cross the seam and rows come back: an index the list no longer has is a row that
    // has gone, which is what a caller replacing `items` mid-gesture leaves behind.
    const rowsAt = (indexes: readonly number[]) =>
      indexes.flatMap((index) => (session.items[index] as T | undefined) ?? []);
    const indexesOf = (items: readonly T[]) =>
      items.map((item) => session.items.indexOf(item)).filter((index) => index >= 0);
    const session: QuickPickSession = {
      ...blankInput(),
      items: [],
      canSelectMany: false,
      matchOnDescription: false,
      matchOnDetail: false,
      selected: [],
      active: [],
      onValue: (value) => {
        session.value = value;
        typed.fire(value);
      },
      onActive: (indexes) => {
        session.active = indexes;
        activeChange.fire(rowsAt(indexes));
      },
      onSelected: (indexes) => {
        session.selected = indexes;
        selectionChange.fire(rowsAt(indexes));
      },
      onAccept: () => accepted.fire(),
      onButton: (button) => pressed.fire(button),
      onItemButton: (index, button) => {
        const item = session.items[index] as T | undefined;
        if (item) rowPressed.fire({ button, item });
      },
      onHide: () => {
        if (!showing) return;
        showing = undefined;
        hidden.fire();
      },
    };
    const pick: QuickPick<T> = mirror(
      {
        onDidChangeValue: typed.event,
        onDidAccept: accepted.event,
        onDidHide: hidden.event,
        onDidTriggerButton: pressed.event,
        onDidTriggerItemButton: rowPressed.event,
        onDidChangeActive: activeChange.event,
        onDidChangeSelection: selectionChange.event,
        get items(): readonly T[] {
          return session.items as readonly T[];
        },
        set items(rows: readonly T[]) {
          session.items = rows;
          // The row in hand and the ticks are about the list they were made in, so a new list
          // opens the way a list opens: on its first row, with nothing chosen.
          session.active = firstRow(rows);
          session.selected = [];
          refresh();
        },
        get activeItems(): readonly T[] {
          return rowsAt(session.active);
        },
        set activeItems(items: readonly T[]) {
          session.active = indexesOf(items);
          refresh();
        },
        get selectedItems(): readonly T[] {
          return rowsAt(session.selected);
        },
        set selectedItems(items: readonly T[]) {
          session.selected = indexesOf(items);
          refresh();
        },
        // Twice is once: a field already up is the field this is.
        show: () => {
          showing ??= this.#bridge.pick(session);
        },
        hide: () => {
          const handle = showing;
          if (!handle) return;
          showing = undefined;
          handle.close();
          hidden.fire();
        },
        dispose: () => {
          pick.hide();
          for (const emitter of [
            typed,
            accepted,
            hidden,
            pressed,
            rowPressed,
            activeChange,
            selectionChange,
          ]) {
            emitter.dispose();
          }
        },
      },
      session,
      [
        "title",
        "step",
        "totalSteps",
        "placeholder",
        "prompt",
        "busy",
        "ignoreFocusOut",
        "buttons",
        "value",
        "canSelectMany",
        "matchOnDescription",
        "matchOnDetail",
      ],
      refresh,
    );
    return pick;
  }

  /** The same object with nothing under the field to choose from. */
  #inputBox(): InputBox {
    const typed = new EventEmitter<string>();
    const accepted = new EventEmitter<void>();
    const hidden = new EventEmitter<void>();
    const pressed = new EventEmitter<QuickInputButton>();
    let showing: QuickInputHandle | undefined;
    const refresh = () => showing?.refresh();
    const session: InputSession = {
      ...blankInput(),
      password: false,
      valueSelection: undefined,
      validationMessage: undefined,
      onValue: (value) => {
        session.value = value;
        typed.fire(value);
      },
      onAccept: () => accepted.fire(),
      onButton: (button) => pressed.fire(button),
      onHide: () => {
        if (!showing) return;
        showing = undefined;
        hidden.fire();
      },
    };
    const box: InputBox = mirror(
      {
        onDidChangeValue: typed.event,
        onDidAccept: accepted.event,
        onDidHide: hidden.event,
        onDidTriggerButton: pressed.event,
        show: () => {
          showing ??= this.#bridge.ask(session);
        },
        hide: () => {
          const handle = showing;
          if (!handle) return;
          showing = undefined;
          handle.close();
          hidden.fire();
        },
        dispose: () => {
          box.hide();
          for (const emitter of [typed, accepted, hidden, pressed]) emitter.dispose();
        },
      },
      session,
      [
        "title",
        "step",
        "totalSteps",
        "placeholder",
        "prompt",
        "busy",
        "ignoreFocusOut",
        "buttons",
        "value",
        "password",
        "valueSelection",
        "validationMessage",
      ],
      refresh,
    );
    return box;
  }

  /**
   * `window.showQuickPick`, which is the field above opened, awaited and thrown away — the one
   * caller that hides on an answer, since a one-shot call has nothing left to say after one.
   */
  async #showQuickPick<T extends QuickPickItem>(
    items: readonly T[],
    options?: QuickPickOptions,
  ): Promise<any> {
    const pick = this.#quickPick<T>();
    pick.title = options?.title;
    pick.placeholder = options?.placeHolder;
    pick.prompt = options?.prompt;
    pick.matchOnDescription = !!options?.matchOnDescription;
    pick.matchOnDetail = !!options?.matchOnDetail;
    pick.ignoreFocusOut = !!options?.ignoreFocusOut;
    const many = !!options?.canPickMany;
    pick.canSelectMany = many;
    pick.items = items;
    // `picked` is what a row opens ticked by, and a list choosing one has nowhere to show it —
    // which is VSCode's own rule for the member.
    if (many) pick.selectedItems = items.filter((item) => item.picked);
    const chosen = await new Promise<readonly T[] | undefined>((resolve) => {
      const selected = options?.onDidSelectItem;
      if (selected) {
        pick.onDidChangeActive((rows) => {
          if (rows[0]) selected(rows[0]);
        });
      }
      pick.onDidAccept(() => resolve(pick.selectedItems));
      pick.onDidHide(() => resolve(undefined));
      pick.show();
    });
    pick.dispose();
    if (!chosen) return undefined;
    return many ? [...chosen] : chosen[0];
  }

  /**
   * `window.showInputBox`, the same one-shot over the other field — and the whole of what
   * `validateInput` is: the box carries a pushed `validationMessage`, and this is what pushes
   * it. Asked on every keystroke, and once more of the value being accepted, so a validator
   * still thinking about the newest line is never typed past.
   */
  async #showInputBox(options?: InputBoxOptions): Promise<string | undefined> {
    const box = this.#inputBox();
    box.title = options?.title;
    box.value = options?.value ?? "";
    box.valueSelection = options?.valueSelection;
    box.prompt = options?.prompt;
    box.placeholder = options?.placeHolder;
    box.password = !!options?.password;
    box.ignoreFocusOut = !!options?.ignoreFocusOut;
    const validate = options?.validateInput;
    const answer = await new Promise<string | undefined>((resolve) => {
      // The answer to the newest keystroke is the only answer drawn: a validator that took a
      // server to ask is one the reader has already typed past.
      let asked = 0;
      const say = async (value: string) => {
        const mine = ++asked;
        const said = validation(await validate?.(value));
        if (mine === asked) box.validationMessage = said;
        return said;
      };
      if (validate) box.onDidChangeValue((value) => void say(value));
      box.onDidAccept(() => {
        const value = box.value;
        if (!validate) return resolve(value);
        void say(value).then((said) => {
          if (!refuses(said)) resolve(value);
        });
      });
      box.onDidHide(() => resolve(undefined));
      box.show();
    });
    box.dispose();
    return answer;
  }

  /**
   * `window.showWorkspaceFolderPick`: the one folder there is, put to the reader — who may
   * still escape, which is an answer and is why this asks rather than answering itself.
   */
  async #pickWorkspaceFolder(
    tree: () => Workspace,
    options?: WorkspaceFolderPickOptions,
  ): Promise<WorkspaceFolder | undefined> {
    const folder = { uri: Uri.file("/"), name: tree().name || "/", index: 0 };
    const chosen = await this.#showQuickPick([{ label: folder.name, folder }], {
      placeHolder: options?.placeHolder ?? "Select workspace folder",
      ignoreFocusOut: options?.ignoreFocusOut,
    });
    return chosen?.folder;
  }

  /** One handler per extension, as VSCode has: a second registration is a link that could go
   * two ways, which is a mistake nothing could report later. */
  #registerUriHandler(id: string, handler: UriHandler): Disposable {
    if (this.#uriHandlers.has(id)) throw new Error(`${id} already registered a uri handler`);
    this.#uriHandlers.set(id, handler);
    return new Disposable(() => {
      if (this.#uriHandlers.get(id) === handler) this.#uriHandlers.delete(id);
    });
  }

  /**
   * A link that arrived, handed to the extension it names — `Workbench.handleUri`'s far end.
   * The authority is the id, which is how VSCode routes one (`vscode://publisher.name/path`),
   * and a host that reconstructed the callback an extension built is handing back exactly
   * that. Nothing registered under that name is a link nobody was waiting for, and a link
   * naming nobody is one too.
   */
  handleUri(uri: Uri): boolean {
    const handler = uri.authority ? this.#uriHandlers.get(uri.authority) : undefined;
    if (!handler) return false;
    void handler.handleUri(uri);
    return true;
  }

  #namespace(): VSCodeApi {
    const activeTextEditor = () => this.#editor;
    /** What both `register*Command` calls hold: the last registration wins, and disposing one
     * that has already been replaced takes nothing out of the table. */
    const registerCommand = (command: string, callback: (...args: any[]) => any): Disposable => {
      this.#commands.set(command, callback);
      return new Disposable(() => {
        if (this.#commands.get(command) === callback) this.#commands.delete(command);
      });
    };
    const groups = () => this.#openGroups.map((one) => this.#tabGroup(one.id));
    const activeGroup = () => this.#activeGroup();
    const colorTheme = () => this.#colorTheme;
    const terminals = () => this.#terminals.map((one) => one.terminal);
    const activeTerminal = () => this.#activeTerminal();
    // A copy per read, as the terminals are: what is running is the host's list to splice.
    const taskExecutions = () => [...this.#taskExecutions];
    // Built per read rather than once: `isActive` is a live answer, and one taken during the
    // activation pass would have every extension after this one reading as not started.
    const all = () => this.listed();
    return {
      commands: {
        registerCommand: (command, callback, thisArg) =>
          registerCommand(command, thisArg ? callback.bind(thisArg) : callback),
        // `registerCommand` over the editor showing. Nothing runs where there is none, as
        // VSCode's does not, and what the callback writes lands as `TextEditor.edit`'s does:
        // one builder, filled and applied together in the coordinates it was written in.
        // The edit's own answer is swallowed rather than returned: VSCode's call resolves to
        // nothing, and a command answering `false` would be one an extension could branch on.
        registerTextEditorCommand: (command, callback, thisArg) => {
          const bound = thisArg ? callback.bind(thisArg) : callback;
          return registerCommand(command, async (...args: any[]) => {
            const textEditor = activeTextEditor();
            if (!textEditor) return;
            await textEditor.edit((builder) => bound(textEditor, builder, ...args));
          });
        },
        executeCommand: (command, ...rest) => this.executeCommand(command, ...rest),
        getCommands: (filterInternal) =>
          promised(() =>
            [...this.#commands.keys()].filter((command) => !filterInternal || command[0] !== "_"),
          ),
      },
      extensions: {
        get all() {
          return all();
        },
        getExtension: (id) => all().find((extension) => extension.id === id),
        // The same emitter the chrome reads (`onDidChangeExtensions`): what moves `isActive` is
        // `setActive`, and both of its branches already fire it.
        onDidChange: this.#extensionChange.event,
      },
      env: {
        appName: "codelet",
        appHost: "web",
        uiKind: UIKind.Web,
        // The browser's, and `en` where a page has no navigator at all — the server, which
        // builds no namespace, and whatever else a test runs this in.
        language: globalThis.navigator?.language || "en",
        // Once per page: `#namespace()` runs on activation and only then, so every extension
        // reads the one id. `randomUUID` is a secure context's alone, hence the fallback.
        sessionId:
          globalThis.crypto?.randomUUID?.() ??
          `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
        // Nothing here sends any, and no option turns it on: a `true` would be codelet saying
        // the reader agreed to something nobody asked them.
        isTelemetryEnabled: false,
        clipboard: {
          readText: () => clipboard().then((held) => held.readText()),
          writeText: (value) => clipboard().then((held) => held.writeText(value)),
        },
        // A gesture the reader made is this page's own activation, so this usually opens; a
        // popup blocked without one is the `false` VSCode answers with for the same reason.
        openExternal: (target) => promised(() => !!globalThis.open?.(target.toString(), "_blank")),
        // Whatever the document was served over, which is the only scheme a link into this
        // page could ever carry. `https` where there is no location to read — a server, a test.
        uriScheme: globalThis.location?.protocol.replace(":", "") || "https",
        // The host's answer and nobody else's: a page has no scheme an operating system would
        // route back to it, so a workbench that was told nothing has nothing to say — a
        // rejection, as a browser that gives the page no clipboard is, rather than a URL that
        // goes somewhere the extension's author does not own.
        asExternalUri: async (target) => {
          const bridge = this.#bridge;
          if (!bridge.externalUri) {
            throw new Error("this workbench was not told where an external link comes back to");
          }
          return Uri.parse(await bridge.externalUri(target));
        },
      },
      window: {
        get activeTextEditor() {
          return activeTextEditor();
        },
        onDidChangeActiveTextEditor: this.#activeChange.event,
        get visibleTextEditors() {
          const editor = activeTextEditor();
          return editor ? [editor] : [];
        },
        // The same event said as a list: one active editor is the whole of what is reported,
        // whatever else a second group is showing.
        onDidChangeVisibleTextEditors: (listener, thisArgs, disposables) =>
          this.#activeChange.event(
            (editor) => listener.call(thisArgs, editor ? [editor] : []),
            undefined,
            disposables,
          ),
        tabGroups: {
          get all() {
            return groups();
          },
          get activeTabGroup() {
            return activeGroup();
          },
          onDidChangeTabs: this.#tabChange.event,
          onDidChangeTabGroups: this.#tabGroupChange.event,
          // The tabs those are, in the strip's own order rather than the caller's: one
          // question about everything unsaved among them is one decision for the reader.
          //
          // One question per group, and asked one after the other rather than all at once: a
          // second question raised while one is up is the first one cancelled, so a set
          // spanning two panes is two dialogs and never a race between them.
          close: async (tab) => {
            const asked = new Set(Array.isArray(tab) ? tab : [tab as Tab]);
            const answers: boolean[] = [];
            for (const group of this.#openGroups) {
              const paths = group.tabs
                .map(({ path }) => path)
                .filter((path) => asked.has(this.#tab(group.id, path)));
              if (paths.length > 0) answers.push(await this.#bridge.closeTabs(paths, group.id));
            }
            return answers.length > 0 && answers.every(Boolean);
          },
        },
        onDidChangeTextEditorSelection: this.#selectionChange.event,
        get activeColorTheme() {
          return colorTheme();
        },
        onDidChangeActiveColorTheme: this.#themeChange.event,
        // The key is an opaque handle in VSCode too, so a counter is the whole of it: what
        // holds the appearance is this map, and the type is the way back to it.
        createTextEditorDecorationType: (options) => {
          const key = `decoration-${++this.#decorationTypesMade}`;
          this.#decorationTypes.set(key, options);
          return {
            key,
            dispose: () => {
              if (!this.#decorationTypes.delete(key)) return;
              // Every file it was drawn in, since the type is gone from all of them at once.
              for (const [path, held] of this.#decorated) {
                if (!held.delete(key)) continue;
                if (held.size === 0) this.#decorated.delete(path);
                this.#editorDecorationChange.fire(path);
              }
            },
          };
        },
        registerTreeDataProvider: (viewId, provider) => this.#registerProvider(viewId, provider),
        createTreeView: (viewId, options) => this.#createTreeView(viewId, options),
        registerWebviewViewProvider: (viewId, provider) => {
          this.#webviewProviders.set(viewId, provider);
          this.#webviewChange.fire(viewId);
          return new Disposable(() => {
            if (this.#webviewProviders.get(viewId) !== provider) return;
            this.#webviewProviders.delete(viewId);
            // A frame outliving its provider would be a document nothing answers for.
            this.#webviews.get(viewId)?.dispose();
            this.#webviews.delete(viewId);
            this.#webviewChange.fire(viewId);
            // What it said beside the heading and on the icon goes with it.
            this.#viewChange.fire(viewId);
          });
        },
        // A second provider for one `viewType` is what VSCode throws for as well, and for the
        // reason a second file system provider does: it would be registered where nothing
        // could ever reach it, the first having already claimed every file that matches.
        registerCustomEditorProvider: (viewType, provider) => {
          if (this.#customProviders.has(viewType)) {
            throw new Error(`a custom editor provider for '${viewType}' is already registered`);
          }
          this.#customProviders.set(viewType, provider);
          // A tab open on one of its files has been waiting for exactly this — every editor
          // showing one, each resolved for itself.
          for (const [group, open] of this.#frames) {
            for (const [path, entry] of open) {
              if (entry.panel.viewType === viewType) this.#resolveCustomEditor(path, group, entry);
            }
          }
          return new Disposable(() => {
            if (this.#customProviders.get(viewType) !== provider) return;
            this.#customProviders.delete(viewType);
            // A frame outliving its provider would be a document nothing answers for. The tab
            // stays and asks again, which is what starting the extension back up fills.
            // A copy, not the map: what each `fire` reaches is a tab that asks for its frame
            // straight back, and a `Map` iterator visits what was appended while it ran — so
            // the rebuilt entry would land at the end of this same loop, be taken down, be
            // asked for again, and the page would stop here for good. Both levels are copied,
            // an editor asking again writing into the inner one.
            for (const [group, open] of Array.from(this.#frames)) {
              for (const [path, entry] of Array.from(open)) {
                if (entry.panel.viewType !== viewType) continue;
                open.delete(path);
                // Only while this is still the map that pane is filling: an editor that has
                // already asked for its frame back put a fresh one at that key, and emptying
                // this one is no reason to drop that.
                if (open.size === 0 && this.#frames.get(group) === open) this.#frames.delete(group);
                entry.dispose();
                this.#frameChange.fire(path);
              }
            }
          });
        },
        // `showOptions` is taken and dropped: a panel lands in the group the reader is in, and
        // no column addresses another.
        createWebviewPanel: (viewType, title, _showOptions, options) =>
          this.#createWebviewPanel(viewType, title, options),
        // Both of VSCode's overloads through one implementation: the id is the first argument
        // where a caller named one, and `""` where the alignment is what they led with.
        createStatusBarItem: (
          idOrAlignment?: string | StatusBarAlignment,
          alignmentOrPriority?: StatusBarAlignment | number,
          priority?: number,
        ) => {
          const named = typeof idOrAlignment === "string";
          return this.#statusBarItem(
            named ? idOrAlignment : "",
            (named ? (alignmentOrPriority as StatusBarAlignment | undefined) : idOrAlignment) ??
              StatusBarAlignment.Left,
            named ? priority : (alignmentOrPriority as number | undefined),
          );
        },
        setStatusBarMessage: (text: string, hideAfterTimeout?: number) => {
          // Leftmost of the left group, as VSCode puts it: a message is what the workbench is
          // saying right now, ahead of whatever the items beside it are always saying.
          const item = this.#statusBarItem("", StatusBarAlignment.Left, Number.MAX_SAFE_INTEGER);
          item.text = text;
          item.show();
          const timer =
            hideAfterTimeout === undefined
              ? undefined
              : setTimeout(() => item.dispose(), hideAfterTimeout);
          // Disposed by the caller before the timer fires, the timer has nothing left to hide.
          return new Disposable(() => {
            clearTimeout(timer);
            item.dispose();
          });
        },
        createOutputChannel: (name: string) =>
          outputChannel(name, {
            write: (level, args) => {
              if (this.#toLogs(LOGS.write, name, level, ...args)) return;
              // Nowhere else to put them, and the place they would have gone anyway. Not a
              // loss when the panel is there: it is reading the console for its own rows.
              (console[level] as (...values: unknown[]) => void)(`[${name}]`, ...args);
            },
            clear: () => this.#toLogs(LOGS.clear, name),
            reveal: (show) => this.#toLogs(LOGS.toggle, show),
          }),
        registerFileDecorationProvider: (provider) => {
          const registration = register(this.#decorators, provider);
          const subscription = provider.onDidChangeFileDecorations?.((uris) =>
            this.#refreshDecorations(uris),
          );
          // Everything already answered for is answered again: this provider was not asked.
          this.#refreshDecorations();
          return new Disposable(() => {
            subscription?.dispose();
            registration.dispose();
            this.#refreshDecorations();
          });
        },
        // No check that the id was declared: a provider registered for one that was not is a
        // shell nothing offers, which is the extension's own mistake to see and not an error
        // the host can tell from a manifest it has not finished reading.
        createTerminal: (options) => this.#createTerminal(options),
        get terminals() {
          return terminals();
        },
        get activeTerminal() {
          return activeTerminal();
        },
        onDidChangeActiveTerminal: this.#terminalActiveChange.event,
        onDidOpenTerminal: this.#terminalOpen.event,
        onDidCloseTerminal: this.#terminalClose.event,
        onDidChangeTerminalState: this.#terminalState.event,
        registerTerminalProfileProvider: (id, provider) => {
          this.#terminalProfiles.set(id, provider);
          return new Disposable(() => {
            if (this.#terminalProfiles.get(id) === provider) this.#terminalProfiles.delete(id);
          });
        },
        withProgress: (options, task) => this.withProgress(options, task),
        showQuickPick: <T extends QuickPickItem>(items: readonly T[], options?: QuickPickOptions) =>
          this.#showQuickPick(items, options),
        showInputBox: (options?: InputBoxOptions) => this.#showInputBox(options),
        createQuickPick: <T extends QuickPickItem>() => this.#quickPick<T>(),
        createInputBox: () => this.#inputBox(),
        // The tree showing, as everything else on the shared object is; an extension pinned
        // `home` reads its own through the layer `#start` puts over this.
        showWorkspaceFolderPick: (options?: WorkspaceFolderPickOptions) =>
          this.#pickWorkspaceFolder(() => this.workspace, options),
        // Under no id at all on the shared object — a link is addressed to an extension by
        // name, and this one has none. `#start` binds it to whoever is being started, which is
        // the only object an extension ever holds.
        registerUriHandler: (handler) => this.#registerUriHandler("", handler),
        // Owned by nobody here, which is what the workbench's own would be. `#start` binds
        // these three to the extension it is starting, so a stopped one settles its own.
        ...this.#messages(),
        showTextDocument: async (uri, options) => {
          const path = pathOf(uri);
          // A document nothing has read yet is read before it is revealed, so the editor
          // this answers with is one whose text is there — and so a provider that cannot
          // serve it rejects here rather than opening a tab onto nothing.
          if (isVirtual(path)) await this.openDocument(uri);
          // A preview by default, as VSCode's own is and as every click in a sidebar view
          // here is: an extension revealing a file is browsing, not a decision to keep a tab.
          // `preview: false` is what anything opening several at once has to say, one slot
          // being unable to hold two of them.
          this.#bridge.open(
            path,
            options?.selection && cursorOf(options.selection),
            options?.preview ?? true,
          );
          return this.#textEditor(path, options?.selection);
        },
      },
      tasks: {
        registerTaskProvider: (type, provider) => register(this.#taskProviders, { type, provider }),
        fetchTasks: (filter) => this.#fetchTasks(filter),
        executeTask: (task) => this.#executeTask(task),
        get taskExecutions() {
          return taskExecutions();
        },
        onDidStartTask: this.#taskStart.event,
        onDidEndTask: this.#taskEnd.event,
      },
      // Both of these are per tree, and the shared pair is the tree showing; every extension
      // is handed its own ({@link #languagesApi}, {@link #workspace}), which is what makes
      // `home` in a manifest mean anything.
      languages: this.#languagesApi(() => this.workspace),
      workspace: this.#workspace(() => this.workspace),
      // And these two are per extension for a different reason — what they register is disposed
      // with whoever registered it, and a grant is one extension's — so the shared pair owns
      // nothing, names nobody, and is never handed over.
      scm: this.#scmApi(),
      CodeAction,
      CodeActionKind,
      CodeActionTriggerKind,
      CodeLens,
      Color,
      ColorInformation,
      ColorPresentation,
      DocumentLink,
      SelectionRange,
      CompletionItem,
      CompletionItemKind,
      CompletionTriggerKind,
      Diagnostic,
      DiagnosticRelatedInformation,
      DiagnosticSeverity,
      DiagnosticTag,
      DocumentSymbol,
      DocumentHighlight,
      DocumentHighlightKind,
      FoldingRange,
      FoldingRangeKind,
      InlayHint,
      InlayHintKind,
      InlayHintLabelPart,
      SymbolInformation,
      SymbolKind,
      SymbolTag,
      CancellationTokenSource,
      Disposable,
      EventEmitter,
      FileChangeType,
      FileDecoration,
      FilePermission,
      FileSystemError,
      FileType,
      Hover,
      Location,
      MarkdownString,
      SignatureHelpTriggerKind,
      Uri,
      Position,
      Range,
      Selection,
      EndOfLine,
      TextDocumentSaveReason,
      TextEdit,
      WorkspaceEdit,
      QuickPickItemKind,
      QuickInputButtons,
      InputBoxValidationSeverity,
      ConfigurationTarget,
      ExtensionMode,
      ColorThemeKind,
      UIKind,
      StatusBarAlignment,
      ProgressLocation,
      LanguageStatusSeverity,
      TabInputCustom,
      TabInputTerminal,
      TabInputText,
      TabInputTextDiff,
      TabInputWebview,
      TerminalProfile,
      TerminalExitReason,
      Task,
      CustomExecution,
      TaskScope,
      TaskGroup,
      ViewColumn,
      TreeItem,
      TreeItemCheckboxState,
      TreeItemCollapsibleState,
      ThemeColor,
      ThemeIcon,
      DataTransfer,
      DataTransferItem,
      DocumentDropEdit,
      DocumentPasteEdit,
      DocumentDropOrPasteEditKind,
      DocumentPasteTriggerKind,
    };
  }
}
