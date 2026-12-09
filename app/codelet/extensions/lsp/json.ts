import { JSON_LANGUAGESERVICE } from "../../libs.ts";
import { cdnIcon, type Extension } from "../define.ts";
import { lsp } from "./index.ts";
import {
  type Doc,
  type Language,
  type Place,
  serve,
  type Span,
  type Store,
  textDocument,
} from "./serve.ts";
import { worker } from "./worker.ts";

/** A schema to use, and which files it is about; a `$schema` in the document says it itself. */
export interface JsonSchema {
  uri: string;
  /** Globs the schema applies to, as VSCode writes them: `package.json`, `src/*.json`. */
  fileMatch?: string[];
  /** The schema itself, where `uri` is only a name to refer to it by rather than somewhere to fetch. */
  schema?: object;
}

export interface JsonOptions {
  /** Which `vscode-json-languageservice` to run. */
  version?: string;
  /** Where to fetch it from: an esm.sh, since the service is imported as a module. */
  cdn?: string;
  /** Schemas to associate with files, for the ones no document names itself. */
  schemas?: JsonSchema[];
  /**
   * Fetch the schemas that are named by URL — a document's own `$schema`, an association
   * above. On by default; off leaves validation to the syntax and to whatever schema the tree
   * itself holds, a relative `$schema` being a file the workbench has.
   *
   * The page is what fetches, so a schema has to be served from somewhere that allows this
   * origin. `json.schemastore.org` does not, where jsDelivr's mirror of the same files does;
   * VSCode has no such rule, its fetch being a process rather than a page.
   */
  remote?: boolean;
}

/**
 * JSON and JSONC: VSCode's own language service, in a worker beside the page. Schema-aware, so
 * a document naming a `$schema` is completed and validated against it; a relative one is a
 * file in the tree and is read from there rather than fetched.
 */
export function json(options: JsonOptions = {}): Extension {
  const cdn = options.cdn ?? "https://esm.sh";
  const module = `${cdn}/vscode-json-languageservice@${options.version ?? JSON_LANGUAGESERVICE}`;
  const config = { schemas: options.schemas ?? [], remote: options.remote !== false };

  return lsp({
    name: "json",
    displayName: "JSON",
    icon: cdnIcon("logos/json"),
    languages: ["json", "jsonc"],
    // A `$schema` naming a file of the tree's is answered out of the synced documents below,
    // so the tree is what has to be synced rather than the tabs: a schema nobody opened is a
    // file that would validate nothing ({@link ./index.ts}).
    files: ["**/*.{json,json5,jsonl,ndjson,jsonc}"],
    // Built when the client starts rather than here: the same extension is handed to the
    // server entry, which renders the shell and starts nothing.
    channel: () =>
      worker(`import * as service from ${JSON.stringify(module)};
import { TextDocument } from ${JSON.stringify(textDocument(cdn))};
(${serve})(TextDocument, (documents) => (${language})(service, documents, ${JSON.stringify(config)}));`),
  });
}

/** A parsed document, which is the service's own and opaque to everyone else. */
type Tree = object;

/** The service, as far as this drives it; the types it publishes are on the CDN, not in here. */
interface Service {
  configure(settings: object): void;
  parseJSONDocument(document: Doc): Tree;
  doValidation(document: Doc, tree: Tree, settings?: object): PromiseLike<unknown[]>;
  doComplete(document: Doc, position: Place, tree: Tree): PromiseLike<unknown>;
  doResolve(item: unknown): PromiseLike<unknown>;
  doHover(document: Doc, position: Place, tree: Tree): PromiseLike<unknown>;
  findDefinition(document: Doc, position: Place, tree: Tree): PromiseLike<unknown>;
  /** The `2` is the tree; the older call of the same name answers the flat form. */
  findDocumentSymbols2(document: Doc, tree: Tree, context?: object): unknown[];
  /** Read off the text rather than the tree, `// #region` comments included. */
  getFoldingRanges(document: Doc, context?: object): unknown[];
  /** The colours a schema said were colours, which is where JSON's own come from. */
  findDocumentColors(document: Doc, tree: Tree): PromiseLike<unknown[]>;
  getColorPresentations(document: Doc, tree: Tree, color: object, range: Span): unknown[];
  /** One chain per position: the value, the property, the object, the document. */
  getSelectionRanges(document: Doc, positions: Place[], tree: Tree): unknown[];
  /** No range is the whole document, which is what the two requests are. */
  format(document: Doc, range: Span | undefined, options: object): unknown[];
  /**
   * Drops what is held under a uri — the schema read from there, or the failure to read one —
   * and says whether anything was held at all.
   */
  resetSchema(uri: string): boolean;
}

