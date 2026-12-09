import type { ExtensionInfo } from "../define.ts";
import type {
  DecorationRenderOptions,
  FileDecoration,
  FileDecorationProvider,
  TextEditorDecorationType,
  ThemeColor,
} from "./decoration.ts";
import type {
  ConfigurationChangeEvent,
  ConfigurationTarget,
  WorkspaceConfiguration,
} from "./configuration.ts";
import type { Disposable, Event, EventEmitter } from "./disposable.ts";
import type { TextEdit, TextEditorEdit, WorkspaceEdit } from "./edit.ts";
import type { Clipboard, UIKind } from "./env.ts";
import type {
  FileChangeType,
  FilePermission,
  FileStat,
  FileSystemError,
  FileSystemProvider,
  FileType,
} from "./filesystem.ts";
import type {
  CancellationToken,
  CancellationTokenSource,
  CodeAction,
  CodeActionKind,
  CodeActionProvider,
  CodeActionTriggerKind,
  CodeLens,
  CodeLensProvider,
  Color,
  ColorInformation,
  ColorPresentation,
  CompletionItem,
  CompletionItemKind,
  CompletionItemProvider,
  CompletionTriggerKind,
  DeclarationProvider,
  DefinitionProvider,
  Diagnostic,
  DiagnosticChangeEvent,
  DiagnosticCollection,
  DiagnosticRelatedInformation,
  DiagnosticSeverity,
  DiagnosticTag,
  DocumentColorProvider,
  DocumentDropEdit,
  DocumentDropEditProvider,
  DocumentDropEditProviderMetadata,
  DocumentDropOrPasteEditKind,
  DocumentFormattingEditProvider,
  DocumentHighlightProvider,
  DocumentLink,
  DocumentLinkProvider,
  DocumentPasteEdit,
  DocumentPasteEditProvider,
  DocumentPasteProviderMetadata,
  DocumentPasteTriggerKind,
  DocumentRangeFormattingEditProvider,
  DocumentHighlight,
  DocumentHighlightKind,
  DocumentSelector,
  DocumentSymbol,
  DocumentSymbolProvider,
  FoldingRange,
  FoldingRangeKind,
  FoldingRangeProvider,
  Hover,
  HoverProvider,
  ImplementationProvider,
  InlayHint,
  InlayHintKind,
  InlayHintLabelPart,
  InlayHintsProvider,
  Location,
  MarkdownString,
  OnTypeFormattingEditProvider,
  ReferenceProvider,
  RenameProvider,
  SelectionRange,
  SelectionRangeProvider,
  SignatureHelpProvider,
  SignatureHelpTriggerKind,
  SymbolInformation,
  SymbolKind,
  SymbolTag,
  TypeDefinitionProvider,
  WorkspaceSymbolProvider,
} from "./languages.ts";
import type { ExtensionMode, Memento, SecretStorage } from "./memento.ts";
import type { MessageOptions } from "./message.ts";
import type { LogOutputChannel, OutputChannel } from "./output.ts";
import type { Position, Range, Selection } from "./position.ts";
import type { Progress, ProgressLocation, ProgressOptions, ProgressStep } from "./progress.ts";
import type {
  InputBox,
  InputBoxOptions,
  InputBoxValidationSeverity,
  QuickInputButtons,
  QuickPick,
  QuickPickItem,
  QuickPickItemKind,
  QuickPickOptions,
  WorkspaceFolderPickOptions,
} from "./quickpick.ts";
import type { SourceControl } from "./scm.ts";
import type {
  LanguageStatusItem,
  LanguageStatusSeverity,
  StatusBarAlignment,
  StatusBarItem,
} from "./status.ts";
import type {
  TabGroups,
  TabInputCustom,
  TabInputTerminal,
  TabInputText,
  TabInputTextDiff,
  TabInputWebview,
} from "./tabs.ts";
import type {
  CustomExecution,
  Task,
  TaskEndEvent,
  TaskFilter,
  TaskGroup,
  TaskProvider,
  TaskScope,
  TaskStartEvent,
  TaskExecution,
} from "./tasks.ts";
import type { ColorTheme, ColorThemeKind } from "./theme.ts";
import type { DataTransfer, DataTransferItem } from "./transfer.ts";
import type {
  ExtensionTerminalOptions,
  Terminal,
  TerminalExitReason,
  TerminalProfile,
  TerminalProfileProvider,
} from "./terminal.ts";
import type {
  ThemeIcon,
  TreeDragAndDropController,
  TreeItem,
  TreeItemCheckboxState,
  TreeItemCollapsibleState,
} from "./tree.ts";
import type { Uri, UriStatics } from "./uri.ts";
import type {
  CustomReadonlyEditorProvider,
  ViewColumn,
  WebviewOptions,
  WebviewPanel,
  WebviewViewProvider,
} from "./webview.ts";

/** VSCode's `Thenable` is `PromiseLike` under another name; codelet says the standard one. */
export type ProviderResult<T> = T | undefined | null | PromiseLike<T | undefined | null>;

export interface TreeDataProvider<T> {
  onDidChangeTreeData?: Event<T | T[] | undefined | null | void>;
  getTreeItem(element: T): TreeItem | PromiseLike<TreeItem>;
  getChildren(element?: T): ProviderResult<T[]>;
  /**
   * The row above this one, or nothing for one at the root. What `TreeView.reveal` walks up:
   * a tree whose provider has none can only reveal a row already showing.
   */
  getParent?(element: T): ProviderResult<T>;
  /**
   * The rest of a row, asked for once the pointer is on it — VSCode's own trigger, and the
   * whole reason to have this rather than a `getTreeItem` that answers everything. What comes
   * back is what the row is then drawn and clicked through, so a provider filling in the
   * members it left undefined — a `tooltip`, a `command` — is what it is for. Asked once per
   * row, and never for a row nothing has pointed at.
   */
  resolveTreeItem?(item: TreeItem, element: T, token: CancellationToken): ProviderResult<TreeItem>;
}

/**
 * What an extension is handed at `activate`: its teardown, its state, and the two facts about
 * itself it has no other way to reach.
 *
 * Four of VSCode's members are about a directory — `extensionUri`, `extensionPath`,
 * `asAbsolutePath` and the storage and log paths — and a built-in here is a module in the
 * page's bundle with no directory anywhere ({@link ../../.agents/extensions/host.md}). An
 * extension the reader installed does have files, and `codelet/extensions/vsix` answers those
 * in a layer of its own over this one, the way it does `env`.
 */
export interface ExtensionContext {
  readonly subscriptions: { dispose(): any }[];
  /**
   * What this extension has written down, whatever tree the reader is in
   * ({@link ./memento.ts | Memento}), kept where the workbench keeps the reader's settings.
   * `setKeysForSync` is left off: it names the keys a second machine would be sent, and there
   * is no second machine and no sync service here.
   */
  readonly globalState: Memento;
  /** The same, per tree — the one this extension is in, which is its manifest's to decide. */
  readonly workspaceState: Memento;
  /** What must not be written down, for as long as the page lives
   * ({@link ./memento.ts | ExtensionState.secrets}). */
  readonly secrets: SecretStorage;
  /** `Production`, this being the one way an extension is started here. */
  readonly extensionMode: ExtensionMode;
  /** Itself, as `extensions.getExtension` would have answered — `isActive` live with it. */
  readonly extension: ExtensionInfo;
}

export interface TextLine {
  readonly lineNumber: number;
  readonly text: string;
  readonly range: Range;
  /** The same span with the newline that ends it, which the last line of a file has not. */
  readonly rangeIncludingLineBreak: Range;
  /** Where the indent stops, and the line's length where there is nothing but indent. */
  readonly firstNonWhitespaceCharacterIndex: number;
  readonly isEmptyOrWhitespace: boolean;
}

/**
 * Which line ending a document is written with. A const object for the reason
 * `DiagnosticSeverity` is one, and VSCode's own numbering — an extension compares against
 * `EndOfLine.LF` rather than against `1`.
 */
export const EndOfLine = { LF: 1, CRLF: 2 } as const;

export type EndOfLine = (typeof EndOfLine)[keyof typeof EndOfLine];

