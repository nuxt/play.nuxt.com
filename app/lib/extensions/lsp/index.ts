import { glob, isInside } from "../../workbench/fs/path.ts";
import type { Disposable } from "../api/disposable.ts";
import type { TextEdit, WorkspaceEdit } from "../api/edit.ts";
import type {
  CancellationToken,
  CodeAction,
  CodeLens,
  CompletionItem,
  CompletionItemKind,
  CompletionList,
  Definition,
  Diagnostic,
  DiagnosticSeverity,
  DocumentHighlightKind,
  DocumentLink,
  DocumentSelector,
  DocumentSymbol,
  FoldingRangeKind,
  FormattingOptions,
  Hover,
  InlayHint,
  InlayHintKind,
  Location,
  MarkedString,
  MarkdownString,
  SelectionRange,
  SignatureHelp,
  SymbolInformation,
  SymbolKind,
  SymbolTag,
} from "../api/languages.ts";
import type { Position, Range } from "../api/position.ts";
import type { Command } from "../api/tree.ts";
import type { FileChangeEvent, FileSystemProvider } from "../api/filesystem.ts";
import type { TextDocument, VSCodeApi } from "../api/types.ts";
import type { Uri } from "../api/uri.ts";
import {
  cdnIcon,
  defineExtension,
  docs,
  type Extension,
} from "../define.ts";
import { type Channel, connect, type Rpc } from "./rpc.ts";
import { documentSync, pathOf, type Sync, SyncKind, uriOf } from "./sync.ts";

export type { Channel } from "./rpc.ts";

/** The wire shapes this client reads. Everything else a server sends goes unread. */
interface WirePosition {
  line: number;
  character: number;
}

interface WireDiagnostic {
  range: { start: WirePosition; end: WirePosition };
  message: string;
  /** 1 Error … 4 Hint, where VSCode counts the same four from 0. */
  severity?: 1 | 2 | 3 | 4;
  source?: string;
  code?: string | number;
  /** 1 Unnecessary, 2 Deprecated — the numbering VSCode shares, so these cross as they are. */
  tags?: (1 | 2)[];
  relatedInformation?: { location: { uri: string; range: WireRange }; message: string }[];
}

interface WireRange {
  start: WirePosition;
  end: WirePosition;
}

/** A `Location`, or the `LocationLink` a server may answer with instead. */
type WireLocation =
  | { uri: string; range: WireRange }
  | { targetUri: string; targetRange: WireRange; targetSelectionRange?: WireRange };

/**
 * The names in a file, as the tree LSP answers with. A server may answer the flat form
 * instead — a `SymbolInformation`, which carries a whole `Location` rather than two ranges —
 * and `location` is what tells the two apart.
 */
interface WireDocumentSymbol {
  name: string;
  detail?: string;
  /** 1 File … 26 TypeParameter, where VSCode counts the same twenty-six from 0. */
  kind: number;
  tags?: number[];
  range: WireRange;
  selectionRange: WireRange;
  children?: WireDocumentSymbol[];
}

/**
 * The flat one, and what `workspace/symbol` always answers in. A workspace symbol may carry
 * a location that is only a uri — the newer form, for a server that fills the range in on
 * resolve — and this client asks for no resolve, so one arriving that way lands at the top
 * of its file rather than nowhere.
 */
interface WireSymbolInformation {
  name: string;
  kind: number;
  tags?: number[];
  containerName?: string;
  location: { uri: string; range?: WireRange };
}

/** One occurrence in this file. LSP counts Text 1, Read 2, Write 3, from VSCode's 0. */
interface WireDocumentHighlight {
  range: WireRange;
  kind?: 1 | 2 | 3;
}

/**
 * Where a block folds, in lines counted from 0. The columns LSP allows are not read: the
 * editor keeps the whole of the first line and hides the whole of the last, which is what
 * `FoldingRange` says and what CodeMirror's own fold does.
 */
interface WireFoldingRange {
  startLine: number;
  endLine: number;
  /** `comment`, `imports` or `region`; a server may send its own, which reads as none. */
  kind?: string;
}

/**
 * What a server writes into a line. `data` is its own bookkeeping and goes back untouched on
 * resolve, as a completion's does.
 */
interface WireInlayHint {
  position: WirePosition;
  label: string | { value: string }[];
  /** 1 Type, 2 Parameter — the numbering VSCode shares. */
  kind?: 1 | 2;
  tooltip?: WireHoverContent;
  textEdits?: WireTextEdit[];
  paddingLeft?: boolean;
  paddingRight?: boolean;
  data?: unknown;
}

/** `MarkupContent`, or either half of the `MarkedString` that predates it. */
type WireHoverContent = { kind?: "markdown" | "plaintext"; value: string } | string;

/** A row above a line. `command` is the half a server holds back until `codeLens/resolve`,
 * and `data` is its own note about which lens this is, sent back untouched. */
interface WireCodeLens {
  range: WireRange;
  command?: WireCommand;
  data?: unknown;
}

/** A span that leads somewhere. `target` is held back the same way, for `documentLink/resolve`. */
interface WireDocumentLink {
  range: WireRange;
  target?: string;
  tooltip?: string;
  data?: unknown;
}

/** A colour, as the four numbers from 0 to 1 both sides count one in. */
interface WireColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

interface WireColorInformation {
  range: WireRange;
  color: WireColor;
}

interface WireColorPresentation {
  label: string;
  textEdit?: WireTextEdit;
  additionalTextEdits?: WireTextEdit[];
}

/** The chain a selection grows along, which LSP nests the same way VSCode does. */
interface WireSelectionRange {
  range: WireRange;
  parent?: WireSelectionRange;
}

interface WireHover {
  contents: WireHoverContent | WireHoverContent[];
  range?: WireRange;
}

interface WireTextEdit {
  range: WireRange;
  newText: string;
}

/**
 * A change over as many files as it takes, in either of the two shapes LSP has: the `changes`
 * a uri keys, or the `documentChanges` that carry the create, rename and delete a refactor
 * across files is also made of. A server sends one or the other, so both are read.
 *
 * Two things in them are dropped. `AnnotatedTextEdit.annotationId` is a label for a preview
 * there is none of here, and the `version` a `TextDocumentEdit` names is the copy the server
 * had: what an edit is applied to is the document the reader has, which this client flushed
 * before it asked.
 */
interface WireWorkspaceEdit {
  changes?: Record<string, WireTextEdit[]>;
  documentChanges?: (
    | { textDocument: { uri: string }; edits: WireTextEdit[] }
    | { kind: "create"; uri: string; options?: { overwrite?: boolean; ignoreIfExists?: boolean } }
    | { kind: "rename"; oldUri: string; newUri: string; options?: { ignoreIfExists?: boolean } }
    | { kind: "delete"; uri: string; options?: { ignoreIfNotExists?: boolean } }
  )[];
}

/**
 * What a rename may be answered with: the range being renamed, that range and the text to
 * offer in the field where the two differ, or `defaultBehavior` — a server saying only that a
 * rename is possible here, which means the word under the caret and leaves the range to the
 * client.
 */
type WirePrepareRename =
  | WireRange
  | { range: WireRange; placeholder: string }
  | { defaultBehavior: boolean };

/** The older, bare form of an action: something to run and nothing to apply. */
interface WireCommand {
  title: string;
  command: string;
  arguments?: unknown[];
}

/**
 * What can be done about a span. `command` tells the two forms apart — a string is the bare
 * command above, an object is this. An action carrying neither an `edit` nor a `command` is one
 * a `codeAction/resolve` would have filled in, which is a request this client does not make.
 */
interface WireCodeAction {
  title: string;
  kind?: string;
  diagnostics?: WireDiagnostic[];
  edit?: WireWorkspaceEdit;
  command?: WireCommand;
  isPreferred?: boolean;
}

/**
 * What a server offers. `textEdit` says where it goes as well as what it is, and the newer
 * form says it twice — an insert range and a replace range, of which this reads the replace,
 * as VSCode's own default does. `data` is the server's own and goes back untouched on resolve.
 */
interface WireCompletionItem {
  label: string;
  kind?: number;
  detail?: string;
  documentation?: WireHoverContent;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  textEdit?: WireTextEdit | { insert: WireRange; replace: WireRange; newText: string };
  additionalTextEdits?: WireTextEdit[];
  data?: unknown;
}

interface WireCompletionList {
  isIncomplete?: boolean;
  items: WireCompletionItem[];
}

/**
 * What a call takes. A parameter's `label` is offsets into the signature's own where the
 * server honoured `labelOffsetSupport`, and the parameter's text where it did not.
 */
interface WireSignatureHelp {
  signatures: {
    label: string;
    documentation?: WireHoverContent;
    parameters?: { label: string | [number, number]; documentation?: WireHoverContent }[];
    activeParameter?: number;
  }[];
  activeSignature?: number;
  activeParameter?: number;
}

/**
 * Which paths a server wants to hear about when one is made, moved or goes. The capability is
 * the filters rather than a `true` beside them, so a client reading only whether it was there
 * would be telling a server about most of a tree it said it did not want.
 *
 * `matches` goes unread. What a path was is a question the tree can only answer while the path
 * is still there, and a delete is exactly when it is not — so a filter naming `folder` is told
 * about a file whose glob matched too. Telling a server more than it asked for costs it a call
 * that answers nothing; telling it less loses the gesture. `options.ignoreCase` is honoured,
 * being a flag on the regex the glob already compiles to.
 */
