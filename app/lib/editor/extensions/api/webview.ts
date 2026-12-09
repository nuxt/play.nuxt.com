import type { Event } from "./disposable.ts";
import type { IconPath } from "./quickpick.ts";
import type { ViewBadge } from "./types.ts";
import type { Uri } from "./uri.ts";

/**
 * What the guest may do, and what it may read.
 *
 * `localResourceRoots` is the boundary {@link Webview.asWebviewUri} is answered against, and
 * VSCode's meaning of it exactly: given some, a document may name nothing outside them —
 * neither by walking out of one with `..` nor by spelling that percent-encoded. Given none,
 * it may name whatever the extension that wrote it could have read for itself through
 * `workspace.fs`, which is what VSCode's own default (the extension's files and the
 * workspace) comes to here.
 *
 * `portMapping` is left out. It maps a port a document names onto another the host is
 * serving, and nothing here serves a port: a request out of a frame is the browser's own and
 * goes where it says.
 */
export interface WebviewOptions {
  enableScripts?: boolean;
  /**
   * Whether a form in the document may be submitted — `allow-forms` in the frame's sandbox,
   * which is the one place a browser answers this question. Defaults to what `enableScripts`
   * says, as VSCode's does.
   */
  enableForms?: boolean;
  /**
   * `command:` links: every command the workbench has, or the ones named. What clicks one is
   * the frame, so what it says it may run is worth nothing — the list is read out here, on
   * this side of the boundary, against the options the extension itself wrote.
   */
  enableCommandUris?: boolean | readonly string[];
  localResourceRoots?: readonly Uri[];
}

/**
 * The document a view shows when it is a webview rather than a tree. `html` is a whole
 * document, rendered in a frame of its own with no access to the page around it, so
 * `postMessage` and `onDidReceiveMessage` are the only way across — which is VSCode's
 * arrangement too, for the same reason.
 */
export interface Webview {
  options: WebviewOptions;
  html: string;
  /**
   * A file the workbench can read, as an address this document may load — an extension's own
   * stylesheet, its script, its images. There is no server anywhere and the frame has an
   * opaque origin, so what the address resolves to is the file itself: every one of these in
   * the document is read and swapped for a `data:` URI of that file's bytes as the frame is
   * built, against {@link WebviewOptions.localResourceRoots}.
   *
   * Which is also its one limit, and VSCode's difference: an address is a resource because it
   * is *in the document*. One built in the page and fetched by a script at runtime names
   * nothing a browser can load.
   */
  asWebviewUri(localResource: Uri): Uri;
  /**
   * What a `Content-Security-Policy` in the document has to name for those to load, which
   * here is `data:` — a resolved resource being the file itself rather than something fetched
   * from an origin. Written into a policy the way VSCode's is (`img-src ${webview.cspSource}`)
   * and meaning the same thing: the source everything this call answers with comes from.
   */
  readonly cspSource: string;
  readonly onDidReceiveMessage: Event<any>;
  /** Answers whether the frame was there to take it, as VSCode's does. */
  postMessage(message: any): PromiseLike<boolean>;
}

/**
 * The view around that document.
 *
 * `title`, `description` and `badge` are what a `TreeView`'s are: the chrome a view has to
 * reach through the workbench, since it is drawn outside the frame — the container's heading,
 * beside it, and on its icon — where nothing the guest writes can go.
 */
export interface WebviewView {
  readonly webview: Webview;
  readonly viewType: string;
  /** Written over the heading the manifest declared, as a `TreeView`'s own is. */
  title?: string;
  description?: string;
  badge?: ViewBadge | undefined;
  readonly visible: boolean;
  /**
   * Open whichever bar this view's container is in onto it — the same thing a click on its
   * activity bar icon does, and what `workbench.view.extension.<id>` already ran.
   *
   * `preserveFocus` is taken and dropped, as an `OutputChannel`'s is: a pane revealed here
   * never takes the focus off what the reader was doing, which is the state the flag asks for
   * and the only one this workbench has.
   */
  show(preserveFocus?: boolean): void;
  readonly onDidChangeVisibility: Event<void>;
  readonly onDidDispose: Event<void>;
}

/**
 * Resolved once, the first time the view is mounted. VSCode also hands over the state a
 * restored view carried and a cancellation token; codelet restores nothing — a frame is
 * built when it mounts and thrown away when it unmounts — so neither is taken.
 */
export interface WebviewViewProvider {
  resolveWebviewView(webviewView: WebviewView): void | PromiseLike<void>;
}

