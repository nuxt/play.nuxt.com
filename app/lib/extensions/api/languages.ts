import { basename, extname } from "../../workbench/fs/path.ts";
import { type Event, EventEmitter } from "./disposable.ts";
import type { TextEdit, WorkspaceEdit } from "./edit.ts";
import { type Position, Range } from "./position.ts";
/** The codelet class rather than the browser's, which is the name it shadows here. */
import type { DataTransfer } from "./transfer.ts";
import type { Command } from "./tree.ts";
import type { ProviderResult, TextDocument } from "./types.ts";
import type { Uri } from "./uri.ts";

/**
 * Every language there is, by the `languageId` everything outside this file says it with,
 * against the names a file carrying it goes by. One table: the id an extension is handed,
 * the label a status bar shows and the grammar an editor highlights with are all read off
 * it, so a language is added in one place rather than three.
 *
 * The names are extensions, save where a whole filename is what says it — `dockerfile` and
 * `makefile` are matched either way, since an extensionless name is read entire. A few are
 * neither and are what rangi calls the language, so a guess at one lands back here.
 */
const LANGUAGES: Record<string, string> = {
  asm: "asm",
  astro: "astro",
  c: "c h",
  cpp: "cpp cc cxx hpp",
  csharp: "cs",
  css: "css",
  csv: "csv",
  dart: "dart",
  diff: "diff patch",
  dockerfile: "dockerfile docker",
  go: "go",
  graphql: "graphql gql",
  html: "html htm",
  http: "http",
  ini: "ini",
  java: "java",
  javascript: "js mjs cjs",
  javascriptreact: "jsx",
  json: "json json5 jsonl ndjson",
  jsonc: "jsonc",
  kotlin: "kt kts",
  less: "less",
  log: "log",
  lua: "lua",
  makefile: "makefile mk make",
  markdown: "md markdown",
  perl: "pl pm",
  php: "php",
  plaintext: "txt text plain",
  powershell: "ps1 psm1",
  python: "py pyi",
  ruby: "rb",
  rust: "rs",
  scss: "scss",
  shellscript: "sh bash zsh",
  sql: "sql",
  svelte: "svelte",
  swift: "swift",
  toml: "toml",
  typescript: "ts mts cts",
  typescriptreact: "tsx",
  vue: "vue",
  xml: "xml svg",
  yaml: "yaml yml",
};

/** The way round a path is read, built once: the table above is written the other way. */
const IDS: Record<string, string> = {};
for (const [id, names] of Object.entries(LANGUAGES)) {
  for (const name of names.split(" ")) IDS[name] = id;
}

/**
 * A language an extension added to the table above — `contributes.languages`, VSCode's own
 * key and a subset of its shape. What it buys is what the table buys: a name that resolves
 * to this id, a label the footer and the picker show, and a `languageId` a selector can be
 * written against, so a language server for something rangi never heard of has an id to be
 * asked about.
 *
 * It buys no highlighting. The grammar is rangi's ({@link ../../workbench/components/language.ts}),
 * and a contributed id it does not know paints nothing rather than painting it wrong.
 *
 * VSCode's `firstLine` and `filenamePatterns` are left out — what a file looks like is
 * `WorkbenchBridge.detect`'s one answer here, and a pattern is a glob where every other name
 * in the table is a literal. `mimetypes`, `icon` and `configuration` name things this
 * workbench has none of.
 */
export interface LanguageContribution {
  /** What everything says it with: `TextDocument.languageId`, and a selector's `language`. */
  id: string;
  /** The extensions a file carrying it goes by, with the dot as VSCode writes them. Only the
   * last one is read — `extname` is where a name is split — so `.d.ts` names nothing. */
  extensions?: readonly string[];
  /** Whole names, read before any extension: `Gemfile`, and `Cargo.lock` over `.lock`. */
  filenames?: readonly string[];
  /** The first is the label; the rest are VSCode's to match on and nothing here reads them. */
  aliases?: readonly string[];
}

const titled = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1);

/**
 * The table above and what manifests added to it, which is the whole of what a workbench
 * answers about a language. **One per host rather than one per page**: a manifest is a
 * workbench's, and a server renders one host per request that no effect ever disposes, so a
 * registry any wider would carry every extension every page had ever mounted.
 *
 * That is not a second table — the built-in one is still the only one, read here first in
 * every case, and the host is where a workbench's own answer has always been made
 * ({@link ../host.ts | languageOf}). The four functions above stay what they were, being what
 * a caller with no host in hand can ask.
 */
export class ContributedLanguages {
  /** One entry per registration, and the two lookups derived off them. */
  #added: (readonly LanguageContribution[])[] = [];
  #names: Record<string, string> = {};
  #labels: Record<string, string> = {};

  /**
   * Add some, and take them away again. The host calls it for every `contributes.languages`
   * there is and disposes it with the extension, so a file that resolved through one goes
   * back to what its name said before.
   */
  add(languages: readonly LanguageContribution[]): () => void {
    this.#added.push(languages);
    this.#derive();
    return () => {
      const at = this.#added.indexOf(languages);
      if (at < 0) return;
      this.#added.splice(at, 1);
      this.#derive();
    };
  }

  /**
   * {@link languageIdOf}, asked of what has been added where the table said nothing — which it
   * says by handing back the name it was given rather than a language.
   *
   * Two tiers then, the whole name before the extension, as VSCode orders them: a `Cargo.lock`
   * is not a `.lock` file to whoever declared it.
   */
  idOf(path: string): string {
    const named = languageIdOf(path);
    if (hasLanguage(named)) return named;
    return this.#names[basename(path).toLowerCase()] ?? this.#names[named] ?? named;
  }

  /** The three readers over the pair, in the spelling the built-in half already answers. */
  has(id: string): boolean {
    return hasLanguage(id) || id in this.#labels;
  }