interface WireFileOperationFilter {
  scheme?: string;
  pattern: { glob: string; matches?: "file" | "folder"; options?: { ignoreCase?: boolean } };
}

interface WireFileOperations {
  didCreate?: { filters?: WireFileOperationFilter[] };
  didDelete?: { filters?: WireFileOperationFilter[] };
  didRename?: { filters?: WireFileOperationFilter[] };
  willRename?: { filters?: WireFileOperationFilter[] };
}

interface InitializeResult {
  capabilities?: WireCapabilities;
}

interface WireCapabilities {
  /** What a server says about the tree rather than about a document in it. */
  workspace?: { fileOperations?: WireFileOperations };
  textDocumentSync?: SyncKind | { change?: SyncKind; openClose?: boolean };
  definitionProvider?: boolean | object;
  typeDefinitionProvider?: boolean | object;
  implementationProvider?: boolean | object;
  declarationProvider?: boolean | object;
  referencesProvider?: boolean | object;
  documentHighlightProvider?: boolean | object;
  foldingRangeProvider?: boolean | object;
  /** `resolveProvider` is the second request, and the only thing read off this one. */
  inlayHintProvider?: boolean | { resolveProvider?: boolean };
  documentSymbolProvider?: boolean | object;
  workspaceSymbolProvider?: boolean | object;
  hoverProvider?: boolean | object;
  completionProvider?: { triggerCharacters?: string[]; resolveProvider?: boolean };
  signatureHelpProvider?: { triggerCharacters?: string[] };
  documentFormattingProvider?: boolean | object;
  documentRangeFormattingProvider?: boolean | object;
  /** `prepareProvider` is the second request, and the only thing read off this one. */
  renameProvider?: boolean | { prepareProvider?: boolean };
  codeActionProvider?: boolean | object;
  /** `resolveProvider` is the second request, and the only thing read off either of these. */
  codeLensProvider?: boolean | { resolveProvider?: boolean };
  documentLinkProvider?: boolean | { resolveProvider?: boolean };
  colorProvider?: boolean | object;
  selectionRangeProvider?: boolean | object;
  /** The characters, which is the whole of what this one says: a formatter run on a
   * keystroke is asked about those and no others. */
  documentOnTypeFormattingProvider?: {
    firstTriggerCharacter: string;
    moreTriggerCharacter?: string[];
  };
}

export interface LspOptions {
  /**
   * Where the server is. A function is called when the client starts — the first file it
   * answers for being opened — which is the client's half alone: the same extension can be
   * handed to `renderWorkbench`, which never opens one.
   */
  channel: Channel | (() => Channel);
  /** Names the diagnostics and the extension. Defaults to `lsp`. */
  name?: string;
  /**
   * What the Extensions view calls this one, and an image for it — a URL, as every manifest
   * `icon` here is. A client is one extension per language, so the two are what tells a page's
   * several apart; unwritten, the name stands in and the glyph is the one every client wears.
   */
  displayName?: string;
  icon?: string;
  /** LSP language ids this server answers for. Every file, when it is left out. */
  languages?: readonly string[];
  /**
   * Glob patterns naming documents the server is sent whether or not anybody opened one — what
   * it has to read to answer about the files the reader is in. Two kinds of thing: a file it
   * answers nothing about at all, a `package.json` being the case, and — for a server whose
   * answers are about a program rather than about a document — its own sources, since an import
   * resolves to a file nobody has a tab on as readily as to one they have.
   *
   * {@link IGNORED} is under every one of them, and is not a pattern's to opt out of.
   */
  files?: readonly string[];
  /**
   * Path prefixes the server can read and the tree cannot hold — a dependency's declarations,
   * a compiler's own lib. A definition landing under one opens a readonly tab the server
   * fills, rather than nowhere; without any, a jump out of the workspace stays a jump to
   * nothing. Prefixes rather than globs: the client tests every destination against them, and
   * the answer is which side of the workspace a path is on, not which files match.
   */
  serves?: readonly string[];
  /** What the server is told its workspace is. Defaults to the root of the filesystem. */
  rootUri?: string;
  initializationOptions?: unknown;
  /** How long an edit waits before it is sent, in ms. */
  debounce?: number;
}

/**
 * What no `files` pattern reaches, whatever it says. Under `node_modules` that is everything a
 * type checker would not read — the same manifests and declarations the container mirror
 * carries an install back by ({@link ../bash/container/mirror.ts}), and for the same reason at
 * this end: an install is a hundred thousand files, and a pattern naming sources would sweep
 * every one of them through a channel and into a second copy in the server. A dependency's
 * `.js` is nothing any of these five answer about; its `.d.ts` is what one of them resolves to.
 *
 * A tree that came by some other road than the mirror is why this is here rather than left to
 * whatever put the files there. `.git` is the other, for less reason and no exception.
 */
const MODULES = /(?:^|\/)node_modules\//;
const DECLARED = /(?:^|\/)package\.json$|\.d\.[cm]?ts$/;
const IGNORED = (path: string) =>
  /(?:^|\/)\.git\//.test(path) || (MODULES.test(path) && !DECLARED.test(path));

/** One connection's worth of state, which is everything a restart throws away. */
interface Session {
  rpc: Rpc;
  sync?: Sync;
  /**
   * Nothing may be sent before `initialize` is answered, and what it answers decides the shape
   * of a change — so edits arriving in that window are held as the last text each file had,
   * which is what they would have collapsed to anyway.
   */
  held: Map<string, { text: string; languageId: string }>;
  /** Registered on what the handshake advertised, so they go when the connection does. */
  providers: Disposable[];
  /**
   * Settled when the handshake has been answered, **either way** — and it never rejects, since
   * whether anything answered is `state`'s to say and a promise nothing may ever await is a
   * promise nothing would ever catch. What a tool waits on before it asks the server anything
   * ({@link lsp}): a gesture goes through a provider the handshake registered, and a tool call
   * has no such gate in front of it.
   */
  ready: Promise<void>;
  /** What that handshake advertised, held rather than closed over: a tool asked something this
   * server does not answer says so, where a gesture is a provider that was never registered. */
  capabilities?: WireCapabilities;
}

/**
 * A language server, as an extension. It maps the filesystem's change feed onto LSP document
 * sync and the server's `publishDiagnostics` onto a `DiagnosticCollection`, and does nothing
 * else: where the server runs is the host's, and only the host's, to answer.
 */