/**
 * Which editor group a panel opens in. Where one opens is the group the reader is in, so what a
 * caller names here is taken and never read — an extension written against VSCode says
 * `ViewColumn.Beside` and lands there instead. An object rather than a TypeScript `enum`, as
 * `StatusBarAlignment` is: an enum is nominal, so VSCode's own would satisfy neither side.
 */
export const ViewColumn = {
  Active: -1,
  Beside: -2,
  One: 1,
  Two: 2,
  Three: 3,
  Four: 4,
  Five: 5,
  Six: 6,
  Seven: 7,
  Eight: 8,
  Nine: 9,
} as const;

export type ViewColumn = (typeof ViewColumn)[keyof typeof ViewColumn];

/**
 * The same document in an editor tab rather than a pane — what a custom editor fills over a
 * file, and what `createWebviewPanel` opens over nothing at all, which is what a preview is.
 *
 * `title` is written as well as read, as VSCode's is: what a panel is showing is often only
 * known after it is open — a preview reads the document's own title out of it — and a tab named
 * when nothing had been rendered yet would have to stay wrong. `viewColumn` and `options` are
 * left out for the reasons the rest of this file leaves things out: no column addresses a group,
 * and `WebviewPanelOptions` is two promises this workbench cannot keep — there is no find widget
 * in a frame, and a tab that is not showing has no frame at all to retain.
 */
export interface WebviewPanel {
  readonly viewType: string;
  /** What the tab reads: as it was opened — the file's name, or the panel's own — until
   * whoever holds the panel knows better and writes one. */
  title: string;
  /**
   * The file the tab wears the glyph of, and the one member here narrower than VSCode's rather
   * than absent: VSCode loads an image from this address, and the workbench reads the *name* at
   * it and draws what the tree would draw for that file ({@link ../../workbench/components/FileIcon.tsx}).
   * So a panel says which document it stands for and gets the language's own glyph — a preview
   * of a `.md` under the mark its source is under — where an extension's `media/icon.svg` gets
   * the glyph an SVG earns rather than the drawing inside it.
   *
   * Two of them is VSCode's way of saying a mark needs a light and a dark, which a glyph out of
   * the tree's own set never does: the `dark` is taken and both draw the same. A `ThemeIcon` is
   * the other half of VSCode's own type and is read as it is everywhere else — one of codelet's
   * strokes where the id names one ({@link ../../workbench/components/icons.ts | iconNameOf}).
   *
   * Written whenever, as `title` is — a preview names its document once it has read it, and this
   * follows.
   */
  iconPath?: IconPath;
  readonly webview: Webview;
  /** Whether the tab is the one showing: a hidden tab has no frame, as VSCode's may not. */
  readonly visible: boolean;
  /**
   * Whether this is the editor the reader is in: `visible` *and* the group drawing it is the
   * one they are working in, which is what separates VSCode's two. A panel showing in a window
   * the reader has clicked out of is `visible` and not `active`.
   * `onDidChangeViewState` is the one event for the pair, as it is in VSCode.
   */
  readonly active: boolean;
  readonly onDidChangeViewState: Event<WebviewPanelOnDidChangeViewStateEvent>;
  readonly onDidDispose: Event<void>;
  /** Select the tab, in whichever group holds it — a panel has one home. VSCode's takes a
   * column and a focus flag; no column addresses a group here, and the focus follows. */
  reveal(): void;
  /** Close the tab, which is what a panel and its frame live exactly as long as. */
  dispose(): void;
}

/** VSCode's own payload: the panel itself, so one listener can serve several. */
export interface WebviewPanelOnDidChangeViewStateEvent {
  readonly webviewPanel: WebviewPanel;
}

/**
 * What a provider opened for one file. VSCode's carries whatever an extension needs to hold
 * between opening a document and resolving an editor onto it, which is why the type is the
 * provider's own; `dispose()` is called when the tab closes.
 */
export interface CustomDocument {
  readonly uri: Uri;
  dispose(): void;
}

/**
 * A file shown as something other than text — an image, a sound, a diagram — as VSCode's
 * `contributes.customEditors` declares it and this resolves it. Readonly is the only kind:
 * nothing here writes back through a provider, and `CustomEditorProvider`'s other half is an
 * edit stack the workbench has nowhere to put.
 *
 * VSCode hands `openCustomDocument` a restore context and both calls a cancellation token.
 * codelet restores nothing and cancels neither — a tab opening is not a request that can be
 * abandoned halfway — so neither is taken, rather than passed as something that never fires.
 */
export interface CustomReadonlyEditorProvider<T extends CustomDocument = CustomDocument> {
  openCustomDocument(uri: Uri): T | PromiseLike<T>;
  resolveCustomEditor(document: T, webviewPanel: WebviewPanel): void | PromiseLike<void>;
}
