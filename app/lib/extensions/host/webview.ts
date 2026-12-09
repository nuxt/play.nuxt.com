import { iconNameOf } from "../../workbench/components/icons.ts";
import { basename, isInside, normalize } from "../../workbench/fs/path.ts";
import { type Event, EventEmitter } from "../api/disposable.ts";
import type { IconPath } from "../api/quickpick.ts";
import { ThemeIcon } from "../api/tree.ts";
import type { ViewBadge } from "../api/types.ts";
import { Uri } from "../api/uri.ts";
import type {
  CustomDocument,
  Webview,
  WebviewOptions,
  WebviewPanel,
  WebviewPanelOnDidChangeViewStateEvent,
  WebviewView,
} from "../api/webview.ts";
import type {
  BrowserPanelOptions,
  CustomEditorContribution,
  Extension,
  TabIcon,
  ViewComponent,
} from "../define.ts";
import { promised, reasonOf } from "./util.ts";

/**
 * The scheme `Webview.asWebviewUri` answers in, carrying the file's own scheme in the
 * authority: `vsix://pub.name/media/main.js` is `codelet-resource://vsix+pub.name/media/main.js`.
 * The shape is VSCode's own (`https://file+.vscode-resource…`) and it is that shape for the
 * same reason — a document that writes one address and concatenates onto it still names the
 * file beside it.
 */
const RESOURCE_SCHEME = "codelet-resource";

/** What a policy in the document has to name, and the truth about where a resource comes
 * from: there is no origin here, so a resolved one is the file's own bytes. */
const CSP_SOURCE = "data:";

const asWebviewUri = (localResource: Uri): Uri =>
  Uri.from({
    scheme: RESOURCE_SCHEME,
    authority: `${localResource.scheme}+${localResource.authority}`,
    path: localResource.path,
    // Carried and never read: what a caller puts in a query is what makes one address differ
    // from another, which is the whole of what a cache-busting `?v=2` is asking for.
    query: localResource.query,
    fragment: localResource.fragment,
  });

/** The way back, with `..` and anything percent-encoded resolved before it is compared to
 * anything: an address is a file only once it is the path it really names. */
function localOf(address: string): Uri | undefined {
  const uri = Uri.parse(address);
  if (uri.scheme !== RESOURCE_SCHEME) return undefined;
  const cut = uri.authority.indexOf("+");
  if (cut < 0) return undefined;
  return Uri.from({
    scheme: uri.authority.slice(0, cut),
    authority: uri.authority.slice(cut + 1),
    path: normalize(uri.path),
  });
}

/**
 * The boundary itself. Given no roots a webview may name whatever its extension could have
 * read for itself — VSCode's default is the extension's own files and the workspace, which
 * here is everything either of them can reach — and given some, nothing outside them at all.
 */
function withinRoots(uri: Uri, roots: readonly Uri[] | undefined): boolean {
  if (!roots) return true;
  return roots.some(
    (root) =>
      root.scheme === uri.scheme &&
      root.authority === uri.authority &&
      isInside(normalize(root.path), uri.path),
  );
}

/** What a `data:` URI has to say about a file for a browser to do anything with it — a
 * stylesheet served as text is not applied, and an image as bytes is not drawn. */
const MIME: Record<string, string> = {
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
  map: "application/json",
  html: "text/html",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  xml: "application/xml",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  mp4: "video/mp4",
  webm: "video/webm",
  wasm: "application/wasm",
};

const mimeOf = (path: string): string => {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  return (dot > 0 && MIME[name.slice(dot + 1).toLowerCase()]) || "application/octet-stream";
};

/** In chunks, an argument list being what a spread of a whole file would otherwise be. */
function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

/** Every address in a document, stopping wherever an attribute, a `url(…)` or a tag ends. */
const RESOURCE = new RegExp(`${RESOURCE_SCHEME}://[^\\s"'\`)<>\\\\]+`, "g");

/**
 * The local-resource half of a webview, shared by the two entries: what makes
 * `asWebviewUri` mean something without a server anywhere. Every address of the scheme above
 * that is *in the document* is read out of it and swapped for a `data:` URI of that file's
 * bytes, so what the frame is handed is a page carrying its own stylesheet and its own images
 * — which is the only way a sandboxed document with an opaque origin could load either.
 *
 * A document naming none of them resolves to itself, synchronously and allocating nothing:
 * every webview here today writes one of those, and none of them may grow a tick.
 */