/** As much of a document as an in-memory string can honestly answer. */
export interface TextDocument {
  readonly uri: Uri;
  readonly fileName: string;
  /** Derived from the path, since nothing here has a per-document setting to override it. */
  readonly languageId: string;
  readonly version: number;
  readonly lineCount: number;
  /**
   * Whether the tab holding it wears the unsaved dot, which is whether `getText` is a buffer
   * over the file rather than the file. The shell's own answer, and false for a document of a
   * tree nothing is showing, a workspace behind the one showing having no tabs to be dirty in.
   */
  readonly isDirty: boolean;
  /**
   * Always false. An untitled document is one with text and no file, and there is nothing here
   * that makes one: every document is a path in the tree or a uri a provider served, and
   * `workspace.openTextDocument` takes a `Uri` alone.
   */
  readonly isUntitled: boolean;
  /** Whether it is no longer one of `workspace.textDocuments` — the tab holding it has gone. */
  readonly isClosed: boolean;
  /** Read off the first line break in the text, there being no per-document setting here. */
  readonly eol: EndOfLine;
  /**
   * The reader's own `Mod-S` asked for from here: the two save events, then the tab's dot
   * dropped. Answers whether it saved — a document nothing is showing, and one a provider
   * served, are both false.
   */
  save(): PromiseLike<boolean>;
  getText(range?: Range): string;
  lineAt(line: number): TextLine;
  lineAt(position: Position): TextLine;
  positionAt(offset: number): Position;
  offsetAt(position: Position): number;
  /**
   * The word under that position, or nothing where the position is not in one — what every
   * hover and definition provider asks before it answers anything. The pattern is VSCode's
   * own default unless one is passed, written down here once rather than in each of them.
   *
   * A position at either edge of a word is in it, the caret after the last character being
   * where a reader who has just typed one is.
   */
  getWordRangeAtPosition(position: Position, regex?: RegExp): Range | undefined;
  /** That range inside this document: a line past the end is the last, and so on. */
  validateRange(range: Range): Range;
  validatePosition(position: Position): Position;
}

/**
 * Where the editor is looking is read-only: the caret is codelet's to set, through its own API.
 * What is *in* the document is not — `edit` is the single-document half of `applyEdit`, and one
 * call is one transaction, so VSCode's `EditOptions` (`undoStopBefore`, `undoStopAfter`) is left
 * off: there are no undo stops to place inside one.
 */
export interface TextEditor {
  readonly document: TextDocument;
  readonly selection: Selection;
  readonly selections: readonly Selection[];
  /**
   * Fill the builder and the lot is applied at once, in the coordinates of the document as it
   * is now. Answers whether it was applied — `false` for a file the tree no longer holds — and
   * rejects where two of the edits touch the same span.
   */
  edit(callback: (editBuilder: TextEditorEdit) => void): PromiseLike<boolean>;
  /**
   * Draw that type over these ranges of this file, replacing whatever it was last drawn over.
   * An empty array is the type taken off, as VSCode's is.
   *
   * Ranges alone: VSCode also takes `DecorationOptions[]`, which is a range with a hover
   * message and per-range overrides of the type's own appearance, and neither is something
   * codelet renders.
   */
  setDecorations(decorationType: TextEditorDecorationType, ranges: readonly Range[]): void;
}

/**
 * The caret moved, or the selection around it did. VSCode's `kind` is left out — it says
 * whether a keyboard, the mouse or a command moved the caret, and what reaches codelet is a
 * `Cursor` off the view's update listener, which has no such answer to give.
 */
export interface TextEditorSelectionChangeEvent {
  readonly textEditor: TextEditor;
  readonly selections: readonly Selection[];
}

/**
 * `viewColumn` is left out — where a file opens is the group the reader is in, and no column
 * addresses another — and so is `preserveFocus`: what shows a file here is what selects its tab.
 */
export interface TextDocumentShowOptions {
  selection?: Range;
  /**
   * VSCode's own, and its own default: `true` opens the file in the preview slot, which is
   * where every click in a sidebar view lands. `false` is a tab that stays, and what anything
   * opening several files at once has to say — one slot cannot hold two of them.
   */
  preview?: boolean;
}

/**
 * One replaced span, in the coordinates of the document as it was before. The tree holds whole
 * files rather than a buffer of edits, so what codelet can say about a write is the one
 * contiguous span between the common head and tail of the two texts — which is the same
 * narrowing `Editor.setValue` does, and means two edits in different places of a file arrive
 * as one change covering everything between them.
 */
export interface TextDocumentContentChangeEvent {
  readonly range: Range;
  readonly rangeOffset: number;
  readonly rangeLength: number;
  readonly text: string;
}

/**
 * VSCode's `reason` is left out. It says a change was an undo or a redo, and every write
 * reaches the tree the same way here — an always-undefined one would be this claiming a real
 * undo was neither.
 */
export interface TextDocumentChangeEvent {
  readonly document: TextDocument;
  /** One change at most: see {@link TextDocumentContentChangeEvent}. Empty where the text did
   * not move — a language set on the file is a document change and no edit. */
  readonly contentChanges: readonly TextDocumentContentChangeEvent[];
}

/**
 * Why a save is happening. `Manual` is the only one codelet fires — a workbench has no
 * auto-save to delay one and no window to lose the focus of — and the other two are declared
 * because a listener written for VSCode compares against them.
 */
export const TextDocumentSaveReason = { Manual: 1, AfterDelay: 2, FocusOut: 3 } as const;

export type TextDocumentSaveReason =
  (typeof TextDocumentSaveReason)[keyof typeof TextDocumentSaveReason];

/**
 * A save about to happen, and the one chance to change the file first — format on save, which
 * is where most readers meet formatting at all. `waitUntil` is the whole of it: the save waits
 * on what it is given, and the edits it resolves with land in the buffer, so what a formatter
 * left is what goes into the tree. One `waitUntil` rather than VSCode's two: its second takes a
 * thenable of anything, which is a save waiting on work that changes no text.
 */
export interface TextDocumentWillSaveEvent {
  readonly document: TextDocument;
  readonly reason: TextDocumentSaveReason;
  /** Called during the event and never after it: a listener that has returned is done. */
  waitUntil(thenable: PromiseLike<TextEdit[]>): void;
}

/** Files that were made, and the same shape for ones that went. One event per gesture rather
 * than per file: a folder dropped into the explorer is one of these carrying all of them, and a
 * directory is a file here as it is in VSCode. */
export interface FileCreateEvent {
  readonly files: readonly Uri[];
}

export interface FileDeleteEvent {
  readonly files: readonly Uri[];
}

/** And the one a watcher cannot say at all: a file that moved, rather than a delete and a
 * create nothing could pair back up. */
export interface FileRenameEvent {
  readonly files: readonly { readonly oldUri: Uri; readonly newUri: Uri }[];
}

/**
 * The moment before one of those, and the whole of what it is for is `waitUntil`: a listener
 * hands over a `WorkspaceEdit` and it is in the tree before the operation happens — which is
 * how a language server fixes the imports of a file the reader has just moved.
 *
 * One `waitUntil` rather than VSCode's two, as {@link TextDocumentWillSaveEvent} carries one:
 * its second takes a thenable of anything, which is an operation waiting on work that changes
 * no text. VSCode's `token` is left out — nothing here cancels a gesture the reader has made.
 */
export interface FileWillCreateEvent {
  readonly files: readonly Uri[];
  /** Called during the event and never after it: a listener that has returned is done. */
  waitUntil(thenable: PromiseLike<WorkspaceEdit>): void;
}

export interface FileWillDeleteEvent {
  readonly files: readonly Uri[];
  waitUntil(thenable: PromiseLike<WorkspaceEdit>): void;
}

export interface FileWillRenameEvent {
  readonly files: readonly { readonly oldUri: Uri; readonly newUri: Uri }[];
  waitUntil(thenable: PromiseLike<WorkspaceEdit>): void;
}

/**
 * The only way to hear a delete: a gone file has no document, so `onDidChangeTextDocument`
 * cannot carry one. Anything deriving a list from the tree wants this as well as that.
 */
