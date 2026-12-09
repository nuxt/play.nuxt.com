import { glob } from "../../workbench/fs/path.ts";
import { Disposable, type Event, EventEmitter } from "../api/disposable.ts";
import { TextEdit, WorkspaceEdit } from "../api/edit.ts";
import {
  type CancellationToken,
  CodeAction,
  type CodeActionContext,
  CodeActionKind,
  type CodeActionProvider,
  CodeActionTriggerKind,
  type CodeLens,
  type CodeLensProvider,
  type Color,
  type ColorInformation,
  type CompletionContext,
  type CompletionItem,
  type CompletionItemProvider,
  type Definition,
  type Diagnostic,
  type DiagnosticChangeEvent,
  type DiagnosticCollection,
  type DocumentColorProvider,
  type DocumentDropEdit,
  type DocumentDropEditProvider,
  type DocumentDropOrPasteEditKind,
  type DocumentFormattingEditProvider,
  type DocumentHighlight,
  type DocumentHighlightProvider,
  type DocumentLink,
  type DocumentLinkProvider,
  type DocumentPasteEdit,
  type DocumentPasteEditContext,
  type DocumentPasteEditProvider,
  DocumentPasteTriggerKind,
  type DocumentRangeFormattingEditProvider,
  type DocumentSelector,
  DocumentSymbol,
  type DocumentSymbolProvider,
  type FoldingRange,
  type FoldingRangeProvider,
  type FormattingOptions,
  type Hover,
  type HoverProvider,
  type InlayHint,
  type InlayHintsProvider,
  type Location,
  type OnTypeFormattingEditProvider,
  type ReferenceProvider,
  type RenameProvider,
  type SelectionRange,
  type SelectionRangeProvider,
  type SignatureHelp,
  type SignatureHelpContext,
  type SignatureHelpProvider,
  type SymbolInformation,
  type WorkspaceSymbolProvider,
} from "../api/languages.ts";
import { type Position, Range } from "../api/position.ts";
import type { InputBoxOptions, QuickPickItem, QuickPickOptions } from "../api/quickpick.ts";
import { type DataTransfer, mimesOf, wanted } from "../api/transfer.ts";
import type { ProviderResult, TextDocument, VSCodeApi } from "../api/types.ts";
import { pathOf, type Uri, uriOf } from "../api/uri.ts";
import { relative } from "./util.ts";

/**
 * The collection an extension holds, plus the map only the host reads. A file is dropped by
 * `set(uri, undefined)` and kept, empty, by `set(uri, [])` — which is what `get` reports and
 * what a server publishing "nothing wrong here" means.
 *
 * Held per tree, as everything else about a file is ({@link ../workbench/workspace.ts}): the
 * tree is read at the moment of each call, so a publisher that has been in two of them has
 * published about both and neither read is the other's. `clear()` is the one call that is not
 * per tree — an extension emptying its collection means all of it, as VSCode's does.
 */
export function diagnosticCollection(
  name: string,
  tree: () => string,
  changed: (workspace: string, path: string) => void,
  remove: () => void,
) {
  const held = new Map<string, Map<string, readonly Diagnostic[]>>();
  const read = () => held.get(tree());
  const write = () => {
    const id = tree();
    let entries = held.get(id);
    if (!entries) held.set(id, (entries = new Map()));
    return entries;
  };
  const clear = () => {
    // A copy: a listener writing to this collection from its own handler must not be visited.
    for (const [workspace, entries] of Array.from(held)) {
      held.delete(workspace);
      for (const path of entries.keys()) changed(workspace, path);
    }
  };
  /** What is in it now, as an extension reading the whole of one sees it: a copy, since a
   * `forEach` writing to its own collection must not be the round it is walking. */
  const pairs = (): [Uri, readonly Diagnostic[]][] =>
    Array.from(read() ?? [], ([path, diagnostics]) => [uriOf(path), diagnostics]);
  const collection: DiagnosticCollection = {
    name,
    set: (uri, diagnostics) => {
      const path = pathOf(uri);
      if (diagnostics) write().set(path, diagnostics);
      else read()?.delete(path);
      changed(tree(), path);
    },
    delete: (uri) => {
      const path = pathOf(uri);
      if (read()?.delete(path)) changed(tree(), path);
    },
    clear,
    get: (uri) => read()?.get(pathOf(uri)),
    has: (uri) => read()?.has(pathOf(uri)) ?? false,
    forEach: (callback, thisArg) => {
      for (const [uri, diagnostics] of pairs()) {
        callback.call(thisArg, uri, diagnostics, collection);
      }
    },
    [Symbol.iterator]: () => pairs()[Symbol.iterator](),
    dispose: () => {
      remove();
      clear();
    },
  };
  /**
   * What the host reads, and the one thing it asks by tree rather than by the tree showing:
   * the Problems panel is the workspace it is a panel of. `forget` is the other half — a
   * closed tree is one nothing will ever ask about again, and closing one has to cost nothing.
   * No event with it: there is nobody left in that tree to tell.
   */
  return {
    entries: (workspace: string) => held.get(workspace),
    forget: (open: ReadonlySet<string>) => {
      for (const workspace of held.keys()) if (!open.has(workspace)) held.delete(workspace);
    },
    collection,
  };
}

/**
 * The host's own signal in VSCode's spelling. One uri per fire, a collection being written a
 * file at a time; VSCode may gather several, which is why its event carries an array at all.
 */
export const diagnosticChanges =
  (event: Event<string>): Event<DiagnosticChangeEvent> =>
  (listener, thisArgs, disposables) =>
    event((path) => listener.call(thisArgs, { uris: [uriOf(path)] }), undefined, disposables);

/**
 * How well a document answers a selector. A bare string is a language id; an array is the
 * best any of them does; a filter is all of its fields, and a field it names and misses is
 * no match whatever the others said.
 *
 * A number rather than a boolean because `languages.match` is the one caller that wants more
 * than yes — VSCode's own scoring, where a field matched by name is 10 and one matched by `*`
 * is 5, so a selector that pinned something beats one that pinned nothing. Every registry
 * here reads it as truthy, taking providers in registration order rather than by score: two
 * answers about one place are a list or a disagreement ({@link ../../.agents/extensions/languages.md}),
 * and neither is settled by which selector was narrower.
 */
export function score(selector: DocumentSelector, document: TextDocument): number {
  if (typeof selector === "string") {
    return selector === "*" ? 5 : selector === document.languageId ? 10 : 0;
  }
  if (Array.isArray(selector)) {
    return selector.reduce((best, one) => Math.max(best, score(one, document)), 0);
  }
  const filter = selector as Exclude<DocumentSelector, string | readonly unknown[]>;
  // An empty filter is 0, as VSCode has it: a filter that named nothing matched nothing.
  let found = 0;
  if (filter.scheme !== undefined) {
    if (filter.scheme === document.uri.scheme) found = 10;
    else if (filter.scheme === "*") found = Math.max(found, 5);
    else return 0;
  }
  if (filter.language !== undefined) {
    if (filter.language === document.languageId) found = 10;
    else if (filter.language === "*") found = Math.max(found, 5);
    else return 0;
  }
  if (filter.pattern !== undefined) {
    if (!glob(filter.pattern).test(relative(document.uri.fsPath))) return 0;
    found = 10;
  }
  return found;
}