export function lsp(options: LspOptions): Extension {
  const name = options.name ?? "lsp";
  const debounce = options.debounce ?? 200;
  // The document's language, never the path's: a file the reader set to something else is
  // that language now, and the server is told so or not told about it at all.
  const wanted = (languageId: string) =>
    !options.languages || options.languages.includes(languageId);
  // The same set the sync layer keeps to, said the way a provider registration says it.
  const selector: DocumentSelector = options.languages ?? { scheme: "file" };
  const serves = options.serves ?? [];
  // The scheme a served file is opened under is the client's own name, so two clients on one
  // workbench serve under two schemes and neither is the other's.
  const served = (path: string) => serves.some((prefix) => path.startsWith(prefix));
  // Restarting means making a channel a second time, which only a function can promise: a
  // client handed a channel outright has the one it was given, and disposing it ends both.
  const restartable = typeof options.channel === "function";
  const RESTART = `${name}.restart`;
  const label = options.displayName ?? name;

  return defineExtension({
    manifest: {
      name,
      displayName: label,
      // Written from the name rather than taken as an option: every client answers the same
      // gestures, and what differs between two of them is which files they are for.
      description:
        "Diagnostics, hovers, completion and the rest, from an LSP server the host places.",
      icon: options.icon ?? cdnIcon("codicon/symbol-namespace"),
      homepage: docs("lsp"),
      contributes: {
        commands: restartable
          ? [{ command: RESTART, title: "Restart server", category: name }]
          : undefined,
      },
    },

    activate(context, vscode, codelet) {
      const collection = vscode.languages.createDiagnosticCollection(name);
      // `workspace/inlayHint/refresh`, which is the one thing a server here asks the client
      // for. Made once rather than per connection: what registers the provider is a session
      // and what holds this is the extension, so a restart is a new provider on the same
      // event rather than a subscription the editor has to be told about again.
      const refreshed = new vscode.EventEmitter<void>();
      // The same thing for the rows above a line, and the other request a server makes of a
      // client here: a lens counting references is one a build has just changed the answer to.
      const relensed = new vscode.EventEmitter<void>();
      // What a footer item has no room for: a handshake that never came back and why, which
      // is the one thing a reader looking at `unavailable` has to go on. The channel is the
      // host's own, so this works whether or not the workbench was handed a panel to show it.
      const log = vscode.window.createOutputChannel(name, { log: true });

      /**
       * Where a jump lands: a file in the tree, or a readonly tab this client fills. A served
       * prefix does not settle which — `/node_modules/` is both at once, a package the server
       * acquired into its own memory and one an install really left in the tree — so what was
       * synced out of the tree is what decides, and only a path that came from nowhere gets
       * the scheme. Else a jump into an installed dependency opens a copy the reader cannot
       * navigate on from, beside the real file they could have.
       */
      const locate = (path: string) =>
        served(path) && !extra.has(path) && !isOpen(path)
          ? vscode.Uri.parse(`${name}:${path}`)
          : vscode.Uri.file(path);

      // What the footer says. Three things is all a client knows about itself: it is waiting
      // on the handshake, it is answering, or nothing will answer it again — and once it is
      // answering, what it has to say about the workspace is how much is wrong with it.
      const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right);
      let state: "starting" | "ready" | "unavailable" = "starting";
      const problems = new Map<string, number>();
      // What the server says it is still working on (LSP work-done progress), by token: while
      // it lasts, its answers and the count are about a project it has not finished reading.
      const working = new Map<string, string>();
      const report = () => {
        let count = 0;
        for (const found of problems.values()) count += found;
        const task = [...working.values()].at(-1);
        // The count in brackets and nothing else: the bar already carries a counter saying
        // how much is wrong with the workspace, and this is the same number by another name.
        status.text =
          state === "starting"
            ? `$(loading) ${name}`
            : state === "unavailable"
              ? `$(error) ${name}: unavailable`
              : task !== undefined
                ? `$(loading) ${name}: ${task}`
                : count === 0
                  ? `$(check) ${name}`
                  : `$(error) ${name} (${count})`;
        status.tooltip = state === "ready" && task !== undefined ? `${task}: hovers, completions and problems may still change` : undefined;
        // Clicking restarts, whatever it says: the count is the panel's to explain and the
        // bar's own counter opens that. A client handed a channel outright cannot be started
        // a second time, so there is nothing for a click on it to do.
        status.command = restartable ? RESTART : undefined;
      };
      const stopped = (error?: unknown) => {
        if (error !== undefined) log.error(error instanceof Error ? error : String(error));
        state = "unavailable";
        report();
      };

      let session: Session | undefined;

      // What `files` matched, by path, and so what is synced for a reason other than a tab
      // being open on it. The patterns are compiled by the host — `findFiles` for what is
      // already there, a watcher for what appears — so this is that answer held, never a
      // second matcher. Read again at each sweep, a restart being able to be another tree.
      const extra = new Set<string>();

      const write = (path: string, text: string, languageId: string) => {
        if (!session || IGNORED(path)) return;
        if (session.sync) session.sync.write(path, text, languageId);
        else session.held.set(path, { text, languageId });
      };

      const close = (path: string) => {
        for (const gone of extra) {
          if (isInside(path, gone)) extra.delete(gone);
        }
        if (!session) return;
        for (const waiting of session.held.keys()) {
          if (isInside(path, waiting)) session.held.delete(waiting);
        }
        for (const closed of session.sync?.close(path) ?? []) {
          collection.delete(vscode.Uri.file(closed));
          problems.delete(closed);
        }
        report();
      };

      const start = (): Session => {
        // Settled when the handshake has been, whichever way it went ({@link Session.ready}).
        let answered = () => {};
        const ready = new Promise<void>((resolve) => {
          answered = resolve;
        });
        const current: Session = {
          rpc: connect(typeof options.channel === "function" ? options.channel() : options.channel),
          held: new Map(),
          providers: [],
          ready,
        };
        session = current;
        state = "starting";
        report();
        log.info(`starting on ${options.rootUri ?? uriOf("/")}`);
        // The footer says nothing until there is a server to say it about: an item reading
        // `$(loading)` for a connection nobody has asked for yet would be a lie.
        status.show();
        const rpc = current.rpc;

        rpc.onError(stopped);
        // The hints a server already sent are about a project it has since finished reading —
        // types acquired, a file opened. Answered before it is acted on, a refresh being a
        // request rather than a notification.
        rpc.onRequest("workspace/inlayHint/refresh", () => {
          if (session === current) refreshed.fire();
          return null;
        });
        rpc.onRequest("workspace/codeLens/refresh", () => {
          if (session === current) relensed.fire();
          return null;
        });
        working.clear();
        rpc.onRequest("window/workDoneProgress/create", () => null);
        rpc.onNotification(
          "$/progress",
          (params: { token: string | number; value?: { kind?: string; title?: string } }) => {
            if (session !== current) return;
            const token = String(params.token);
            if (params.value?.kind === "begin") working.set(token, params.value.title ?? "Working");
            else if (params.value?.kind === "end") working.delete(token);
            else return;
            report();
          },
        );
        rpc.onNotification(
          "textDocument/publishDiagnostics",
          (params: { uri: string; diagnostics?: WireDiagnostic[] }) => {
            const path = pathOf(params.uri);
            const found = params.diagnostics ?? [];
            collection.set(
              vscode.Uri.file(path),
              found.map((wire) => diagnosticOf(vscode, wire, locate)),
            );
            // A file with nothing wrong is dropped rather than kept at zero: what the bar
            // adds up is the files that have something to say, and every file publishes.
            if (found.length === 0) problems.delete(path);
            else problems.set(path, found.length);
            report();
          },
        );

        void rpc
          .request<InitializeResult>("initialize", {
            processId: null,
            clientInfo: { name: "codelet" },
            rootUri: options.rootUri ?? uriOf("/"),
            initializationOptions: options.initializationOptions,
            capabilities: {
              // What happened to files, which a server advertises nothing about unless it is
              // told the client can say. `willCreate` and `willDelete` are left out: what they
              // are for is a server rewriting a file it is about to lose or gain, and the one
              // gesture the trio exists for is the rename that moves the imports with it.
              // Progress the server reports on its own, such as types still loading.
              window: { workDoneProgress: true },
              workspace: {
                fileOperations: {
                  dynamicRegistration: false,
                  didCreate: true,
                  didDelete: true,
                  didRename: true,
                  willRename: true,
                },
              },
              textDocument: {
                synchronization: { dynamicRegistration: false },
                // Both halves are asked for: a server told `relatedInformation: false` sends
                // the "first declared here" of a duplicate as nothing at all, and one told
                // nothing about tags drops the unnecessary/deprecated the editor draws with.
                publishDiagnostics: {
                  relatedInformation: true,
                  tagSupport: {
                    valueSet: [vscode.DiagnosticTag.Unnecessary, vscode.DiagnosticTag.Deprecated],
                  },
                },
                // `snippetSupport: false` is what keeps a completion text: a server told this
                // sends `foo` where it would otherwise send `foo(${1:a})`, and nothing here
                // has to unpick placeholders it cannot put a caret in.
                completion: {
                  contextSupport: true,
                  completionItem: {
                    snippetSupport: false,
                    documentationFormat: ["markdown", "plaintext"],
                  },
                },
                // Offsets rather than the parameter's own text: a name appearing twice in a
                // signature is a span nothing could pick out of the label afterwards.
                signatureHelp: {
                  contextSupport: true,
                  signatureInformation: {
                    documentationFormat: ["markdown", "plaintext"],
                    parameterInformation: { labelOffsetSupport: true },
                    activeParameterSupport: true,
                  },
                },
              },
            },
          })
          .then(async (result) => {
            // A restart while this handshake was in the air: what answered it is a connection
            // nothing points at any more, and it has already been shut down.
            if (session !== current) return;
            const capabilities = result?.capabilities;
            current.capabilities = capabilities;
            const advertised = capabilities?.textDocumentSync;
            const kind = typeof advertised === "object" ? advertised.change : advertised;
            rpc.notify("initialized", {});
            const sync = documentSync(rpc, kind ?? SyncKind.Full, debounce);
            current.sync = sync;

            /**
             * Every request about a place in a file, and the edits that file is holding sent
             * first. A position is the client's, in the document as the reader has it; a
             * server still waiting out the debounce has a shorter copy, and the answer is
             * about somewhere else — or about a position its text does not reach at all.
             * Completion is where this shows, being the one gesture that follows a keystroke.
             */
            const at = <T>(
              method: string,
              document: TextDocument,
              position: Position,
              token: CancellationToken,
              extra?: object,
            ): Promise<T | null> => {
              // A tab this client served is the server's own file and never one it was sent:
              // nothing synced it, so a position in it is a position in a document the server
              // does not hold, and asking would be answered as the error it is.
              if (document.uri.scheme !== "file") return Promise.resolve(null);
              const path = document.uri.fsPath;
              sync.flush(path);
              return ask<T>(rpc, method, path, position, token, extra);
            };

            /**
             * The same, for the requests that name a document and no position in it — an
             * outline, a formatter, the actions over a span. The flush is the same need either
             * way: an answer about the text the server had is an answer about a file the reader
             * no longer has, and an edit is worse than an outline for that.
             */
            const about = <T>(
              method: string,
              document: TextDocument,
              token: CancellationToken,
              extra?: object,
            ): Promise<T | null> => {
              if (document.uri.scheme !== "file") return Promise.resolve(null);
              const path = document.uri.fsPath;
              sync.flush(path);
              return rpc.request<T>(
                method,
                { textDocument: { uri: uriOf(path) }, ...extra },
                signalOf(token),
              );
            };

            // Gated on what the server said it can do: a provider registered against a server
            // that answers "method not found" is a gesture that does nothing, silently.
            //
            // The four "go to" gestures are one request under four names, so they are one
            // loop: the capability, the method and the register call are the whole of what
            // differs between them, and each is registered only where the server said so.
            const places = (
              [
                ["definitionProvider", "definition", "registerDefinitionProvider"],
                ["typeDefinitionProvider", "typeDefinition", "registerTypeDefinitionProvider"],
                ["implementationProvider", "implementation", "registerImplementationProvider"],
                ["declarationProvider", "declaration", "registerDeclarationProvider"],
              ] as const
            ).filter(([capability]) => capabilities?.[capability]);
            for (const [, method, register] of places) {
              const provide = (
                document: TextDocument,
                position: Position,
                token: CancellationToken,
              ) =>
                at<WireLocation | WireLocation[] | null>(
                  `textDocument/${method}`,
                  document,
                  position,
                  token,
                ).then((found) => definitionOf(vscode, found, locate));
              current.providers.push(
                // One object with all four method names on it: which of them the registry
                // calls is the registry's business, and writing four would be writing this
                // four times.
                vscode.languages[register](selector, {
                  provideDefinition: provide,
                  provideTypeDefinition: provide,
                  provideImplementation: provide,
                  provideDeclaration: provide,
                }),
              );
            }
            if (capabilities?.referencesProvider) {
              current.providers.push(
                vscode.languages.registerReferenceProvider(selector, {
                  provideReferences: (document, position, context, token) =>
                    at<WireLocation[] | null>(
                      "textDocument/references",
                      document,
                      position,
                      token,
                      { context: { includeDeclaration: context.includeDeclaration } },
                    ).then((found) => locationsOf(vscode, found, locate)),
                }),
              );
            }
            if (capabilities?.documentHighlightProvider) {
              current.providers.push(
                vscode.languages.registerDocumentHighlightProvider(selector, {
                  provideDocumentHighlights: (document, position, token) =>
                    at<WireDocumentHighlight[] | null>(
                      "textDocument/documentHighlight",
                      document,
                      position,
                      token,
                    ).then((found) =>
                      (found ?? []).map(
                        (wire) =>
                          new vscode.DocumentHighlight(
                            rangeOf(vscode, wire.range),
                            // LSP counts the same three from 1, as it does its severities.
                            wire.kind === undefined
                              ? undefined
                              : ((wire.kind - 1) as DocumentHighlightKind),
                          ),
                      ),
                    ),
                }),
              );
            }
            if (capabilities?.foldingRangeProvider) {
              current.providers.push(
                vscode.languages.registerFoldingRangeProvider(selector, {
                  provideFoldingRanges: (document, _context, token) =>
                    about<WireFoldingRange[] | null>(
                      "textDocument/foldingRange",
                      document,
                      token,
                    ).then((found) =>
                      (found ?? []).map(
                        (wire) =>
                          new vscode.FoldingRange(
                            wire.startLine,
                            wire.endLine,
                            FOLD_KINDS[wire.kind ?? ""],
                          ),
                      ),
                    ),
                }),
              );
            }

            const inlays = capabilities?.inlayHintProvider;
            if (inlays) {
              // Which server hint a resolve is about, as the completion round keeps its own.
              const sent = new WeakMap<InlayHint, WireInlayHint>();
              current.providers.push(
                vscode.languages.registerInlayHintsProvider(selector, {
                  // The span the editor is showing, which is the whole of what makes this
                  // answerable: a hint per inferred type over a file is more than a server
                  // would send and more than a screen could hold.
                  onDidChangeInlayHints: refreshed.event,
                  provideInlayHints: (document, range, token) =>
                    about<WireInlayHint[] | null>("textDocument/inlayHint", document, token, {
                      range: spanOf(range),
                    }).then((found) =>
                      (found ?? []).map((wire) => {
                        const hint = inlayHintOf(vscode, wire);
                        sent.set(hint, wire);
                        return hint;
                      }),
                    ),
                  resolveInlayHint:
                    typeof inlays === "object" && inlays.resolveProvider
                      ? (hint, token) => {
                          const original = sent.get(hint);
                          if (!original) return hint;
                          return rpc
                            .request<WireInlayHint | null>(
                              "inlayHint/resolve",
                              original,
                              signalOf(token),
                            )
                            .then((full) => (full ? inlayHintOf(vscode, full) : hint));
                        }
                      : undefined,
                }),
              );
            }
            if (capabilities?.documentSymbolProvider) {
              current.providers.push(
                vscode.languages.registerDocumentSymbolProvider(selector, {
                  provideDocumentSymbols: (document, token) =>
                    about<(WireDocumentSymbol | WireSymbolInformation)[] | null>(
                      "textDocument/documentSymbol",
                      document,
                      token,
                    ).then((found) => symbolsOf(vscode, found, locate)),
                }),
              );
            }
            if (capabilities?.workspaceSymbolProvider) {
              current.providers.push(
                vscode.languages.registerWorkspaceSymbolProvider({
                  provideWorkspaceSymbols: (query, token) =>
                    rpc
                      .request<WireSymbolInformation[] | null>(
                        "workspace/symbol",
                        { query },
                        signalOf(token),
                      )
                      .then((found) =>
                        (found ?? []).map((wire) => informationOf(vscode, wire, locate)),
                      ),
                }),
              );
            }
            if (capabilities?.hoverProvider) {
              current.providers.push(
                vscode.languages.registerHoverProvider(selector, {
                  provideHover: (document, position, token) =>
                    at<WireHover | null>("textDocument/hover", document, position, token).then(
                      (found) => hoverOf(vscode, found),
                    ),
                }),
              );
            }

            // The trigger characters alone: LSP names a second set for retriggering, which
            // the popup has no use for — one that is up asks again on every keystroke.
            const signatures = capabilities?.signatureHelpProvider;
            if (signatures) {
              current.providers.push(
                vscode.languages.registerSignatureHelpProvider(
                  selector,
                  {
                    provideSignatureHelp: (document, position, token, context) =>
                      at<WireSignatureHelp | null>(
                        "textDocument/signatureHelp",
                        document,
                        position,
                        token,
                        // Verbatim: LSP counts these three from 1 in the order VSCode does,
                        // where the completion kinds and the severities are off by one.
                        {
                          context: {
                            triggerKind: context.triggerKind,
                            triggerCharacter: context.triggerCharacter,
                            isRetrigger: context.isRetrigger,
                          },
                        },
                      ).then((found) => signatureHelpOf(vscode, found)),
                  },
                  ...(signatures.triggerCharacters ?? []),
                ),
              );
            }

            const completion = capabilities?.completionProvider;
            if (completion) {
              // Which server item a completion came from, for the resolve that fills in its
              // documentation: `data` is the server's own bookkeeping and goes back as it came.
              const sent = new WeakMap<CompletionItem, WireCompletionItem>();
              current.providers.push(
                vscode.languages.registerCompletionItemProvider(
                  selector,
                  {
                    provideCompletionItems: (document, position, token, context) =>
                      at<WireCompletionItem[] | WireCompletionList | null>(
                        "textDocument/completion",
                        document,
                        position,
                        token,
                        {
                          // LSP counts the same three from 1, as it does its severities.
                          context: {
                            triggerKind: context.triggerKind + 1,
                            triggerCharacter: context.triggerCharacter,
                          },
                        },
                      ).then((found) => completionsOf(vscode, found, sent)),
                    // Registered only where the server said it answers: the alternative is a
                    // request per row that comes back "method not found".
                    resolveCompletionItem: completion.resolveProvider
                      ? (item, token) => {
                          const original = sent.get(item);
                          if (!original) return item;
                          return rpc
                            .request<WireCompletionItem | null>(
                              "completionItem/resolve",
                              original,
                              signalOf(token),
                            )
                            .then((full) => (full ? itemOf(vscode, full) : item));
                        }
                      : undefined,
                  },
                  ...(completion.triggerCharacters ?? []),
                ),
              );
            }

            /**
             * The file laid out again, or the selection alone: one request each and one
             * capability each, a server being able to advertise either without the other. The
             * two the editor knows about itself are what a formatter is told — there is nothing
             * else here for the rest of LSP's `FormattingOptions` to be filled from.
             */
            const format = (
              method: string,
              document: TextDocument,
              options: FormattingOptions,
              token: CancellationToken,
              range?: Range,
            ) =>
              about<WireTextEdit[] | null>(method, document, token, {
                range: range && spanOf(range),
                options: { tabSize: options.tabSize, insertSpaces: options.insertSpaces },
              }).then((found) => (found ?? []).map((wire) => textEditOf(vscode, wire)));
            if (capabilities?.documentFormattingProvider) {
              current.providers.push(
                vscode.languages.registerDocumentFormattingEditProvider(selector, {
                  provideDocumentFormattingEdits: (document, options, token) =>
                    format("textDocument/formatting", document, options, token),
                }),
              );
            }
            if (capabilities?.documentRangeFormattingProvider) {
              current.providers.push(
                vscode.languages.registerDocumentRangeFormattingEditProvider(selector, {
                  provideDocumentRangeFormattingEdits: (document, range, options, token) =>
                    format("textDocument/rangeFormatting", document, options, token, range),
                }),
              );
            }

            // `prepareRename` only where the server said it answers one: the alternative is a
            // request that comes back "method not found" before the field has even opened.
            const rename = capabilities?.renameProvider;
            if (rename) {
              current.providers.push(
                vscode.languages.registerRenameProvider(selector, {
                  provideRenameEdits: (document, position, newName, token) =>
                    at<WireWorkspaceEdit | null>("textDocument/rename", document, position, token, {
                      newName,
                    }).then((found) => workspaceEditOf(vscode, found)),
                  prepareRename:
                    typeof rename === "object" && rename.prepareProvider
                      ? (document, position, token) =>
                          at<WirePrepareRename | null>(
                            "textDocument/prepareRename",
                            document,
                            position,
                            token,
                          ).then((found) => preparedOf(vscode, document, position, found))
                      : undefined,
                }),
              );
            }

            if (capabilities?.codeActionProvider) {
              current.providers.push(
                vscode.languages.registerCodeActionsProvider(selector, {
                  provideCodeActions: (document, range, context, token) =>
                    about<(WireCodeAction | WireCommand)[] | null>(
                      "textDocument/codeAction",
                      document,
                      token,
                      {
                        range: spanOf(range),
                        // The diagnostics back the way they came, which is what a quick fix is
                        // asked for by: a server names the errors it can fix and answers
                        // nothing for a span holding none. LSP and VSCode number these two
                        // trigger kinds the same way, where the severities are off by one.
                        context: {
                          diagnostics: context.diagnostics.map(diagnosticTo),
                          triggerKind: context.triggerKind,
                        },
                      },
                    ).then((found) => actionsOf(vscode, found, locate)),
                }),
              );
            }

            // What happened to files, where the server said which files it meant. A rename
            // arrives as a rename ({@link ../api/types.ts}) rather than as a delete and a
            // create nothing could pair back up, which is the whole of what makes these worth
            // sending: the document sync says a file went and another appeared, and only this
            // says they are the same file. Subscribed per connection, so a restart re-reads
            // what the next handshake advertises rather than keeping the last one's answer.
            const operations = capabilities?.workspace?.fileOperations;
            const sent = (uri: Uri) => ({ uri: uriOf(uri.path) });
            const moved = ({ oldUri, newUri }: { oldUri: Uri; newUri: Uri }) => ({
              oldUri: uriOf(oldUri.path),
              newUri: uriOf(newUri.path),
            });
            // Either end: a file moved out of what a server asked about is as much a rename it
            // may have to answer for as one moved into it.
            const either =
              (match: (uri: Uri) => boolean) => (files: { oldUri: Uri; newUri: Uri }) =>
                match(files.oldUri) || match(files.newUri);

            const created = fileFilter(operations?.didCreate);
            if (created) {
              current.providers.push(
                vscode.workspace.onDidCreateFiles(({ files }) => {
                  const named = files.filter(created);
                  if (named.length > 0) {
                    rpc.notify("workspace/didCreateFiles", { files: named.map(sent) });
                  }
                }),
              );
            }

            const deleted = fileFilter(operations?.didDelete);
            if (deleted) {
              current.providers.push(
                vscode.workspace.onDidDeleteFiles(({ files }) => {
                  const named = files.filter(deleted);
                  if (named.length > 0) {
                    rpc.notify("workspace/didDeleteFiles", { files: named.map(sent) });
                  }
                }),
              );
            }

            const renamed = fileFilter(operations?.didRename);
            if (renamed) {
              current.providers.push(
                vscode.workspace.onDidRenameFiles(({ files }) => {
                  const named = files.filter(either(renamed));
                  if (named.length > 0) {
                    rpc.notify("workspace/didRenameFiles", { files: named.map(moved) });
                  }
                }),
              );
            }

            // The moment before that one, and the one the trio is really for: what a server
            // answers is the imports of everything that named the file where it used to be,
            // and it is in the tree before the file moves.
            const willRename = fileFilter(operations?.willRename);
            if (willRename) {
              current.providers.push(
                vscode.workspace.onWillRenameFiles((event) => {
                  const named = event.files.filter(either(willRename));
                  if (named.length === 0) return;
                  // The file as the reader has it, as every request that names one sends
                  // first: the specifiers being rewritten are in text the debounce may still
                  // be holding.
                  for (const { oldUri } of named) sync.flush(oldUri.path);
                  event.waitUntil(
                    rpc
                      .request<WireWorkspaceEdit | null>("workspace/willRenameFiles", {
                        files: named.map(moved),
                      })
                      .then(
                        (found) => workspaceEditOf(vscode, found) ?? new vscode.WorkspaceEdit(),
                      ),
                  );
                }),
              );
            }

            const lenses = capabilities?.codeLensProvider;
            if (lenses) {
              // Which server lens a resolve is about, as the hints and the completion round
              // each keep their own: `data` is the server's note and goes back untouched.
              const sent = new WeakMap<CodeLens, WireCodeLens>();
              current.providers.push(
                vscode.languages.registerCodeLensProvider(selector, {
                  onDidChangeCodeLenses: relensed.event,
                  provideCodeLenses: (document, token) =>
                    about<WireCodeLens[] | null>("textDocument/codeLens", document, token).then(
                      (found) =>
                        (found ?? []).map((wire) => {
                          const lens = new vscode.CodeLens(
                            rangeOf(vscode, wire.range),
                            wire.command,
                          );
                          sent.set(lens, wire);
                          return lens;
                        }),
                    ),
                  resolveCodeLens:
                    typeof lenses === "object" && lenses.resolveProvider
                      ? (lens, token) => {
                          const original = sent.get(lens);
                          if (!original) return lens;
                          return rpc
                            .request<WireCodeLens | null>(
                              "codeLens/resolve",
                              original,
                              signalOf(token),
                            )
                            .then((full) =>
                              full
                                ? new vscode.CodeLens(rangeOf(vscode, full.range), full.command)
                                : lens,
                            );
                        }
                      : undefined,
                }),
              );
            }

            const links = capabilities?.documentLinkProvider;
            if (links) {
              const sent = new WeakMap<DocumentLink, WireDocumentLink>();
              const linkOf = (wire: WireDocumentLink) => {
                // `Uri.parse` rather than `locate`: a target is already a uri, and where it
                // leads is a file in the tree or somebody else's page — the workbench tells
                // the two apart when it is followed.
                const link = new vscode.DocumentLink(
                  rangeOf(vscode, wire.range),
                  wire.target === undefined ? undefined : vscode.Uri.parse(wire.target),
                );
                link.tooltip = wire.tooltip;
                sent.set(link, wire);
                return link;
              };
              current.providers.push(
                vscode.languages.registerDocumentLinkProvider(selector, {
                  provideDocumentLinks: (document, token) =>
                    about<WireDocumentLink[] | null>(
                      "textDocument/documentLink",
                      document,
                      token,
                    ).then((found) => (found ?? []).map(linkOf)),
                  resolveDocumentLink:
                    typeof links === "object" && links.resolveProvider
                      ? (link, token) => {
                          const original = sent.get(link);
                          if (!original) return link;
                          return rpc
                            .request<WireDocumentLink | null>(
                              "documentLink/resolve",
                              original,
                              signalOf(token),
                            )
                            .then((full) => (full ? linkOf(full) : link));
                        }
                      : undefined,
                }),
              );
            }

            if (capabilities?.colorProvider) {
              current.providers.push(
                vscode.languages.registerColorProvider(selector, {
                  provideDocumentColors: (document, token) =>
                    about<WireColorInformation[] | null>(
                      "textDocument/documentColor",
                      document,
                      token,
                    ).then((found) =>
                      (found ?? []).map(
                        (wire) =>
                          new vscode.ColorInformation(
                            rangeOf(vscode, wire.range),
                            new vscode.Color(
                              wire.color.red,
                              wire.color.green,
                              wire.color.blue,
                              wire.color.alpha,
                            ),
                          ),
                      ),
                    ),
                  // How this file writes a colour, which is the half that puts one back: the
                  // range is where the old text is and the server decides the notation.
                  provideColorPresentations: (color, context, token) =>
                    about<WireColorPresentation[] | null>(
                      "textDocument/colorPresentation",
                      context.document,
                      token,
                      {
                        color: {
                          red: color.red,
                          green: color.green,
                          blue: color.blue,
                          alpha: color.alpha,
                        },
                        range: spanOf(context.range),
                      },
                    ).then((found) =>
                      (found ?? []).map((wire) => {
                        const presentation = new vscode.ColorPresentation(wire.label);
                        presentation.textEdit = wire.textEdit && textEditOf(vscode, wire.textEdit);
                        presentation.additionalTextEdits = wire.additionalTextEdits?.map((edit) =>
                          textEditOf(vscode, edit),
                        );
                        return presentation;
                      }),
                    ),
                }),
              );
            }

            if (capabilities?.selectionRangeProvider) {
              const chainOf = (wire: WireSelectionRange): SelectionRange =>
                new vscode.SelectionRange(
                  rangeOf(vscode, wire.range),
                  wire.parent && chainOf(wire.parent),
                );
              current.providers.push(
                vscode.languages.registerSelectionRangeProvider(selector, {
                  provideSelectionRanges: (document, positions, token) =>
                    about<WireSelectionRange[] | null>(
                      "textDocument/selectionRange",
                      document,
                      token,
                      {
                        positions: positions.map((position) => ({
                          line: position.line,
                          character: position.character,
                        })),
                      },
                    ).then((found) => (found ?? []).map(chainOf)),
                }),
              );
            }

            const onType = capabilities?.documentOnTypeFormattingProvider;
            if (onType) {
              current.providers.push(
                vscode.languages.registerOnTypeFormattingEditProvider(
                  selector,
                  {
                    provideOnTypeFormattingEdits: (document, position, ch, options, token) =>
                      at<WireTextEdit[] | null>(
                        "textDocument/onTypeFormatting",
                        document,
                        position,
                        token,
                        { ch, options },
                      ).then((found) => (found ?? []).map((wire) => textEditOf(vscode, wire))),
                  },
                  onType.firstTriggerCharacter,
                  ...(onType.moreTriggerCharacter ?? []),
                ),
              );
            }

            // Answering, and said so before the sweep below rather than after it: what the
            // gestures need is registered by here, and the sweep is the server's own backlog.
            state = "ready";
            report();
            // What it turned out to answer for, which is the first thing to read when a
            // gesture does nothing: a capability the server never advertised is a provider
            // this client never registered.
            log.info(`ready: ${Object.keys(capabilities ?? {}).join(", ") || "no capabilities"}`);

            // The files a pattern named, which are the server's whether or not anybody opened
            // one — and the set is what the sweep reads, so it is filled first. Read again
            // rather than added to: a restart may be a workspace opened over the reader's own
            // ({@link ../../workbench/workspace.ts}), and what the last tree matched is a list
            // of paths this one has no files at.
            extra.clear();
            for (const pattern of options.files ?? []) {
              for (const uri of await vscode.workspace.findFiles(pattern)) {
                if (!IGNORED(uri.fsPath)) extra.add(uri.fsPath);
              }
            }
            let swept = 0;
            for (const path of extra) {
              if (session !== current) return;
              if (current.held.has(path)) continue;
              const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path));
              sync.write(path, document.getText(), document.languageId);
              swept++;
            }
            // And what the reader has open, which is the whole of the rest. A document is a
            // tab ({@link ../api/types.ts}), and the list is already the tree the session
            // started in — so nothing here is read off the filesystem or waited for.
            for (const document of vscode.workspace.textDocuments) {
              const path = document.uri.fsPath;
              if (document.uri.scheme !== "file" || !wanted(document.languageId)) continue;
              if (current.held.has(path) || extra.has(path) || IGNORED(path)) continue;
              sync.write(path, document.getText(), document.languageId);
              swept++;
            }
            // `debug`, being a number nobody reads until a server answers about one file as
            // if the rest of the project were not there.
            log.debug(`opened ${swept} files`);
            // Last, and each the newest text that file had: an edit made while the handshake
            // was in the air is the one the server should open on.
            for (const [path, held] of current.held) {
              sync.write(path, held.text, held.languageId);
            }
            current.held.clear();
          })
          // A server that never answered `initialize` has nothing to say about anything, and
          // the editor shows what it showed before it: no diagnostics rather than stale ones.
          // The bar is where that is said, since the alternative is a page where nothing works
          // and nothing anywhere admits it.
          .catch((error: unknown) => {
            if (session === current) stopped(error);
          })
          // And whichever of the two it was, said to whoever is waiting on this connection
          // rather than on a gesture — which is a tool and nothing else ({@link Session.ready}).
          // At the end of the sweep rather than at `state = "ready"`: what a question about the
          // workspace is about is every file the server has been sent, and the sweep is what
          // sends them.
          .finally(answered);
        return current;
      };

      const stop = () => {
        const current = session;
        session = undefined;
        if (!current) return;
        log.info("stopping");
        for (const provider of current.providers) provider.dispose();
        current.sync?.dispose();
        // Ordered over the channel, so the server sees the handshake it is owed before the
        // exit; nothing here waits for a reply it would only throw away.
        current.rpc.request("shutdown").catch(() => {});
        current.rpc.notify("exit");
        current.rpc.dispose();
      };

      // What the reader has open, asked about one path: the host is the register of it, and a
      // strip is a handful of tabs, so this is cheaper than a second copy of the answer kept
      // here and correct where a copy could go stale.
      const isOpen = (path: string) =>
        vscode.workspace.textDocuments.some(
          (document) => document.uri.scheme === "file" && document.uri.fsPath === path,
        );

      // Not at activation: a server is started the first time the reader opens something it
      // answers for, which is what VSCode's own `onLanguage:` activation event says. A page
      // carrying five of these otherwise builds five workers and fetches five services before
      // anyone has opened a file, and four of them may never be asked anything.
      //
      // A document rather than the active editor, which was only ever the nearest thing to
      // one: a client answering for every language starts on the first file of any.
      for (const document of vscode.workspace.textDocuments) {
        if (document.uri.scheme === "file" && wanted(document.languageId)) {
          start();
          break;
        }
      }

      // A gone file has no document to carry it, which is the one thing the events either side
      // of `textDocuments` cannot say; `**/*` is the pattern a deleted directory itself
      // matches. Creates and changes are heard elsewhere, so this watcher is deletes alone.
      // None of it is a connection's: it feeds whichever one is current, and outlives a
      // restart.
      const watcher = vscode.workspace.createFileSystemWatcher("**/*", true, true, false);
      // One per pattern, for the files a server is sent without anybody opening one. A change
      // to one arrives as a document like any other; only a file that did not exist when the
      // sweep ran has to be recognised as one of these, which is what this is.
      for (const pattern of options.files ?? []) {
        const named = vscode.workspace.createFileSystemWatcher(pattern);
        context.subscriptions.push(
          named,
          named.onDidCreate(async (uri) => {
            if (IGNORED(uri.fsPath)) return;
            extra.add(uri.fsPath);
            const document = await vscode.workspace.openTextDocument(uri);
            write(uri.fsPath, document.getText(), document.languageId);
          }),
        );
      }
      // A readonly tab onto what the server reads and the tree does not hold. Registered once
      // rather than per connection: the scheme outlives a restart and a read asks whichever
      // session is current, so a jump made while nothing is answering says that instead of
      // opening onto nothing. `stat` is the same answer every time — a served file is a file,
      // and its times are nobody's — which leaves `readFile` the whole of it.
      if (serves.length > 0) {
        const provider: FileSystemProvider = {
          onDidChangeFile: new vscode.EventEmitter<FileChangeEvent[]>().event,
          watch: () => new vscode.Disposable(() => {}),
          stat: () => ({
            type: vscode.FileType.File,
            ctime: 0,
            mtime: 0,
            size: 0,
            permissions: vscode.FilePermission.Readonly,
          }),
          readFile: async (uri) => {
            if (!session) throw new Error(`${name} is not running`);
            const text = await session.rpc.request<string>("codelet/readFile", { path: uri.path });
            return new TextEncoder().encode(text);
          },
          readDirectory: () => [],
          createDirectory: () => {},
          writeFile: () => {},
          delete: () => {},
          rename: () => {},
        };
        context.subscriptions.push(
          vscode.workspace.registerFileSystemProvider(name, provider, { isReadonly: true }),
        );
      }

      context.subscriptions.push(
        collection,
        status,
        log,
        refreshed,
        watcher,
        // A tab opened onto a document, which is the whole of what opens one to the server —
        // and, where nothing is running yet, what starts it. The sweep reads the same list and
        // the host fills it before it fires this, so a file opened while the handshake is in
        // the air is written once whichever of the two reaches it first.
        vscode.workspace.onDidOpenTextDocument((document) => {
          if (document.uri.scheme !== "file" || !wanted(document.languageId)) return;
          // A tab onto a dependency's `.js` starts nothing, being a file no server here is
          // ever sent; its `.d.ts` beside it was swept in like anything else.
          if (IGNORED(document.uri.fsPath)) return;
          if (session) write(document.uri.fsPath, document.getText(), document.languageId);
          else start();
        }),
        // And closed. A file a `files` pattern named is not the reader's to close — it is
        // there to be read about the files that are.
        vscode.workspace.onDidCloseTextDocument((document) => {
          const path = document.uri.fsPath;
          if (document.uri.scheme !== "file" || extra.has(path)) return;
          close(path);
        }),
        // Every keystroke lands in the filesystem before it lands here, so this is the whole
        // of the sync for a document already open — and for a file a pattern named, which is
        // synced whether or not anybody is in it. A change to anything else is a write to a
        // file the server was never sent and is nothing to tell it about.
        //
        // Setting a file's language reaches here as a change to it, which is what carries the
        // new id to the server. A file set to something this server does not answer for is
        // closed rather than left open under the language it used to be.
        vscode.workspace.onDidChangeTextDocument(({ document }) => {
          if (document.uri.scheme !== "file") return;
          const path = document.uri.fsPath;
          if (extra.has(path) || (wanted(document.languageId) && isOpen(path))) {
            write(path, document.getText(), document.languageId);
          } else close(path);
        }),
        watcher.onDidDelete((uri) => close(uri.fsPath)),
        new vscode.Disposable(stop),
      );

      /** Everything a server said, forgotten, and a fresh one over whatever the tree holds
       * now: nothing a server said outlives it, and until the next one has swept, the editor
       * shows a file with nothing wrong rather than what was wrong with it a connection ago. */
      const restart = () => {
        stop();
        collection.clear();
        problems.clear();
        start();
      };

      context.subscriptions.push(
        // The tree under this client is another one — a workspace was opened over the reader's
        // own, or closed ({@link ../../workbench/workspace.ts}). Everything a session holds was
        // read out of the tree it started in, so it is the one thing here that cannot follow:
        // the sweep is what has to happen again. Only where something was running — a client
        // that has not woken has nothing to say about either tree.
        codelet.workspace.onDidChangeWorkspace(() => {
          if (session) restart();
        }),
      );

      if (restartable) {
        context.subscriptions.push(vscode.commands.registerCommand(RESTART, restart));
      }
    },
  });
}




