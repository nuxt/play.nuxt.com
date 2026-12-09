import { LANGUAGESERVER_TEXTDOCUMENT } from "../../libs.ts";

/** Where the document module comes from, said once for the four servers that import it. */
export const textDocument = (cdn: string) =>
  `${cdn}/vscode-languageserver-textdocument@${LANGUAGESERVER_TEXTDOCUMENT}`;

/** LSP's own, since what these services take and answer with is already the wire's shapes. */
export interface Place {
  line: number;
  character: number;
}

/** Two of them, which is what a formatter and a code action are asked about. */
export interface Span {
  start: Place;
  end: Place;
}

/**
 * A document as a service is handed it — `vscode-languageserver-textdocument`'s, declared here
 * rather than depended on: nothing in this repo imports that package, and the worker's own
 * import of it is a string a CDN answers.
 */
export interface Doc {
  uri: string;
  languageId: string;
  version: number;
  lineCount: number;
  getText(range?: { start: Place; end: Place }): string;
  positionAt(offset: number): Place;
  offsetAt(position: Place): number;
}

/** The two statics of it a store is made of. */
export interface TextDocuments {
  create(uri: string, languageId: string, version: number, text: string): Doc;
  update(document: Doc, changes: { text: string }[], version: number): Doc;
}

/** What a language may read of the store — everything open, since a link points at a file. */
export interface Store {
  get(uri: string): Doc | undefined;
  all(): Doc[];
  /**
   * Publish every document's diagnostics again, for a language whose answer about one file is
   * read out of another: a document arrives in its own time, and the file that was checked
   * before it got here was checked against a workspace missing it.
   */
  refresh(): void;
}

/**
 * One service, as much of it as the client opposite consumes: diagnostics, hover, the places
 * a name leads to, the names a file holds and the edits it would make, and nothing about
 * documents, versions or the wire. Everything below is optional and a service that answers none
 * of one advertises no capability for it, which is a provider the client never registers.
 */
export interface Language<T = unknown> {
  /** Merged into the handshake, so the client registers only what is answered here. */
  capabilities: object;
  /**
   * Which blocks of a `.vue` this language is the one for, and what to call the dialect a
   * block's `lang` names — `""` where it said nothing. A language declaring none never sees
   * one: an SFC reaches it as the file it is, or not at all.
   */
  embed?: {
    tag: string;
    /** Set where a block may hold the tag again, as a template holds a `<template #slot>`. */
    nested?: boolean;
    language(lang: string): string;
  };
  /** Cached against the version and handed to every call below; three of the four take a tree. */
  parse?(document: Doc): T;
  diagnostics?(document: Doc, parsed: T): unknown[] | PromiseLike<unknown[]>;
  hover?(document: Doc, parsed: T, position: Place): unknown;
  definition?(document: Doc, parsed: T, position: Place): unknown;
  /** Everywhere the name at that place is used, which is the one answer that is a list. */
  references?(document: Doc, parsed: T, position: Place, context: object): unknown;
  /** The same reach inside this file alone, which is what the editor paints rather than lists. */
  highlights?(document: Doc, parsed: T, position: Place): unknown;
  /** Where the file folds, which needs no place: it is about the whole of it. */
  foldingRanges?(document: Doc, parsed: T): unknown;
  /** The colour literals in it, which the editor draws a swatch beside — the whole file
   * again, as the folds are: a colour is somewhere rather than somewhere asked about. */
  colors?(document: Doc, parsed: T): unknown;
  /**
   * How this file writes one, for the colour the reader picked: `#f00`, `rgb(255, 0, 0)` or
   * the name — which only the service that found the old text knows.
   */
  colorPresentations?(document: Doc, parsed: T, color: object, range: Span): unknown;
  /** Where the selection grows to from each place asked about, as a chain per position. */
  selectionRanges?(document: Doc, parsed: T, positions: Place[]): unknown;
  /** The names in the file, as a tree or flat — either is what LSP answers this with. */
  symbols?(document: Doc, parsed: T): unknown;
  /**
   * The same across everything open. The query goes down as it was typed: the index is the
   * service's, so matching it is too — nothing here holds a second one to filter with.
   */
  workspaceSymbols?(query: string): unknown;
  completion?(document: Doc, parsed: T, position: Place): unknown;
  /** The rest of one item, for a service that holds part of it back. */
  resolve?(item: unknown): unknown;
  /**
   * The file laid out again as `TextEdit[]`, or the span alone where one is given — the same
   * call either way, which is how every one of these services takes it. `options` is LSP's
   * `FormattingOptions` as it arrived: what a service names beyond `tabSize` and `insertSpaces`
   * is a setting a workbench has none of.
   */
  format?(document: Doc, parsed: T, range: Span | undefined, options: object): unknown;
  /** A name changed everywhere, which is a `WorkspaceEdit` for reaching other files. */
  rename?(document: Doc, parsed: T, position: Place, newName: string): unknown;
  /** Whether there is a name there at all, as its range or a range and a placeholder. */
  prepareRename?(document: Doc, parsed: T, position: Place): unknown;
  /** What can be done about a span, the diagnostics over it being what a fix is a fix for. */
  codeActions?(document: Doc, parsed: T, range: Span, context: object): unknown;
  /** What a service caching across documents is told, the store having just changed. */
  opened?(document: Doc): void;
  changed?(document: Doc): void;
  closed?(uri: string): void;
}