  ids(): string[] {
    return [...languageIds(), ...Object.keys(this.#labels)];
  }

  labelOf(id: string): string {
    return this.#labels[id] ?? labelOf(id);
  }

  #derive(): void {
    this.#names = {};
    this.#labels = {};
    for (const languages of this.#added) {
      for (const { id, extensions, filenames, aliases } of languages) {
        // First registration wins, as a container and a command do — and the built-in table
        // wins over every registration: a manifest naming `javascript` is adding a name to a
        // language that is already here rather than declaring a second one.
        if (!hasLanguage(id)) this.#labels[id] ??= aliases?.[0] ?? titled(id);
        for (const name of extensions ?? []) {
          this.#names[name.replace(/^\./, "").toLowerCase()] ??= id;
        }
        for (const name of filenames ?? []) this.#names[name.toLowerCase()] ??= id;
      }
    }
  }
}

/**
 * Where a whole name says what its extension cannot: a `tsconfig.json` is JSON with comments
 * and has been since before there was an id for that, so reading it as JSON is a squiggle
 * under every comment in it. The family, since `tsconfig.build.json` is one too.
 */
const JSONC = /^[jt]sconfig(\..+)?\.json$/;

/**
 * What a path alone says. A name the table does not hold is passed through as its own id
 * rather than called plain — what a file is named is all this can go on, and a host with
 * the text in hand can tell better ({@link hasLanguage} is what asks whether it should).
 */
export function languageIdOf(path: string): string {
  const file = basename(path).toLowerCase();
  if (JSONC.test(file)) return "jsonc";
  const name = extname(path) || file;
  return IDS[name] ?? name;
}

/** Whether that is a language, or a name something read straight through for want of one. */
export const hasLanguage = (id: string): boolean => id in LANGUAGES;

/** Every language, for a reader choosing one; a label is {@link labelOf}'s to say. */
export const languageIds = (): string[] => Object.keys(LANGUAGES);

/**
 * What a language is called where capitalising its id does not say it. Everything left —
 * `python`, `markdown`, `svelte`, `c` — is its own label with the first letter lifted.
 */
const LABELS: Record<string, string> = {
  asm: "Assembly",
  cpp: "C++",
  csharp: "C#",
  css: "CSS",
  csv: "CSV",
  graphql: "GraphQL",
  html: "HTML",
  http: "HTTP",
  ini: "INI",
  javascript: "JavaScript",
  javascriptreact: "JavaScript JSX",
  json: "JSON",
  jsonc: "JSON with Comments",
  php: "PHP",
  plaintext: "Plain Text",
  powershell: "PowerShell",
  scss: "SCSS",
  shellscript: "Shell Script",
  sql: "SQL",
  toml: "TOML",
  typescript: "TypeScript",
  typescriptreact: "TypeScript JSX",
  xml: "XML",
  yaml: "YAML",
};

export function labelOf(id: string): string {
  return LABELS[id] ?? titled(id);
}

/**
 * An object rather than a TypeScript `enum`, as `TreeItemCollapsibleState` is: an enum is
 * nominal, so VSCode's own would not be assignable to it in either direction.
 */
export const DiagnosticSeverity = {
  Error: 0,
  Warning: 1,
  Information: 2,
  Hint: 3,
} as const;

export type DiagnosticSeverity = (typeof DiagnosticSeverity)[keyof typeof DiagnosticSeverity];

/**
 * What kind of problem it is, beside how bad it is: an unused import and a call to something
 * deprecated are both things to say about code that runs, and a severity cannot tell them
 * from a mistake. A const object for the reason {@link DiagnosticSeverity} is, and LSP's own
 * numbering — both count these two from 1.
 */
export const DiagnosticTag = {
  Unnecessary: 1,
  Deprecated: 2,
} as const;

export type DiagnosticTag = (typeof DiagnosticTag)[keyof typeof DiagnosticTag];

/**
 * Somewhere else that is part of the same problem — the "first declared here" of a duplicate
 * symbol. A class rather than an interface, as VSCode has it: an extension builds these.
 */
export class DiagnosticRelatedInformation {
  constructor(
    public location: Location,
    public message: string,
  ) {}
}

/**
 * Something to say about a span of a file. `source` and `code` are read together and shown
 * the way VSCode shows them, as `ts(2304)`.
 */
export class Diagnostic {
  source?: string;
  /** The object form also names a page to open, which nothing here has a place to click. */
  code?: string | number | { value: string | number; target: Uri };
  /** What the editor draws it as: `Unnecessary` fades the span and `Deprecated` strikes it. */
  tags?: DiagnosticTag[];
  /** The other places it is about, each with a message of its own. */
  relatedInformation?: DiagnosticRelatedInformation[];

  constructor(
    public range: Range,
    public message: string,
    public severity: DiagnosticSeverity = DiagnosticSeverity.Error,
  ) {}
}

/**
 * Which files something has changed about. codelet fires one per file — a collection is
 * written a file at a time and that is the grain the shell re-reads at — where VSCode may
 * gather several into one event.
 */
export interface DiagnosticChangeEvent {
  readonly uris: readonly Uri[];
}

/**
 * One publisher's diagnostics, keyed by file. `set(uri, undefined)` drops a file's entry
 * where an empty array keeps it, which is the difference `get` reports back.
 *
 * Reading the whole of one is an extension's business rather than the host's — the host only
 * ever fills a collection it made — but an extension holding one is exactly what a sweep over
 * every file it has published is for, so `has`, `forEach` and the iterator are all here.
 */
export interface DiagnosticCollection {
  readonly name: string;
  set(uri: Uri, diagnostics: readonly Diagnostic[] | undefined): void;
  delete(uri: Uri): void;
  clear(): void;
  get(uri: Uri): readonly Diagnostic[] | undefined;
  has(uri: Uri): boolean;
  forEach(
    callback: (
      uri: Uri,
      diagnostics: readonly Diagnostic[],
      collection: DiagnosticCollection,
    ) => any,
    thisArg?: any,
  ): void;
  [Symbol.iterator](): Iterator<[Uri, readonly Diagnostic[]]>;
  dispose(): void;
}

/** Which documents a provider was registered for. A bare string is a language id. */
export interface DocumentFilter {
  language?: string;
  scheme?: string;
  /** A glob against the path, the four things `findFiles` reads and no more. */
  pattern?: string;
}

export type DocumentSelector = string | DocumentFilter | readonly (string | DocumentFilter)[];

/**
 * Cancelled when the answer stops being wanted — the gesture moved on, or the editor went
 * away. A provider is free to ignore it, as most do; what it must never be is a token that
 * never fires, which is why codelet builds a real one rather than a constant.
 */
export interface CancellationToken {
  readonly isCancellationRequested: boolean;
  readonly onCancellationRequested: Event<any>;
}

/**
 * One made rather than received. Everything the host asks a provider carries a token of its
 * own, and this is the other half: an extension that fans a request out — a language client
 * with a request in flight, a chat tool that may be interrupted — has to be able to build one.
 * Cancelling twice is once, as VSCode's is.
 */
export class CancellationTokenSource {
  readonly token: CancellationToken;
  readonly cancel: () => void;
  readonly dispose: () => void;