interface Module {
  getLanguageService(params: object): Service;
}

/** Stringified into the worker, so it reaches for nothing outside itself. */
function language(
  module: Module,
  documents: Store,
  config: { schemas: JsonSchema[]; remote: boolean },
): Language<Tree> {
  const service = module.getLanguageService({
    // A schema the tree holds is answered from the tree: the workbench syncs every JSON file
    // here, and a `file:` URL is one of them rather than something a page can fetch.
    schemaRequestService: (uri: string) => {
      const held = documents.get(uri)?.getText();
      if (held !== undefined) return Promise.resolve(held);
      if (!config.remote || uri.startsWith("file:")) {
        return Promise.reject(new Error(`no schema at ${uri}`));
      }
      return fetch(uri).then((response) => response.text());
    },
    // What a relative `$schema` is relative to, which is the document that names it.
    workspaceContext: {
      resolveRelativePath: (relative: string, resource: string) => new URL(relative, resource).href,
    },
  });
  service.configure({ validate: true, allowComments: true, schemas: config.schemas });

  /**
   * The two things JSONC is: the comments and the trailing commas that are errors in JSON and
   * the point of the other one. Everything else about the two languages is the same parser.
   */
  const settingsOf = (document: Doc) =>
    document.languageId === "jsonc"
      ? { comments: "ignore", trailingCommas: "ignore" }
      : { comments: "error", trailingCommas: "error" };

  /**
   * A schema the tree holds is a document like any other and arrives in its own time — after
   * the file naming it, as often as not, the client opening the workspace a file at a time —
   * and is edited afterwards like any other too. Either way what the service is holding under
   * that uri is stale: a schema that has since changed, or a failure to find one that is now
   * here. Dropping it is only half of it, since the answer it went into was published against
   * another file: what the service says it held is what makes that a re-check of the lot.
   */
  const reread = (uri: string) => {
    if (service.resetSchema(uri)) documents.refresh();
  };

  return {
    capabilities: {
      // A property where the quote opens one, a value after its colon. `resolveProvider` is
      // what fills in a completion's documentation out of the schema that offered it.
      completionProvider: { resolveProvider: true, triggerCharacters: ['"', ":"] },
      hoverProvider: true,
      // Where a `$ref` inside the document points.
      definitionProvider: true,
      // Every property, nested as the document nests them: the outline of a config file.
      documentSymbolProvider: true,
      // Every object and array, and every `// #region`. No highlights: the service has no
      // such call, JSON having no names that mean each other — the same reason there is no
      // rename here.
      foldingRangeProvider: true,
      documentFormattingProvider: true,
      documentRangeFormattingProvider: true,
      // What a schema called a colour — `format: "color-hex"` and its family — which is the
      // only way a JSON document has of saying one at all.
      colorProvider: true,
      // The value, the property it is under, the object that holds it, the document.
      selectionRangeProvider: true,
      // No rename: a property is a string in a document and the service has no such call, JSON
      // having no names that mean each other.
    },
    parse: (document) => service.parseJSONDocument(document),
    diagnostics: (document, tree) => service.doValidation(document, tree, settingsOf(document)),
    hover: (document, tree, position) => service.doHover(document, position, tree),
    definition: (document, tree, position) => service.findDefinition(document, position, tree),
    // `resultLimit` is the service's own cap and there is none here: a document big enough to
    // need one is one the palette's own cap already answers for.
    symbols: (document, tree) => service.findDocumentSymbols2(document, tree),
    foldingRanges: (document) => service.getFoldingRanges(document),
    colors: (document, tree) => service.findDocumentColors(document, tree),
    colorPresentations: (document, tree, color, range) =>
      service.getColorPresentations(document, tree, color, range),
    selectionRanges: (document, tree, positions) =>
      service.getSelectionRanges(document, positions, tree),
    // The wire's options as they came: what the service adds to LSP's two — a final newline,
    // keeping the line breaks the reader wrote — is a setting a workbench has none of, so both
    // stay off and a format is the document laid out again.
    format: (document, _tree, range, options) => service.format(document, range, options),
    completion: (document, tree, position) => service.doComplete(document, position, tree),
    resolve: (item) => service.doResolve(item),
    opened: (document) => reread(document.uri),
    changed: (document) => reread(document.uri),
    closed: (uri) => reread(uri),
  };
}