export interface FileSystemWatcher extends Disposable {
  readonly ignoreCreateEvents: boolean;
  readonly ignoreChangeEvents: boolean;
  readonly ignoreDeleteEvents: boolean;
  readonly onDidCreate: Event<Uri>;
  readonly onDidChange: Event<Uri>;
  readonly onDidDelete: Event<Uri>;
}

/**
 * `manageCheckboxStateManually` is left out: a checkbox here is the provider's own state
 * rather than a model the pane keeps — which is what a manual flag would be turning off.
 */
export interface TreeViewOptions<T> {
  treeDataProvider: TreeDataProvider<T>;
  /** A button in the view's title row that shuts every row of it. */
  showCollapseAll?: boolean;
  /** Whether a modifier-click adds a row to the selection rather than replacing it. */
  canSelectMany?: boolean;
  /** What makes the rows drag, and what takes a drop on one of them. */
  dragAndDropController?: TreeDragAndDropController<T>;
}

/** A count on the container's icon in the activity bar, and what to call it. */
export interface ViewBadge {
  readonly tooltip: string;
  readonly value: number;
}

/** Which rows were checked or unchecked, and what they are now. */
export interface TreeCheckboxChangeEvent<T> {
  readonly items: readonly [T, TreeItemCheckboxState][];
}

/** What the reader has picked out, in the order the rows are drawn in. */
export interface TreeViewSelectionChangeEvent<T> {
  readonly selection: readonly T[];
}

/** The pane was mounted or taken away, which is the whole of what `visible` means here. */
export interface TreeViewVisibilityChangeEvent {
  readonly visible: boolean;
}

/** A row unfolded or shut, whichever event carried it. */
export interface TreeViewExpansionEvent<T> {
  readonly element: T;
}

/**
 * A registered view, as its extension holds it. `message` is the line above the rows —
 * what a summary or a hint is written to; `registerTreeDataProvider` has nowhere to put one,
 * which is the whole reason to create a view instead. `description` reads beside the
 * container's heading and `badge` on its icon, both being what VSCode does with them.
 *
 * Everything about a row — which of them is picked out, which are unfolded, where the caret is
 * — belongs to the pane rather than to this object, so all of it is answered while a pane is
 * mounted and none of it while one is not.
 */
export interface TreeView<T = unknown> {
  message?: string;
  title?: string;
  description?: string;
  badge?: ViewBadge | undefined;
  readonly visible: boolean;
  /** The rows picked out, which a pane taken away leaves empty. */
  readonly selection: readonly T[];
  readonly onDidChangeSelection: Event<TreeViewSelectionChangeEvent<T>>;
  readonly onDidChangeVisibility: Event<TreeViewVisibilityChangeEvent>;
  readonly onDidExpandElement: Event<TreeViewExpansionEvent<T>>;
  readonly onDidCollapseElement: Event<TreeViewExpansionEvent<T>>;
  readonly onDidChangeCheckboxState: Event<TreeCheckboxChangeEvent<T>>;
  /**
   * Unfold everything above that row, pick it out and put the caret on it. `getParent` is what
   * it walks up, so a provider without one reveals only what is already at the root; `expand`
   * is the row's own children, `true` for one level and a number for that many.
   *
   * Settles when the pane has done it, and settles having done nothing where there is no pane
   * — the rows being the only place any of this is held.
   */
  reveal(
    element: T,
    options?: { select?: boolean; focus?: boolean; expand?: boolean | number },
  ): PromiseLike<void>;
  dispose(): any;
}

/**
 * A document that is nobody's file, read once when a tab opens it — a definition in a
 * dependency, a diff of something, anything an extension can write down but not put in the
 * tree. Readonly by construction, which is the difference from `registerFileSystemProvider`:
 * there is no `writeFile` to answer.
 *
 * VSCode's optional `onDidChange` is left out. It says the text at that uri has moved, and
 * what would have to act on it is the editor showing it — chrome no part of this namespace
 * can reach — so an extension firing it would be watching nothing happen. A provider whose
 * document changes registers a file system provider instead, whose writes the editor is
 * already reading.
 */
export interface TextDocumentContentProvider {
  provideTextDocumentContent(uri: Uri, token: CancellationToken): ProviderResult<string>;
}

/**
 * A link that arrived, handed to the extension it names. There is nothing in a page that can
 * route one — a URL is the embedding host's, not the workbench's — so what reaches this is
 * `Workbench.handleUri`, a call the host makes when it sees one
 * ({@link ../../workbench/workbench.tsx}). A workbench nobody calls it on fires nothing, and
 * registering here still costs the extension only the `Disposable` it gets back.
 */
export interface UriHandler {
  handleUri(uri: Uri): ProviderResult<void>;
}

/**
 * `workspace.fs`, and the one way an extension writes to the tree: a `file:` URI is the
 * workbench's own, and anything else is the provider registered for that scheme, which is
 * readonly here — a mutation of one throws, as it does in VSCode.
 *
 * `isWritableFileSystem` is left out — codelet cannot answer it honestly — and neither
 * `delete` nor `rename` takes VSCode's options: a delete is recursive and there is no trash,
 * and a rename never overwrites, so an option codelet would read and not honour is absent
 * rather than taken. `copy` does take its one option, that one being honoured.
 */
export interface FileSystem {
  stat(uri: Uri): PromiseLike<FileStat>;
  readDirectory(uri: Uri): PromiseLike<[string, FileType][]>;
  /** `mkdirp`, as VSCode's is: the parents come too, and a directory already there is no error. */
  createDirectory(uri: Uri): PromiseLike<void>;
  readFile(uri: Uri): PromiseLike<Uint8Array>;
  writeFile(uri: Uri, content: Uint8Array): PromiseLike<void>;
  /** Recursive, the workbench's own delete being recursive. */
  delete(uri: Uri): PromiseLike<void>;
  rename(source: Uri, target: Uri): PromiseLike<void>;
  /** Recursive too, and refused where the target is taken unless `overwrite` says otherwise. */
  copy(source: Uri, target: Uri, options?: { overwrite?: boolean }): PromiseLike<void>;
}

/**
 * The one folder there is. codelet's trees are a stack rather than a multi-root workspace
 * ({@link ../../workbench/workspace.ts}), so `workspaceFolders` is one entry forever and this
 * is what it holds: the root, whatever the host called it, at index 0.
 *
 * VSCode's `updateWorkspaceFolders` and `workspaceFile` stay out with the model they belong to —
 * a path is a file's whole identity here, so there is nothing to add a second folder to and no
 * `.code-workspace` behind it. `getWorkspaceFolder` is answered, there being one honest answer
 * to give: this folder for a file of the tree, and nothing for a document a provider serves.
 */
export interface WorkspaceFolder {
  readonly uri: Uri;
  readonly name: string;
  readonly index: number;
}