/** And what a file with no indentation to read off it is formatted at ({@link indentationOf}):
 * two spaces, which is what the editor would already be showing it under — `indentUnit`'s own
 * default, and what the workbench hands a formatter with no view open. The other is how wide a
 * tab is taken to be where the tabs are the file's own, four being the column every tool that
 * has to pick one picks. */
const INDENTED = 2;
const TABBED = 4;






/**
 * How the file is indented, read off the file itself — and the one thing a formatting tool has
 * to answer that a reader's own gesture does not. The workbench tells a formatter how the view
 * showing indents (`src/workbench/components/Shell.tsx`), and a tool call has no view to ask:
 * formatting a file nobody has open is the case it exists for. There is no setting to fall back
 * on either, and picking one would be worse than none — a default of spaces over a tab-indented
 * file rewrites every line of it, which is a diff nobody asked for over a file that was fine.
 * So the file's own indentation decides, and a default is only ever what a file with no
 * indentation at all is written with.
 *
 * Tabs win on a count of the lines that start with one, a file holding both being one somebody
 * is part way through converting. The width is the commonest *step* between one line's indent
 * and the next rather than the smallest indent in the file, which a wrapped argument or a
 * continuation line would otherwise decide; steps of a single column are not counted at all,
 * that being the ` *` of a block comment in every file and the indent of none.
 */