export type Setup = (documents: Store) => Language<any>;

/**
 * The protocol half of a server built on one of VSCode's own language services: documents in,
 * the four answers out. It is stringified into a worker, so it reaches for nothing outside
 * itself — the service, and the document module a service is handed documents of, are imported
 * by the worker's source and passed in.
 */
export function serve(TextDocument: TextDocuments, setup: Setup): void {
  const documents = new Map<string, Doc>();
  const language = setup({
    get: (uri) => documents.get(uri),
    all: () => [...documents.values()],
    // Each on its own, as a change to one publishes: what came back for a file nobody has any
    // more is dropped by `publish` itself.
    refresh: () => {
      for (const document of documents.values()) void publish(document);
    },
  });

  const send = (message: object) => self.postMessage({ jsonrpc: "2.0", ...message });

  /**
   * A single-file component as the blocks of one tag it holds: every character outside one
   * blanked to a space with the newlines kept, so the document a service is handed has the
   * same length, the same lines and the same offsets as the file the reader has — an answer
   * about it needs no mapping back, and a stylesheet's squiggle lands on the rule it is under.
   * The TypeScript server does the same to `<script>`, in its own copy: neither of these can
   * import anything, both being stringified into a worker.
   */
  const regionOf = (text: string, embed: NonNullable<Language["embed"]>) => {
    const blocks = new RegExp(
      `<${embed.tag}\\b([^>]*)>([\\s\\S]*${embed.nested ? "" : "?"})</${embed.tag}\\s*>`,
      "gi",
    );
    const spans: [number, number][] = [];
    const blank = (region: string) => region.replace(/[^\n]/g, " ");
    let kept = "";
    let end = 0;
    let lang = "";
    for (const match of text.matchAll(blocks)) {
      const from = match.index + match[0].indexOf(">") + 1;
      const body = match[2]!;
      kept += blank(text.slice(end, from)) + body;
      end = from + body.length;
      spans.push([from, end]);
      lang ||= /\blang\s*=\s*["']?([a-z]+)/i.exec(match[1]!)?.[1]?.toLowerCase() ?? "";
    }
    return { text: kept + blank(text.slice(end)), languageId: embed.language(lang), spans };
  };

  /** The blocks each embedded document is, by uri; a file that is not one has no entry. */
  const regions = new Map<string, [number, number][]>();

  /** What a service is given: the file, or the blocks of it this language is the one for. */
  const documentOf = (uri: string, languageId: string, version: number, text: string) => {
    const embed = languageId === "vue" ? language.embed : undefined;
    if (!embed) {
      regions.delete(uri);
      return TextDocument.create(uri, languageId, version, text);
    }
    // Rebuilt rather than updated, so a block that changed its `lang` is a document under the
    // dialect it now names: what the two cost is a line index either way.
    const region = regionOf(text, embed);
    regions.set(uri, region.spans);
    return TextDocument.create(uri, region.languageId, version, region.text);
  };

  /**
   * Outside the blocks is another server's region, and blanks in this one's document: a
   * position there is declined rather than answered about whitespace.
   */
  const inside = (document: Doc, position: Place) => {
    const spans = regions.get(document.uri);
    if (!spans) return true;
    const offset = document.offsetAt(position);
    return spans.some(([from, to]) => offset >= from && offset <= to);
  };

  /**
   * The same for a span rather than a place, and one block having to hold the whole of it: an
   * edit is about everything it covers, so a range reaching from one block into the next is a
   * range over the blanks between them — another server's region, rewritten as whitespace.
   */
  const holds = (document: Doc, range: Span) => {
    const spans = regions.get(document.uri);
    if (!spans) return true;
    const from = document.offsetAt(range.start);
    const to = document.offsetAt(range.end);
    return spans.some(([start, end]) => from >= start && to <= end);
  };

  // Parsed once per version: every gesture in a file nobody has typed in asks for the tree the
  // last one built, and a service is handed it beside the document each time.
  const trees = new Map<string, { version: number; tree: unknown }>();
  const treeOf = (document: Doc) => {
    if (!language.parse) return undefined;
    const held = trees.get(document.uri);
    if (held?.version === document.version) return held.tree;
    const tree = language.parse(document);
    trees.set(document.uri, { version: document.version, tree });
    return tree;
  };

  /**
   * Whether the client can place a caret in a tabstop, which none of these services asks
   * about: they answer `<div>$0</div>` whichever way it was told, so a client that declared
   * `snippetSupport: false` would be handed the dollars to insert as text. The narrowing is
   * honoured here instead, since here is the only place that knows both halves.
   */
  let snippets = false;

  /**
   * `${1:body}` is its body, `${1|a,b|}` its first choice, a bare tabstop nothing. One pass, so
   * that an escape is read before what it escapes: `\$5` is a dollar and a five, not a tabstop.
   */
  const plain = (source: string) =>
    source.replace(
      /\\(.)|\$\{(\d+):([^{}]*)\}|\$\{(\d+)\|([^|]*)\|\}|\$\{?\d+\}?/g,
      (_, escaped?: string, __?: string, body?: string, ___?: string, choices?: string) =>
        escaped ?? body ?? choices?.split(",")[0] ?? "",
    );

  const flatten = (item: any) =>
    item?.insertTextFormat !== 2
      ? item
      : {
          ...item,
          insertTextFormat: 1,
          insertText: item.insertText === undefined ? undefined : plain(item.insertText),
          textEdit: item.textEdit && { ...item.textEdit, newText: plain(item.textEdit.newText) },
        };

  /** A list either way: `CompletionList` is what most answer with and an array is the older form. */
  const answered = (found: any) => {
    if (!found || snippets) return found;
    if (Array.isArray(found)) return found.map(flatten);
    return { ...found, items: (found.items ?? []).map(flatten) };
  };

  const publish = async (document: Doc) => {
    if (!language.diagnostics) return;
    const { uri, version } = document;
    const diagnostics = await language.diagnostics(document, treeOf(document));
    // Typed in since it was asked: what came back is about text nobody has any more, and the
    // change that overtook it publishes its own.
    if (documents.get(uri)?.version !== version) return;
    send({ method: "textDocument/publishDiagnostics", params: { uri, diagnostics } });
  };

  const handle = async (message: unknown) => {
    const { id, method, params } = (message ?? {}) as {
      id?: number;
      method?: string;
      params: any;
    };
    try {
      switch (method) {
        case "initialize": {
          const completion = params?.capabilities?.textDocument?.completion;
          snippets = completion?.completionItem?.snippetSupport === true;
          send({
            id,
            result: {
              // Full sync: a service is handed a whole document, and a range would only be
              // something to reassemble one from.
              capabilities: {
                textDocumentSync: { openClose: true, change: 1 },
                ...language.capabilities,
              },
            },
          });
          return;
        }
        case "textDocument/didOpen": {
          const { uri, languageId, version } = params.textDocument;
          const document = documentOf(uri, languageId, version, params.textDocument.text);
          documents.set(uri, document);
          language.opened?.(document);
          await publish(document);
          return;
        }
        case "textDocument/didChange": {
          const { uri, version } = params.textDocument;
          const held = documents.get(uri);
          if (!held) return;
          // Full sync, so the last change carries the document rather than a piece of it — and
          // an embedded one is rebuilt from that text, the blocks having moved with it.
          const change = params.contentChanges.at(-1);
          const document = regions.has(uri)
            ? documentOf(uri, "vue", version, change?.text ?? held.getText())
            : TextDocument.update(held, params.contentChanges.slice(-1), version);
          documents.set(uri, document);
          language.changed?.(document);
          await publish(document);
          return;
        }
        case "textDocument/didClose": {
          const uri = params.textDocument.uri;
          documents.delete(uri);
          trees.delete(uri);
          regions.delete(uri);
          language.closed?.(uri);
          return;
        }
        case "textDocument/hover": {
          const document = documents.get(params.textDocument.uri);
          const found =
            document &&
            inside(document, params.position) &&
            (await language.hover?.(document, treeOf(document), params.position));
          send({ id, result: found ?? null });
          return;
        }
        case "textDocument/definition": {
          const document = documents.get(params.textDocument.uri);
          const found =
            document &&
            inside(document, params.position) &&
            (await language.definition?.(document, treeOf(document), params.position));
          send({ id, result: found ?? null });
          return;
        }
        case "textDocument/references": {
          const document = documents.get(params.textDocument.uri);
          const found =
            document &&
            inside(document, params.position) &&
            (await language.references?.(
              document,
              treeOf(document),
              params.position,
              params.context ?? { includeDeclaration: true },
            ));
          send({ id, result: found || [] });
          return;
        }
        case "textDocument/documentHighlight": {
          const document = documents.get(params.textDocument.uri);
          const found =
            document &&
            inside(document, params.position) &&
            (await language.highlights?.(document, treeOf(document), params.position));
          send({ id, result: found || [] });
          return;
        }
        // No `inside` check: what is asked for is the whole file, and for an embedded document
        // the whole of it is this language's blocks — everything else was blanked out. The
        // blanks fold nowhere, so a range answered over one is a range nothing starts at.
        case "textDocument/foldingRange": {
          const document = documents.get(params.textDocument.uri);
          const found = document && (await language.foldingRanges?.(document, treeOf(document)));
          send({ id, result: found || [] });
          return;
        }
        // The whole file again, so no `inside` check: a blanked region holds no colour.
        case "textDocument/documentColor": {
          const document = documents.get(params.textDocument.uri);
          const found = document && (await language.colors?.(document, treeOf(document)));
          send({ id, result: found || [] });
          return;
        }
        case "textDocument/colorPresentation": {
          const document = documents.get(params.textDocument.uri);
          const range = params.range as Span;
          const found =
            document &&
            holds(document, range) &&
            (await language.colorPresentations?.(
              document,
              treeOf(document),
              params.color ?? {},
              range,
            ));
          send({ id, result: found || [] });
          return;
        }
        // Every position or none: a chain out of the blanks would be a selection over another
        // server's region, and the answer is one per position asked about or nothing at all.
        case "textDocument/selectionRange": {
          const document = documents.get(params.textDocument.uri);
          const positions = (params.positions ?? []) as Place[];
          const found =
            document &&
            positions.every((position) => inside(document, position)) &&
            (await language.selectionRanges?.(document, treeOf(document), positions));
          send({ id, result: found || [] });
          return;
        }
        case "textDocument/documentSymbol": {
          const document = documents.get(params.textDocument.uri);
          const found = document && (await language.symbols?.(document, treeOf(document)));
          send({ id, result: found || [] });
          return;
        }
        case "workspace/symbol": {
          const found = await language.workspaceSymbols?.(params?.query ?? "");
          send({ id, result: found || [] });
          return;
        }
        case "textDocument/completion": {
          const document = documents.get(params.textDocument.uri);
          const found =
            document &&
            inside(document, params.position) &&
            (await language.completion?.(document, treeOf(document), params.position));
          send({ id, result: answered(found) ?? { items: [] } });
          return;
        }
        /**
         * One call for both, the range being the whole of what differs. An embedded document is
         * blanks outside this language's blocks, so the whole-file form is declined for one:
         * every service here answers about everything it was handed, which would be edits over
         * the template or the script — another server's region, laid out as whitespace. The
         * range form is what can be answered there, and only for a range one block holds.
         */
        case "textDocument/formatting":
        case "textDocument/rangeFormatting": {
          const uri = params.textDocument.uri;
          const document = documents.get(uri);
          const range = params.range as Span | undefined;
          const found =
            document &&
            (range ? holds(document, range) : !regions.has(uri)) &&
            (await language.format?.(document, treeOf(document), range, params.options ?? {}));
          send({ id, result: found ?? null });
          return;
        }
        case "textDocument/rename": {
          const document = documents.get(params.textDocument.uri);
          const found =
            document &&
            inside(document, params.position) &&
            (await language.rename?.(
              document,
              treeOf(document),
              params.position,
              params.newName ?? "",
            ));
          send({ id, result: found ?? null });
          return;
        }
        // Null is what says there is nothing to rename there, which is the answer for a place
        // outside the blocks as much as for a place holding no name.
        case "textDocument/prepareRename": {
          const document = documents.get(params.textDocument.uri);
          const found =
            document &&
            inside(document, params.position) &&
            (await language.prepareRename?.(document, treeOf(document), params.position));
          send({ id, result: found ?? null });
          return;
        }
        case "textDocument/codeAction": {
          const document = documents.get(params.textDocument.uri);
          const range = params.range as Span;
          const found =
            document &&
            holds(document, range) &&
            (await language.codeActions?.(
              document,
              treeOf(document),
              range,
              params.context ?? { diagnostics: [] },
            ));
          send({ id, result: found || [] });
          return;
        }
        case "completionItem/resolve": {
          // The item goes back as it came where nothing more can be said about it, which is
          // what the client does with an item it cannot resolve either.
          send({ id, result: (await language.resolve?.(params)) ?? params });
          return;
        }
        case "shutdown": {
          send({ id, result: null });
          return;
        }
        case "exit": {
          self.close();
          return;
        }
        default: {
          if (id !== undefined) {
            send({ id, error: { code: -32_601, message: `${method} is not handled` } });
          }
        }
      }
    } catch (error) {
      // One request a service threw on is not the connection's to lose: an exception out of
      // here reaches the page as an error on the worker, which the client calls fatal.
      if (id !== undefined) {
        send({ id, error: { code: -32_603, message: `${method}: ${String(error)}` } });
      }
    }
  };

  // Nothing is fetched before this is reachable — the service came in with the module — so
  // there is no window to queue for: a message posted before now is still waiting to be
  // delivered, this script being what the worker is currently running.
  self.onmessage = ({ data }: MessageEvent) => void handle(data);
}
