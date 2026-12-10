import { HTML_LANGUAGESERVICE } from "../../libs.ts";
import { cdnIcon, type Extension } from "../define.ts";
import { lsp } from "./index.ts";
import { type Doc, type Language, type Place, serve, type Span, textDocument } from "./serve.ts";
import { worker } from "./worker.ts";

export interface HtmlOptions {
  /** Which `vscode-html-languageservice` to run. */
  version?: string;
  /** Where to fetch it from: an esm.sh, since the service is imported as a module. */
  cdn?: string;
}

/**
 * HTML: VSCode's own language service, in a worker beside the page — tags, attributes and the
 * values they take, out of the same data the browser's own docs are written from. It validates
 * nothing, HTML having no errors to report, and answers about the markup alone: a `<style>` or
 * a `<script>` is text to it, which is where VSCode hands the region to another server.
 */
export function html(options: HtmlOptions = {}): Extension {
  const cdn = options.cdn ?? "https://esm.sh";
  const module = `${cdn}/vscode-html-languageservice@${options.version ?? HTML_LANGUAGESERVICE}`;

  return lsp({
    name: "html",
    displayName: "HTML",
    icon: cdnIcon("logos/html-5"),
    // `vue` for the `<template>` of a single-file component, which is markup this answers for
    // as well as any: the rest of the file is blanked out before the service sees it.
    languages: ["html", "vue"],
    // Built when the client starts rather than here: the same extension is handed to the
    // server entry, which renders the shell and starts nothing.
    channel: () =>
      worker(`import * as service from ${JSON.stringify(module)};
import { TextDocument } from ${JSON.stringify(textDocument(cdn))};
(${serve})(TextDocument, () => (${language})(service));`),
  });
}

/** A parsed document, which is the service's own and opaque to everyone else. */
type Tree = object;

/** The service, as far as this drives it; the types it publishes are on the CDN, not in here. */
interface Service {
  parseHTMLDocument(document: Doc): Tree;
  doComplete(document: Doc, position: Place, tree: Tree, options?: object): unknown;
  doHover(document: Doc, position: Place, tree: Tree, settings?: object): unknown;
  /** The `2` is the tree; the older call of the same name answers the flat form. */
  findDocumentSymbols2(document: Doc, tree: Tree): unknown[];
  findDocumentHighlights(document: Doc, position: Place, tree: Tree): unknown[];
  /** Read off the text rather than the tree, `#region` comments included. */
  getFoldingRanges(document: Doc, context?: object): unknown[];
  /** No range is the whole document, which is what the two requests are. */
  format(document: Doc, range: Span | undefined, options: object): unknown[];
  doRename(document: Doc, position: Place, newName: string, tree: Tree): unknown;
  /** One chain per position: the attribute, the tag, the element, the markup around it. */
  getSelectionRanges(document: Doc, positions: Place[]): unknown[];
}

interface Module {
  getLanguageService(options?: object): Service;
}

/** Stringified into the worker, so it reaches for nothing outside itself. */
function language(module: Module): Language<Tree> {
  const service = module.getLanguageService();

  return {
    capabilities: {
      // A tag where one opens, an attribute after a space is not something to trigger on, so
      // the rest are the punctuation that starts a name or a value.
      completionProvider: { triggerCharacters: ["<", "/", ">", '"', "=", ":", "."] },
      hoverProvider: true,
      // The tags, nested as the markup nests them, each labelled the way VSCode's outline
      // labels one — `div#main.wide`, which is the selector that would match it.
      documentSymbolProvider: true,
      // The tag under the caret and the one that closes it: HTML's only pair of names, and
      // the same one `doRename` writes to.
      documentHighlightProvider: true,
      // Every element with a body, and every `<!-- #region -->`.
      foldingRangeProvider: true,
      documentFormattingProvider: true,
      documentRangeFormattingProvider: true,
      // The attribute, the tag, the element, and the markup around it.
      selectionRangeProvider: true,
      // A tag renamed with the one that closes it, which is the only name HTML has. No
      // `prepareProvider`: the service has no such call, so the caret is asked about by
      // renaming and finding nothing.
      renameProvider: true,
    },
    // One block, and it holds the tag again wherever a slot is written, so the end of it is
    // the last close rather than the first — an SFC may have only one to be greedy about.
    embed: { tag: "template", nested: true, language: () => "html" },
    parse: (document) => service.parseHTMLDocument(document),
    hover: (document, tree, position) =>
      service.doHover(document, position, tree, { documentation: true, references: true }),
    symbols: (document, tree) => service.findDocumentSymbols2(document, tree),
    highlights: (document, tree, position) =>
      service.findDocumentHighlights(document, position, tree),
    foldingRanges: (document) => service.getFoldingRanges(document),
    selectionRanges: (document, _tree, positions) =>
      service.getSelectionRanges(document, positions),
    // The client's two, and nothing else named: the rest of the service's configuration is how
    // VSCode's own settings reach js-beautify — where attributes wrap, what is left unformatted
    // — and a workbench has none to pass on, so each keeps the default it ships with.
    format: (document, _tree, range, options) => service.format(document, range, options),
    rename: (document, tree, position, newName) =>
      service.doRename(document, position, newName, tree),
    completion: (document, tree, position) =>
      service.doComplete(document, position, tree, { attributeDefaultValue: "doublequotes" }),
  };
}