function webviewResources(read: (uri: Uri) => Promise<Uint8Array>, options: () => WebviewOptions) {
  /** One read per address, however many times a document is written again over it — a
   * preview rewritten per keystroke must not be its resources read per keystroke. Keyed on the
   * address, so a caller who wants the file read again says so the way a page always has: a
   * query nobody reads and every cache tells apart. */
  const held = new Map<string, Promise<string | undefined>>();
  /** Said once each: a preview rewritten on every keystroke would otherwise say it per key. */
  const said = new Set<string>();
  const refuse = (address: string, why: string) => {
    if (said.has(address)) return;
    said.add(address);
    console.warn(`a webview asked for ${address}, which ${why}`);
  };
  return (html: string): string | Promise<string> => {
    // Longest first: one address may be another with something after it, and the shorter one
    // replaced first would rewrite the middle of the longer.
    const found = [...new Set(html.match(RESOURCE))].sort((a, b) => b.length - a.length);
    if (found.length === 0) return html;
    const roots = options().localResourceRoots;
    return Promise.all(
      found.map(async (address) => {
        const local = localOf(address);
        if (!local) return undefined;
        if (!withinRoots(local, roots)) {
          refuse(address, "is outside the localResourceRoots its webview was given");
          return undefined;
        }
        let resource = held.get(address);
        if (!resource) {
          resource = read(local).then(
            (bytes) => `data:${mimeOf(local.path)};base64,${base64(bytes)}`,
            (error: unknown) => {
              refuse(address, `could not be read: ${reasonOf(error)}`);
              return undefined;
            },
          );
          held.set(address, resource);
        }
        return resource;
      }),
    ).then((resources) => {
      let out = html;
      found.forEach((address, at) => {
        const answer = resources[at];
        // Left as written where it was refused, which is a broken reference the document's own
        // author sees — as a 404 is the one VSCode leaves.
        if (answer) out = out.split(address).join(answer);
      });
      return out;
    });
  };
}

/** What a frame's entry needs of the workbench: a file to serve into it, and a command a
 * `command:` link in it was clicked on. Neither is anything the frame itself decides. */
export interface WebviewServer {
  read(uri: Uri): Promise<Uint8Array>;
  run(command: string, args: readonly unknown[]): void;
}

/**
 * Whether an extension let its document run that one. The frame says what was clicked and
 * nothing more: what may be run is read here, off the options the extension itself wrote.
 */
const commandAllowed = (command: string, allowed: WebviewOptions["enableCommandUris"]) =>
  allowed === true || (Array.isArray(allowed) && (allowed as readonly string[]).includes(command));

/**
 * The two halves of a webview view: the `WebviewView` its provider is handed, and what the
 * renderer needs of it — the document to show, the messages going out to the frame, and the
 * ones coming back. A frame is a document rather than state, so nothing here outlives one:
 * `visible` is whether a frame is mounted, and so is whether a message can be delivered.
 *
 * `changed` is the frame's own — another document, another sandbox — and `chrome` what is
 * drawn outside it, which is a different set of readers and so a different event.
 */