/**
 * The token a provider is handed, over the signal the workbench cancels with. A `Disposable`
 * per call is what an `EventEmitter` costs, so `done()` is the other half of every request.
 */
export function cancellation(signal?: AbortSignal) {
  const emitter = new EventEmitter<any>();
  const abort = () => emitter.fire(undefined);
  signal?.addEventListener("abort", abort);
  return {
    token: {
      get isCancellationRequested() {
        return signal?.aborted ?? false;
      },
      onCancellationRequested: emitter.event,
    } satisfies CancellationToken,
    done: () => {
      signal?.removeEventListener("abort", abort);
      emitter.dispose();
    },
  };
}

/** Which of the four "go to" registries a gesture is about. */
export type GoToKind = "definition" | "type" | "implementation" | "declaration";

/**
 * What a menu drawn before the asking can ask whether anything answers: the four above, the
 * list of places, and the three whose answer is an edit — a row for one nothing registered
 * for would be a row that does nothing.
 */
export type AskKind =
  | GoToKind
  | "references"
  | "format"
  | "formatRange"
  | "rename"
  | "codeActions"
  // The one of these a key rather than a menu asks: `Shift+Alt+Right` is the editor's own
  // selection by syntax where nothing here answers, so the question has to be askable.
  | "selectionRanges";

/** All four are this call under different names, so the registry holds the method itself. */
export type PlaceProvider = (
  document: TextDocument,
  position: Position,
  token: CancellationToken,
) => ProviderResult<Definition>;

/**
 * The flat form as the tree, for the services that never built one: a `SymbolInformation`
 * carries a location and what it was found inside, which is a root with the container as its
 * detail. Nothing is re-nested from those names — a container is prose, and reading a tree
 * back out of it would be guessing at a hierarchy the provider chose not to send.
 */
export const nested = (symbol: DocumentSymbol | SymbolInformation): DocumentSymbol =>
  "children" in symbol
    ? symbol
    : Object.assign(
        new DocumentSymbol(
          symbol.name,
          symbol.containerName,
          symbol.kind,
          symbol.location.range,
          symbol.location.range,
        ),
        { tags: symbol.tags },
      );

/**
 * Where a code action sits in the list put to the reader: what its provider called preferred
 * first, then the fixes, then everything else — VSCode's own order, and the whole of what a
 * kind is read for here.
 */
export const rank = (action: CodeAction): number =>
  action.isPreferred ? 0 : action.kind && CodeActionKind.QuickFix.contains(action.kind) ? 1 : 2;

/**
 * The drop or paste edits in the order they are worth taking: one that yields to a kind
 * another answered with goes after it, which is the whole of what `yieldTo` says. Stable
 * otherwise, so what settles the rest is the order the providers were registered in.
 */
export const ordered = <
  T extends {
    kind?: DocumentDropOrPasteEditKind;
    yieldTo?: readonly DocumentDropOrPasteEditKind[];
  },
>(
  edits: readonly T[],
): readonly T[] => {
  const yields = (edit: T) =>
    edits.some(
      (other) =>
        other !== edit &&
        other.kind !== undefined &&
        edit.yieldTo?.some((kind) => kind.contains(other.kind!)),
    );
  return [...edits].sort((a, b) => Number(yields(a)) - Number(yields(b)));
};

/** A provider registry is a list, so unregistering is removing the entry that was added. */
export function register<T>(registry: T[], entry: T): Disposable {
  registry.push(entry);
  return new Disposable(() => {
    const at = registry.indexOf(entry);
    if (at >= 0) registry.splice(at, 1);
  });
}

/**
 * The whole of what the registries below need of the host around them. Every one of them is
 * register-then-query, so what is left is only the four things an answer is not: the document
 * the question was about, an edit written back, a gesture put to the reader, and the places a
 * command or a link ends up. Narrow on purpose — a seam this size is what lets the thirty
 * registries own themselves.
 */
export interface LanguageSeam {
  /** The document at that path, or nothing where neither the tree nor a provider holds one. */
  document(path: string): TextDocument | undefined;
  /** Applied as `workspace.applyEdit` would be, and answering whether anything was written. */
  apply(edit: WorkspaceEdit): boolean;
  /** How the editor showing indents, which is the whole of what a formatter is told. */
  indent(): FormattingOptions;
  /** The squiggles a quick fix would be a fix for, which is what the workbench knows. */
  diagnostics(path: string): readonly Diagnostic[];
  execute(command: string, ...rest: unknown[]): Promise<unknown>;
  /** The name a rename asks for, and the row a code action is chosen from. */
  input(options?: InputBoxOptions): Promise<string | undefined>;
  choose<T extends QuickPickItem>(
    items: readonly T[],
    options?: QuickPickOptions,
  ): Promise<T | undefined>;
  /** A row dragged out of a contributed tree, whose transfer is not the browser's own. */
  dragged(): { transfer: DataTransfer; ready: Promise<void> } | undefined;
  /** A link followed: a tab where the workbench can reach it, a window where it is a page. */
  follow(target: Uri): Promise<boolean>;
  /** Somebody registered, dropped or moved a provider whose answers something is painting. */
  changed(): void;
}

/** The register half of `vscode.languages` — everything the host does not answer itself. */
export type LanguageRegistrations = Omit<
  VSCodeApi["languages"],
  | "createLanguageStatusItem"
  | "getLanguages"
  | "setTextDocumentLanguage"
  | "createDiagnosticCollection"
  | "getDiagnostics"
  | "onDidChangeDiagnostics"
>;

/**
 * Every language feature an extension can register, and every gesture that reads one back.
 * Thirty-odd registries and the questions asked of them, which the host holds one of
 * ({@link ../host.ts}) and delegates its own methods to: the state is `#private` here, so the
 * queries are here with it and the seam above is all that crosses back.
 *
 * The rules are one rule repeated. A question with one answer — a definition, a hover, an
 * outline — takes the first provider with something to say, in registration order. A question
 * whose answer is a list — references, completions, hints, lenses, links, colours — is every
 * provider's at once, and one that throws loses only its own answer.
 */