  // Closed over rather than held in a `#` field, for the reason {@link ./edit.ts | WorkspaceEdit}
  // keeps its own beside it: a private member is a nominal one, and `CancellationTokenSource`
  // on the namespace is VSCode's class compared against this one.
  constructor() {
    const emitter = new EventEmitter<any>();
    const token = { isCancellationRequested: false, onCancellationRequested: emitter.event };
    this.token = token;
    this.cancel = () => {
      if (token.isCancellationRequested) return;
      token.isCancellationRequested = true;
      emitter.fire(undefined);
    };
    this.dispose = () => emitter.dispose();
  }
}

/** A place in a file, which is what a definition is. */
export class Location {
  readonly range: Range;

  constructor(
    readonly uri: Uri,
    rangeOrPosition: Range | Position,
  ) {
    this.range =
      rangeOrPosition instanceof Range
        ? rangeOrPosition
        : new Range(rangeOrPosition, rangeOrPosition);
  }
}

/**
 * The string and how it was meant. codelet's tooltip renders the text and its code blocks,
 * so `supportThemeIcons` is carried for the extension that reads its own flag back and for
 * nothing else — VSCode's constructor takes it, and this one must too.
 *
 * The other three are carried the same way, and the two that are permissions fail closed:
 * nothing here renders HTML or follows a command link whatever they say, so an extension that
 * sets one gets less than it asked for rather than more. Round-tripping them is what they are
 * for — a hover built by one extension and passed to another must arrive as it was written.
 */
export class MarkdownString {
  /** Whether command links in it may run — and which, where a provider named them. */
  isTrusted?: boolean | { readonly enabledCommands: readonly string[] };
  /** Whether raw HTML in it is markup rather than text. */
  supportHtml?: boolean;
  /** What a relative link or image in it is resolved against. */
  baseUri?: Uri;

  constructor(
    public value = "",
    public supportThemeIcons?: boolean,
  ) {}