export function webviewEntry(
  viewId: string,
  visible: () => boolean,
  changed: () => void,
  chrome: () => void,
  show: () => void,
  server: WebviewServer,
) {
  const received = new EventEmitter<any>();
  const posted = new EventEmitter<any>();
  const visibility = new EventEmitter<void>();
  const disposed = new EventEmitter<void>();
  let html = "";
  /** The same document with its local resources in it, which is what the frame is built from
   * — and what a resolution still in the air leaves standing until it lands. */
  let resolved = "";
  let resolving = 0;
  let options: WebviewOptions = {};
  let title: string | undefined;
  let description: string | undefined;
  let badge: ViewBadge | undefined;
  const resources = webviewResources(server.read, () => options);
  /** The roots are the options', so a document is resolved again when those are written. */
  const resolve = () => {
    const out = resources(html);
    const mine = ++resolving;
    if (typeof out === "string") {
      resolved = out;
      changed();
      return;
    }
    void out.then((next) => {
      if (mine !== resolving) return;
      resolved = next;
      changed();
    });
  };
  const webview: Webview = {
    get options() {
      return options;
    },
    // Fires like `html` does, and through the same resolution: the sandbox is part of the
    // frame, so what a provider asks for after it has written its document would otherwise
    // reach a frame already built — and the roots it may have named are read there too.
    set options(next) {
      options = next;
      resolve();
    },
    get html() {
      return html;
    },
    set html(next) {
      if (next === html) return;
      html = next;
      resolve();
    },
    asWebviewUri,
    cspSource: CSP_SOURCE,
    onDidReceiveMessage: received.event,
    postMessage: (message) =>
      promised(() => {
        posted.fire(message);
        return visible();
      }),
  };
  return {
    view: {
      viewType: viewId,
      webview,
      show,
      get title() {
        return title;
      },
      set title(next) {
        title = next;
        chrome();
      },
      get description() {
        return description;
      },
      set description(next) {
        description = next;
        chrome();
      },
      get badge() {
        return badge;
      },
      set badge(next) {
        badge = next;
        chrome();
      },
      get visible() {
        return visible();
      },
      onDidChangeVisibility: visibility.event,
      onDidDispose: disposed.event,
    } satisfies WebviewView,
    get html() {
      return resolved;
    },
    /** What the sandbox is opened for, and what the frame's own bootstrap is given to do. */
    get options() {
      return options;
    },
    /** What the frame sends up, which is the only thing it can do to the page. */
    receive: (message: any) => received.fire(message),
    /** A `command:` link clicked in the document, checked against what its extension allowed. */
    command: (command: string, args: readonly unknown[]) => {
      if (commandAllowed(command, options.enableCommandUris)) server.run(command, args);
    },
    onDidPost: posted.event,
    visibilityChanged: () => visibility.fire(),
    dispose() {
      disposed.fire();
      for (const emitter of [received, posted, visibility, disposed]) emitter.dispose();
    },
  };
}

/** What the renderer holds of a webview view — the frame's side of {@link webviewEntry}. */
export type WebviewEntry = ReturnType<typeof webviewEntry>;

/** The way across a frame's boundary, and all a rendered one needs of either kind of entry. */
export interface WebviewChannel {
  readonly onDidPost: Event<any>;
  receive(message: any): void;
  /** A `command:` link the frame reports a click on. Whether it runs is decided here rather
   * than there, against {@link WebviewOptions.enableCommandUris}. */
  command(command: string, args: readonly unknown[]): void;
}

/**
 * The two halves of a tab that is a frame: the `WebviewPanel` its extension is handed, and
 * what the renderer needs of it. `html` is undefined until something has written one — a
 * manifest claims a file before any extension has activated — and `error` is what a provider
 * failed with, which the tab shows in place of the document rather than opening onto nothing.
 *
 * Four kinds are this: the tab a custom editor claimed, the one `createWebviewPanel` opened,
 * the one `codelet.window.createBrowserPanel` did — a frame whose document is a `url` somebody
 * else is serving rather than an `html` the extension wrote — and the one
 * `codelet.terminal.editor` did, which is no frame at all but a `component` the pane mounts in
 * its own tree. The strip, the title, the close and the disposal are a tab's whichever of the
 * four it is, which is why they are one object; `chrome` is what none of them sees — a tab to
 * select and a tab to close, which the workbench answers the same way for all of them.
 */