function indentationOf(text: string): FormattingOptions {
  let tabbed = 0;
  let spaced = 0;
  const steps = new Map<number, number>();
  let previous: number | undefined;
  for (const line of text.split("\n")) {
    const indent = /^[ \t]*/.exec(line)?.[0].length ?? 0;
    // A line with nothing on it is indented by nothing, whatever whitespace it holds.
    if (indent === line.length) continue;
    if (line[0] === "\t") tabbed++;
    else if (indent > 0) spaced++;
    if (previous !== undefined) {
      const step = Math.abs(indent - previous);
      if (step >= 2 && step <= 8) steps.set(step, (steps.get(step) ?? 0) + 1);
    }
    previous = indent;
  }
  if (tabbed > spaced) return { insertSpaces: false, tabSize: TABBED };
  let unit = 0;
  let commonest = 0;
  for (const [step, count] of steps) {
    if (count > commonest || (count === commonest && step < unit)) {
      unit = step;
      commonest = count;
    }
  }
  return { insertSpaces: true, tabSize: unit || INDENTED };
}


/**
 * A position request, carrying the provider's token onto the wire: an abandoned answer is
 * `$/cancelRequest`ed rather than only ignored, which is the whole of what a token is for.
 */
function ask<T>(
  rpc: Rpc,
  method: string,
  path: string,
  position: Position,
  token: CancellationToken,
  extra?: object,
): Promise<T> {
  return rpc.request<T>(
    method,
    {
      textDocument: { uri: uriOf(path) },
      position: { line: position.line, character: position.character },
      ...extra,
    },
    signalOf(token),
  );
}