export class LanguageFeatures {
  #seam: LanguageSeam;
  /**
   * The four gestures that are one another — a place in a file, and the first provider with
   * somewhere to go. One record rather than four fields: what differs between them is the
   * method an extension registered, which is closed over on the way in, so everything below
   * reads one shape and `goTo` takes the kind.
   */
  #goto: Record<GoToKind, { selector: DocumentSelector; provider: PlaceProvider }[]> = {
    definition: [],
    type: [],
    implementation: [],
    declaration: [],
  };
  #references: { selector: DocumentSelector; provider: ReferenceProvider }[] = [];
  /** Whoever draws a list of places, where anything does: the answer references land in. */
  #locations?: (title: string, locations: readonly Location[]) => void;
  #documentSymbols: { selector: DocumentSelector; provider: DocumentSymbolProvider }[] = [];
  /** No selector: what is searched is a workspace, and there is no document to match one on. */
  #workspaceSymbols: WorkspaceSymbolProvider[] = [];
  #hovers: { selector: DocumentSelector; provider: HoverProvider }[] = [];
  /** Every other occurrence of the name under the caret, which the editor paints. */
  #highlights: { selector: DocumentSelector; provider: DocumentHighlightProvider }[] = [];
  /**
   * The two the editor re-asks on rather than only asks: a provider's ranges and its hints
   * both change for reasons no edit says, so each registration keeps the subscription that
   * says so and gives it back with the provider.
   */
  #folding: { selector: DocumentSelector; provider: FoldingRangeProvider }[] = [];
  #inlayHints: { selector: DocumentSelector; provider: InlayHintsProvider }[] = [];
  /** Which provider made a hint, so resolving it goes back to the one that can. */
  #hintResolvers = new WeakMap<InlayHint, InlayHintsProvider>();
  /** The rows drawn above a line, which move for the reasons the two above do. */
  #codeLenses: { selector: DocumentSelector; provider: CodeLensProvider }[] = [];
  #lensResolvers = new WeakMap<CodeLens, CodeLensProvider>();
  /** The spans that lead somewhere, and which provider knows where each of them goes. */
  #documentLinks: { selector: DocumentSelector; provider: DocumentLinkProvider }[] = [];
  #linkResolvers = new WeakMap<DocumentLink, DocumentLinkProvider>();
  /** The colours in a file, and the provider that also says how this one writes one. */
  #colors: { selector: DocumentSelector; provider: DocumentColorProvider }[] = [];
  #colorProviders = new WeakMap<ColorInformation, DocumentColorProvider>();
  /** Where the selection grows to, which is asked about a place and answered as a chain. */
  #selectionRanges: { selector: DocumentSelector; provider: SelectionRangeProvider }[] = [];
  #completions: {
    selector: DocumentSelector;
    provider: CompletionItemProvider;
    triggers: readonly string[];
  }[] = [];
  #signatures: {
    selector: DocumentSelector;
    provider: SignatureHelpProvider;
    triggers: readonly string[];
  }[] = [];
  /**
   * The four whose answer is an edit rather than something to show. Two registries for the
   * formatters, as VSCode has two: what a provider may do to a span is not what it may do to a
   * file, and a language often has only the first.
   */
  #formatting: { selector: DocumentSelector; provider: DocumentFormattingEditProvider }[] = [];
  #rangeFormatting: {
    selector: DocumentSelector;
    provider: DocumentRangeFormattingEditProvider;
  }[] = [];
  #renames: { selector: DocumentSelector; provider: RenameProvider }[] = [];
  #codeActions: { selector: DocumentSelector; provider: CodeActionProvider }[] = [];
  /** Which provider answered with which action, for the resolve after the reader picks one.
   * Weak: an action nothing is holding any more is a round that is over. */
  #actionOwners = new WeakMap<CodeAction, CodeActionProvider>();
  /** The fifth thing that writes, and the only one no gesture asks for: a keystroke does. */
  #onTypeFormatting: {
    selector: DocumentSelector;
    provider: OnTypeFormattingEditProvider;
    triggers: readonly string[];
  }[] = [];
  /**
   * The two that rewrite what arrives rather than what is there. The mime types are held
   * beside the provider because they are what decides whether the gesture is taken over at
   * all — a paste carrying none of them is the editor's own and is never held up asking.
   */
  #pasteEdits: {
    selector: DocumentSelector;
    provider: DocumentPasteEditProvider;
    mimes: readonly string[];
  }[] = [];
  #dropEdits: {
    selector: DocumentSelector;
    provider: DocumentDropEditProvider;
    mimes: readonly string[];
  }[] = [];
  /** Which provider made an item, so resolving it goes back to the one that can. */
  #resolvers = new WeakMap<CompletionItem, CompletionItemProvider>();

  constructor(seam: LanguageSeam) {
    this.#seam = seam;
  }

  /** Everything an extension registered, dropped: what the host's own `dispose` leaves. */
  clear(): void {
    this.#goto = { definition: [], type: [], implementation: [], declaration: [] };
    this.#references = [];
    this.#locations = undefined;
    this.#documentSymbols = [];
    this.#workspaceSymbols = [];
    this.#hovers = [];
    this.#highlights = [];
    this.#folding = [];
    this.#inlayHints = [];
    this.#codeLenses = [];
    this.#documentLinks = [];
    this.#colors = [];
    this.#selectionRanges = [];
    this.#onTypeFormatting = [];
    this.#pasteEdits = [];
    this.#dropEdits = [];
    this.#completions = [];
    this.#signatures = [];
    this.#formatting = [];
    this.#rangeFormatting = [];
    this.#renames = [];
    this.#codeActions = [];
  }

  /** The one registry the workbench writes to rather than an extension: `codelet.window`'s. */
  registerLocations(show: (title: string, locations: readonly Location[]) => void): Disposable {
    this.#locations = show;
    return new Disposable(() => {
      if (this.#locations === show) this.#locations = undefined;
    });
  }

  /**
   * A registration whose answers move under whoever is holding them: the entry, and whatever
   * the provider fires to say they have. One event out of all of it, so an editor showing
   * folds or hints hears the provider arrive, speak and go away through the one subscription.
   */
  #announced<T>(registry: T[], entry: T, changed?: Event<void>): Disposable {
    const registered = register(registry, entry);
    const subscription = changed?.(() => this.#seam.changed());
    this.#seam.changed();
    return new Disposable(() => {
      subscription?.dispose();
      registered.dispose();
      this.#seam.changed();
    });
  }

  /** Every provider registered for this document, in registration order, until one answers. */
  async #ask<P, R>(
    registry: { selector: DocumentSelector; provider: P }[],
    path: string,
    position: Position,
    signal: AbortSignal | undefined,
    call: (
      provider: P,
      document: TextDocument,
      position: Position,
      token: CancellationToken,
    ) => ProviderResult<R>,
  ): Promise<R | undefined> {
    const document = registry.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return undefined;
    const { token, done } = cancellation(signal);
    try {
      // A copy: a provider unregistering itself from its own call must not cut the round short.
      for (const { selector, provider } of Array.from(registry)) {
        if (!score(selector, document)) continue;
        const found = await call(provider, document, position, token);
        // Answered after the caller stopped wanting it: an editor that moved on, or went away.
        if (signal?.aborted) return undefined;
        if (found) return found;
      }
      return undefined;
    } finally {
      done();
    }
  }

  /**
   * Whether asking would reach anybody, which a menu drawn before the asking has to know:
   * the row is there for a file some extension answers about and left out for the rest. Every
   * gesture over a document is one question, `kind` saying which registry it is about.
   */
  answers(path: string, kind: AskKind = "definition"): boolean {
    const registry =
      kind === "references"
        ? this.#references
        : kind === "format"
          ? this.#formatting
          : kind === "formatRange"
            ? this.#rangeFormatting
            : kind === "rename"
              ? this.#renames
              : kind === "codeActions"
                ? this.#codeActions
                : kind === "selectionRanges"
                  ? this.#selectionRanges
                  : this.#goto[kind];
    const document = registry.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return false;
    return registry.some(({ selector }) => score(selector, document));
  }

  /**
   * The first place a provider names, where VSCode would offer every one of them: the
   * workbench jumps rather than peeks, and a jump has one destination. The same call for all
   * four — a definition, the type of one, what implements it, where it was declared — since
   * what differs is only which registry was asked.
   */
  async goTo(
    path: string,
    position: Position,
    signal?: AbortSignal,
    kind: GoToKind = "definition",
  ): Promise<Location | undefined> {
    const found = await this.#ask<PlaceProvider, Definition>(
      this.#goto[kind],
      path,
      position,
      signal,
      (provider, ...rest) => provider(...rest),
    );
    return (Array.isArray(found) ? found[0] : found) ?? undefined;
  }

  /**
   * Everywhere the name is used, which is every provider's answer at once: where a jump takes
   * the first, a result set takes them all, and VSCode merges them for the same reason. The
   * declaration is among them, as VSCode asks for it — a list that skipped the name being
   * asked about would be one the reader has to hold the missing row in their head for.
   */
  async referencesAt(path: string, position: Position, signal?: AbortSignal): Promise<Location[]> {
    const document = this.#references.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    const found: Location[] = [];
    try {
      for (const { selector, provider } of Array.from(this.#references)) {
        if (!score(selector, document)) continue;
        let places;
        try {
          places = await provider.provideReferences(
            document,
            position,
            { includeDeclaration: true },
            token,
          );
        } catch {
          // One provider failing is not the others' answers to lose, as a completion round has it.
          continue;
        }
        if (signal?.aborted) return [];
        if (places) found.push(...places);
      }
      return found;
    } finally {
      done();
    }
  }

  /**
   * Whether that list would land anywhere — an extension registering a view for it is what
   * makes the gesture reachable, and the row is out of the menu where none has.
   */
  canShowLocations(): boolean {
    return this.#locations !== undefined;
  }

  /** Hand it over, which the workbench does with what a `ReferenceProvider` answered. */
  showLocations(title: string, locations: readonly Location[]): void {
    this.#locations?.(title, locations);
  }

  /**
   * The names in one file, as the tree an outline is drawn from. The first provider with
   * something to say, a file having one outline; a provider answering in the flat form is
   * read into the same shape, so everything above reads one.
   */
  async documentSymbols(path: string, signal?: AbortSignal): Promise<DocumentSymbol[]> {
    const document = this.#documentSymbols.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    try {
      for (const { selector, provider } of Array.from(this.#documentSymbols)) {
        if (!score(selector, document)) continue;
        let found: SymbolInformation[] | DocumentSymbol[] | null | undefined;
        try {
          found = await provider.provideDocumentSymbols(document, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        if (found && found.length > 0) return found.map(nested);
      }
      return [];
    } finally {
      done();
    }
  }

  /**
   * The same across the tree. Every provider's, since a workspace is more than one language's,
   * and the query goes down as it was typed: a server holds an index this has no copy of, so
   * what comes back is answered rather than filtered here.
   */
  async workspaceSymbols(query: string, signal?: AbortSignal): Promise<SymbolInformation[]> {
    if (this.#workspaceSymbols.length === 0) return [];
    const { token, done } = cancellation(signal);
    const found: SymbolInformation[] = [];
    try {
      for (const provider of Array.from(this.#workspaceSymbols)) {
        let some;
        try {
          some = await provider.provideWorkspaceSymbols(query, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        if (some) found.push(...some);
      }
      return found;
    } finally {
      done();
    }
  }

  /** The first provider with something to say, as one hover — nothing here stacks two. */
  async hoverAt(
    path: string,
    position: Position,
    signal?: AbortSignal,
  ): Promise<Hover | undefined> {
    const found = await this.#ask<HoverProvider, Hover>(
      this.#hovers,
      path,
      position,
      signal,
      (provider, ...rest) => provider.provideHover(...rest),
    );
    return found && found.contents.length > 0 ? found : undefined;
  }

  /**
   * Everywhere in this file the name at that place is used, from the first provider with
   * something to say: two answers would be two sets of marks over the same words, which is
   * not something a reader could tell apart.
   */
  async documentHighlightsAt(
    path: string,
    position: Position,
    signal?: AbortSignal,
  ): Promise<readonly DocumentHighlight[]> {
    const found = await this.#ask<DocumentHighlightProvider, DocumentHighlight[]>(
      this.#highlights,
      path,
      position,
      signal,
      (provider, ...rest) => provider.provideDocumentHighlights(...rest),
    );
    return found && found.length > 0 ? found : [];
  }

  /**
   * Where the file folds, from the first provider with something to say — a file has one
   * shape, as it has one outline. What comes back narrows rather than replaces: the editor
   * goes on folding by indentation wherever no range starts (`editor/fold.ts`).
   */
  async foldingRanges(path: string, signal?: AbortSignal): Promise<readonly FoldingRange[]> {
    const document = this.#folding.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    try {
      for (const { selector, provider } of Array.from(this.#folding)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await provider.provideFoldingRanges(document, {}, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        if (found && found.length > 0) return found;
      }
      return [];
    } finally {
      done();
    }
  }

  /**
   * What is written into the lines of that span and is not in the file. Every provider's at
   * once, as a completion round is: a type hint and a parameter hint are two extensions'
   * answers about one line, not a disagreement.
   */
  async inlayHintsAt(
    path: string,
    range: Range,
    signal?: AbortSignal,
  ): Promise<readonly InlayHint[]> {
    const document = this.#inlayHints.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    const hints: InlayHint[] = [];
    try {
      for (const { selector, provider } of Array.from(this.#inlayHints)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await provider.provideInlayHints(document, range, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        if (!found) continue;
        for (const hint of found) this.#hintResolvers.set(hint, provider);
        hints.push(...found);
      }
      return hints;
    } finally {
      done();
    }
  }

  /**
   * The rest of one hint, answered with the hint itself where its provider has nothing more
   * to say — the same shape `resolveCompletion` answers in, and for the same reason.
   */
  async resolveInlayHint(hint: InlayHint, signal?: AbortSignal): Promise<InlayHint> {
    const provider = this.#hintResolvers.get(hint);
    if (!provider?.resolveInlayHint) return hint;
    const { token, done } = cancellation(signal);
    try {
      const found = await provider.resolveInlayHint(hint, token);
      return signal?.aborted || !found ? hint : found;
    } finally {
      done();
    }
  }

  /**
   * The rows drawn above the lines of a file, every provider's at once — two extensions with
   * something to say about the same function are two rows rather than a disagreement.
   *
   * Resolved here rather than by whoever draws them: a lens without a command has no title,
   * so it is nothing to draw and nothing to click. One that is still bare after its provider
   * has been asked is dropped, which is what VSCode's "loading…" row would have said.
   */
  async codeLenses(path: string, signal?: AbortSignal): Promise<readonly CodeLens[]> {
    const document = this.#codeLenses.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    const lenses: CodeLens[] = [];
    try {
      for (const { selector, provider } of Array.from(this.#codeLenses)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await provider.provideCodeLenses(document, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        for (const lens of found ?? []) {
          this.#lensResolvers.set(lens, provider);
          lenses.push(lens);
        }
      }
      const resolved: CodeLens[] = [];
      for (const lens of lenses) {
        const full = lens.isResolved ? lens : await this.#resolveLens(lens, token);
        if (signal?.aborted) return [];
        if (full?.isResolved) resolved.push(full);
      }
      return resolved;
    } finally {
      done();
    }
  }

  async #resolveLens(lens: CodeLens, token: CancellationToken): Promise<CodeLens | undefined> {
    const provider = this.#lensResolvers.get(lens);
    if (!provider?.resolveCodeLens) return undefined;
    try {
      return (await provider.resolveCodeLens(lens, token)) ?? undefined;
    } catch {
      return undefined;
    }
  }

  /** A click on one, which is the command it carries run — the whole of what a lens is. */
  runCodeLens(lens: CodeLens): void {
    const command = lens.command;
    if (!command) return;
    // A lens naming a command nothing registered does nothing, as a code action's does: the
    // reader made a gesture, and there is nobody to report a rejection to.
    void this.#seam.execute(command.command, ...(command.arguments ?? [])).catch(() => {});
  }

  /**
   * Every span of the file that leads somewhere, every provider's at once: an `import` path
   * and a URL in the comment above it are two answers about one file.
   */
  async documentLinks(path: string, signal?: AbortSignal): Promise<readonly DocumentLink[]> {
    const document = this.#documentLinks.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    const links: DocumentLink[] = [];
    try {
      for (const { selector, provider } of Array.from(this.#documentLinks)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await provider.provideDocumentLinks(document, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        for (const link of found ?? []) {
          this.#linkResolvers.set(link, provider);
          links.push(link);
        }
      }
      return links;
    } finally {
      done();
    }
  }

  /**
   * A link followed. Resolved first where its provider held the target back — that is what
   * saves a filesystem sweep per keystroke — and then handed to whoever can open it.
   */
  async openLink(link: DocumentLink, signal?: AbortSignal): Promise<boolean> {
    let target = link.target;
    if (!target) {
      const provider = this.#linkResolvers.get(link);
      if (!provider?.resolveDocumentLink) return false;
      const { token, done } = cancellation(signal);
      try {
        target = (await provider.resolveDocumentLink(link, token))?.target;
      } catch {
        return false;
      } finally {
        done();
      }
    }
    if (!target || signal?.aborted) return false;
    return this.#seam.follow(target);
  }

  /**
   * The colour literals in a file, every provider's at once — a stylesheet inside an SFC is
   * one service's answer beside another's about the same document.
   */
  async documentColors(path: string, signal?: AbortSignal): Promise<readonly ColorInformation[]> {
    const document = this.#colors.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    const colors: ColorInformation[] = [];
    try {
      for (const { selector, provider } of Array.from(this.#colors)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await provider.provideDocumentColors(document, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        for (const color of found ?? []) {
          this.#colorProviders.set(color, provider);
          colors.push(color);
        }
      }
      return colors;
    } finally {
      done();
    }
  }

  /**
   * A colour the reader picked, written back in the notation this file uses: the provider that
   * found it is the only thing that knows whether that is `#f00` or `rgb(255, 0, 0)`, and the
   * first presentation it answers with is the one it would have offered first.
   */
  async pickColor(
    path: string,
    found: ColorInformation,
    color: Color,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const provider = this.#colorProviders.get(found);
    const document = provider && this.#seam.document(path);
    if (!provider || !document) return false;
    const { token, done } = cancellation(signal);
    try {
      const presentations = await provider.provideColorPresentations(
        color,
        { document, range: found.range },
        token,
      );
      const presentation = presentations?.[0];
      if (!presentation || signal?.aborted) return false;
      const edit = new WorkspaceEdit();
      edit.set(uriOf(path), [
        // The range the colour was found in, where a presentation named none: what is being
        // replaced is the text that said the old colour.
        presentation.textEdit ?? TextEdit.replace(found.range, presentation.label),
        ...(presentation.additionalTextEdits ?? []),
      ]);
      return this.#seam.apply(edit);
    } catch {
      return false;
    } finally {
      done();
    }
  }

  /**
   * Where the selection goes when it is widened, as the chain from the smallest span outwards.
   * The first provider with something to say: a place has one shape, as a file has one outline.
   */
  async selectionRangesAt(
    path: string,
    position: Position,
    signal?: AbortSignal,
  ): Promise<readonly Range[]> {
    const document = this.#selectionRanges.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const { token, done } = cancellation(signal);
    try {
      for (const { selector, provider } of Array.from(this.#selectionRanges)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await provider.provideSelectionRanges(document, [position], token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        const ranges: Range[] = [];
        // Flattened here, so nothing above holds a chain: what a caller does with it is take
        // the next one out, and a cycle in a provider's parents is not a list to walk forever.
        for (let one: SelectionRange | undefined = found?.[0]; one; one = one.parent) {
          if (ranges.length > 0 && !one.range.contains(ranges[ranges.length - 1]!)) break;
          ranges.push(one.range);
          if (ranges.length > 64) break;
        }
        if (ranges.length > 0) return ranges;
      }
      return [];
    } finally {
      done();
    }
  }

  /**
   * The formatter a keystroke asks for, and the fifth thing here that writes. The first
   * provider registered for the character typed, as every formatter here takes the first —
   * and nothing at all where none named it, which is what keeps this off the typing path.
   */
  async onTypeFormat(
    path: string,
    position: Position,
    ch: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const document = this.#onTypeFormatting.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return false;
    const options = this.#seam.indent();
    const { token, done } = cancellation(signal);
    try {
      for (const { selector, provider, triggers } of Array.from(this.#onTypeFormatting)) {
        if (!triggers.includes(ch) || !score(selector, document)) continue;
        let edits;
        try {
          edits = await provider.provideOnTypeFormattingEdits(
            document,
            position,
            ch,
            options,
            token,
          );
        } catch {
          continue;
        }
        if (signal?.aborted) return false;
        if (!edits || edits.length === 0) continue;
        const edit = new WorkspaceEdit();
        edit.set(uriOf(path), edits);
        return this.#seam.apply(edit);
      }
      return false;
    } finally {
      done();
    }
  }

  /** The characters a keystroke is worth asking about, over every provider for the file. */
  onTypeFormattingTriggers(path: string): readonly string[] {
    return this.#triggers(this.#onTypeFormatting, path);
  }

  /**
   * Whether anything registered would be asked about a paste or a drop carrying these mime
   * types. The one question that has to be answered before the gesture rather than after it:
   * taking a paste over is what makes it asynchronous, so a page where nothing would answer
   * never takes one.
   */
  wantsTransfer(path: string, kind: "paste" | "drop", mimes: readonly string[]): boolean {
    if (kind === "paste") return this.#transferProviders(this.#pasteEdits, path, mimes).length > 0;
    // A row dragged out of a contributed tree carries its tree's mime type on a transfer of
    // the workbench's own, which is nothing the browser's list would say.
    const held = this.#seam.dragged();
    const carried = held ? [...mimes, ...mimesOf(held.transfer)] : mimes;
    return this.#transferProviders(this.#dropEdits, path, carried).length > 0;
  }

  /**
   * What a paste inserts, or nothing where every provider declined and the clipboard's own
   * text is still the answer. Every provider whose mime types the transfer carries is asked,
   * and the edits they all answer with are ordered by what each yields to — VSCode applies
   * the first and offers the rest in a picker, and there is no picker here.
   */
  async pasteEdit(
    path: string,
    ranges: readonly Range[],
    transfer: DataTransfer,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    const mimes = mimesOf(transfer);
    const providers = this.#transferProviders(this.#pasteEdits, path, mimes);
    const document = providers.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return undefined;
    const context: DocumentPasteEditContext = {
      only: undefined,
      triggerKind: DocumentPasteTriggerKind.Automatic,
    };
    const { token, done } = cancellation(signal);
    try {
      const answers: { edit: DocumentPasteEdit; provider: DocumentPasteEditProvider }[] = [];
      for (const { provider } of providers) {
        let found;
        try {
          found = await provider.provideDocumentPasteEdits(
            document,
            ranges,
            transfer,
            context,
            token,
          );
        } catch {
          continue;
        }
        if (signal?.aborted) return undefined;
        for (const edit of found ?? []) answers.push({ edit, provider });
      }
      const first = ordered(answers.map((answer) => answer.edit))[0];
      if (!first) return undefined;
      // The rest of the one edit about to be applied, asked of whoever answered with it.
      const owner = answers.find((answer) => answer.edit === first)?.provider;
      if (!owner?.resolveDocumentPasteEdit) return first.insertText;
      try {
        const resolved = await owner.resolveDocumentPasteEdit(first, token);
        if (signal?.aborted) return undefined;
        return (resolved ?? first).insertText;
      } catch {
        // A resolve that threw leaves the edit as it was answered, which is a whole edit.
        return first.insertText;
      }
    } finally {
      done();
    }
  }

  /**
   * The same for a drop, which is asked about one place rather than about the selection —
   * and which a tree's own drag can be the source of, so what that put on its transfer is
   * written over the browser's before anybody is asked.
   */
  async dropEdit(
    path: string,
    position: Position,
    transfer: DataTransfer,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    const held = this.#seam.dragged();
    if (held) {
      await held.ready;
      for (const [mime, item] of held.transfer) transfer.set(mime, item);
    }
    const providers = this.#transferProviders(this.#dropEdits, path, mimesOf(transfer));
    const document = providers.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return undefined;
    const { token, done } = cancellation(signal);
    try {
      const edits: DocumentDropEdit[] = [];
      for (const { provider } of providers) {
        let found;
        try {
          found = await provider.provideDocumentDropEdits(document, position, transfer, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return undefined;
        if (found) edits.push(...(Array.isArray(found) ? found : [found]));
      }
      return ordered(edits)[0]?.insertText;
    } finally {
      done();
    }
  }

  /** The entries of a registry whose mime types the transfer carries and whose selector the
   * file answers — the one read behind all three calls above. */
  #transferProviders<T extends { selector: DocumentSelector; mimes: readonly string[] }>(
    registry: readonly T[],
    path: string,
    mimes: readonly string[],
  ): readonly T[] {
    const document = registry.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    return registry.filter(
      (entry) => wanted(entry.mimes, mimes) && score(entry.selector, document) > 0,
    );
  }

  /**
   * Every provider's, where a definition takes the first: a list is what all of them have to
   * say about one place, and VSCode merges them for the same reason. Cancelling drops the
   * round rather than what has already been collected — one that answered still answered.
   */
  async completionsAt(
    path: string,
    position: Position,
    context: CompletionContext,
    signal?: AbortSignal,
  ): Promise<{ items: CompletionItem[]; incomplete: boolean }> {
    const empty = { items: [], incomplete: false };
    const document = this.#completions.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return empty;
    const { token, done } = cancellation(signal);
    const items: CompletionItem[] = [];
    let incomplete = false;

    try {
      for (const { selector, provider } of Array.from(this.#completions)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await provider.provideCompletionItems(document, position, token, context);
        } catch {
          // One provider failing is not the others' answers to lose, which is VSCode's own
          // rule for a list: a server that errored on a position still leaves a list.
          continue;
        }
        if (signal?.aborted) return empty;
        if (!found) continue;
        const list = Array.isArray(found) ? found : found.items;
        incomplete ||= !Array.isArray(found) && found.isIncomplete === true;
        for (const item of list) this.#resolvers.set(item, provider);
        items.push(...list);
      }
      return { items, incomplete };
    } finally {
      done();
    }
  }

  /**
   * The rest of one item — its documentation, and the edits that come with it. Answered with
   * the item itself where its provider has nothing more to say, so a caller reads one shape.
   */
  async resolveCompletion(item: CompletionItem, signal?: AbortSignal): Promise<CompletionItem> {
    const provider = this.#resolvers.get(item);
    if (!provider?.resolveCompletionItem) return item;
    const { token, done } = cancellation(signal);
    try {
      const found = await provider.resolveCompletionItem(item, token);
      return signal?.aborted || !found ? item : found;
    } finally {
      done();
    }
  }

  /** The characters that open a list unprompted here, over every provider for the file. */
  completionTriggers(path: string): readonly string[] {
    return this.#triggers(this.#completions, path);
  }

  /**
   * What the call being written takes, from the first provider with something to say about
   * it — a call has one shape, where a list is every provider's at once.
   */
  async signatureHelpAt(
    path: string,
    position: Position,
    context: SignatureHelpContext,
    signal?: AbortSignal,
  ): Promise<SignatureHelp | undefined> {
    const found = await this.#ask<SignatureHelpProvider, SignatureHelp>(
      this.#signatures,
      path,
      position,
      signal,
      (provider, ...rest) => provider.provideSignatureHelp(...rest, context),
    );
    return found && found.signatures.length > 0 ? found : undefined;
  }

  /** The same, for the popup that says what a call takes. */
  signatureTriggers(path: string): readonly string[] {
    return this.#triggers(this.#signatures, path);
  }

  /**
   * The edits a formatter has for the file, or for a span of it: the first provider with
   * something to say, as everything whose answer is one answer takes the first. A range asks
   * the range registry and only that one — a provider that formats whole files has nothing to
   * say about a selection, and the file reformatted in place of it is not what was asked for.
   */
  async #formatEdits(
    path: string,
    range: Range | undefined,
    signal?: AbortSignal,
  ): Promise<readonly TextEdit[] | undefined> {
    const document = this.#seam.document(path);
    if (!document) return undefined;
    const options = this.#seam.indent();
    const { token, done } = cancellation(signal);
    /** Either registry, until one answers: the call is what differs between the two. */
    const ask = async <P>(
      registry: { selector: DocumentSelector; provider: P }[],
      call: (provider: P) => ProviderResult<TextEdit[]>,
    ) => {
      for (const { selector, provider } of Array.from(registry)) {
        if (!score(selector, document)) continue;
        let found;
        try {
          found = await call(provider);
        } catch {
          // One formatter that threw is not the next one's answer to lose, as a completion
          // round has it — and a gesture that reports nothing is one that did nothing.
          continue;
        }
        if (signal?.aborted) return undefined;
        if (found && found.length > 0) return found;
      }
      return undefined;
    };
    try {
      return range
        ? await ask(this.#rangeFormatting, (provider) =>
            provider.provideDocumentRangeFormattingEdits(document, range, options, token),
          )
        : await ask(this.#formatting, (provider) =>
            provider.provideDocumentFormattingEdits(document, options, token),
          );
    } finally {
      done();
    }
  }

  /**
   * Format the file, or the selection where there is one, and write what came back.
   * `editor.action.formatDocument` and `editor.action.formatSelection` are the commands, and
   * the document's own menu is the other way in.
   */
  async format(path: string, range?: Range, signal?: AbortSignal): Promise<boolean> {
    const edits = await this.#formatEdits(path, range, signal);
    if (!edits || edits.length === 0) return false;
    const edit = new WorkspaceEdit();
    edit.set(uriOf(path), edits);
    return this.#seam.apply(edit);
  }

  /** The first provider registered for the file, which is the rule every registry here has. */
  #renamer(document: TextDocument): RenameProvider | undefined {
    return Array.from(this.#renames).find((entry) => score(entry.selector, document))?.provider;
  }

  /**
   * What the caret is on and what it is called now, or nothing where this is not a name to
   * rename: `prepareRename` is the provider's own answer to that question, and the word under
   * the caret is what anything here would otherwise have guessed — which is what a provider
   * without one is taken to mean.
   */
  async #prepareRename(
    document: TextDocument,
    provider: RenameProvider,
    position: Position,
    signal?: AbortSignal,
  ): Promise<Range | undefined> {
    if (!provider.prepareRename) return document.getWordRangeAtPosition(position);
    const { token, done } = cancellation(signal);
    try {
      const found = await provider.prepareRename(document, position, token);
      if (!found || signal?.aborted) return undefined;
      return found instanceof Range ? found : found.range;
    } catch {
      // "You cannot rename this element", which is what a provider throwing here says: VSCode
      // shows the message and this shows the reader nothing happening.
      return undefined;
    } finally {
      done();
    }
  }

  /**
   * F2, whole: the name the caret is on, the one the reader typed in its place, and the edit
   * that came back applied across every file it names. The field is asked for here rather than
   * by the workbench — `showInputBox` is the host's own — so `editor.action.rename` is a
   * command like any other and the gesture has one implementation.
   */
  async rename(path: string, position: Position, signal?: AbortSignal): Promise<boolean> {
    const document = this.#seam.document(path);
    if (!document) return false;
    const provider = this.#renamer(document);
    if (!provider) return false;
    const range = await this.#prepareRename(document, provider, position, signal);
    if (!range) return false;
    const before = document.getText(range);
    const name = await this.#seam.input({
      title: "Rename",
      value: before,
      prompt: "New name",
      // Enter on the name it already has is the reader saying no, which is not something to
      // refuse — but an empty name is nothing a provider could rename anything to.
      validateInput: (value) => (value.trim() === "" ? "A name cannot be empty" : undefined),
    });
    if (name === undefined || name === before || name.trim() === "") return false;
    const { token, done } = cancellation(signal);
    try {
      const edit = await provider.provideRenameEdits(document, position, name, token);
      if (!edit || signal?.aborted) return false;
      return this.#seam.apply(edit);
    } catch {
      return false;
    } finally {
      done();
    }
  }

  /**
   * Everything the providers can do about that span, every provider's at once: a list is what
   * all of them have to say, as a completion round is. A bare `Command` is read as the action
   * it stands for — one that is only something to run — so everything above reads one shape.
   *
   * The diagnostics in the context are the ones the collections already hold for that span,
   * assembled here rather than asked for: a quick fix is a fix for a squiggle, and the
   * squiggles are what the workbench knows.
   */
  async codeActionsAt(path: string, range: Range, signal?: AbortSignal): Promise<CodeAction[]> {
    const document = this.#codeActions.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const context: CodeActionContext = {
      triggerKind: CodeActionTriggerKind.Invoke,
      diagnostics: this.#seam
        .diagnostics(path)
        .filter((diagnostic) => diagnostic.range.intersection(range) !== undefined),
      // Nothing here narrows by kind: the gesture asks for everything at the caret and puts
      // what came back to the reader ({@link ../api/languages.ts}).
      only: undefined,
    };
    const { token, done } = cancellation(signal);
    const found: CodeAction[] = [];
    try {
      for (const { selector, provider } of Array.from(this.#codeActions)) {
        if (!score(selector, document)) continue;
        let answered;
        try {
          answered = await provider.provideCodeActions(document, range, context, token);
        } catch {
          continue;
        }
        if (signal?.aborted) return [];
        for (const one of answered ?? []) {
          if (one instanceof CodeAction) {
            // A row that would do nothing is no row: `disabled` is a reason it cannot be
            // done here ({@link ../api/languages.ts}).
            if (one.disabled) continue;
            found.push(one);
            // Who to go back to for the rest of it, once the reader has picked it. Only for
            // an action a provider actually made: the one below is this host's own object,
            // and asking anybody to resolve it would be asking about something they never sent.
            this.#actionOwners.set(one, provider);
          } else {
            const action = new CodeAction(one.title);
            action.command = one;
            found.push(action);
          }
        }
      }
      // What a provider called preferred first and the fixes ahead of the refactors, which is
      // the order VSCode offers them in; equal rows keep the order they were answered in.
      return found
        .map((action, index) => ({ action, index }))
        .sort((a, b) => rank(a.action) - rank(b.action) || a.index - b.index)
        .map(({ action }) => action);
    } finally {
      done();
    }
  }

  /**
   * One of them chosen and done: the edit applied, then the command run, which is the order
   * VSCode does the two in — an action carrying both means the second is about the text the
   * first left. `editor.action.quickFix` is the command, and Ctrl+. the key.
   */
  async codeAction(path: string, range: Range, signal?: AbortSignal): Promise<boolean> {
    const actions = await this.codeActionsAt(path, range, signal);
    if (actions.length === 0) return false;
    const chosen = await this.#seam.choose(
      actions.map((action) => ({ label: action.title, action })),
      { placeHolder: "Select a code action" },
    );
    let action: CodeAction | undefined = chosen?.action;
    if (!action) return false;
    action = await this.#resolveCodeAction(action, signal);
    let done = action.edit ? this.#seam.apply(action.edit) : false;
    if (action.command) {
      try {
        await this.#seam.execute(action.command.command, ...(action.command.arguments ?? []));
        done = true;
      } catch {
        // An action naming a command nothing registered: whatever its edit did stands, and a
        // rejection here would reach the page rather than the reader who asked for the row.
      }
    }
    return done;
  }

  /**
   * The rest of the one that was picked. Only where it came back without an edit — an action
   * that already knows what it would do is not asked again — and the answer stands in for it
   * only if there is one: a provider that threw, or that resolved to nothing, leaves the row
   * exactly as the reader chose it.
   */
  async #resolveCodeAction(action: CodeAction, signal?: AbortSignal): Promise<CodeAction> {
    const provider = this.#actionOwners.get(action);
    if (action.edit || !provider?.resolveCodeAction) return action;
    const { token, done } = cancellation(signal);
    try {
      const found = await provider.resolveCodeAction(action, token);
      return found ?? action;
    } catch {
      return action;
    } finally {
      done();
    }
  }

  #triggers(
    registry: readonly { selector: DocumentSelector; triggers: readonly string[] }[],
    path: string,
  ): readonly string[] {
    const document = registry.length === 0 ? undefined : this.#seam.document(path);
    if (!document) return [];
    const found = new Set<string>();
    for (const { selector, triggers } of registry) {
      if (score(selector, document)) for (const character of triggers) found.add(character);
    }
    return [...found];
  }

  /**
   * The register half of `vscode.languages`, which is the same whichever tree asked: a
   * provider is the workbench's from the moment it is handed over, where a diagnostic is
   * written and read per tree and so stays with the host ({@link ../host.ts}).
   */
  api(): LanguageRegistrations {
    return {
      match: score,
      // The method is what the registry holds: four calls an extension writes separately, and
      // one shape everything reading them asks through.
      registerDefinitionProvider: (selector, provider) =>
        register(this.#goto.definition, {
          selector,
          provider: (...rest) => provider.provideDefinition(...rest),
        }),
      registerTypeDefinitionProvider: (selector, provider) =>
        register(this.#goto.type, {
          selector,
          provider: (...rest) => provider.provideTypeDefinition(...rest),
        }),
      registerImplementationProvider: (selector, provider) =>
        register(this.#goto.implementation, {
          selector,
          provider: (...rest) => provider.provideImplementation(...rest),
        }),
      registerDeclarationProvider: (selector, provider) =>
        register(this.#goto.declaration, {
          selector,
          provider: (...rest) => provider.provideDeclaration(...rest),
        }),
      registerReferenceProvider: (selector, provider) =>
        register(this.#references, { selector, provider }),
      registerDocumentSymbolProvider: (selector, provider) =>
        register(this.#documentSymbols, { selector, provider }),
      registerWorkspaceSymbolProvider: (provider) => register(this.#workspaceSymbols, provider),
      registerHoverProvider: (selector, provider) => register(this.#hovers, { selector, provider }),
      registerDocumentHighlightProvider: (selector, provider) =>
        register(this.#highlights, { selector, provider }),
      // The two an editor holds the answer to rather than asks for once: registering or
      // dropping one is itself a change, and so is whatever the provider says after that.
      registerFoldingRangeProvider: (selector, provider) =>
        this.#announced(this.#folding, { selector, provider }, provider.onDidChangeFoldingRanges),
      registerInlayHintsProvider: (selector, provider) =>
        this.#announced(this.#inlayHints, { selector, provider }, provider.onDidChangeInlayHints),
      // The third the editor holds rather than asks for once, and the third with something of
      // its own to say about when: a lens moves when a build finishes as much as when a line does.
      registerCodeLensProvider: (selector, provider) =>
        this.#announced(this.#codeLenses, { selector, provider }, provider.onDidChangeCodeLenses),
      registerDocumentLinkProvider: (selector, provider) =>
        this.#announced(this.#documentLinks, { selector, provider }),
      registerColorProvider: (selector, provider) =>
        this.#announced(this.#colors, { selector, provider }),
      // Neither of the last two is painted, so neither announces: a keystroke asks one and a
      // key the reader pressed asks the other.
      registerSelectionRangeProvider: (selector, provider) =>
        register(this.#selectionRanges, { selector, provider }),
      registerOnTypeFormattingEditProvider: (selector, provider, first, ...more) =>
        register(this.#onTypeFormatting, { selector, provider, triggers: [first, ...more] }),
      registerCompletionItemProvider: (selector, provider, ...triggers) =>
        register(this.#completions, { selector, provider, triggers }),
      registerSignatureHelpProvider: (selector, provider, ...triggers) =>
        register(this.#signatures, { selector, provider, triggers }),
      registerDocumentFormattingEditProvider: (selector, provider) =>
        register(this.#formatting, { selector, provider }),
      registerDocumentRangeFormattingEditProvider: (selector, provider) =>
        register(this.#rangeFormatting, { selector, provider }),
      registerRenameProvider: (selector, provider) =>
        register(this.#renames, { selector, provider }),
      registerCodeActionsProvider: (selector, provider) =>
        register(this.#codeActions, { selector, provider }),
      // The two the gesture asks and nothing paints, so neither announces either: what a
      // provider is worth asking about is read where the paste or the drop happens.
      registerDocumentPasteEditProvider: (selector, provider, metadata) =>
        register(this.#pasteEdits, {
          selector,
          provider,
          mimes: metadata.pasteMimeTypes ?? [],
        }),
      registerDocumentDropEditProvider: (selector, provider, metadata) =>
        register(this.#dropEdits, { selector, provider, mimes: metadata.dropMimeTypes }),
    };
  }
}