export function webviewPanelEntry(
  viewType: string,
  named: string,
  changed: () => void,
  chrome: { reveal: () => void; dispose: () => void },
  server: WebviewServer,
  /** What a tab that is no file wears, and how a page of another origin is loaded — a browser
   * panel's own options ({@link BrowserPanelOptions}, `credentialless` read nowhere else), and
   * the glyph half again for a terminal, which is the other tab here with no filename to read
   * one off. Fixed at the moment the tab is made: VSCode's own writable
   * `WebviewPanel.iconPath` is a `Uri` and is not answered. */
  extra: BrowserPanelOptions = {},
) {
  /** What the tab reads. Written as well as read ({@link WebviewPanel}), and the strip is drawn
   * from it in the render ({@link ../workbench/components/Pane.tsx}), so a rename is the same
   * `changed` every other part of a frame moving is. */
  let title = named;
  const received = new EventEmitter<any>();
  const posted = new EventEmitter<any>();
  const state = new EventEmitter<WebviewPanelOnDidChangeViewStateEvent>();
  const disposed = new EventEmitter<void>();
  let visible = false;
  /** Whether the pane drawing it is the one the reader is in, which is the other half of
   * `active`. Pushed down rather than worked out here: which group has the reader is the
   * shell's to say ({@link ExtensionHost.setTabs}). */
  let current = false;
  let html: string | undefined;
  /** As a view's is: the document with its local resources resolved into it, which is the
   * one the tab builds a frame from. */
  let resolved: string | undefined;
  let resolvingHtml = 0;
  let options: WebviewOptions = {};
  let document: CustomDocument | undefined;
  let error: string | undefined;
  let resolving = false;
  /** A page served somewhere else, for the third kind: set, this is the whole document and
   * `html` is never written. */
  let url: string | undefined;
  /** And for the fourth, which is no document at all: what the pane mounts where it would
   * have built a frame — a terminal, the one tab here that has to be a real element
   * ({@link CodeletApi.terminal.editor}). */
  let component: ViewComponent | undefined;
  /** Bumped by `reload`, and the only reason the renderer would build the frame again over an
   * address that has not changed. */
  let loads = 0;
  /** What the panel asked its tab to wear, and that read as something the strip can draw
   * ({@link WebviewPanel}). Held beside `extra.icon` rather than written into it: what the tab
   * was opened wearing is the caller's, and a panel naming a document later never takes it. */
  let iconPath: IconPath | undefined;
  let asked: TabIcon | undefined;
  const resources = webviewResources(server.read, () => options);
  const resolve = () => {
    const out = resources(html ?? "");
    const mine = ++resolvingHtml;
    if (typeof out === "string") {
      resolved = out;
      changed();
      return;
    }
    void out.then((next) => {
      if (mine !== resolvingHtml) return;
      resolved = next;
      changed();
    });
  };
  const webview: Webview = {
    get options() {
      return options;
    },
    // Read as the frame is built, so what a provider asks for after writing its document
    // would otherwise be a sandbox the frame already has. Nothing is resolved before there is
    // a document: an empty one would be a tab that has stopped waiting for its provider.
    set options(next) {
      options = next;
      if (html === undefined) changed();
      else resolve();
    },
    get html() {
      return html ?? "";
    },
    set html(next) {
      if (next === html) return;
      html = next;
      resolve();
    },
    asWebviewUri,
    cspSource: CSP_SOURCE,
    onDidReceiveMessage: received.event,
    postMessage: (message) =>
      promised(() => {
        posted.fire(message);
        return visible;
      }),
  };
  const panel: WebviewPanel = {
    viewType,
    get title() {
      return title;
    },
    set title(next: string) {
      if (next === title) return;
      title = next;
      changed();
    },
    get iconPath() {
      return iconPath;
    },
    // A `ThemeIcon` is a stroke, as one is anywhere else; an address is the *name* at it and not
    // the bytes behind it ({@link WebviewPanel}), and a pair is the dark of it — one set of
    // glyphs serves both themes, as the tree's do.
    set iconPath(next) {
      iconPath = next;
      asked =
        next === undefined
          ? undefined
          : next instanceof ThemeIcon
            ? iconNameOf(next.id)
            : { file: basename(("path" in next ? next : next.dark).path) };
      changed();
    },
    webview,
    get visible() {
      return visible;
    },
    // Showing *and* the reader is in the pane showing it, which is what VSCode means by the
    // pair: `visible` is a frame drawn somewhere on the screen, and this is the frame they are
    // working in. Two panes onto one file are two editors and one of them has the reader, so
    // the second is visible and not active — which is the only thing `active` could add.
    get active() {
      return visible && current;
    },
    onDidChangeViewState: state.event,
    onDidDispose: disposed.event,
    reveal: chrome.reveal,
    // The tab going is what disposes this: nothing here is torn down twice, the workbench
    // answering a tab that has already closed with nothing at all.
    dispose: chrome.dispose,
  };
  return {
    panel,
    get title() {
      return title;
    },
    /** What the strip draws beside that title, where the tab is not a file
     * ({@link ../workbench/components/EditorTab.tsx}): what the tab was opened wearing, or the
     * glyph of whatever document the panel says it stands for. */
    get icon(): TabIcon | undefined {
      return extra.icon ?? asked;
    },
    get html() {
      return resolved;
    },
    get options() {
      return options;
    },
    get error() {
      return error;
    },
    /** The address a browser tab is showing, and what tells the renderer it is one. */
    get url() {
      return url;
    },
    /** Whether that address is loaded with nothing of the site's own carried into the frame. */
    get credentialless() {
      return extra.credentialless ?? false;
    },
    /** What the pane draws where a frame would be, and what tells the renderer it is that
     * kind. Written once, at the moment the tab is made. */
    get component() {
      return component;
    },
    setComponent(next: ViewComponent) {
      component = next;
      changed();
    },
    get loads() {
      return loads;
    },
    /** Where it is pointed. A second call with the same address is nothing: navigating a frame
     * to where it already is would throw a page's own state away for no reason. */
    setUrl(next: string) {
      if (next === url) return;
      url = next;
      changed();
    },
    /** The frame again over the same address — what the bar's own button does, and what a
     * server that has just come back up on a port a tab is already open on gets. */
    reload() {
      loads += 1;
      changed();
    },
    /**
     * Whether a provider has this in hand. False is a tab nothing is going to fill — the
     * extension that claimed the file is stopped, or never registered — which the tab says
     * rather than waiting on a document that is not coming.
     */
    get resolving() {
      return resolving;
    },
    /** Taken by a provider, which is the one thing that happens before anything is shown. */
    taken() {
      resolving = true;
      changed();
    },
    /** What the provider opened this onto, so the tab closing is what disposes it. */
    hold: (opened: CustomDocument) => {
      document = opened;
    },
    fail(reason: string) {
      error = reason;
      changed();
    },
    setVisible(next: boolean) {
      if (next === visible) return;
      visible = next;
      state.fire({ webviewPanel: panel });
    },
    /** And whether the reader is in the pane that is drawing it — `active`'s other half. Only
     * where it is showing at all: a frame nothing is drawing is inactive either way, and
     * `visible` has already said so. */
    setActive(next: boolean) {
      if (next === current) return;
      current = next;
      if (visible) state.fire({ webviewPanel: panel });
    },
    receive: (message: any) => received.fire(message),
    /** As a view's is: what the frame says was clicked, run only where its options said so. */
    command: (command: string, args: readonly unknown[]) => {
      if (commandAllowed(command, options.enableCommandUris)) server.run(command, args);
    },
    onDidPost: posted.event,
    dispose() {
      disposed.fire();
      document?.dispose();
      for (const emitter of [received, posted, state, disposed]) emitter.dispose();
    },
  };
}