const signalOf = (token: CancellationToken): AbortSignal => {
  const controller = new AbortController();
  if (token.isCancellationRequested) controller.abort();
  else token.onCancellationRequested(() => controller.abort());
  return controller.signal;
};

/** The first of them: a jump has one destination, and the workbench asked for a jump. */
function definitionOf(
  vscode: VSCodeApi,
  found: WireLocation | WireLocation[] | null,
  locate: (path: string) => Uri,
): Definition | undefined {
  const first = Array.isArray(found) ? found[0] : found;
  if (!first) return undefined;
  // A `LocationLink` says where the jump came from as well; only where it lands is read.
  const [uri, range] =
    "targetUri" in first
      ? [first.targetUri, first.targetSelectionRange ?? first.targetRange]
      : [first.uri, first.range];
  return new vscode.Location(locate(pathOf(uri)), rangeOf(vscode, range));
}

/** Where the first of them is what a jump wants, a reference list is all of them. */
function locationsOf(
  vscode: VSCodeApi,
  found: WireLocation[] | null,
  locate: (path: string) => Uri,
): Location[] {
  return (found ?? []).map((wire) => {
    const [uri, range] =
      "targetUri" in wire
        ? [wire.targetUri, wire.targetSelectionRange ?? wire.targetRange]
        : [wire.uri, wire.range];
    return new vscode.Location(locate(pathOf(uri)), rangeOf(vscode, range));
  });
}