/** The namespace an extension is handed in place of `import * as vscode from "vscode"`. */
export interface VSCodeApi {
  commands: {
    registerCommand(command: string, callback: (...args: any[]) => any, thisArg?: any): Disposable;
    /**
     * The same, for a command that is about the document showing: it does not run when there
     * is no active editor, and what it is handed is that editor and a builder whose edits land
     * together, exactly as `TextEditor.edit`'s do.
     */
    registerTextEditorCommand(
      command: string,
      callback: (textEditor: TextEditor, edit: TextEditorEdit, ...args: any[]) => void,
      thisArg?: any,
    ): Disposable;
    executeCommand<T = unknown>(command: string, ...rest: any[]): PromiseLike<T>;
    getCommands(filterInternal?: boolean): PromiseLike<string[]>;
  };
  /**
   * What else is running, and when that changed. The list is not fixed either way:
   * `codelet.extensions.setActive` stops one and starts it again, which moves `isActive` on it,
   * and `codelet.extensions.install` puts one in the list that the workbench was not built with.
   * VSCode fires its own `onDidChange` for exactly these (an extension "installed, uninstalled,
   * enabled or disabled").
   */
  extensions: {
    readonly all: readonly ExtensionInfo[];
    /** The one with that id, which is a find over {@link all}. `undefined` for one this
     * workbench was not handed and nothing has installed. */
    getExtension(extensionId: string): ExtensionInfo | undefined;
    /**
     * One was stopped or started. Not the activation pass: that is the list being handed over
     * rather than a change to it, and an extension listening from inside its own `activate`
     * would hear an event for every neighbour after it.
     */
    readonly onDidChange: Event<void>;
  };
  /**
   * The page, in the six constants and the two calls of VSCode's `env` a browser can answer
   * honestly. The rest is left out for three reasons rather than one
   * ([host.md](../../../.agents/extensions/host.md)): a page is not a machine, so `machineId`,
   * `remoteName`, `appRoot`, `shell`, `onDidChangeShell`, `isNewAppInstall` and `isAppPortable`
   * have nothing to name and `asExternalUri` has one machine on both sides of it; a page does
   * not own its address, so
   * `uriScheme` and `window.registerUriHandler` are two thirds of a round trip nothing here
   * could complete; and `logLevel`, `onDidChangeLogLevel`, `onDidChangeTelemetryEnabled` and
   * `createTelemetryLogger` would each be a constant with an event beside it that could never
   * fire, or a logger writing nowhere.
   */
  env: {
    /** This workbench rather than VSCode: an extension branching on the name is asking where
     * it is running, and the honest answer is somewhere that is not VSCode. */
    readonly appName: string;
    /** `"web"`, which is what VSCode for the Web answers and what this always is. */
    readonly appHost: string;
    readonly uiKind: UIKind;
    /** The browser's own, an extension's messages having nowhere else to be translated from.
     * VSCode answers the language its UI is displayed in, and this is displayed in a page. */
    readonly language: string;
    /**
     * One per page load, which is the whole of what a session is here: VSCode's changes every
     * time the editor is started, and starting this is opening the page.
     */
    readonly sessionId: string;
    /**
     * `false`, and a fact rather than a default nobody got round to changing — nothing in
     * codelet sends telemetry anywhere, and there is no setting a host could turn on. An
     * extension asking whether the reader agreed to any is owed the no.
     */
    readonly isTelemetryEnabled: boolean;
    readonly clipboard: Clipboard;
    /**
     * A second tab onto that address — `window.open`, and whether it opened, which is VSCode's
     * own answer and the honest one here: a popup a browser blocked without a gesture behind it
     * is a `false` the caller has to say something about.
     */
    openExternal(target: Uri): PromiseLike<boolean>;
    /**
     * The page's own protocol — `https`, or whatever the document was served over. What an
     * extension builds out of it is a callback, and a callback here is only ever addressable
     * through {@link asExternalUri}: the string this makes on its own names a domain the
     * extension's author does not own, which is why the two are declared together and neither
     * is here without the other ({@link ./types.ts} `UriHandler`).
     */
    readonly uriScheme: string;
    /**
     * The address to hand out for a link that has to come back into this workbench. A page has
     * no scheme an operating system would route back to it, so the answer is the embedding
     * host's — `WorkbenchOptions.externalUri` is where it comes from, and a workbench that was
     * given none rejects rather than answering with a URL that goes somewhere else.
     */
    asExternalUri(target: Uri): PromiseLike<Uri>;
  };
  window: {
    readonly activeTextEditor: TextEditor | undefined;
    onDidChangeActiveTextEditor: Event<TextEditor | undefined>;
    /**
     * One editor group and one file showing in it, so this is `activeTextEditor` in an array
     * or an empty one — which is the honest answer rather than a narrowing, and the list a
     * decoration is drawn over in a great deal of extension code.
     */
    readonly visibleTextEditors: readonly TextEditor[];
    /** The same moment `onDidChangeActiveTextEditor` reports, said the other way. */
    readonly onDidChangeVisibleTextEditors: Event<readonly TextEditor[]>;
    /**
     * Everything the reader has open rather than the one file they are looking at
     * ({@link ./tabs.ts}). The tree showing, as `activeTextEditor` is: what an extension
     * pinned `home` sees while a workspace of somebody else's is open is that workspace's
     * tabs, those being the tabs there are.
     */
    readonly tabGroups: TabGroups;
    /**
     * Where the caret is now, whenever it moves. A tab switch is not one — that is
     * `onDidChangeActiveTextEditor`, which carries the editor and the selection it opened on.
     */
    onDidChangeTextEditorSelection: Event<TextEditorSelectionChangeEvent>;
    /**
     * What the workbench is painted in ({@link ColorTheme}) — the one fact about the page an
     * extension has no other way to reach, and the one a webview needs most: its frame is a
     * whole document that has to style itself, it is rebuilt whenever this changes, and
     * nothing in it can find out what it changed to.
     */
    readonly activeColorTheme: ColorTheme;
    /** And when it did. The kind is what fires it: a light theme swapped for another light one
     * is a repaint of the chrome, and nothing an extension could act on. */
    readonly onDidChangeActiveColorTheme: Event<ColorTheme>;
    /**
     * An appearance to draw ranges in, which `TextEditor.setDecorations` then hands ranges to.
     * The type is the identity: setting ranges again replaces what that type was drawn over,
     * and disposing it takes them out of every file at once.
     */
    createTextEditorDecorationType(options: DecorationRenderOptions): TextEditorDecorationType;
    registerTreeDataProvider<T>(viewId: string, provider: TreeDataProvider<T>): Disposable;
    createTreeView<T>(viewId: string, options: TreeViewOptions<T>): TreeView<T>;
    /**
     * What fills a view the manifest declared as a webview rather than a tree. Resolved when
     * the view first mounts, and disposed when it unmounts: a frame is a document, not state.
     */
    registerWebviewViewProvider(viewId: string, provider: WebviewViewProvider): Disposable;
    /**
     * What fills a tab whose file a manifest's `customEditors` claimed — an image, a sound,
     * anything the editor could only show as the text it is not. Readonly is the only kind
     * codelet takes: `CustomEditorProvider`'s other half is an edit stack with nowhere to go.
     */
    registerCustomEditorProvider(
      viewType: string,
      provider: CustomReadonlyEditorProvider,
    ): Disposable;
    /**
     * A document of the extension's own in a tab of its own — a custom editor with no file
     * under it, which is what a preview is. The tab is the workbench's from then on: closing
     * it disposes the panel, and `reveal()` is how the extension selects it again.
     *
     * `showOptions` is taken and never read: a panel opens in the group the reader is in, and
     * no column addresses another.
     */
    createWebviewPanel(
      viewType: string,
      title: string,
      showOptions: ViewColumn,
      options?: WebviewOptions,
    ): WebviewPanel;
    showTextDocument(uri: Uri, options?: TextDocumentShowOptions): PromiseLike<TextEditor>;
    /**
     * A line in the footer, hidden until `show()`. Both of VSCode's overloads: an id first
     * for a caller who has something to call the item, or the alignment for one who does not.
     */
    createStatusBarItem(
      id: string,
      alignment?: StatusBarAlignment,
      priority?: number,
    ): StatusBarItem;
    createStatusBarItem(alignment?: StatusBarAlignment, priority?: number): StatusBarItem;
    /**
     * Say one thing once: `createStatusBarItem` and a timer, which is the whole of what
     * VSCode's is. Leftmost of the left group, and gone when the timeout runs out or when
     * the caller disposes what this answered with, whichever comes first.
     *
     * VSCode's other two overloads are left out — one takes no timeout and is a message
     * nothing takes away, and one takes a `Thenable` to hide it, which is `withProgress`
     * spelt differently and without its spinner.
     */
    setStatusBarMessage(text: string, hideAfterTimeout?: number): Disposable;
    /**
     * Somewhere to write that is not a file and not the reader's own console — a language
     * client's handshake, a mirror's pushes, whatever an extension would otherwise have had
     * nowhere to say. `codelet/extensions/logs` is the panel it shows in, and an optional
     * one: a workbench without it has channels that write through to the console instead.
     *
     * VSCode's `languageId` second argument is left out, a row being a row here.
     */
    createOutputChannel(name: string, options: { readonly log: true }): LogOutputChannel;
    createOutputChannel(name: string): OutputChannel;
    /**
     * What a file wears in the explorer beside its name, which is where a git extension's
     * `M` and its colour come from. Every provider is asked and the first to answer wins;
     * a decoration saying `propagate` also tints the directories holding that file.
     */
    registerFileDecorationProvider(provider: FileDecorationProvider): Disposable;
    /**
     * What opens a shell the manifest's `contributes.terminal.profiles` declared, by the same
     * id. VSCode's exact call, and the one an extension needs to bring a terminal of its own:
     * the terminal showing it is `codelet/extensions/terminal`, which never hears the id.
     */
    registerTerminalProfileProvider(id: string, provider: TerminalProfileProvider): Disposable;
    /**
     * A terminal of this extension's own, in a tab of the panel: VSCode's exact call, and the
     * half of its `TerminalOptions` union codelet can answer — a `Pseudoterminal` the extension
     * already holds, rather than a shell path to spawn.
     *
     * What draws it is `codelet/extensions/terminal`, which is handed the list the way it is
     * handed the profiles; a workbench without that extension has a terminal that runs and
     * nothing showing it, which is what the caller wanted either way. Opening it is the
     * terminal's: `Pseudoterminal.open` is called when a tab exists, and never here.
     */
    createTerminal(options: ExtensionTerminalOptions): Terminal;
    /**
     * Every terminal there is, in the order they were made. VSCode's own list is every terminal
     * its window holds; here it is every terminal `createTerminal` made, since a tab opened from
     * a `contributes.terminal.profiles` shell is nobody's `Terminal` — the extension that
     * contributed the profile handed over a pty and never made a terminal out of it.
     */
    readonly terminals: readonly Terminal[];
    /**
     * The one the reader is typing in, and `undefined` where the tab showing is not one of
     * {@link terminals} — which the paragraph above is the whole of the reason for. What knows
     * is the extension drawing the tabs, so a workbench carrying none has nothing active.
     */
    readonly activeTerminal: Terminal | undefined;
    readonly onDidChangeActiveTerminal: Event<Terminal | undefined>;
    /** One was made. VSCode fires this at creation, before anything has opened its pty. */
    readonly onDidOpenTerminal: Event<Terminal>;
    /**
     * That terminal is gone — `dispose()`, the reader closing its tab, or the pty ending on its
     * own, which is the one an extension holding the far end has to hear about. VSCode fires it
     * for all three, and `Terminal.exitStatus` is what says which it was.
     */
    readonly onDidCloseTerminal: Event<Terminal>;
    /**
     * Its {@link Terminal.state} changed, which here is the one transition that state has: the
     * first thing typed into it, wherever from — the reader in the pane, a session mirroring it,
     * or `sendText`.
     */
    readonly onDidChangeTerminalState: Event<Terminal>;
    /**
     * Run something long and say so while it runs — a spinner and what the reports say, and a
     * bar once one of them says how far along it is. VSCode's own call, resolving with
     * whatever the task does and clearing what it drew whichever way it settles.
     *
     * `ProgressLocation` is two of VSCode's three ({@link ProgressLocation}): a line in the
     * footer, or a card in the corner for something the reader is watching rather than waiting
     * out. `cancellable` is a card's alone, and the close on one fires the token this hands
     * the task — the card stays until the task settles, which is the task's to do.
     */
    withProgress<R>(
      options: ProgressOptions,
      task: (progress: Progress<ProgressStep>, token: CancellationToken) => PromiseLike<R>,
    ): PromiseLike<R>;
    /** A tick per row and the lot of them as the answer, which is what `canPickMany` means. */
    showQuickPick<T extends QuickPickItem>(
      items: readonly T[],
      options: QuickPickOptions & { canPickMany: true },
    ): PromiseLike<T[] | undefined>;
    /** Nothing chosen — escape, or a click outside the field — answers `undefined`. */
    showQuickPick<T extends QuickPickItem>(
      items: readonly T[],
      options?: QuickPickOptions,
    ): PromiseLike<T | undefined>;
    /**
     * Ask the reader for a line of text: the same field with nothing under it to choose from,
     * and Enter is the answer. VSCode's `CancellationToken` is left off for the reason
     * `withProgress`'s is — there is nothing here for a reader to press but the two keys.
     *
     * Nothing answered — escape, or a click outside — is `undefined`, which a caller has to
     * tell from the `""` of a reader who emptied the field and pressed Enter.
     */
    showInputBox(options?: InputBoxOptions): PromiseLike<string | undefined>;
    /**
     * The same list, held open for as long as the caller wants it — items pushed into it while
     * the reader reads, a spinner over one still being filled, and every gesture an event
     * rather than an answer. `showQuickPick` is one call over this and hides itself on Enter;
     * this one is the caller's to hide.
     */
    createQuickPick<T extends QuickPickItem>(): QuickPick<T>;
    /** The same again with nothing under the field to choose from. */
    createInputBox(): InputBox;
    /**
     * Which folder of the workspace, of which there is one ({@link WorkspaceFolder}) — so this
     * is that one put to the reader, who may still escape it. VSCode asks the same question of
     * a window with one folder open in it.
     */
    showWorkspaceFolderPick(
      options?: WorkspaceFolderPickOptions,
    ): PromiseLike<WorkspaceFolder | undefined>;
    /**
     * Where a link naming this extension goes. Nothing in a page routes a URL — the address bar
     * belongs to whoever embedded this — so what reaches a handler is `Workbench.handleUri`,
     * and a workbench nobody calls it on has handlers that never fire. One handler per
     * extension, as VSCode has: a second registration replaces nothing and throws.
     */
    registerUriHandler(handler: UriHandler): Disposable;
    /**
     * Say something to the reader: a toast in the corner over the status bar, carrying the
     * severity's own glyph, the message, and a button per item. It answers the item clicked,
     * or `undefined` for one the reader closed — and for one nobody answered before the
     * extension that raised it was stopped, since a promise left open there is a leak.
     *
     * `{ modal: true }` is the other shape and is a different thing to do: a dialog over the
     * whole shell, which the reader has to answer before they carry on, with a `Cancel` beside
     * the items that answers `undefined`. What belongs in one is a question whose wrong answer
     * cannot be taken back — a file about to be overwritten, work about to be thrown away —
     * and nothing else: a card in the corner is there to be read past, and a modal is not.
     * `detail` is its second line and is VSCode's own rule, drawn in a modal alone.
     *
     * VSCode's first two overloads. The `MessageItem` pair is left out, a second shape for
     * what these strings already say.
     */
    showInformationMessage<T extends string>(
      message: string,
      ...items: T[]
    ): PromiseLike<T | undefined>;
    showInformationMessage<T extends string>(
      message: string,
      options: MessageOptions,
      ...items: T[]
    ): PromiseLike<T | undefined>;
    /** The same, in the colour a warning is drawn. */
    showWarningMessage<T extends string>(
      message: string,
      ...items: T[]
    ): PromiseLike<T | undefined>;
    showWarningMessage<T extends string>(
      message: string,
      options: MessageOptions,
      ...items: T[]
    ): PromiseLike<T | undefined>;
    /** The same, in the colour an error is drawn. */
    showErrorMessage<T extends string>(message: string, ...items: T[]): PromiseLike<T | undefined>;
    showErrorMessage<T extends string>(
      message: string,
      options: MessageOptions,
      ...items: T[]
    ): PromiseLike<T | undefined>;
  };
  languages: {
    /**
     * What this language has to say about the file showing, in the status bar and only while
     * the active editor's document matches the selector ({@link LanguageStatusItem}).
     */
    createLanguageStatusItem(id: string, selector: DocumentSelector): LanguageStatusItem;
    /** Every language there is, by id, for an extension putting them to the reader itself. */
    getLanguages(): PromiseLike<string[]>;
    /** What the file is written in, whatever its name says. The document is re-read after. */
    setTextDocumentLanguage(document: TextDocument, languageId: string): PromiseLike<TextDocument>;
    createDiagnosticCollection(name?: string): DiagnosticCollection;
    /**
     * Everything anyone has published about that file, every collection's own together and in
     * the order they were made — the read half of the namespace an extension could only write
     * to before. Its own collection is in there with the rest, there being no way to ask which
     * publisher a diagnostic came from.
     */
    getDiagnostics(resource: Uri): Diagnostic[];
    /** The same for every file with something to say about it, in this extension's own tree. */
    getDiagnostics(): [Uri, Diagnostic[]][];
    /**
     * Somebody published. One uri per event, that being the grain a collection is written at;
     * VSCode may gather several files into one, so an extension reading the array reads both.
     */
    readonly onDidChangeDiagnostics: Event<DiagnosticChangeEvent>;
    /**
     * How well a document answers a selector, for an extension doing its own dispatch: the
     * same question every registry here asks, with the score VSCode answers it with. 10 where
     * a filter named the thing it matched, 5 where only a `*` did, 0 for no.
     */
    match(selector: DocumentSelector, document: TextDocument): number;
    registerDefinitionProvider(
      selector: DocumentSelector,
      provider: DefinitionProvider,
    ): Disposable;
    /**
     * The three that are the call above again — where a name's type is declared, what
     * implements it, and where a language that separates the two declared it. Each has its own
     * command and its own row in the document's menu, and each is the first answer alone.
     */
    registerTypeDefinitionProvider(
      selector: DocumentSelector,
      provider: TypeDefinitionProvider,
    ): Disposable;
    registerImplementationProvider(
      selector: DocumentSelector,
      provider: ImplementationProvider,
    ): Disposable;
    registerDeclarationProvider(
      selector: DocumentSelector,
      provider: DeclarationProvider,
    ): Disposable;
    /**
     * Everywhere a name is used. Every provider's at once, a list being what all of them have
     * to say — and the one answer here that lands somewhere other than the editor.
     */
    registerReferenceProvider(selector: DocumentSelector, provider: ReferenceProvider): Disposable;
    /** The names in a file, which the palette lists behind `@`. */
    registerDocumentSymbolProvider(
      selector: DocumentSelector,
      provider: DocumentSymbolProvider,
    ): Disposable;
    /**
     * The same across the tree, behind `#`. No selector: what is being searched is a workspace
     * rather than a document, so there is nothing to match a provider against.
     */
    registerWorkspaceSymbolProvider(provider: WorkspaceSymbolProvider): Disposable;
    registerHoverProvider(selector: DocumentSelector, provider: HoverProvider): Disposable;
    /**
     * Every other occurrence of the name under the caret, painted where the caret comes to
     * rest. The first provider alone: two answers would be two sets of marks over the same
     * words.
     */
    registerDocumentHighlightProvider(
      selector: DocumentSelector,
      provider: DocumentHighlightProvider,
    ): Disposable;
    /**
     * Where the file folds, for something that knows its syntax. The editor folds by
     * indentation without one and goes on doing so wherever this answers nothing, so a
     * provider narrows the guess rather than replacing the mechanism.
     */
    registerFoldingRangeProvider(
      selector: DocumentSelector,
      provider: FoldingRangeProvider,
    ): Disposable;
    /**
     * What is written into the lines showing and is not in the file — a parameter's name, an
     * inferred type. Every provider's at once, as a completion round is.
     */
    registerInlayHintsProvider(
      selector: DocumentSelector,
      provider: InlayHintsProvider,
    ): Disposable;
    /**
     * The commands drawn above a line — "3 references", "Run". Every provider's at once, and
     * every lens resolved before it is drawn: a row with no title is nothing to click.
     */
    registerCodeLensProvider(selector: DocumentSelector, provider: CodeLensProvider): Disposable;
    /**
     * The spans of a file that lead somewhere — the path in an `import`, a URL in a comment.
     * Underlined where they are, and followed on the same modified click a definition takes.
     */
    registerDocumentLinkProvider(
      selector: DocumentSelector,
      provider: DocumentLinkProvider,
    ): Disposable;
    /**
     * The colours in a file, as a swatch in the line beside each of them; picking one asks the
     * same provider how this file writes a colour and puts back what it answers.
     */
    registerColorProvider(selector: DocumentSelector, provider: DocumentColorProvider): Disposable;
    /**
     * Where the selection goes when it is widened — `Shift+Alt+Right`, and `Shift+Alt+Left`
     * back down the chain the provider answered with. The first provider alone: a place has
     * one shape, as it has one outline.
     */
    registerSelectionRangeProvider(
      selector: DocumentSelector,
      provider: SelectionRangeProvider,
    ): Disposable;
    /**
     * The formatter that runs on a keystroke: the characters are what it is asked about and
     * it is asked about no others, so a language that reindents on `}` costs nothing per word.
     */
    registerOnTypeFormattingEditProvider(
      selector: DocumentSelector,
      provider: OnTypeFormattingEditProvider,
      firstTriggerCharacter: string,
      ...moreTriggerCharacter: string[]
    ): Disposable;
    /** The characters open a list unprompted; typing a word opens one either way. */
    registerCompletionItemProvider(
      selector: DocumentSelector,
      provider: CompletionItemProvider,
      ...triggerCharacters: string[]
    ): Disposable;
    /**
     * The characters open the popup; while one is up it follows every keystroke, which is
     * what VSCode's separate retrigger characters are for and why they are not taken here.
     */
    registerSignatureHelpProvider(
      selector: DocumentSelector,
      provider: SignatureHelpProvider,
      ...triggerCharacters: string[]
    ): Disposable;
    /** The whole file, which `editor.action.formatDocument` is the command for. */
    registerDocumentFormattingEditProvider(
      selector: DocumentSelector,
      provider: DocumentFormattingEditProvider,
    ): Disposable;
    /** The selection alone, behind `editor.action.formatSelection` — a separate registry
     * because it is a separate answer, and a language may have only the one. */
    registerDocumentRangeFormattingEditProvider(
      selector: DocumentSelector,
      provider: DocumentRangeFormattingEditProvider,
    ): Disposable;
    /** F2, and the one gesture here whose answer reaches other files. */
    registerRenameProvider(selector: DocumentSelector, provider: RenameProvider): Disposable;
    /**
     * What can be done about a span — the fix beside a squiggle, and whatever else a provider
     * offers where the caret is. VSCode's third argument, its `CodeActionProviderMetadata`, is
     * not taken ({@link CodeActionContext}).
     */
    registerCodeActionsProvider(
      selector: DocumentSelector,
      provider: CodeActionProvider,
    ): Disposable;
    /**
     * What a paste inserts, where the extension would write something other than what the
     * clipboard holds — a link rather than a path, an import beside a name. The metadata's
     * mime types are what decides: a paste carrying none of them is the editor's own and is
     * never held up asking.
     */
    registerDocumentPasteEditProvider(
      selector: DocumentSelector,
      provider: DocumentPasteEditProvider,
      metadata: DocumentPasteProviderMetadata,
    ): Disposable;
    /** The same for something dropped into the document rather than pasted into it. */
    registerDocumentDropEditProvider(
      selector: DocumentSelector,
      provider: DocumentDropEditProvider,
      metadata: DocumentDropEditProviderMetadata,
    ): Disposable;
  };
  workspace: {
    /** Reading and writing files, where everything else here only reads them. */
    fs: FileSystem;
    /**
     * Hand over the edits rather than the file: every `TextEdit` in it lands in the editor
     * showing that file as one transaction, so a caret, a peer's caret, a decoration and a
     * squiggle all move with the text they were on — where a whole-file write can only say one
     * contiguous span and sends everything between two edits to the end of it.
     *
     * `false` rather than half of it where a `Uri` is not a `file:` path in this extension's
     * own tree — a workspace edit is the tree's, whatever a provider registered over a scheme
     * of its own takes — and `false` too for a file operation the tree refuses: a create over a file, a
     * delete of nothing, a rename onto something. Two edits touching the same span reject, as
     * they do in VSCode.
     */
    applyEdit(edit: WorkspaceEdit): PromiseLike<boolean>;
    /**
     * What the tree the extension is in is called — `WorkbenchOptions.name`, and `undefined`
     * where the host named nothing, which is what VSCode answers with no folder open. Per
     * tree, as everything else here is: a workspace opened over the reader's own has a name
     * of its own or none.
     */
    readonly name: string | undefined;
    /**
     * The root, and only ever the root ({@link WorkspaceFolder}) — but `workspaceFolders?.[0]`
     * is the first line of a great many extensions and there is one answer to give it. Never
     * `undefined` here, a workbench always having a tree; the type says so because VSCode's
     * does, and an extension written for it already reads it that way.
     */
    readonly workspaceFolders: readonly WorkspaceFolder[] | undefined;
    /**
     * Which folder that file is in, which is the one there is ({@link WorkspaceFolder}) for
     * every path of the tree. `undefined` for a document a provider serves, that being no part
     * of any workspace — which is the same answer VSCode gives a `Uri` outside every folder,
     * and what the members that read one are written to expect.
     */
    getWorkspaceFolder(uri: Uri): WorkspaceFolder | undefined;
    /**
     * That path without the root in front of it, which is what a message about a file says.
     * `includeWorkspaceFolder` puts the folder's name back, so an unnamed tree answers with
     * the absolute path it started as. A document a `FileSystemProvider` serves is no part of
     * any tree and comes back untouched, as VSCode returns a path outside every folder.
     */
    asRelativePath(pathOrUri: string | Uri, includeWorkspaceFolder?: boolean): string;
    findFiles(include: string, exclude?: string | null, maxResults?: number): PromiseLike<Uri[]>;
    openTextDocument(uri: Uri): PromiseLike<TextDocument>;
    /**
     * Every document that is open, which here is every tab of the tree this extension is in
     * that is showing text — a file of the tree's or one a `FileSystemProvider` served. A
     * document `openTextDocument` answered with and nothing went on to show is not one: codelet
     * builds a document per read rather than holding buffers, so what is open is what has a tab.
     */
    readonly textDocuments: readonly TextDocument[];
    /**
     * That list grew or lost one. What opens a document is a tab opening onto it, so these are
     * `window.tabGroups` said as documents — and the way a language client scopes what it syncs
     * to what the reader is actually in.
     */
    onDidOpenTextDocument: Event<TextDocument>;
    onDidCloseTextDocument: Event<TextDocument>;
    onDidChangeTextDocument: Event<TextDocumentChangeEvent>;
    /**
     * The reader saved that document: the buffer is in the tree by the time this fires, so a
     * listener that goes and reads the file through `workspace.fs` finds what it was told
     * saved. The file showing may have had nothing unsaved in it at all — a save is a gesture
     * rather than a diff, and one with nothing to write still fires.
     */
    onDidSaveTextDocument: Event<TextDocument>;
    /**
     * A save about to be marked, and the last chance to change the file
     * ({@link TextDocumentWillSaveEvent}) — format on save, and anything else whose moment is
     * this one. Every listener's `waitUntil` is awaited before `onDidSaveTextDocument` fires.
     */
    onWillSaveTextDocument: Event<TextDocumentWillSaveEvent>;
    /**
     * Write that document's unsaved text into the tree — the reader's own `Mod-S` asked for by
     * an extension, with the two events and the dot that go with it. Answers the `Uri` it
     * saved, or nothing for a path this tree does not hold a file at: a document a provider
     * served is nobody's to save, its writes having landed as they were typed.
     */
    save(uri: Uri): PromiseLike<Uri | undefined>;
    /**
     * The same for every open tab with something unsaved in it. `includeUntitled` is read and
     * means nothing: a workbench where every document is a file in the tree has no untitled one
     * to include, and the argument is taken so an extension written for VSCode still compiles.
     */
    saveAll(includeUntitled?: boolean): PromiseLike<boolean>;
    /**
     * What happened to files, as it happened rather than as a watcher would report it: one
     * event per gesture, and a rename that arrives as a rename. Cheaper than a glob watcher for
     * anything that only wants to be told.
     *
     * Wider than VSCode's, deliberately: there these are the workbench's own gestures and
     * `applyEdit` alone, where `workspace.fs` is "the file system" and fires nothing. Here the
     * tree is the workbench, so every write to it is one of these — a mirror pulling a file in
     * is a file that appeared, and an extension that wants only the reader's gestures has
     * nothing here to tell them apart with.
     */
    onDidCreateFiles: Event<FileCreateEvent>;
    onDidDeleteFiles: Event<FileDeleteEvent>;
    onDidRenameFiles: Event<FileRenameEvent>;
    /**
     * And the moment before each ({@link FileWillCreateEvent}), whose `waitUntil` is what
     * `onWillRenameFiles` exists for. Narrower than the three above rather than wider: these
     * are the reader's own gestures in the explorer and an `applyEdit`'s file operations, there
     * being nothing to hold open in a write that has already happened.
     */
    onWillCreateFiles: Event<FileWillCreateEvent>;
    onWillDeleteFiles: Event<FileWillDeleteEvent>;
    onWillRenameFiles: Event<FileWillRenameEvent>;
    createFileSystemWatcher(
      globPattern: string,
      ignoreCreateEvents?: boolean,
      ignoreChangeEvents?: boolean,
      ignoreDeleteEvents?: boolean,
    ): FileSystemWatcher;
    /**
     * Where a document comes from that the tree does not hold — what makes a definition in a
     * dependency land somewhere, and what a document an extension owns rather than the reader
     * is written through. One provider per scheme, and `file:` is the workbench's own.
     *
     * `isReadonly` is VSCode's own option and means what it means there: absent is a provider
     * that takes writes, and `true` is one whose documents open in an editor that refuses
     * every edit. The difference from VSCode is the moment rather than the call — codelet has
     * no buffer, so an edit reaches `writeFile` as it is typed, the way an edit to the tree
     * reaches `FileSystem` (see [../../workbench.md]). A provider that would rather be asked
     * once says so by taking the writes and settling them in its own time.
     */
    registerFileSystemProvider(
      scheme: string,
      provider: FileSystemProvider,
      options?: { readonly isReadonly?: boolean },
    ): Disposable;
    /**
     * A scheme served by text rather than by a filesystem
     * ({@link TextDocumentContentProvider}). One provider per scheme, and a scheme a
     * `FileSystemProvider` already holds is refused rather than shadowed — a document that
     * two registrations could answer is one nothing can say the contents of.
     */
    registerTextDocumentContentProvider(
      scheme: string,
      provider: TextDocumentContentProvider,
    ): Disposable;
    /**
     * The settings, over the two layers there are: every manifest's `contributes.configuration`
     * underneath, and whatever the reader has written over them
     * ({@link ./configuration.ts | Settings}). `section` is a dotted prefix and nothing more,
     * so `getConfiguration("editor").get("tabSize")` and `getConfiguration().get(
     * "editor.tabSize")` are one key.
     *
     * VSCode's second argument is a `ConfigurationScope` — a folder, a document, a language —
     * and is left out with the layers that would answer it: one tree and one reader.
     */
    getConfiguration(section?: string): WorkspaceConfiguration;
    /**
     * A setting moved, which is `update` or the host's own store saying somebody else wrote one
     * — another tab, a preferences dialog of the host's own. A real event rather than a
     * formality: settings here are the host's, so they move when the host's chrome moves them.
     */
    onDidChangeConfiguration: Event<ConfigurationChangeEvent>;
  };
  /**
   * Source control, and the producing half of it: an extension says what has changed and
   * something else draws it. In VSCode that something else is the workbench, which is why this
   * namespace is one call and no way of reading what it registered; here the pane is an
   * extension (`codelet/extensions/scm`), so the reading half is `codelet.scm`
   * ({@link ../define.ts}) — the same split `contributes.terminal.profiles` already has.
   *
   * `scm.inputBox` is the one member left out, and VSCode deprecated it: it is the box of
   * whichever source control that extension made last, which is an answer only a namespace
   * holding hidden state per extension could give. `SourceControl.inputBox` is the box.
   */
  scm: {
    /**
     * Register one. VSCode's own signature and VSCode's own object, and disposing it takes the
     * pane's section, its status bar items and its badge with it. Stopping the extension is
     * disposing it: a source control outliving what registered it would be a pane showing files
     * nothing can explain.
     */
    createSourceControl(id: string, label: string, rootUri?: Uri): SourceControl;
  };
  /**
   * Something to run, brought by one extension and run by another — the four members and two
   * events of VSCode's `tasks` that a page can answer, over the one execution that needs no
   * process to start ({@link ./tasks.ts}). What a task runs in is a terminal, which is what
   * the two left out are about: `onDidStartTaskProcess` carries a pid and `onDidEndTaskProcess`
   * that process's code, and a `Pseudoterminal` is not a process — the same answer
   * `Terminal.processId` already gives ({@link ../../../.agents/extensions/host.md}).
   */
  tasks: {
    /**
     * What answers for that `type`. No check that anything declared it: VSCode's own pair is a
     * `contributes.taskDefinitions` beside the call, and a provider registered for a type no
     * manifest named is the extension's own mistake to see rather than one the host can tell
     * from a manifest it has not finished reading — as `registerTerminalProfileProvider` also
     * makes none.
     */
    registerTaskProvider(type: string, provider: TaskProvider): Disposable;
    /** Every provider's answer, in the order they registered. VSCode's own also carries what a
     * `tasks.json` declared, and there is no such file here. */
    fetchTasks(filter?: TaskFilter): PromiseLike<Task[]>;
    /**
     * Run it, which is a terminal opened over what its {@link CustomExecution} handed back and
     * the panel shown on it. Rejects for a task carrying no execution, there being nothing to
     * open — which is the call VSCode documents a throw for and the same reason it throws.
     */
    executeTask(task: Task): PromiseLike<TaskExecution>;
    readonly taskExecutions: readonly TaskExecution[];
    readonly onDidStartTask: Event<TaskStartEvent>;
    /** Its terminal ended, whichever end that was — the pty closing, `terminate()`, or the
     * reader closing the tab. */
    readonly onDidEndTask: Event<TaskEndEvent>;
  };
  /** Built by an extension answering `provideCodeActions`, so both are on the namespace —
   * the kind because it is a class rather than a number, and hierarchy is what it is for. */
  CodeAction: typeof CodeAction;
  CodeActionKind: typeof CodeActionKind;
  CodeActionTriggerKind: typeof CodeActionTriggerKind;
  /** The five an extension answering one of the newer gestures builds: a lens, a link, a
   * colour and the two ways of saying one, and the chain a selection grows along. */
  CodeLens: typeof CodeLens;
  Color: typeof Color;
  ColorInformation: typeof ColorInformation;
  ColorPresentation: typeof ColorPresentation;
  DocumentLink: typeof DocumentLink;
  SelectionRange: typeof SelectionRange;
  CompletionItem: typeof CompletionItem;
  CompletionItemKind: typeof CompletionItemKind;
  CompletionTriggerKind: typeof CompletionTriggerKind;
  Diagnostic: typeof Diagnostic;
  DiagnosticRelatedInformation: typeof DiagnosticRelatedInformation;
  DiagnosticSeverity: typeof DiagnosticSeverity;
  DiagnosticTag: typeof DiagnosticTag;
  DocumentSymbol: typeof DocumentSymbol;
  DocumentHighlight: typeof DocumentHighlight;
  DocumentHighlightKind: typeof DocumentHighlightKind;
  /** The three a provider of the two newest gestures builds its answers out of. */
  FoldingRange: typeof FoldingRange;
  FoldingRangeKind: typeof FoldingRangeKind;
  InlayHint: typeof InlayHint;
  InlayHintKind: typeof InlayHintKind;
  InlayHintLabelPart: typeof InlayHintLabelPart;
  SymbolInformation: typeof SymbolInformation;
  SymbolKind: typeof SymbolKind;
  SymbolTag: typeof SymbolTag;
  Disposable: typeof Disposable;
  EventEmitter: typeof EventEmitter;
  FileChangeType: typeof FileChangeType;
  FileDecoration: typeof FileDecoration;
  FilePermission: typeof FilePermission;
  FileType: typeof FileType;
  /** Thrown by a provider rather than built by the host: an extension answering a missing file
   * the way VSCode's own do has nowhere else to reach for the class. */
  FileSystemError: typeof FileSystemError;
  /** The one token an extension makes for itself, everything else here being handed one. */
  CancellationTokenSource: typeof CancellationTokenSource;
  Hover: typeof Hover;
  Location: typeof Location;
  SignatureHelpTriggerKind: typeof SignatureHelpTriggerKind;
  MarkdownString: typeof MarkdownString;
  Uri: UriStatics;
  Position: typeof Position;
  Range: typeof Range;
  Selection: typeof Selection;
  TextDocumentSaveReason: typeof TextDocumentSaveReason;
  /** Compared to rather than built: `document.eol` is read against it. */
  EndOfLine: typeof EndOfLine;
  TextEdit: typeof TextEdit;
  WorkspaceEdit: typeof WorkspaceEdit;
  QuickPickItemKind: typeof QuickPickItemKind;
  /** Identity rather than a value: an extension puts this in `buttons` and compares what
   * `onDidTriggerButton` fired against it, which is the whole of what it is for. */
  QuickInputButtons: typeof QuickInputButtons;
  /** Compared to rather than built, as every other kind on this object is. */
  InputBoxValidationSeverity: typeof InputBoxValidationSeverity;
  /** Named by whoever calls `update`, and the one there is anything to write to is `Global`. */
  ConfigurationTarget: typeof ConfigurationTarget;
  /** What `ExtensionContext.extensionMode` is compared against, which is the whole of why the
   * object is on the namespace: an extension branching on it has nowhere else to reach. */
  ExtensionMode: typeof ExtensionMode;
  /** The two an extension reads the page against — which theme is showing, and that this is a
   * browser. Both are compared to rather than built, so both are on the namespace. */
  ColorThemeKind: typeof ColorThemeKind;
  UIKind: typeof UIKind;
  StatusBarAlignment: typeof StatusBarAlignment;
  /** Where a `withProgress` call goes, and on the namespace now that there is a choice to
   * name: an extension outside this package reaches the two through here or not at all. */
  ProgressLocation: typeof ProgressLocation;
  /** Compared to rather than built, as the alignment above is: what an item's severity is set
   * from, and an extension naming one has nowhere else to reach. */
  LanguageStatusSeverity: typeof LanguageStatusSeverity;
  /** What a tab is showing is read with an `instanceof`, so the five kinds are on the
   * namespace: an extension asking what `tabGroups` handed it has nowhere else to reach. */
  TabInputCustom: typeof TabInputCustom;
  TabInputTerminal: typeof TabInputTerminal;
  TabInputText: typeof TabInputText;
  TabInputTextDiff: typeof TabInputTextDiff;
  TabInputWebview: typeof TabInputWebview;
  TerminalProfile: typeof TerminalProfile;
  /** Compared to rather than built: `exitStatus.reason` is read against it. */
  TerminalExitReason: typeof TerminalExitReason;
  /** The four a provider of tasks reaches for: what it answers with, what runs it, whose it is
   * and what it is for — the last two compared to rather than built, VSCode's group having a
   * private constructor and its scope being two numbers. */
  Task: typeof Task;
  CustomExecution: typeof CustomExecution;
  TaskScope: typeof TaskScope;
  TaskGroup: typeof TaskGroup;
  ViewColumn: typeof ViewColumn;
  TreeItem: typeof TreeItem;
  TreeItemCheckboxState: typeof TreeItemCheckboxState;
  TreeItemCollapsibleState: typeof TreeItemCollapsibleState;
  ThemeColor: typeof ThemeColor;
  ThemeIcon: typeof ThemeIcon;
  /** What a drag or a paste carries, both halves of it: an extension is handed one to read
   * and builds items of its own into the one a tree's drag started with. */
  DataTransfer: typeof DataTransfer;
  DataTransferItem: typeof DataTransferItem;
  /** The two edits and the kind that names one, all built by a provider answering. */
  DocumentDropEdit: typeof DocumentDropEdit;
  DocumentPasteEdit: typeof DocumentPasteEdit;
  DocumentDropOrPasteEditKind: typeof DocumentDropOrPasteEditKind;
  /** Compared to rather than built, as the other trigger kinds are. */
  DocumentPasteTriggerKind: typeof DocumentPasteTriggerKind;
}