/** What the renderer holds of a custom editor tab — the frame's side of a `WebviewPanel`. */
export type WebviewPanelEntry = ReturnType<typeof webviewPanelEntry>;

/**
 * What a `when` over a tab an extension opened for itself is read against — the bar above one
 * ({@link ExtensionHost.titleActions}) and the buttons inside it
 * ({@link ExtensionHost.tabButtons}) alike. Such a tab shows no file, so none of the five
 * `resource*` keys applies and these are all there is.
 *
 * `activeWebviewPanelId` is VSCode's own, and the only one of the two it has. `webviewScripts`
 * is codelet's, portable the way every other codelet-only key is — an expression naming one
 * VSCode never sets reads as false there, which is a button that does not appear rather than a
 * manifest that fails to load: whether the frame in this tab runs scripts, which is the one
 * part of such a tab's state a manifest could want a button to follow. It is what lets the
 * HTML preview's lock say which way it is turned ({@link ./html.ts}) rather than drawing one
 * glyph over both states.
 */
export const panelKeys = (entry: WebviewPanelEntry): Record<string, string> => ({
  activeWebviewPanelId: entry.panel.viewType,
  webviewScripts: String(Boolean(entry.panel.webview.options.enableScripts)),
});

/** A custom editor as the manifest declared it, with its selector compiled once. */
export interface CustomEditorRegistration {
  /** As {@link WelcomeRegistration.extension}: what an uninstall is keyed on. */
  extension: Extension;
  contribution: CustomEditorContribution;
  matches: RegExp[];
}