/**
 * LSP counts its symbol kinds from 1, in the order VSCode counts the same twenty-six from 0 —
 * the completion kinds again. The tags cross as they stand, both sides numbering deprecated 1.
 */
const symbolKindOf = (kind: number): SymbolKind =>
  // 12 is `Variable`, which is what a kind outside the range is read as rather than dropped.
  (kind >= 1 && kind <= 26 ? kind - 1 : 12) as SymbolKind;

/** Either shape, as either is what a server may answer `textDocument/documentSymbol` with. */
function symbolsOf(
  vscode: VSCodeApi,
  found: (WireDocumentSymbol | WireSymbolInformation)[] | null,
  locate: (path: string) => Uri,
): DocumentSymbol[] | SymbolInformation[] {
  const wires = found ?? [];
  if (wires.some((wire) => "location" in wire)) {
    return wires
      .filter((wire): wire is WireSymbolInformation => "location" in wire)
      .map((wire) => informationOf(vscode, wire, locate));
  }
  return (wires as WireDocumentSymbol[]).map((wire) => documentSymbolOf(vscode, wire));
}

function documentSymbolOf(vscode: VSCodeApi, wire: WireDocumentSymbol): DocumentSymbol {
  const symbol = new vscode.DocumentSymbol(
    wire.name,
    wire.detail ?? "",
    symbolKindOf(wire.kind),
    rangeOf(vscode, wire.range),
    rangeOf(vscode, wire.selectionRange),
  );
  symbol.tags = wire.tags as SymbolTag[] | undefined;
  symbol.children = (wire.children ?? []).map((child) => documentSymbolOf(vscode, child));
  return symbol;
}

function informationOf(
  vscode: VSCodeApi,
  wire: WireSymbolInformation,
  locate: (path: string) => Uri,
): SymbolInformation {
  // A location that is only a uri is the newer form, whose range a resolve would have filled
  // in; nothing here resolves, so it lands at the top of its file rather than nowhere.
  const range = wire.location.range;
  const symbol = new vscode.SymbolInformation(
    wire.name,
    symbolKindOf(wire.kind),
    wire.containerName ?? "",
    new vscode.Location(
      locate(pathOf(wire.location.uri)),
      range ? rangeOf(vscode, range) : new vscode.Position(0, 0),
    ),
  );
  symbol.tags = wire.tags as SymbolTag[] | undefined;
  return symbol;
}

/**
 * LSP names a folding kind where VSCode numbers it, and a server may name one of its own —
 * which reads as no kind rather than as a guess.
 */
const FOLD_KINDS: Record<string, FoldingRangeKind | undefined> = {
  comment: 1,
  imports: 2,
  region: 3,
};

/**
 * A hint as the editor draws it. The label's parts are carried whole where a server sent
 * them, `InlayHintLabelPart` being what VSCode hands a provider's reader; what a part names
 * beyond its text — a location, a command — is not on the wire shape this reads, so nothing
 * is dropped by building one out of the value alone.
 */
function inlayHintOf(vscode: VSCodeApi, wire: WireInlayHint): InlayHint {
  const label =
    typeof wire.label === "string"
      ? wire.label
      : wire.label.map((part) => new vscode.InlayHintLabelPart(part.value));
  const hint = new vscode.InlayHint(
    positionOf(vscode, wire.position),
    label,
    // LSP and VSCode number these two the same way, as they do the diagnostic tags.
    wire.kind as InlayHintKind | undefined,
  );
  hint.tooltip = documentationOf(vscode, wire.tooltip);
  hint.textEdits = wire.textEdits?.map((one) => textEditOf(vscode, one));
  hint.paddingLeft = wire.paddingLeft;
  hint.paddingRight = wire.paddingRight;
  return hint;
}

function hoverOf(vscode: VSCodeApi, found: WireHover | null): Hover | undefined {
  const contents = found?.contents;
  if (!contents) return undefined;
  const parts = (Array.isArray(contents) ? contents : [contents]).map(
    (content): MarkdownString | MarkedString => {
      if (typeof content === "string") return content;
      // `MarkupContent` is markdown or plain text; the older form names a language instead,
      // and passes through as the code block it already is.
      if (content.kind === undefined) return content as MarkedString;
      return content.kind === "markdown" ? new vscode.MarkdownString(content.value) : content.value;
    },
  );
  return parts.length > 0
    ? new vscode.Hover(parts, found.range && rangeOf(vscode, found.range))
    : undefined;
}