  appendText(value: string): MarkdownString {
    this.value += value.replace(/[\\`*_{}[\]()#+\-.!]/g, "\\$&");
    return this;
  }

  appendMarkdown(value: string): MarkdownString {
    this.value += value;
    return this;
  }

  appendCodeblock(value: string, language = ""): MarkdownString {
    this.value += `\n\`\`\`${language}\n${value}\n\`\`\`\n`;
    return this;
  }
}

/** VSCode's `MarkedString`, which its own docs call deprecated and its types still take. */
export type MarkedString = string | { language: string; value: string };

export class Hover {
  contents: (MarkdownString | MarkedString)[];

  constructor(
    contents: MarkdownString | MarkedString | (MarkdownString | MarkedString)[],
    public range?: Range,
  ) {
    this.contents = Array.isArray(contents) ? contents : [contents];
  }
}

/** No `LocationLink`: it says where a jump starts as well as where it lands, and nothing here reads that. */
export type Definition = Location | Location[];

/** VSCode also admits `LocationLink[]` here, for the reason {@link Definition} does not. */
export type Declaration = Location | Location[];

export interface DefinitionProvider {
  provideDefinition(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Definition>;
}

/**
 * The three that are {@link DefinitionProvider} again, and are separate calls for the reason
 * VSCode keeps them separate: what an extension can answer about a name is not one question.
 * Where its type is declared, what implements it, and — for a language that has both — where
 * it was declared as against where it was defined.
 */
export interface TypeDefinitionProvider {
  provideTypeDefinition(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Definition>;
}

export interface ImplementationProvider {
  provideImplementation(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Definition>;
}

export interface DeclarationProvider {
  provideDeclaration(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Declaration>;
}

/** Whether the name being asked about is one of the places answered with. */
export interface ReferenceContext {
  readonly includeDeclaration: boolean;
}

/**
 * Everywhere a name is used, which is the one gesture here whose answer is a list across
 * files rather than a place to go.
 */
export interface ReferenceProvider {
  provideReferences(
    document: TextDocument,
    position: Position,
    context: ReferenceContext,
    token: CancellationToken,
  ): ProviderResult<Location[]>;
}

/**
 * What an occurrence is doing with the name: reading it, writing to it, or neither said. A
 * const object for the reason `DiagnosticSeverity` is, and VSCode's own numbering — LSP
 * counts the same three from 1, so a client subtracts.
 */
export const DocumentHighlightKind = { Text: 0, Read: 1, Write: 2 } as const;

export type DocumentHighlightKind =
  (typeof DocumentHighlightKind)[keyof typeof DocumentHighlightKind];

/**
 * One occurrence of the name under the caret, which is what the editor paints every other of
 * while the caret rests on one. A class rather than an interface, as VSCode has it.
 */
export class DocumentHighlight {
  constructor(
    public range: Range,
    public kind?: DocumentHighlightKind,
  ) {}
}

/**
 * Everywhere in this file the name at that place is used. The first provider with something
 * to say, as a hover is: two answers about one word would be two sets of marks over the same
 * text, which is a page nobody could read.
 */
export interface DocumentHighlightProvider {
  provideDocumentHighlights(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<DocumentHighlight[]>;
}

/**
 * VSCode's numbering, which LSP's is not: that one counts the same twenty-six from 1, so a
 * client subtracts as it does for the completion kinds. A const object for the reason
 * `DiagnosticSeverity` is.
 */
export const SymbolKind = {
  File: 0,
  Module: 1,
  Namespace: 2,
  Package: 3,
  Class: 4,
  Method: 5,
  Property: 6,
  Field: 7,
  Constructor: 8,
  Enum: 9,
  Interface: 10,
  Function: 11,
  Variable: 12,
  Constant: 13,
  String: 14,
  Number: 15,
  Boolean: 16,
  Array: 17,
  Object: 18,
  Key: 19,
  Null: 20,
  EnumMember: 21,
  Struct: 22,
  Event: 23,
  Operator: 24,
  TypeParameter: 25,
} as const;

export type SymbolKind = (typeof SymbolKind)[keyof typeof SymbolKind];

/** The one thing a symbol says beyond its kind, and LSP numbers it the same way. */
export const SymbolTag = { Deprecated: 1 } as const;

export type SymbolTag = (typeof SymbolTag)[keyof typeof SymbolTag];

/**
 * One name in a file, and whatever is written inside it. `range` is everything it covers — a
 * function and its body — where `selectionRange` is the name alone, which is what a jump to it
 * lands on and what a reader recognises the row by.
 */
export class DocumentSymbol {
  tags?: readonly SymbolTag[];
  children: DocumentSymbol[] = [];

  constructor(
    public name: string,
    public detail: string,
    public kind: SymbolKind,
    public range: Range,
    public selectionRange: Range,
  ) {}
}

/**
 * The flat form, and the only one a workspace search can answer in — a name is in a file the
 * answer has to say. `containerName` is prose rather than a link: nothing points from it back
 * at the symbol it names.
 */
export class SymbolInformation {
  tags?: readonly SymbolTag[];

  constructor(
    public name: string,
    public kind: SymbolKind,
    public containerName: string,
    public location: Location,
  ) {}
}

/**
 * The names in one file. Either shape, as VSCode takes either: the tree is what an outline is
 * drawn from, and the flat list is what a service that never built one has.
 */
export interface DocumentSymbolProvider {
  provideDocumentSymbols(
    document: TextDocument,
    token: CancellationToken,
  ): ProviderResult<SymbolInformation[] | DocumentSymbol[]>;
}

/**
 * The same across the tree, and the query is the provider's own to match — a server holds an
 * index this has no copy of, so what comes back is answered rather than filtered here.
 * VSCode's `resolveWorkspaceSymbol` is left out: it fills in a location a provider held back,
 * asked for the one row the reader picked. There is no such moment here — the palette builds
 * its rows out of the location the moment they arrive, and drops any whose file it cannot
 * open, so a symbol without one never reaches a reader to be picked.
 */
export interface WorkspaceSymbolProvider {
  provideWorkspaceSymbols(
    query: string,
    token: CancellationToken,
  ): ProviderResult<SymbolInformation[]>;
}

export interface HoverProvider {
  provideHover(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Hover>;
}

/**
 * VSCode's numbering, which LSP's is not: that one counts from 1 and orders them differently,
 * so a client maps rather than casts. A const object for the reason `DiagnosticSeverity` is.
 */
export const CompletionItemKind = {
  Text: 0,
  Method: 1,
  Function: 2,
  Constructor: 3,
  Field: 4,
  Variable: 5,
  Class: 6,
  Interface: 7,
  Module: 8,
  Property: 9,
  Unit: 10,
  Value: 11,
  Enum: 12,
  Keyword: 13,
  Snippet: 14,
  Color: 15,
  File: 16,
  Reference: 17,
  Folder: 18,
  EnumMember: 19,
  Constant: 20,
  Struct: 21,
  Event: 22,
  Operator: 23,
  TypeParameter: 24,
  User: 25,
  Issue: 26,
} as const;

export type CompletionItemKind = (typeof CompletionItemKind)[keyof typeof CompletionItemKind];

/** Why a list was asked for, which is what a provider answering more of one reads. */
export const CompletionTriggerKind = {
  Invoke: 0,
  TriggerCharacter: 1,
  TriggerForIncompleteCompletions: 2,
} as const;

export type CompletionTriggerKind =
  (typeof CompletionTriggerKind)[keyof typeof CompletionTriggerKind];

export interface CompletionContext {
  triggerKind: CompletionTriggerKind;
  /** Which of the provider's own characters opened it, where one did. */
  triggerCharacter?: string;
}

/**
 * Something that could be typed here. `insertText` is text and nothing else — VSCode also
 * takes a `SnippetString`, which is a narrowing rather than a lie: a language client says
 * `snippetSupport: false` at the handshake and is sent plain text in the first place.
 *
 * Three of VSCode's are left out, each being something the editor's list does not have.
 * `preselect` is a row opened on rather than the best match and `tags` is one struck through
 * as deprecated: the list ranks by what was typed and draws by kind, so either would be set
 * and dropped. `commitCharacters` is a keystroke that accepts a row and is then typed after
 * it, and the list is the editor's own widget (`editor/complete.ts`) rather than a library's —
 * accepting on a character is a gesture to write there before it is a member to declare here.
 */
export class CompletionItem {
  detail?: string;
  documentation?: string | MarkdownString;
  /** Orders equal matches; the label orders them where this is absent, as VSCode has it. */
  sortText?: string;
  /** What is matched against, where the label is not what was typed towards. */
  filterText?: string;
  insertText?: string;
  /** What the insert replaces. The word being completed, where it is left out. */
  range?: Range;
  /** The two above as one edit, which is the form a language server answers in. Wins over
   * both where a provider sent it, as VSCode has it. */
  textEdit?: TextEdit;
  /** Edits that belong with it — the import a name needs — made in the same breath. */
  additionalTextEdits?: TextEdit[];
  /** Run once the text and the edits above are in: a server finishing what the insert began. */
  command?: Command;

  constructor(
    public label: string,
    public kind?: CompletionItemKind,
  ) {}
}

/** `isIncomplete` asks to be called again as the reader types, rather than filtered. */
export interface CompletionList {
  isIncomplete?: boolean;
  items: CompletionItem[];
}

export interface CompletionItemProvider {
  provideCompletionItems(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
    context: CompletionContext,
  ): ProviderResult<CompletionItem[] | CompletionList>;
  /**
   * Filled in for the one row the reader is looking at. Documentation is what a server holds
   * back from a list of two thousand, and this is the only thing that asks for it.
   */
  resolveCompletionItem?(
    item: CompletionItem,
    token: CancellationToken,
  ): ProviderResult<CompletionItem>;
}

/**
 * One parameter of a call. `label` may be the text as it appears in the signature or the
 * offsets it sits at — the second is what a server should send, a name appearing twice in
 * a signature being a span nothing could pick out from the text alone.
 */
export interface ParameterInformation {
  label: string | [number, number];
  documentation?: string | MarkdownString;
}

/** One way a call could be made: an overload, where a language has them. */
export interface SignatureInformation {
  label: string;
  documentation?: string | MarkdownString;
  parameters: ParameterInformation[];
  /** This signature's own, where the argument being written is not the help's active one. */
  activeParameter?: number;
}

/**
 * What the call being written takes. Interfaces where VSCode has classes, as `CompletionList`
 * is: nothing here is handed one to build, and an object literal is what a client already has.
 */
export interface SignatureHelp {
  signatures: SignatureInformation[];
  activeSignature: number;
  activeParameter: number;
}

/**
 * Why the help was asked for. LSP counts these from 1 in the same order, so this is the one
 * kind that crosses the wire as it stands — the completion kinds and the severities do not.
 */
export const SignatureHelpTriggerKind = {
  Invoke: 1,
  TriggerCharacter: 2,
  ContentChange: 3,
} as const;

export type SignatureHelpTriggerKind =
  (typeof SignatureHelpTriggerKind)[keyof typeof SignatureHelpTriggerKind];

export interface SignatureHelpContext {
  triggerKind: SignatureHelpTriggerKind;
  /** Which of the provider's own characters opened it, where one did. */
  triggerCharacter?: string;
  /** A popup is already up: this is the same call being asked about again. */
  isRetrigger: boolean;
  /**
   * What that popup is showing, and only ever on a retrigger. The provider's own last answer
   * with `activeSignature` moved to whichever overload the reader is looking at — Alt-Up and
   * Alt-Down being how they got there — which is what a server keeps a chosen overload across
   * a keystroke by.
   */
  activeSignatureHelp?: SignatureHelp;
}

export interface SignatureHelpProvider {
  provideSignatureHelp(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
    context: SignatureHelpContext,
  ): ProviderResult<SignatureHelp>;
}

/**
 * How the file is indented, which is the whole of what a formatter is told: the editor's own
 * two, read off the view showing. VSCode's index signature over the rest — `trimTrailingWhitespace`
 * and whatever else a setting could name — is a bag nothing here would fill, there being no
 * settings for a workbench to fill it from.
 */
export interface FormattingOptions {
  /** How wide one level of indent is, in columns. */
  tabSize: number;
  insertSpaces: boolean;
}

export interface DocumentFormattingEditProvider {
  provideDocumentFormattingEdits(
    document: TextDocument,
    options: FormattingOptions,
    token: CancellationToken,
  ): ProviderResult<TextEdit[]>;
}

/**
 * The selection alone, which is a separate provider because it is a separate answer: a
 * formatter given a span may only reindent inside it, where one given the file may move
 * anything.
 *
 * `provideDocumentRangesFormattingEdits` is several spans at once, for the save that formats
 * only what changed, and is declared and never called: the one gesture here is a selection,
 * which is one span. Optional in VSCode too, so a provider written against this is one VSCode
 * would take — declaring it is only codelet asking less than VSCode does, and a provider that
 * has it is not one this makes worse.
 */
export interface DocumentRangeFormattingEditProvider {
  provideDocumentRangeFormattingEdits(
    document: TextDocument,
    range: Range,
    options: FormattingOptions,
    token: CancellationToken,
  ): ProviderResult<TextEdit[]>;
  provideDocumentRangesFormattingEdits?(
    document: TextDocument,
    ranges: Range[],
    options: FormattingOptions,
    token: CancellationToken,
  ): ProviderResult<TextEdit[]>;
}

/**
 * A name changed everywhere it is used, which is why the answer is a `WorkspaceEdit` rather
 * than a `TextEdit[]`: a rename is as much the other files as this one, and as much the file
 * moved as the text in it.
 *
 * `prepareRename` is what says the caret is on something renameable at all, and what the
 * field the reader types into opens on — a range, or a range and a placeholder where the text
 * to offer is not what the range holds. A provider without one is asked to rename anyway, the
 * word under the caret being what anything here would have guessed.
 */
export interface RenameProvider {
  provideRenameEdits(
    document: TextDocument,
    position: Position,
    newName: string,
    token: CancellationToken,
  ): ProviderResult<WorkspaceEdit>;
  prepareRename?(
    document: TextDocument,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Range | { range: Range; placeholder: string }>;
}

/**
 * What kind of change an action is, as the dotted string LSP names one with — `quickfix`,
 * `refactor.extract`, `source.organizeImports`. A class rather than a string because VSCode's
 * is one, and because the hierarchy is the point: `QuickFix.contains(kind)` is how a list is
 * ordered without a table of names.
 *
 * The nine LSP itself names and no more. VSCode's `Notebook` and its `RefactorMove` are still
 * strings a provider can write — `new CodeActionKind("refactor.move")` is the same value under
 * the same rules — where a static for either here would be a name for nothing.
 */
export class CodeActionKind {
  static readonly Empty = new CodeActionKind("");
  static readonly QuickFix = new CodeActionKind("quickfix");
  static readonly Refactor = new CodeActionKind("refactor");
  static readonly RefactorExtract = new CodeActionKind("refactor.extract");
  static readonly RefactorInline = new CodeActionKind("refactor.inline");
  static readonly RefactorRewrite = new CodeActionKind("refactor.rewrite");
  static readonly Source = new CodeActionKind("source");
  static readonly SourceOrganizeImports = new CodeActionKind("source.organizeImports");
  static readonly SourceFixAll = new CodeActionKind("source.fixAll");

  constructor(readonly value: string) {}

  append(parts: string): CodeActionKind {
    return new CodeActionKind(this.value ? `${this.value}.${parts}` : parts);
  }

  /** Either contains the other, which is what `Empty` contains everything by. */
  intersects(other: CodeActionKind): boolean {
    return this.contains(other) || other.contains(this);
  }

  /** A prefix on a `.` boundary: `refactor` holds `refactor.extract` and not `refactoring`. */
  contains(other: CodeActionKind): boolean {
    return (
      this.value === "" || other.value === this.value || other.value.startsWith(`${this.value}.`)
    );
  }
}

/**
 * Something to do about a place in a file: an edit, a command, or both — the fix beside a
 * diagnostic, and whatever else a provider offers where the caret is.
 *
 * `disabled` is why an action is not on offer here. VSCode greys the row and shows the reason
 * where the gesture asked for a kind; the one gesture here asks for everything at the caret
 * and puts what came back in a quick pick, and a list of things to do is no place for a row
 * that would do nothing — so a disabled action is left out of it, which is what VSCode's own
 * lightbulb does with one.
 */
export class CodeAction {
  edit?: WorkspaceEdit;
  /** What it fixes, which is how a provider says this row belongs to that squiggle. */
  diagnostics?: Diagnostic[];
  command?: Command;
  /** Offered first, whatever the order they came in: a provider's own "this is the one". */
  isPreferred?: boolean;
  /** Why it cannot be done here — and, being set at all, that it is not offered. */
  disabled?: { readonly reason: string };

  constructor(
    public title: string,
    public kind?: CodeActionKind,
  ) {}
}

/** Whether the reader asked or the editor did — a lightbulb drawn beside a squiggle. */
export const CodeActionTriggerKind = { Invoke: 1, Automatic: 2 } as const;

export type CodeActionTriggerKind =
  (typeof CodeActionTriggerKind)[keyof typeof CodeActionTriggerKind];

/**
 * What is known about the place being asked about: the diagnostics over it, which is what a
 * quick fix is a fix for, and why it was asked.
 *
 * `only` is always `undefined` here and declared because a provider written for VSCode reads
 * it: the one gesture asks for everything at the caret and puts what came back to the reader,
 * so nothing narrows by kind — which is also why VSCode's `CodeActionProviderMetadata`, a list
 * of kinds for a client that filters before it asks, is not taken.
 */
export interface CodeActionContext {
  readonly triggerKind: CodeActionTriggerKind;
  readonly diagnostics: readonly Diagnostic[];
  readonly only: CodeActionKind | undefined;
}

/**
 * What can be done about a span. A bare `Command` is admitted beside a `CodeAction` as VSCode
 * admits one — an action that is only something to run.
 */
export interface CodeActionProvider {
  provideCodeActions(
    document: TextDocument,
    range: Range,
    context: CodeActionContext,
    token: CancellationToken,
  ): ProviderResult<(Command | CodeAction)[]>;
  /**
   * The edit behind the one row the reader picked, which is what a provider that listed a
   * hundred titles held back. Asked between the pick and the apply and only of an action that
   * came back without an edit — a title is enough to choose by, and computing every refactor
   * to offer one of them is the request this exists to avoid.
   */
  resolveCodeAction?(codeAction: CodeAction, token: CancellationToken): ProviderResult<CodeAction>;
}

/**
 * What the block is, where a provider says: the three LSP names. A const object for the
 * reason `DiagnosticSeverity` is, and the numbering both sides share.
 *
 * Nothing here reads it. VSCode folds every comment or every import with one command; the
 * editor has no such gesture, so the kind is carried because a provider written for VSCode
 * sets it and dropping it would be a member an extension could not round-trip.
 */
export const FoldingRangeKind = { Comment: 1, Imports: 2, Region: 3 } as const;

export type FoldingRangeKind = (typeof FoldingRangeKind)[keyof typeof FoldingRangeKind];

/**
 * A block that can be folded, in lines counted from 0. Lines rather than offsets, as VSCode
 * has it: what is hidden is whole lines, and the first of them stays showing.
 *
 * VSCode's `FoldingRange` carries no columns either, its `start`/`end` being the lines alone
 * — a folded block always keeps the whole of its first line.
 */
export class FoldingRange {
  constructor(
    public start: number,
    public end: number,
    public kind?: FoldingRangeKind,
  ) {}
}

/** VSCode's is empty too: it is where a reason for the request would go if there were one. */
// biome-ignore lint/suspicious/noEmptyInterface: VSCode's own shape, and a subset must have it.
export interface FoldingContext {}

/**
 * Where a file folds, for a provider that knows its syntax. The editor folds by indentation
 * without one (`editor/fold.ts`) and goes on doing so wherever this answers nothing, so a
 * provider narrows rather than replaces.
 */
export interface FoldingRangeProvider {
  /** The ranges have moved for a reason no edit says — a server finished parsing. */
  onDidChangeFoldingRanges?: Event<void>;
  provideFoldingRanges(
    document: TextDocument,
    context: FoldingContext,
    token: CancellationToken,
  ): ProviderResult<FoldingRange[]>;
}

/**
 * Whether the hint is a type or an argument's name, which is the whole of what VSCode draws
 * differently about the two. LSP shares the numbering.
 */
export const InlayHintKind = { Type: 1, Parameter: 2 } as const;

export type InlayHintKind = (typeof InlayHintKind)[keyof typeof InlayHintKind];

/**
 * One piece of a hint's label, for a label that is not one word: a type name that leads
 * somewhere, with the rest of the label around it. A class rather than an interface, as
 * VSCode has it.
 *
 * `location` and `command` are carried and not acted on — the label is text in the line, and
 * a click in it is a caret. `value` is what is drawn, whichever members a provider filled.
 */
export class InlayHintLabelPart {
  tooltip?: string | MarkdownString;
  location?: Location;
  command?: Command;

  constructor(public value: string) {}
}

/**
 * Something written into the line that is not in the file: a parameter's name before the
 * argument, a variable's inferred type after it.
 *
 * `textEdits` is what VSCode inserts when a hint is double-clicked — the type written into
 * the file for real. Carried for the provider that fills it; nothing here has that gesture.
 */
export class InlayHint {
  tooltip?: string | MarkdownString;
  textEdits?: TextEdit[];
  paddingLeft?: boolean;
  paddingRight?: boolean;

  constructor(
    public position: Position,
    public label: string | InlayHintLabelPart[],
    public kind?: InlayHintKind,
  ) {}
}

/**
 * What is written into the lines showing. Asked about a range rather than a file, which is
 * the whole reason it can be asked at all: a hint per inferred type over a whole project is
 * more than any server would answer and more than any line has room for.
 */
export interface InlayHintsProvider {
  /** The hints have changed for a reason no edit says, which is what a refresh is. */
  onDidChangeInlayHints?: Event<void>;
  provideInlayHints(
    document: TextDocument,
    range: Range,
    token: CancellationToken,
  ): ProviderResult<InlayHint[]>;
  /**
   * The rest of one hint — its tooltip, and the edits behind it. What a server holds back
   * from a screenful of them, as `resolveCompletionItem` is what it holds back from a list.
   */
  resolveInlayHint?(hint: InlayHint, token: CancellationToken): ProviderResult<InlayHint>;
}

/**
 * What kind of change a drop or a paste makes, as the dotted string VSCode names one with —
 * `text`, `text.updateImports`, `markdown.link`. The same shape and the same rules as
 * {@link CodeActionKind}: a hierarchy rather than a name, so `Text.contains(kind)` is how one
 * is recognised without a table of them.
 *
 * VSCode's three statics and no more, and a public constructor where VSCode's is private —
 * `CodeActionKind`'s is public here for the same reason.
 */
export class DocumentDropOrPasteEditKind {
  static readonly Empty = new DocumentDropOrPasteEditKind("");
  static readonly Text = new DocumentDropOrPasteEditKind("text");
  static readonly TextUpdateImports = new DocumentDropOrPasteEditKind("text.updateImports");

  constructor(readonly value: string) {}

  append(...parts: string[]): DocumentDropOrPasteEditKind {
    return new DocumentDropOrPasteEditKind([this.value, ...parts].filter(Boolean).join("."));
  }

  /** Either contains the other, which is what `Empty` intersects everything by. */
  intersects(other: DocumentDropOrPasteEditKind): boolean {
    return this.contains(other) || other.contains(this);
  }

  contains(other: DocumentDropOrPasteEditKind): boolean {
    return (
      this.value === "" || other.value === this.value || other.value.startsWith(`${this.value}.`)
    );
  }
}

/**
 * What a drop inserts, in place of whatever the editor would have inserted itself.
 * `insertText` is text and nothing else — VSCode also takes a `SnippetString`, the narrowing
 * {@link CompletionItem} makes and for the same reason: nothing here expands one.
 *
 * `title` is carried rather than drawn: it names an alternative in VSCode's own picker, and
 * one edit is all that is ever applied here.
 */
export class DocumentDropEdit {
  kind?: DocumentDropOrPasteEditKind;
  /** Orders the alternatives: an edit that yields to a kind is taken after that kind's. */
  yieldTo?: readonly DocumentDropOrPasteEditKind[];

  constructor(
    public insertText: string,
    public title?: string,
    kind?: DocumentDropOrPasteEditKind,
  ) {
    this.kind = kind;
  }
}

/**
 * What is dropped into a document rather than onto the workbench around it: a row of a tree,
 * a file from the desktop, an image. The provider says what the document reads instead.
 *
 * `resolveDocumentDropEdit` is left out. VSCode's own docs say it may change nothing but the
 * `additionalEdit`, which is not here to be changed.
 */
export interface DocumentDropEditProvider {
  provideDocumentDropEdits(
    document: TextDocument,
    position: Position,
    dataTransfer: DataTransfer,
    token: CancellationToken,
  ): ProviderResult<DocumentDropEdit | DocumentDropEdit[]>;
}

/** Which drops the provider is worth asking about, `dropMimeTypes` being what is matched. */
export interface DocumentDropEditProviderMetadata {
  readonly providedDropEditKinds?: readonly DocumentDropOrPasteEditKind[];
  /** An exact type, an `image/*` wildcard, or `files` for anything dropped as a file. */
  readonly dropMimeTypes: readonly string[];
}

/**
 * Why the edits were asked for. VSCode's `PasteAs` is left out with the command that fires
 * it — `editor.action.pasteAs` opens a picker over the alternatives, and there is none here
 * — so a paste is always this one.
 */
export const DocumentPasteTriggerKind = { Automatic: 0 } as const;

export type DocumentPasteTriggerKind =
  (typeof DocumentPasteTriggerKind)[keyof typeof DocumentPasteTriggerKind];

/** `only` is the kind a `paste as` asked for, and so is always nothing here. */
export interface DocumentPasteEditContext {
  readonly only: DocumentDropOrPasteEditKind | undefined;
  readonly triggerKind: DocumentPasteTriggerKind;
}

/** The same edit for a paste, whose `title` is required where a drop's is not. */
export class DocumentPasteEdit {
  yieldTo?: readonly DocumentDropOrPasteEditKind[];

  constructor(
    public insertText: string,
    public title: string,
    public kind: DocumentDropOrPasteEditKind,
  ) {}
}

/**
 * What a paste inserts, in place of what the clipboard holds. `provideDocumentPasteEdits` is
 * required where VSCode leaves it optional: the other half of its interface is not here, so a
 * provider without this one would never be asked anything.
 *
 * `prepareDocumentPaste` is that half, and is left out. It runs on the copy, to put something
 * of the extension's own on the clipboard for a later paste to read back — and a copy event
 * cannot wait for a provider, nor does a browser clipboard carry a mime type of an
 * extension's making across one.
 */
export interface DocumentPasteEditProvider {
  provideDocumentPasteEdits(
    document: TextDocument,
    ranges: readonly Range[],
    dataTransfer: DataTransfer,
    context: DocumentPasteEditContext,
    token: CancellationToken,
  ): ProviderResult<DocumentPasteEdit[]>;
  /**
   * The rest of the one edit about to be applied, for a provider that holds back what is
   * slow to work out. It may change `insertText` and nothing else.
   */
  resolveDocumentPasteEdit?(
    pasteEdit: DocumentPasteEdit,
    token: CancellationToken,
  ): ProviderResult<DocumentPasteEdit>;
}

/**
 * Which pastes the provider is worth asking about, in the forms {@link
 * DocumentDropEditProviderMetadata} takes. `copyMimeTypes` goes with `prepareDocumentPaste`.
 */
export interface DocumentPasteProviderMetadata {
  readonly providedPasteEditKinds: readonly DocumentDropOrPasteEditKind[];
  readonly pasteMimeTypes?: readonly string[];
}

/**
 * A command drawn above a line: "3 references", "Run test". The range is what it is about and
 * the line it is drawn over; the command is what a click on it runs.
 *
 * `isResolved` is VSCode's own reading of the same field — a lens without a command is one
 * whose provider has not been asked for its title yet, which is what `resolveCodeLens` is for.
 */
export class CodeLens {
  constructor(
    public range: Range,
    public command?: Command,
  ) {}

  get isResolved(): boolean {
    return this.command !== undefined;
  }
}

/**
 * The lenses of one file. Every provider's at once, as a completion round is: two extensions
 * with something to say about the same function are two rows, not a disagreement.
 */
export interface CodeLensProvider {
  /** The lenses have moved for a reason no edit says — a build finished, a test ran. */
  onDidChangeCodeLenses?: Event<void>;
  provideCodeLenses(document: TextDocument, token: CancellationToken): ProviderResult<CodeLens[]>;
  /**
   * The title, which is the half a provider counting references holds back: a lens is a range
   * cheaply and a number expensively, and only the ones on screen are ever asked.
   */
  resolveCodeLens?(codeLens: CodeLens, token: CancellationToken): ProviderResult<CodeLens>;
}

/**
 * A span of the file that leads somewhere: the path in an `import`, the URL in a comment.
 * `target` is where, and a link without one is a provider holding it back until it is followed
 * ({@link DocumentLinkProvider.resolveDocumentLink}).
 */
export class DocumentLink {
  /** What the pointer says it is, where the target alone would not say it. */
  tooltip?: string;

  constructor(
    public range: Range,
    public target?: Uri,
  ) {}
}

export interface DocumentLinkProvider {
  provideDocumentLinks(
    document: TextDocument,
    token: CancellationToken,
  ): ProviderResult<DocumentLink[]>;
  /** Where the link goes, asked when it is followed: resolving every path in a file to ask is
   * a filesystem sweep per keystroke, which is what a link without a target is holding off. */
  resolveDocumentLink?(link: DocumentLink, token: CancellationToken): ProviderResult<DocumentLink>;
}

/** A colour as four numbers from 0 to 1, which is how VSCode and LSP both carry one. */
export class Color {
  constructor(
    readonly red: number,
    readonly green: number,
    readonly blue: number,
    readonly alpha: number,
  ) {}
}

/** One colour literal in a file: what it is, and the text saying it. */
export class ColorInformation {
  constructor(
    public range: Range,
    public color: Color,
  ) {}
}

/**
 * One way of writing a colour the reader picked — `#ff0000`, `rgb(255, 0, 0)`, `red`. The
 * label is the text; `textEdit` is where it goes, and the range the colour was found in is
 * what a presentation without one is written into.
 */
export class ColorPresentation {
  textEdit?: TextEdit;
  additionalTextEdits?: TextEdit[];

  constructor(public label: string) {}
}

/**
 * The colours in a file, and how to write one back. Both halves are used: the first is the
 * swatch the editor draws in the line, the second is what the picker behind it writes — a
 * provider is the only thing that knows whether this file says `#f00` or `rgb(255, 0, 0)`.
 */
export interface DocumentColorProvider {
  provideDocumentColors(
    document: TextDocument,
    token: CancellationToken,
  ): ProviderResult<ColorInformation[]>;
  provideColorPresentations(
    color: Color,
    context: { readonly document: TextDocument; readonly range: Range },
    token: CancellationToken,
  ): ProviderResult<ColorPresentation[]>;
}

/**
 * A span the selection grows to, and the one it grows to after that: the argument, the call,
 * the statement, the block. A chain rather than a list, which is what makes shrinking the way
 * back rather than a second request.
 */
export class SelectionRange {
  constructor(
    public range: Range,
    public parent?: SelectionRange,
  ) {}
}

/**
 * Where the selection goes when it is widened, for something that knows the file's syntax.
 * One chain per position asked about, in the order they were asked.
 */
export interface SelectionRangeProvider {
  provideSelectionRanges(
    document: TextDocument,
    positions: readonly Position[],
    token: CancellationToken,
  ): ProviderResult<SelectionRange[]>;
}

/**
 * The formatter that runs on a keystroke rather than on a gesture: the `}` that closes a block
 * and reindents it, the newline that indents what follows. Registered with the characters it
 * wants, and asked about no others — a formatter told nothing is a formatter run per keystroke.
 */
export interface OnTypeFormattingEditProvider {
  provideOnTypeFormattingEdits(
    document: TextDocument,
    position: Position,
    ch: string,
    options: FormattingOptions,
    token: CancellationToken,
  ): ProviderResult<TextEdit[]>;
}