/** A server that answered about no call at all has nothing to open a popup for. */
function signatureHelpOf(
  vscode: VSCodeApi,
  found: WireSignatureHelp | null,
): SignatureHelp | undefined {
  if (!found?.signatures?.length) return undefined;
  return {
    signatures: found.signatures.map((wire) => ({
      label: wire.label,
      documentation: documentationOf(vscode, wire.documentation),
      parameters: (wire.parameters ?? []).map((parameter) => ({
        label: parameter.label,
        documentation: documentationOf(vscode, parameter.documentation),
      })),
      activeParameter: wire.activeParameter,
    })),
    activeSignature: found.activeSignature ?? 0,
    activeParameter: found.activeParameter ?? 0,
  };
}

function completionsOf(
  vscode: VSCodeApi,
  found: WireCompletionItem[] | WireCompletionList | null,
  sent: WeakMap<CompletionItem, WireCompletionItem>,
): CompletionList {
  const list = Array.isArray(found) ? { items: found } : (found ?? { items: [] });
  return {
    // The prefix it was given is all it answered for, so the next letter is a new question.
    isIncomplete: "isIncomplete" in list ? list.isIncomplete : undefined,
    items: list.items.map((wire) => {
      const item = itemOf(vscode, wire);
      sent.set(item, wire);
      return item;
    }),
  };
}

/** LSP counts its kinds from 1, in the order VSCode counts the same twenty-five from 0. */
const kindOf = (kind?: number): CompletionItemKind | undefined =>
  kind !== undefined && kind >= 1 && kind <= 25 ? ((kind - 1) as CompletionItemKind) : undefined;

function itemOf(vscode: VSCodeApi, wire: WireCompletionItem): CompletionItem {
  const item = new vscode.CompletionItem(wire.label, kindOf(wire.kind));
  item.detail = wire.detail;
  item.documentation = documentationOf(vscode, wire.documentation);
  item.sortText = wire.sortText;
  item.filterText = wire.filterText;

  const edit = wire.textEdit;
  item.insertText = edit ? edit.newText : wire.insertText;
  const range = edit && ("range" in edit ? edit.range : edit.replace);
  if (range) item.range = rangeOf(vscode, range);
  item.additionalTextEdits = wire.additionalTextEdits?.map((one) => ({
    range: rangeOf(vscode, one.range),
    newText: one.newText,
  }));
  return item;
}

/** `MarkupContent`, or the plain string that predates it. */
function documentationOf(
  vscode: VSCodeApi,
  found?: WireHoverContent,
): string | MarkdownString | undefined {
  if (found === undefined || typeof found === "string") return found;
  return found.kind === "markdown" ? new vscode.MarkdownString(found.value) : found.value;
}

const textEditOf = (vscode: VSCodeApi, wire: WireTextEdit): TextEdit =>
  new vscode.TextEdit(rangeOf(vscode, wire.range), wire.newText);

/**
 * What one file operation capability comes to: whether a path is one the server asked about,
 * compiled once per connection rather than per gesture. Nothing at all where the server never
 * advertised the operation, and a server that advertised it with no filters is one asking to
 * be told about nothing — which is what its list says, read as it stands.
 */
function fileFilter(
  declared: { filters?: WireFileOperationFilter[] } | undefined,
): ((uri: Uri) => boolean) | undefined {
  if (!declared) return undefined;
  const filters = (declared.filters ?? []).map(({ scheme, pattern }) => {
    const match = glob(pattern.glob);
    return {
      scheme,
      match: pattern.options?.ignoreCase ? new RegExp(match.source, "i") : match,
    };
  });
  return (uri) =>
    filters.some(({ scheme, match }) => (!scheme || scheme === uri.scheme) && match.test(uri.path));
}

/**
 * Either shape, as the one thing the workbench applies. `Uri.file` rather than `locate`: an
 * edit lands in the tree, and a path only this client can read is nowhere for one to go — a
 * rename naming one is refused whole, which is the right end for half of a rename. Nothing in
 * it is a decline: a server that answered an edit over no file at all renamed nothing.
 */
function workspaceEditOf(
  vscode: VSCodeApi,
  found: WireWorkspaceEdit | null | undefined,
): WorkspaceEdit | undefined {
  if (!found) return undefined;
  const edit = new vscode.WorkspaceEdit();
  const at = (uri: string) => vscode.Uri.file(pathOf(uri));
  for (const [uri, edits] of Object.entries(found.changes ?? {})) {
    edit.set(
      at(uri),
      edits.map((wire) => textEditOf(vscode, wire)),
    );
  }
  for (const change of found.documentChanges ?? []) {
    if (!("kind" in change)) {
      edit.set(
        at(change.textDocument.uri),
        change.edits.map((wire) => textEditOf(vscode, wire)),
      );
    } else if (change.kind === "create") {
      edit.createFile(at(change.uri), change.options);
    } else if (change.kind === "rename") {
      // LSP's `overwrite` on a rename and `recursive` on a delete are not taken, the tree
      // having no answer for either ({@link ../api/edit.ts}).
      edit.renameFile(at(change.oldUri), at(change.newUri), change.options);
    } else {
      edit.deleteFile(at(change.uri), change.options);
    }
  }
  return edit.size > 0 ? edit : undefined;
}

function preparedOf(
  vscode: VSCodeApi,
  document: TextDocument,
  position: Position,
  found: WirePrepareRename | null,
): Range | { range: Range; placeholder: string } | undefined {
  if (!found) return undefined;
  if ("range" in found) {
    return { range: rangeOf(vscode, found.range), placeholder: found.placeholder };
  }
  if ("start" in found) return rangeOf(vscode, found);
  // `defaultBehavior` names no range: what it says is that the word under the caret is the one
  // being renamed, and the document is what knows where that word ends.
  return found.defaultBehavior ? document.getWordRangeAtPosition(position) : undefined;
}

/**
 * The rows, less the ones nothing could do: an action with neither an `edit` nor a `command` is
 * one `codeAction/resolve` would have filled in, and this client makes no such request — so it
 * is left out rather than put to the reader as a row that does nothing.
 */
function actionsOf(
  vscode: VSCodeApi,
  found: (WireCodeAction | WireCommand)[] | null,
  locate: (path: string) => Uri,
): (Command | CodeAction)[] {
  const rows: (Command | CodeAction)[] = [];
  for (const one of found ?? []) {
    // The bare form, where `command` is the id itself rather than a whole command.
    if (typeof one.command === "string") {
      const { title, command, arguments: args } = one as WireCommand;
      rows.push({ title, command, arguments: args as any[] | undefined });
      continue;
    }
    const wire = one as WireCodeAction;
    const action = new vscode.CodeAction(
      wire.title,
      // Public constructor, and this is what it is for: a kind on the wire is a dotted string.
      wire.kind === undefined ? undefined : new vscode.CodeActionKind(wire.kind),
    );
    action.edit = workspaceEditOf(vscode, wire.edit);
    action.command = wire.command;
    action.isPreferred = wire.isPreferred;
    // Which squiggle this row belongs to, said as the diagnostics themselves.
    action.diagnostics = wire.diagnostics?.map((each) => diagnosticOf(vscode, each, locate));
    if (!action.edit && !action.command) continue;
    rows.push(action);
  }
  return rows;
}

/** The other direction of `rangeOf`, for the requests that name a span rather than a place. */
const spanOf = (range: Range): WireRange => ({
  start: { line: range.start.line, character: range.start.character },
  end: { line: range.end.line, character: range.end.character },
});

/**
 * The one thing sent the other way. A quick fix is found by the error it fixes, and the
 * squiggle came from this server in the first place, so what goes back is what it named: the
 * span, the message and the code. The severities are the same off-by-one outbound, and the
 * object form of a code is a page to open beside the code rather than one.
 */
const diagnosticTo = (diagnostic: Diagnostic) => ({
  range: spanOf(diagnostic.range),
  message: diagnostic.message,
  severity: diagnostic.severity + 1,
  source: diagnostic.source,
  code: typeof diagnostic.code === "object" ? diagnostic.code.value : diagnostic.code,
});

const rangeOf = (vscode: VSCodeApi, range: WireRange): Range =>
  new vscode.Range(positionOf(vscode, range.start), positionOf(vscode, range.end));

/**
 * LSP counts its severities from 1 and VSCode the same four from 0. The tags are the one
 * thing that crosses as it stands, both sides numbering unnecessary 1 and deprecated 2.
 */
function diagnosticOf(
  vscode: VSCodeApi,
  wire: WireDiagnostic,
  locate: (path: string) => Uri,
): Diagnostic {
  const diagnostic = new vscode.Diagnostic(
    rangeOf(vscode, wire.range),
    wire.message,
    ((wire.severity ?? 1) - 1) as DiagnosticSeverity,
  );
  diagnostic.source = wire.source;
  diagnostic.code = wire.code;
  diagnostic.tags = wire.tags;
  diagnostic.relatedInformation = wire.relatedInformation?.map(
    ({ location, message }) =>
      new vscode.DiagnosticRelatedInformation(
        // The same walk a jump takes: a related place can be in a file this client serves
        // rather than one the tree holds, and a `Location` into nothing is a row that leads
        // nowhere.
        new vscode.Location(locate(pathOf(location.uri)), rangeOf(vscode, location.range)),
        message,
      ),
  );
  return diagnostic;
}

const positionOf = (vscode: VSCodeApi, { line, character }: WirePosition): Position =>
  new vscode.Position(line, character);
