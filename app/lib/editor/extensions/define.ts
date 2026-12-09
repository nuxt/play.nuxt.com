import type { IconName, TabIcon } from "../workbench/components/icons.ts";

/** What a tab may wear ({@link BrowserPanelOptions}), out here because whoever writes one down
 * needs a name for it — `IconName` is the workbench's own set and is not this API's to publish. */
export type { TabIcon } from "../workbench/components/icons.ts";
import type { FileSystem } from "../workbench/fs/filesystem.ts";
import type { ConfigurationContribution } from "./api/configuration.ts";
import type { FileDecoration } from "./api/decoration.ts";
import type { Disposable, Event } from "./api/disposable.ts";
import type { LanguageContribution, Location } from "./api/languages.ts";
import type {
  SourceControl,
  SourceControlResourceGroup,
  SourceControlResourceState,
} from "./api/scm.ts";
import type { TaskExecution } from "./api/tasks.ts";
import type { Pseudoterminal, Terminal, TerminalProfile } from "./api/terminal.ts";
import type { ExtensionContext, ProviderResult, ViewBadge, VSCodeApi } from "./api/types.ts";

/**
 * An activity bar entry, a tab along the panel's strip, or a pane of the secondary side bar.
 * `icon` names one of codelet's own, where VSCode takes an SVG path; the panel shows the title
 * alone, as VSCode's panel does, and asks for an icon anyway because VSCode's own contribution
 * point does.
 */
export interface ViewContainer {
  id: string;
  title: string;
  icon: IconName;
  /**
   * codelet-only, and where a container sits among its peers: lower is nearer the top of the
   * activity bar or the head of the panel's strip. A container that names no place keeps the
   * order the host read the manifests in, after every one that named one — VSCode's own
   * arrangement, where the built-ins carry an order the contribution point never offered an
   * extension and anything installed lands past them. Which is why the built-ins below are
   * numbered in tens and the rest of them are not: what a workbench always has reads the same
   * whatever order a host listed it in, and everything else is that host's own to arrange.
   */
  order?: number;
  /**
   * codelet-only, portable the way the other codelet keys are: the foot of the activity bar
   * rather than the stack down it — where the theme control already sits, and what belongs
   * there is what is about the workbench rather than about the files in it. Nothing to the
   * panel or the secondary side bar, whose strips have no far end to sit at.
   *
   * Narrow it says nothing: a tab bar is one row of equal shares, so the foot of a column is
   * the overflow menu instead.
   */
  end?: boolean;
}

export interface ViewContribution {
  id: string;
  name: string;
  /**
   * Rows, a document of the extension's own in a frame, or a component the workbench draws in
   * its own tree ({@link ViewComponent}). VSCode's own key; `tree` by default.
   *
   * `component` is the one value of it that is not VSCode's, and it is portable the way the
   * codelet-only keys below are: VSCode reads a `type` it does not know as rows, which is a
   * view its provider never fills rather than a manifest that fails to load.
   */
  type?: "tree" | "webview" | "component";
  /**
   * When this view is there at all, VSCode's context-key expression over the window's own keys
   * (see the host). Unwritten is always, which is every built-in here.
   *
   * A container is its views, so a container whose every view is `when`-ed away is no icon in
   * the activity bar and no tab along the panel's strip — VSCode's rule, and the reason this is
   * the key that hides chrome rather than a second one saying so.
   */
  when?: string;
  /**
   * codelet-only. VSCode ignores unknown manifest keys, so this stays portable.
   *
   * A box above the rows, narrowing them by whatever is typed into it. `focus` is for the view
   * that is the box rather than a view with one: it takes the keyboard on a phone as well,
   * where narrowing rows already showing would only cover them up. Search asks; Logs does not.
   */
  filter?: { placeholder?: string; focus?: boolean };
  /**
   * codelet-only too: a dropdown beside that box, for the narrowing a query cannot say — a
   * severity, a kind, whichever of a fixed few the rows are to be cut down to. The first
   * option is what it starts on, and is therefore the one that should mean "everything".
   */
  select?: { options: readonly { value: string; label: string }[] };
  /**
   * codelet-only, and portable the same way: what a `TreeItemLabel` highlights is a name in
   * this view rather than a match in it, so it is brought forward out of the row's muted text
   * rather than filled in like a match. Nothing is drawn round it — a view marking its names
   * writes the brackets itself, which is what keeps the label readable anywhere. The Logs
   * panel asks; Search does not, its highlight being the needle inside a line of code.
   */
  tagged?: boolean;
  /**
   * codelet-only, and portable the same way: a row whose `ThemeIcon` names a colour is drawn
   * in it, label and all, where VSCode colours the glyph alone. For a view whose rows are
   * severities rather than things — the Logs panel, where a line is what it is worth — and
   * the only place an error carrying frames under it can show what it is at all, a row with
   * something to unfold wearing a chevron in place of its glyph.
   */
  colored?: boolean;
}

/**
 * What fills a `type: "component"` view: a component the workbench mounts where it would have
 * mounted a frame. A real module rather than a document in a string — JSX, types shared with
 * the extension that owns it, the theme by context, and no `postMessage` between the two
 * halves of one view.
 *
 * Written structurally rather than as preact's own `ComponentType`, so this file names no
 * renderer: what an extension hands over is a function, and the tree it answers with is the
 * workbench's business. It takes no props — a view's own state is the extension's, which is
 * the thing that registered this.
 *
 * **Only where preact is one instance**, which is the design rather than a caveat. Today that
 * means an extension bundled with the workbench, or a build that resolves this package to source.
 * An extension carrying its own preact breaks hooks across the two, and a consumer installing
 * from npm has no say in it: preact is bundled inside `dist` rather than named by it, so
 * theirs is always a second copy. A `codelet/preact` subpath handing out this one is what
 * would open this to them (pithings/codelet#18).
 *
 * The other two costs are the same wherever it is drawn: a throw takes the tree down as far as
 * this view's own boundary, and a slow render is the workbench's frame rather than a frame of
 * its own. A webview pays neither, and stays what an extension written for any workbench uses.
 */
export type ViewComponent = () => unknown;

/**
 * The same thing before anything has activated ({@link Extension.components}), and the whole of
 * the difference: a static component is handed what a server has of the workbench, where a
 * registered one has `vscode` and never needed it.
 *
 * One member today, and the shape is what keeps it one thing to add to rather than a second API:
 * whatever a server can answer without activating goes here. A call rather than an array, read
 * in the render like every other seam in the workbench, so a pane that wants none of it costs
 * nothing to draw.
 */
export interface StaticView {
  /** Every extension the workbench was given, as `vscode.extensions.all` answers it — the
   * manifests being registered before anything is started, which is what makes a pane read off
   * them one a server can draw. `isActive` is false for all of them here, that being a page
   * load rather than an answer: a pane saying so would be saying every extension is stopped. */
  extensions(): readonly ExtensionInfo[];
}

/** What a `type: "component"` view is drawn with until its extension registers one. A
 * {@link ViewComponent} is one of these — the argument is there to be ignored. */
export type StaticViewComponent = (view: StaticView) => unknown;

/**
 * A component view as its extension holds it, and the whole of what a {@link ViewComponent}
 * cannot draw: `description` reads beside the container's heading and `badge` on its icon, both
 * outside the pane and both meaning what a `TreeView`'s and a `WebviewView`'s mean.
 *
 * `createComponentView` is what answers one and `registerComponentView` is the same
 * registration with nothing to write on — VSCode's own split between `createTreeView` and
 * `registerTreeDataProvider`, kept here for the same reason: a view with no chrome to say
 * should not have to hold an object to say none.
 *
 * `title` is absent for the reason it is absent on a `WebviewView` — a container carries the
 * heading — and `message` for the reason it is only a `TreeView`'s: it is the line above the
 * rows, and a component draws its own.
 */
export interface ComponentView {
  description?: string;
  badge?: ViewBadge | undefined;
  /** Empties the view — back to its welcome, if it has one — as the `Disposable` from
   * `registerComponentView` does, that being the same call. */
  dispose(): any;
}

/**
 * A tab showing a page somebody else is serving ({@link CodeletApi.window.createBrowserPanel}).
 * A `WebviewPanel` without the webview: there is no document to write and no `postMessage` to
 * write it through, the frame being a real cross-origin one rather than a string in a sandbox.
 *
 * `url` is read and written — a tab pointed somewhere else is the tab it always was — and
 * `reload` is the same address again, which is what a server that has just restarted needs and
 * what setting `url` to what it already holds deliberately will not do.
 */
export interface BrowserPanel {
  url: string;
  reload(): void;
  /** Select the tab, as a `WebviewPanel.reveal` does. */
  reveal(): void;
  /** Close it. The reader closing it is the same thing, and fires the event below. */
  dispose(): void;
  onDidDispose: Event<void>;
}

/**
 * How that frame is loaded ({@link CodeletApi.window.createBrowserPanel}).
 *
 * `credentialless` is the answer to the one thing a cross-origin isolated host breaks: a page
 * served with `Cross-Origin-Embedder-Policy` refuses to frame a document that carries none, so
 * an address nobody added the header to is a blank tab wherever the workbench is isolated (which
 * `codelet/extensions/bash` asks a host to be). The attribute lifts that — the frame
 * loads in a storage partition of its own, with no cookies of the site's carried into it.
 *
 * So it is opt-in and per panel rather than the default: a dev server is exactly the page that
 * would notice its own session gone, and it already sends the header that needs none of this.
 * Set it for somebody else's page that is only being read.
 */
export interface BrowserPanelOptions {
  credentialless?: boolean;
  /**
   * What the tab wears in place of the glyph its name would earn it — a page served somewhere
   * else has no extension to read and no language to be, so `.tsx` is the only thing the
   * fallback could say about it. One of codelet's own strokes, as a {@link ViewContainer}'s is,
   * or an address to draw instead: the page's own mark, which no set of strokes could carry.
   *
   * **An address is loaded as any other image is**, so a workbench on a cross-origin isolated
   * page (`codelet/extensions/bash` asks a host to be one) draws nothing for one that
   * carries neither `Cross-Origin-Resource-Policy` nor CORS headers of its own. A `data:` URI is
   * the way past that and is what a mark of a fixed size should be anyway — one fetch that never
   * happens, on a tab that is already opening a frame.
   */
  icon?: TabIcon;
}

/**
 * A tab the workbench fills with a {@link ViewComponent} of the extension's own rather than with
 * a frame ({@link CodeletApi.window.createComponentPanel}) — the editor area's twin of
 * `registerComponentView`, and a `WebviewPanel` with neither the webview nor the view type.
 *
 * `title` is read and written, as a panel's is, so whatever is drawn in the tab can rename it.
 * Everything else a `WebviewPanel` carries is about a document, and there is none here.
 */
export interface ComponentPanel {
  title: string;
  /** Select the tab, as a `WebviewPanel.reveal` does. */
  reveal(): void;
  /** Close it — the same end the reader closing the tab is, which fires the event below. */
  dispose(): void;
  onDidDispose: Event<void>;
}

/** What such a tab wears, and the whole of what one takes: a component tab is named rather than
 * filed, so the strip has no extension to read a glyph off and falls back on the plain page.
 * {@link BrowserPanelOptions.icon}'s three kinds exactly, and fixed at creation the same way. */
export interface ComponentPanelOptions {
  icon?: TabIcon;
}

/**
 * What a view shows while it has nothing to show: markdown, `[text](command:id)` for the
 * gestures out of it. A view stacks every welcome whose `when` holds, as VSCode's does, so
 * `when` is what one of several says it is for.
 *
 * `view` is the id a `contributes.views` declared, or `explorer` for the shell's own tree —
 * VSCode's id for it, which is what an extension written for VSCode names (see the host).
 * `enablement` is left out: it greys a welcome's buttons out rather than taking the welcome
 * away, and a button that is drawn and does nothing is worse than one that is not there.
 */
export interface ViewsWelcomeContribution {
  view: string;
  contents: string;
  /** VSCode's context-key expression, over the keys the host sets (see the host). Unwritten is
   * always. */
  when?: string;
  /** Where this one sits among the others, `group@order` as VSCode writes it. Ungrouped comes
   * after everything grouped, which is VSCode's own order for these. */
  group?: string;
}

/**
 * One row of a welcome section: a line the reader can take, and what it is about.
 *
 * `target` is the grammar a `viewsWelcome` writes a link in — `command:id` runs it, anything
 * else is a destination and opens away from the page — so the two halves of the screen read a
 * gesture the same way. A row with no target says something and is not taken, which is what a
 * change nobody can click on is.
 */
export interface WelcomeItem {
  label: string;
  /** Under the label and quieter: the sentence the row is about. */
  detail?: string;
  target?: string;
  /** One of codelet's own strokes, before the label. */
  icon?: IconName;
  /** At the far end of the row, quietest of the three: a date on a news row, a version on a
   * change. Nothing is parsed out of it — whatever it says is what it says. */
  note?: string;
}

/**
 * A column of the welcome screen — "What's New", "Recent", whatever an extension has to say
 * about itself while nothing is open ({@link ../../.agents/workbench/welcome.md}).
 *
 * codelet-only, portable the way `contributes.directories` is: VSCode ignores a manifest key it
 * does not know, and what it has instead is `contributes.walkthroughs`, a checklist of steps
 * with a media pane per step. This is the smaller half of that — rows, and no state about which
 * of them the reader has done, which is the part a page cannot honestly keep for them.
 *
 * Static, so the section is markup: its heading and whatever `items` the manifest wrote are
 * server-rendered without activating anything. {@link CodeletApi.window.registerWelcomeSection}
 * is the other half, for rows that had to be fetched — the same split
 * `contributes.views` and `registerTreeDataProvider` are written on.
 */
export interface WelcomeContribution {
  /** What a provider names to fill it. */
  id: string;
  title: string;
  /** VSCode's context-key expression, over the keys the host sets (see the host). Unwritten is
   * always. A section whose `when` is false is not a column at all. */
  when?: string;
  /** Where this column sits among the others, `group@order` as a `viewsWelcome` writes it.
   * Ungrouped comes after everything grouped. */
  group?: string;
  /** Rows the manifest already knows, which are the ones the server draws. */
  items?: WelcomeItem[];
}

/**
 * Rows for a section a manifest declared ({@link CodeletApi.window.registerWelcomeSection}) —
 * news off a feed, the files this extension knows were opened last, anything the manifest could
 * not have written down.
 *
 * Asked once at registration and again on every {@link onDidChangeItems}; what comes back
 * replaces the manifest's own rows rather than joining them, a provider that has an answer
 * being the better one. Answering `undefined` leaves the manifest's showing, which is what a
 * fetch that failed should do.
 */
export interface WelcomeProvider {
  items(): ProviderResult<readonly WelcomeItem[]>;
  onDidChangeItems?: Event<void>;
}

/**
 * One line at the foot of the welcome screen — a version, a link out, a sign-in
 * ({@link ../../.agents/workbench/welcome.md}). codelet-only, as {@link WelcomeContribution} is;
 * VSCode's own foot is chrome an extension cannot reach.
 *
 * Neither a {@link WelcomeItem} nor a section: a row is a label over a sentence with a note at
 * its far end, a section is a column of them, and this is one line among others on the last line
 * of the screen. Sharing either type would be fields that draw nothing here.
 */
export interface WelcomeFooterLine {
  text: string;
  /** `command:id?args` runs it, anything else is a destination and opens away from the page —
   * {@link WelcomeItem.target}'s grammar, read by the same parser. A line with no target says
   * something and is not taken. */
  target?: string;
  /** One of codelet's own strokes, before the text. */
  icon?: IconName;
}

/**
 * A `contributes.welcomeFooter` entry: one of those lines as a manifest declares it.
 *
 * Everything is optional, `text` included, and that is the point of the pair — a line with no
 * text is not drawn, which is how a manifest reserves the place for something only the page can
 * know ({@link CodeletApi.window.registerWelcomeFooter}) without the server writing a word it
 * would then have to take back. The same rule the columns keep, where a section with no rows is
 * no column in the markup.
 */
export interface WelcomeFooterContribution extends Partial<WelcomeFooterLine> {
  /** Only so a provider can name it, and only worth writing where one will. */
  id?: string;
  /** VSCode's context-key expression, over the keys the host sets (see the host). Unwritten is
   * always. */
  when?: string;
  /** Where this line sits among the others, `group@order` as a `viewsWelcome` writes it.
   * Ungrouped comes after everything grouped, and two of one group keep the order their
   * manifests were passed in. */
  group?: string;
}

/**
 * What the page knows and the manifest could not: the weight of what was downloaded, an account
 * that turned out to be signed in, a release that is newer than this one.
 *
 * Asked once at registration and again on every {@link onDidChangeLine}. What comes back replaces
 * the manifest's own text; `undefined` (or a throw, or a rejection) leaves it, and `null` takes
 * the line away — the answer a measurement that came out empty needs and a column never did,
 * a column with no rows being able to say the same thing by having none.
 */
export interface WelcomeFooterProvider {
  line(): ProviderResult<WelcomeFooterLine | null>;
  onDidChangeLine?: Event<void>;
}

/**
 * A file this extension shows itself, in place of the editor. Static like every other
 * contribution, which is the whole point of declaring it: the server knows a tab is a frame
 * rather than a document without activating anything, so the markup it writes is the one the
 * first client render agrees with.
 *
 * `priority` is left out — VSCode's `option` means "offered, not chosen", and what offers one
 * there is a menu of every editor registered for the file; here the first declaration that
 * matches wins and "Reopen Editor With…" is the way back to the text.
 */
export interface CustomEditorContribution {
  viewType: string;
  /** What the reader is offered it as, in "Reopen Editor With…". */
  displayName: string;
  selector: { filenamePattern: string }[];
}

/**
 * A command offered to the user, which is what puts it in the palette. One taking arguments
 * is not one of these — the palette knows the command, never what to hand it — so it stays
 * registered and undeclared, as VSCode's own internal commands do.
 */
export interface CommandContribution {
  command: string;
  title: string;
  /** Reads before the title, as VSCode's palette shows it: `Search: Find in Files`. */
  category?: string;
  /** What a menu draws it as. One of codelet's own strokes, where VSCode takes an SVG path. */
  icon?: IconName;
}

/**
 * A command put somewhere the reader can reach it without the palette. VSCode has a menu per
 * place; codelet draws twelve — `editor/title`, the buttons at the right of the tab bar,
 * `editor/tab`, the buttons inside a tab itself, `view/title`, the buttons a view carries over
 * its own rows, and the four context menus,
 * `explorer/context` under a tree row's own three, `view/item/context` under a contributed
 * tree's row, `editor/title/context` under a tab's, and `editor/context` under the document's
 * own cut, copy and paste — and the four a source control has, `scm/title` over its heading,
 * `scm/inputBox` beside its commit box, `scm/resourceGroup/context` on a group and
 * `scm/resourceState/context` on a row — plus `globalActivity`, the gear at the foot of the
 * activity bar, and `commandPalette`, which draws nothing and is read for what it takes out
 * ({@link ./host.ts | ExtensionHost.commands}). An item contributed anywhere else is a row
 * nothing here would draw.
 *
 * `globalActivity` is the one place about the workbench rather than about anything in it: no
 * resource, nothing handed to the command, and only the window's own keys for a `when` to read
 * ({@link ./host.ts | ExtensionHost.manageActions}). It is where VSCode keeps Settings, and
 * what a preference of the reader's rather than the project's is reached through here too. It
 * splits the way every other place does, which VSCode has nowhere to draw: an item in the
 * `navigation` group with an `icon` is an item of the bar itself, above the accounts and the
 * gear ({@link ./host.ts | ExtensionHost.manageButtons}), and everything else is a row behind
 * the gear. A glyph is what makes a button here, a bar this narrow having no room for a word,
 * so an item that declared none stays a row whatever group it named.
 *
 * `editor/tab` is the one place VSCode does not have, and the one read against a tab that need
 * not be showing: an item lands in every tab of the strip whose resource its `when` holds of,
 * and is handed that tab's `Uri` — the same keys and the same argument a right-click on it
 * gets, drawn as a button instead of a row. A tab an extension opened for itself has no
 * resource and is matched as the bar matches one, on `activeWebviewPanelId`, and the command is
 * handed the `WebviewPanel` rather than a `Uri`: what a button here is about is the tab it is
 * in, so two previews open are two buttons over their own page. There is no `…` inside a tab,
 * so `group` orders the icons and nothing overflows
 * ({@link ./host.ts | ExtensionHost.tabButtons}).
 *
 * The four `scm/*` places are the one set drawn by an extension rather than by the chrome: the
 * pane is a `type: "component"` view, so it reads them through
 * {@link CodeletApi.scm | codelet.scm.actions} and draws them itself. What their `when` is
 * written against is VSCode's own four keys — `scmProvider`, `scmResourceGroup`,
 * `scmResourceGroupState` and `scmResourceState`.
 *
 * `when` is VSCode's own context-key expression, over the handful of keys a workbench with
 * one editor can set (see the host). A `view/title` item is written against `view` alone, as
 * VSCode's own are — `view == logs.output` — that being the whole of what a view is; a context
 * menu's against the resource that was clicked, and it is handed that resource's `Uri` when it
 * runs, which is what lets one command answer a button over the file showing, a tab that is
 * not the one showing, and a file that was never opened. `view/item/context` is the one whose
 * row may stand for no file: `viewItem` is the `contextValue` its provider gave the item, and
 * what a command run from it is handed is the element itself rather than a `Uri`, that being
 * what VSCode hands one too. `editor/context` is the one whose resource is the file showing,
 * so it sets `editorLangId` as `editor/title` does, and a command run from it reads where the
 * caret is off `window.activeTextEditor` — the right-click put it under the pointer first.
 * `alt` is left out: it names the command a held Alt runs instead, and one button that does
 * two things is chrome codelet does not have.
 */
export type MenuContribution = {
  /** In a title bar `navigation` is the buttons themselves and any other group is the `…` at
   * the end of them, VSCode's own overflow; in a context menu every group renders and the name
   * is what sorts them. `group@order` orders within one either way. */
  group?: string;
  when?: string;
  /** Whether the item is *on*, where `when` is whether it is there at all: VSCode's own second
   * expression, read against the same keys and in the same render. The activity bar is the one
   * place here with a mark to make of it — a `globalActivity` button whose `toggled` holds is
   * saying that what it opens is what the shell is already showing, so it wears the mark a
   * container showing its pane does ({@link ./host.ts | ExtensionHost.manageButtons}). Nowhere
   * else reads it: a button in a title bar is about the file under it and is never a place. */
  toggled?: string;
} & (
  | { command: string; submenu?: never }
  /** A {@link SubmenuContribution} put in this place rather than a command: a row that opens
   * rows of its own, and in a title bar a button that does. Never both, as VSCode's own item
   * is never both — there is nothing for a click on a submenu to run. */
  | { submenu: string; command?: never }
);

/**
 * A group of items under one name, for a place where one item is to open several
 * ({@link MenuContribution}) — VSCode's own `contributes.submenus`, and the only way an
 * extension gets a menu out of a button it contributed.
 *
 * What goes in it is `contributes.menus` again, under this `id` rather than under one of the
 * places the workbench draws: a submenu is a place a manifest names for itself, which is what
 * lets a second extension put something in one the first declared. Groups and `when`s inside it
 * mean what they mean anywhere, and a submenu whose every item was filtered out is left out
 * rather than drawn as a door to an empty box.
 *
 * `icon` is what a title bar draws it as, the label being the tooltip there and the row
 * everywhere else. Submenus may hold submenus; one holding itself is dropped where it comes
 * round again.
 */
export interface SubmenuContribution {
  id: string;
  label: string;
  icon?: IconName;
}

/**
 * One row of a submenu that no manifest could have written
 * ({@link CodeletApi.window.registerMenuItems}): everything a `contributes.menus` item is, with
 * the call it runs in place of the id of a command — there being no command to register for a
 * row whose existence is only known while the workbench is running.
 */
export interface MenuRow {
  label: string;
  icon?: IconName;
  /** As a manifest's, and read the same way: the rule a menu draws is the group changing. */
  group?: string;
  run(): void;
}

/**
 * A shell "New Terminal" can open, declared here and answered by the
 * `window.registerTerminalProfileProvider` this extension registers for the same `id`. VSCode's
 * own contribution point, and what makes a shell something an extension brings rather than
 * something the terminal has to know about: `codelet/extensions/bash` is one of these
 * and the terminal it opens in has never heard of it.
 *
 * VSCode's `icon` is left out — its terminal draws one on the tab and codelet's writes the
 * title, so there is nowhere for one to go.
 */
export interface TerminalProfileContribution {
  id: string;
  title: string;
}







/** The `package.json` subset codelet reads, shaped so it can be lifted into a real one. */
export interface ExtensionManifest {
  name: string;
  /** VSCode's own key: what a reader is shown in place of `name`, which is an id. */
  displayName?: string;
  /** One line saying what it is, under its name in the Extensions view. */
  description?: string;
  /**
   * An image for it, wherever one is drawn beside its name — the Extensions view is the only
   * place today.
   *
   * A URL, where VSCode names a file inside the package: codelet's extensions are modules
   * rather than archives, so there is nothing here to name a path into. Nothing fetches one
   * that is never drawn, and a workbench whose page cannot reach it shows the name alone —
   * which is why the built-ins can name a CDN (iconify) without a host having to serve
   * anything.
   */
  icon?: string;
  /** npm's key, and the one gesture on a card: where this is written up. */
  homepage?: string;
  /**
   * codelet-only, portable the way `contributes.directories` is — VSCode ignores a manifest key
   * it does not know: which tree this extension reads and writes while another workspace is
   * open over the reader's own ({@link ../workbench/workspace.ts}).
   *
   * `showing` is the default and what a tool wants — Search searches what the reader is looking
   * at, a terminal runs in it, a preview previews out of it. `home` is for an extension that is
   * the reason a tree holds what it holds: `codelet/extensions/remote` mirrors the reader's own
   * workspace to a server and must go on mirroring exactly that one, whatever is showing over
   * it, or a visitor's files would be written to somebody's disk.
   *
   * It decides `workspace.fs`, `findFiles`, `openTextDocument`, the document events and every
   * `createFileSystemWatcher` — the whole of what an extension can see a file through.
   */
  workspace?: "showing" | "home";
  contributes?: {
    /**
     * The activity bar down the side and the panel across the foot — VSCode's own two — and
     * the secondary side bar down the other edge, which is codelet's third.
     *
     * `secondary` is portable the way `filter` and `tagged` are: VSCode ignores a manifest key
     * it does not know, so an extension declaring one there contributes nothing rather than
     * failing to load. It is a place of its own rather than a flag on `activitybar` because
     * what belongs here is what has to be read *beside* the editor rather than instead of the
     * tree — a conversation about the file being read is the case that asked for it.
     */
    viewsContainers?: {
      activitybar?: ViewContainer[];
      panel?: ViewContainer[];
      secondary?: ViewContainer[];
    };
    /** Keyed by container id, whichever of the three it was declared in. */
    views?: Record<string, ViewContribution[]>;
    viewsWelcome?: ViewsWelcomeContribution[];
    /** codelet-only: columns of the welcome screen ({@link WelcomeContribution}), which is the
     * other thing a workbench with nothing open has to say. */
    welcome?: WelcomeContribution[];
    /** codelet-only: lines at the foot of that screen ({@link WelcomeFooterContribution}), under
     * the columns and the deck. Drawn only where the columns are — a foot alone is a line
     * floating in an empty pane. */
    welcomeFooter?: WelcomeFooterContribution[];
    /**
     * Languages the workbench did not already know — VSCode's own key, and the one
     * contribution that is read rather than drawn: what it adds is an id, the names that
     * resolve to it and the label those are shown under
     * ({@link ./api/languages.ts | LanguageContribution}).
     *
     * A manifest naming a language that is already here adds its names to that one rather
     * than declaring a second: what a file is called is a list and the id is not.
     */
    languages?: LanguageContribution[];
    /** Files this extension shows in a frame of its own rather than as text. */
    customEditors?: CustomEditorContribution[];
    commands?: CommandContribution[];
    /** Keyed by the place, as VSCode keys it. `editor/title`, `editor/tab`, `view/title`,
     * `explorer/context`, `view/item/context`, `editor/title/context`, `editor/context`,
     * `globalActivity` and the four `scm/*` are the twelve places codelet draws, and
     * `commandPalette` the one it reads without drawing. Any other key is the rows of a
     * {@link SubmenuContribution} by that id — a place a manifest named for itself. */
    menus?: Record<string, MenuContribution[]>;
    /** Groups of the above under one name, for a place where one item opens several. */
    submenus?: SubmenuContribution[];
    /** Shells this extension can open, which is how one reaches a terminal it knows nothing of. */
    terminal?: { profiles?: TerminalProfileContribution[] };
    /**
     * The settings this extension reads, and what they are when nobody has said
     * ({@link ./api/configuration.ts | ConfigurationContribution}) — VSCode's own key, read
     * with the rest of the static contributions rather than at activation: a default is what a
     * key means to whoever reads it, and a stopped extension's still means that.
     */
    configuration?: ConfigurationContribution | ConfigurationContribution[];
    /**
     * codelet-only, portable the way `filter` and `tagged` are: directories that are in the
     * tree before anything has filled them, made empty if nothing is there already.
     *
     * For an extension whose contents arrive over a connection: the manifest is the only half
     * of one a server render ever reads, so a mount is a folded row from the first paint
     * rather than a tree that appears once something has answered.
     */
    directories?: readonly string[];
  };
}

/**
 * An extension as another extension sees it — VSCode's own `Extension` under another name,
 * codelet's `Extension` being the definition object and one namespace holding both. `exports`
 * and `activate()` are left out: nothing here activates lazily, so there is no second start to
 * offer and no value an activation could have returned.
 */
export interface ExtensionInfo {
  /** VSCode's is `publisher.name`; codelet has no publisher, so it is the manifest's. */
  readonly id: string;
  readonly isActive: boolean;
  /** The manifest, that being the part of a `package.json` codelet ever holds. */
  readonly packageJSON: ExtensionManifest;
}

/** The filter box a view contributed, as its extension reads it. */
export interface ViewFilter {
  readonly value: string;
  readonly onDidChange: Event<string>;
}

/** The dropdown beside it, which is the same two things: what it is on, and when that moved. */
export type ViewSelect = ViewFilter;

/**
 * One terminal an extension made with `window.createTerminal` and holds the far end of, as the
 * terminal extension is handed it. The pty is the maker's and already running — the tab is a
 * second reader of it and never its opener, which is why nothing here opens one.
 */
export interface TerminalRegistration {
  readonly id: string;
  /** Read rather than held: a pty that says `onDidChangeName` renames its terminal. */
  readonly name: string;
  /**
   * Everything typed into it goes through this rather than through the pty the maker passed —
   * one hop, and the only place `Terminal.state.isInteractedWith` could be told. Everything
   * else on it is the maker's own, forwarded.
   */
  readonly pty: Pseudoterminal;
  /** The reader closed the tab: the pty is closed and the extension that made it hears
   * `window.onDidCloseTerminal`. The same end `Terminal.dispose()` is, and told apart from it
   * only by the `reason` on the `exitStatus` the maker then reads. */
  dispose(): void;
}

/**
 * One tab the terminal is showing, whatever opened it — a profile's shell, one the host handed
 * it, or a terminal another extension made — for an extension that has to be a second reader of
 * a terminal it did not open. `codelet/extensions/live` is the case: a shell shared over a
 * session is the sharer's own tab, and a second one started beside it would be a reader watching
 * a shell nobody is typing in.
 *
 * The pty belongs to whoever opened it, so a reader of one does what a tab does — `onDidWrite`
 * and `handleInput` — and never `open`, `close` or `setDimensions`: those are the opener's, and
 * one called from here would resize or end a shell somebody else is working in.
 */
export interface TerminalTab {
  readonly id: string;
  readonly title: string;
  readonly pty: Pseudoterminal;
  /** What it has written so far, capped as the tab's own redraw is: a reader arriving in the
   * middle gets the screen rather than the next keystroke. */
  buffer(): string;
}

/**
 * A tab in the editor area with a shell in it rather than a document — what
 * `workbench.action.createTerminalEditor` opens and `workbench.action.terminal.moveToEditor`
 * moves one into ({@link CodeletApi.terminal.editor}), the pane's own strip drawing it beside
 * the files.
 *
 * A {@link ComponentPanel} and nothing more — the tab is filled by a {@link ViewComponent} in
 * the workbench's own tree, xterm needing a real element rather than a document in a string
 * ({@link ./terminal/screen.ts}), and `title` is read and written, so a shell that renames
 * itself renames the tab. The name is kept because the tab is not the same thing: this one is
 * what `window.tabGroups` answers `TabInputTerminal` for.
 */
export type TerminalEditor = ComponentPanel;

/**
 * How a command is run and what a caller wants to know about it, where a shell can say more
 * than a screen can ({@link ShellRun}).
 */
export interface ShellRunOptions {
  /**
   * How long it may take, in milliseconds, and no limit at all where nothing says. A policy rather
   * than a protocol: the caller knows whether a minute is a hung shell (a model waiting on an
   * answer) or an ordinary build (a task the reader is watching), and nothing here could.
   *
   * **Not a runner's to implement.** It is one wrapper over every kind of shell
   * ({@link ../shell.ts}), and what reaches a runner when it expires is {@link signal}.
   */
  timeout?: number;
  /** The reader stopping it — a chat's Stop button, a tab's `^C`. What that means is the shell's
   * own: an interrupt where there is one, a request dropped where there is not. */
  signal?: AbortSignal;
  /**
   * What it has written, as it writes it, in the pieces it arrives in — which is the only way
   * through for a command still running, and what a caller watching an `npm install` reads.
   *
   * A screen's view rather than a stream's: both of {@link ShellResult}'s as they interleave,
   * which is what the tab beside it is showing. The pieces concatenate to the whole of it, so a
   * caller streams them or reads the result and never both.
   */
  wrote?(chunk: string): void;
}

/** What a command left behind. */
export interface ShellResult {
  stdout: string;
  /**
   * What went to stderr, and **empty where the shell has one stream rather than two** — a pty
   * is a screen, so a command's two streams reach it already merged and everything is
   * {@link stdout}. Empty is therefore not the same news as a command that wrote nothing there.
   */
  stderr: string;
  /** How it went, and `undefined` where the shell never said — a scraped pty that fell quiet at
   * a prompt without reporting. `0` would be the one answer that is a lie. */
  exitCode: number | undefined;
}

/**
 * A shell held open, and the seam everything that runs a command line is written against: one
 * session, many commands, its `cd` and its `export` worth as much as a reader's.
 *
 * **Where the shell can answer exactly, it does** — a real exit code, the two streams apart,
 * nothing scraped off a screen. Where it cannot, the same interface is built out of its pty by
 * typing an end marker onto every line ({@link ../shell.ts}), so nothing above here learns which
 * of the two it got. That is the whole point of the interface: `codelet/extensions/pi-agent` and
 * `codelet/extensions/npm` run a line the same way over a shell in the page, a shell on a
 * machine, and a shell at the end of a socket.
 */
export interface ShellRun {
  /**
   * The tab's face of it, where this session has one — a shell whose commands run somewhere with
   * no screen has none, and a caller that needs a tab draws one over {@link run} instead.
   *
   * Whatever protocol {@link run} writes into the shell is taken back out of this, so what a
   * reader watches is the shell they would have opened themselves.
   */
  readonly pty?: Pseudoterminal;
  /** Whether it is in the middle of one already. A busy shell is the healthiest thing there is,
   * so this is readable rather than only throwing. */
  readonly busy: boolean;
  run(line: string, how?: ShellRunOptions): Promise<ShellResult>;
  close(): void;
}

/**
 * The producing half: an extension saying that the shell it contributes can run a command line
 * and report on it, rather than only draw one.
 *
 * Registered against the id of a `contributes.terminal.profiles` entry, so a shell is one thing
 * with two faces rather than two registrations a host has to keep in step. Both halves of this
 * are codelet's — unlike {@link CodeletApi.terminal.profiles}, whose producing half is
 * `vscode.window`'s — because VSCode has no API for one: its own shell integration is a script
 * injected into an rc file, which is a thing no extension provides and no page has.
 */
export interface ShellRunner {
  /**
   * A session, opened. `cwd` is where it should start, for a caller that has a directory in mind
   * rather than a `cd` to type.
   *
   * **Opened means ready**, and a shell in a page is rarely either the moment it is asked for — an
   * interpreter off a CDN, a machine to boot. Whatever that takes belongs in here rather than in
   * the first {@link ShellRun.run}: a caller has no screen to watch a shell start in, so what it
   * would see is a shell reporting itself {@link ShellRun.busy | busy}, which is a different thing
   * and refuses the very first question of a conversation.
   */
  open(how?: { cwd?: string }): PromiseLike<ShellRun>;
}

/** One of those, as whoever runs a command line is handed it. */
export interface ShellRunnerRegistration extends ShellRunner {
  /** The `contributes.terminal.profiles` id this runs, which is how it is paired with the shell
   * a reader would have opened. */
  readonly profile: string;
  /** Which extension brought it. */
  readonly extension: string;
}

/** One declared shell and the provider that answers for it, as the terminal is handed it. */
export interface TerminalProfileRegistration extends TerminalProfileContribution {
  /** Which extension brought it, so a menu of several can say. */
  readonly extension: string;
  /** Asked once per tab, and answering with nothing is a provider declining to open one. */
  provide(): PromiseLike<TerminalProfile | undefined>;
}

/**
 * One source control an extension registered, as whoever draws them is handed it: VSCode's own
 * object ({@link ./api/scm.ts}) with the one thing VSCode's workbench never has to be told —
 * its groups, in the order they were created.
 *
 * An intersection rather than a wrapper, so a pane reads `control.label` and `control.groups`
 * off one object; `SourceControl` itself stays exactly VSCode's, which is what `compat.ts`
 * holds it to.
 */
export type SourceControlRegistration = SourceControl & {
  readonly groups: readonly SourceControlResourceGroup[];
};

/**
 * Where a gesture was contributed, by the `contributes.menus` place it was written under:
 * `scm/title` over a source control's own heading, `scm/inputBox` beside its commit box,
 * `scm/resourceGroup/context` on a group's heading and `scm/resourceState/context` on a row.
 * VSCode's own four places, named by their last meaningful word.
 */
export type ScmMenu = "title" | "inputBox" | "resourceGroup" | "resourceState";

/**
 * One of those items, resolved: what it says, what it looks like, and what running it does.
 * A `run()` rather than a command id because the argument is the half a caller could not
 * supply — VSCode hands an `scm/resourceState/context` command the resource state it was drawn
 * on, and the host is what knows which object that is.
 */
export interface SourceControlAction {
  /** The command's own `title`, as every other contributed menu draws one. */
  readonly title: string;
  /** Its `icon`, where the declaration named one. Without one the title is the button. */
  readonly icon?: IconName;
  /** Which group it was contributed to, for a menu drawing a rule where one ends. */
  readonly group?: string;
  run(): void;
}










/**
 * Where in the shell a window is asked ({@link CodeletApi.window.floatEditor}), the share of it
 * being the workbench's ({@link ../workbench/components/FloatingWindow.tsx | placeFloatIn}) — an
 * extension says where it wants to be looked at, never how many pixels of somebody else's page
 * it may have.
 *
 * An edge — `"left"`, `"right"` or `"bottom"` — is the window *snapped* to that half, exactly
 * where a reader's own drag into the edge would put it
 * ({@link ../workbench/components/FloatingWindow.tsx | snapAt}): half the editor's ground rather
 * than a share of the shell, and the pane keeps the other half instead of being covered over. What
 * to ask for when the window is looked at *beside* the file for as long as the file is open — a
 * preview of it, or the page it serves — since nothing of the file is hidden by it.
 *
 * A corner is the other way to be looked at beside something: a box floating over the pane, held
 * clear of the columns being typed in rather than tiled with them. `"center"` is the third kind —
 * a window read *in* rather than glanced at, which is most of the shell and over the middle of it,
 * and which says the reader has stopped writing for as long as it is up.
 */
export type FloatSpot =
  | "left"
  | "right"
  | "bottom"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "center";

/** A workspace an extension opened, as it holds it: the way to close it, and its id for the
 * one call that has to name a tree rather than be in one. */
export interface WorkspaceHandle {
  readonly id: string;
  /** Closes it and puts the reader back in whatever was under it. Twice is once. */
  dispose(): void;
}

/**
 * What is done about a port the moment it comes up, and the registry's answer rather than the
 * producer's ({@link CodeletApi.ports}) — so the heuristic is written once and a per-port
 * setting later is a change in one file rather than in every producer.
 *
 * `preview` is a port the reader chose: four digits, a dev server they started and want to look
 * at. `silent` is five and over — an HMR socket, an inspector, a test runner's ipc — which is
 * what a tool picks when it did not want to be looked at. Both are listed either way; the
 * difference is only whether anything is thrown to the front for it.
 */
export type PortOpen = "preview" | "silent";

/** A port as its producer offers one ({@link CodeletApi.ports | ports.register}). Everything
 * about where it is, and the two gestures only whoever opened it could answer. */
export interface PortRegistration {
  /** The number the server is listening on, as the command that started it printed. */
  port: number;
  /**
   * Where it is actually reachable, which is not always `localhost:<port>`: a WebContainer's own
   * address is a URL of the machine's ({@link ../extensions/bash/container/ports.ts}), and a
   * remote host's is wherever it tunnelled it to.
   */
  address: string;
  /** Whose it is, where more than one thing could be publishing ports — the machine's name, a
   * guest's. Nothing is the pane drawing the number alone. */
  label?: string;
  /**
   * Look at it, the producer's own way: a browser panel, a window snapped beside the file that
   * started it, a real tab. Absent is a port that can be reached and not shown, and a pane
   * offers no way in for one rather than one that does nothing.
   */
  show?(): void;
  /**
   * End the server, where its producer can. Absent for most of them — a port event names an
   * address and not a process, so nothing can honestly claim to stop what it did not start —
   * and a pane draws the gesture only where one was given.
   */
  stop?(): void;
}

/**
 * One running server, as the registry holds it: what was registered, with the policy worked out
 * and the way to withdraw it.
 *
 * The four writable members repaint whoever is drawing them, as a source control's do
 * ({@link ./api/scm.ts}): a dev server that came back at another address is `port.address = …`
 * and nothing else to call.
 */
export interface Port extends PortRegistration {
  readonly port: number;
  /** The registry's, from the number ({@link PortOpen}). Read back by the producer to decide
   * whether to throw a window up, which is what keeps that decision out of every producer. */
  readonly open: PortOpen;
  /** It has gone. Twice is once, and a producer that re-registers the same number is a server
   * that came back rather than a second one beside it. */
  dispose(): void;
}

/** The non-portable half, kept apart so every call VSCode could not answer is visible. */
export interface CodeletApi {
  window: {
    /**
     * Fill a `type: "component"` view with a {@link ViewComponent}: the workbench draws it in
     * its own tree, where it would have mounted the frame.
     *
     * Never on the `vscode` namespace, which is the whole reason it is over here. VSCode's
     * frame boundary is there because its extension host is another process and an iframe is
     * the only thing that crosses one; nothing crosses here, so the divergence is real and is
     * visible at the call site rather than hidden in a member the real namespace also has.
     *
     * Disposing it empties the view — back to its welcome, if it has one — and registering a
     * second component for one view replaces the first.
     */
    /**
     * Fill out a submenu of this extension's own with rows only it can know
     * ({@link SubmenuContribution}, {@link MenuRow}) — asked each time the menu opens, and
     * appended after whatever the manifest already put there.
     *
     * **The half a manifest cannot write.** `contributes.menus` is read once, when an extension
     * is installed, which is what lets a server render a button before anything has activated.
     * A list that changes while the page is open cannot be in it — the shells there are to
     * open, say, which come and go as extensions are started and stopped. So the *button* stays
     * a contribution and only its rows are asked for.
     *
     * No VSCode half, and it could not have one: there the workbench itself holds the lists a
     * menu like this would be built from, so its own terminal dropdown is chrome rather than
     * anything an extension asks for. Here the extension is the one holding them.
     *
     * Naming a submenu no manifest declared registers nothing and answers a `Disposable` all
     * the same, as a provider for a view that was never contributed does. A second
     * registration for one id replaces the first; disposing leaves the manifest's own rows.
     */
    registerMenuItems(submenuId: string, items: () => readonly MenuRow[]): Disposable;
    registerComponentView(viewId: string, component: ViewComponent): Disposable;
    /**
     * The same registration, holding on to the chrome around it ({@link ComponentView}): the
     * pane's own `description` and `badge`, which the workbench draws outside the component and
     * neither `type: "component"` nor a function taking no props could ever say.
     *
     * VSCode's split between `registerTreeDataProvider` and `createTreeView`, which codelet
     * already mirrors for trees — a caller with nothing to write beside the heading goes on
     * calling the register half and holds a `Disposable`.
     */
    createComponentView(viewId: string, component: ViewComponent): ComponentView;
    /**
     * Draw a list of places: everywhere a name is used, which is the one language gesture whose
     * answer is not somewhere to go. The workbench asks a `ReferenceProvider` and this is who
     * is handed what came back — `codelet/extensions/search` is the view already shaped like
     * that answer, and a workbench carrying nothing that registers here has the row out of the
     * document's menu rather than a gesture that silently does nothing.
     *
     * No VSCode half in either direction: there, the peek widget is the workbench's own and
     * there is nothing an extension could register to stand in for it. The last registration
     * wins, two views drawing the same list being a reader looking at one of them.
     */
    registerLocationsView(
      show: (title: string, locations: readonly Location[]) => void,
    ): Disposable;
    /**
     * A tab over a page served somewhere else — a dev server in the reader's own page
     * (`codelet/extensions/bash`), a preview of something deployed — as a real frame
     * pointed at the address rather than a document an extension wrote.
     *
     * No VSCode half, and it could not have one: there, a webview is same-origin with the
     * workbench and an extension puts its own `<iframe>` inside the document it writes, which
     * is how the Simple Browser is built. A webview here is sandboxed without
     * `allow-same-origin` ({@link ../../.agents/extensions/views.md}) and a nested frame
     * inherits that, so a page opened inside one would run in an opaque origin with its
     * storage and its cookies refused — a dev server that half works. So the frame is the
     * workbench's own, outside the sandbox, and this is what asks for one.
     *
     * What the extension gives up by that is everything a webview's boundary carried: the page
     * is another origin, so there is no `postMessage` either way, no theme to inherit and
     * nothing of the document to read. A tab, an address, and a bar with the reload and the way
     * out to a real browser tab on it.
     *
     * Closed by `dispose`, by the reader closing the tab, or by the extension being stopped.
     */
    createBrowserPanel(url: string, title: string, options?: BrowserPanelOptions): BrowserPanel;
    /**
     * A tab filled by a {@link ViewComponent} rather than by a frame — `registerComponentView`'s
     * twin in the editor area, and the way anything of an extension's own is *floated out* into a
     * window ({@link floatEditor}): a window over the shell holds tabs, and a view holds still in
     * the container its manifest put it in.
     *
     * No VSCode half, for the reason no component view has one: the frame boundary there is a
     * process boundary, and nothing crosses here. Same three costs as a view — one preact
     * instance ({@link ViewComponent}), a throw bounded by the tab rather than by the workbench,
     * and a slow render being the workbench's own frame — which is why a `WebviewPanel` stays
     * what an extension written for any workbench opens.
     *
     * `window.tabGroups` calls it a `TabInputWebview`, that being the nearest true thing about a
     * tab an extension opened and fills itself; `codelet.terminal.editor` is the one component
     * tab that says something else, a shell having a name of VSCode's own.
     *
     * The component is mounted while the tab is the one showing in its pane and unmounted when
     * it is not, as a view's is — a mount point rather than a thing kept, so whatever has to
     * outlive a click elsewhere is held by the caller. Closed by `dispose`, by the reader closing
     * the tab, or by the extension being stopped.
     */
    createComponentPanel(
      title: string,
      component: ViewComponent,
      options?: ComponentPanelOptions,
    ): ComponentPanel;
    /**
     * Take the tab showing out into a window over the shell, snapped to an edge of the editor or
     * floating somewhere named on it ({@link FloatSpot}) —
     * `workbench.action.moveEditorToNewWindow` for a caller that has somewhere in mind.
     *
     * The VSCode half is that command and stays exactly it: a window there is a real browser
     * window and its geometry is the operating system's, so a placement argument is a thing
     * that could only mean something here. Which is why it is over on this namespace rather
     * than smuggled in as an argument the real command has never taken.
     *
     * A no-op where there is nowhere to put a window — the narrow shell, which shows one thing
     * at a time — as the command itself is.
     */
    floatEditor(spot: FloatSpot): void;
    /**
     * Fill a `contributes.welcome` column with rows that had to be fetched
     * ({@link WelcomeProvider}) — the dynamic half of a section whose heading is already
     * markup.
     *
     * No VSCode half: its walkthroughs are static and their one moving part is which steps are
     * done, which is state a page cannot honestly keep. Naming a section no manifest declared
     * registers nothing and answers a `Disposable` all the same, as a provider for a view that
     * was never contributed does — an extension is not the thing that knows whether the
     * workbench it landed in carries the other half.
     *
     * Disposing it puts the manifest's own rows back. A second registration for one section
     * replaces the first.
     */
    registerWelcomeSection(sectionId: string, provider: WelcomeProvider): Disposable;
    /**
     * Fill a `contributes.welcomeFooter` line the manifest left to the page
     * ({@link WelcomeFooterProvider}) — how heavy this page turned out to be, which is a thing
     * only the browser that loaded it can say.
     *
     * The same shape as the section above, one line rather than a column: naming an id no
     * manifest declared registers nothing and answers a `Disposable` all the same, a second
     * registration for one id replaces the first, and disposing puts the manifest's own text
     * back — which for a line that had none is no line at all.
     */
    registerWelcomeFooter(itemId: string, provider: WelcomeFooterProvider): Disposable;
    /**
     * What a file wears beside its name, which is what a `FileDecorationProvider` answered for
     * that path — the reading half of `window.registerFileDecorationProvider`, and the same
     * call the explorer's own rows make ({@link ../workbench/components/decoration.ts}).
     *
     * The badge is the point of it. A letter or two is how VSCode says what happened to a file
     * in every list it draws one in, the Source Control pane among them
     * ({@link ../../.agents/extensions/scm.md}) — and a `SourceControlResourceState` carries no
     * badge of its own there or here, because the decoration is the file's rather than the
     * row's. So a pane drawing rows of files is handed the same answer the tree beside it has.
     *
     * Synchronous, since a row renders that way: a provider that answered with a promise leaves
     * the row plain until it settles, and {@link onDidChangeFileDecorations} is when to ask
     * again. A directory takes the colour of a decoration under it that asked to propagate, and
     * never a badge.
     */
    decorationOf(path: string): FileDecoration | undefined;
    /** Anything above moved — one landed, one went, or a provider registered. */
    onDidChangeFileDecorations: Event<void>;
  };
  views: {
    filter(viewId: string): ViewFilter | undefined;
    /** Present only for a view whose manifest declared one, as `filter` is. */
    select(viewId: string): ViewSelect | undefined;
  };
  workspace: {
    /**
     * A directory the reader has just unfolded in the explorer. What a tree filled a level at
     * a time needs, and the one thing VSCode has no API for either — its explorer is chrome
     * no extension can reach, and `workspace.fs` says nothing about who is looking at what.
     */
    onDidExpandDirectory: Event<string>;
    /**
     * `saved: false` is the unsaved dot put on by hand, and what an extension that saves
     * somewhere else owes the reader: the workbench's own save has already written the tree
     * and dropped the dot by the time a push of it fails, and leaving the file looking saved
     * when the only copy of it is this tree is the one thing worse than the failure.
     *
     * `saved: true` takes that mark off again. It does **not** reach the reader's unsaved text:
     * a file being typed in is unsaved because there is a buffer over it, which is theirs to
     * save or to discard and nobody else's to declare gone.
     *
     * Writing a file no longer needs this at all. `workspace.fs` is where the tree lives and
     * the tree is where a saved file lives, so an extension filling one raises no dot to clear.
     */
    markSaved(path: string, saved?: boolean): void;
    /**
     * That file cannot be written where it really lives, so the editor stops taking edits to
     * it and the tab and the footer say why. An input concern and nothing more: the tree goes
     * on holding whatever it holds, and `workspace.fs` still writes it — which is how a
     * readonly file gets its text in the first place.
     *
     * VSCode's `FilePermission.Readonly` is a `FileStat`'s, and a `FileStat` is a
     * `FileSystemProvider`'s answer about a document of its own; these are `file:` paths in
     * the workbench's own tree, which is why the real namespace has nothing to say here.
     */
    setReadonly(path: string, readonly: boolean): void;
    /**
     * A tree of this extension's own, shown in place of the reader's until it is closed
     * ({@link ../workbench/workspace.ts}). Empty when it opens, and the extension's whole way
     * into it is the `vscode.workspace` it already holds: `fs`, the watchers and the document
     * events all speak the workspace that is showing, so an extension that opens one is by
     * that fact writing into it and reading nothing else — unless its manifest pinned it home.
     *
     * VSCode's own model here is multi-root, where every folder is in the workspace at once and
     * a `Uri` says which; this is a stack instead, so a path stays a file's whole identity.
     * Nothing is lost from the tree underneath, which is why this is a workspace rather than a
     * directory an extension fills and empties again: the reader's tabs, carets, unsaved text
     * and dirty marks are all still there when it closes.
     *
     * Closing is `dispose()`, and stopping the extension is closing: a tree left showing with
     * nothing running to explain it would be a reader whose own files are nowhere.
     */
    open(): WorkspaceHandle;
    /**
     * The tree this extension is speaking to is another one now — a workspace was opened over
     * the reader's own, or closed. What an extension holding a copy of the workspace needs, and
     * nothing else does: a language server that swept a tree at startup is answering about files
     * that are no longer there, where anything reading `workspace.fs` per call has already
     * followed. Never fired at an extension pinned `home`, whose tree does not change.
     */
    onDidChangeWorkspace: Event<void>;
  };
  terminal: {
    /**
     * Every shell there is to open: what an active extension's manifest declared, paired with
     * the provider it registered for that id. VSCode's own workbench reads this registry and
     * so has no API for it; codelet's terminal is an extension, so it is handed one — which is
     * the whole reason this half is here and the producing half is `vscode.window`'s.
     *
     * Asked each time rather than held: an extension stopped from the Extensions view takes
     * its shells with it, and started again brings them back.
     */
    profiles(): readonly TerminalProfileRegistration[];
    /**
     * The same shells' other face: the ones that can be handed a command line and asked how it
     * went, rather than only drawn ({@link ShellRunner}). Paired with {@link profiles} by id, and
     * read the same way — a stopped extension takes its runner with it.
     *
     * Nobody reads this directly: what runs a command line goes through
     * {@link ../shell.ts | openShell}, which falls back to typing into the shell's pty and reading
     * the screen where there is no runner. This is the half that lets a shell answer exactly
     * instead — a real exit code, the two streams apart, its own idea of what a stop means.
     */
    runners(): readonly ShellRunnerRegistration[];
    /**
     * The producing half of that, and codelet's own on both sides: VSCode's shell integration is a
     * script injected into an rc file, which is a thing no extension provides and no page has.
     *
     * Registered against the id of a `contributes.terminal.profiles` entry the same extension
     * declared. Unchecked, as `window.registerTerminalProfileProvider` is: a runner for an id
     * nobody declared is a shell nothing offers, which is the extension's own mistake to see.
     */
    registerShellRunner(profile: string, runner: ShellRunner): Disposable;
    /**
     * Every terminal an extension made with `window.createTerminal` and is holding the far end
     * of: a chat's shell is the case this was built for. The producing half is VSCode's own and
     * this half is not, for the reason above — in VSCode the workbench draws these and no
     * extension can reach another's pty.
     *
     * A tab for one of these is a second reader of a pty somebody else opened, so it neither
     * opens nor closes it: closing the tab is `dispose()` on the registration, which is the
     * same end `Terminal.dispose()` is.
     */
    terminals(): readonly TerminalRegistration[];
    /** One was made, or one has gone. */
    onDidChangeTerminals: Event<void>;
    /**
     * Every tab the terminal is *showing*, which is a different list from either of the two
     * above: `profiles()` is what could be opened and `terminals()` is what other extensions
     * made, and neither of them is the shell a reader is actually typing in. Published by the
     * extension drawing the tabs, so this is empty in a workbench carrying no terminal at all —
     * which is what anything reading it has to be written for.
     */
    tabs(): readonly TerminalTab[];
    /** One opened, one closed, or the extension drawing them stopped. */
    onDidChangeTabs: Event<void>;
    /**
     * The producing half, and the terminal extension's alone: it is the only thing that knows
     * what it is showing. Called with everything showing whenever that changes, and with
     * nothing on the way out — a tab published by an extension that has stopped is a pty with
     * no one left to close it.
     */
    present(tabs: readonly TerminalTab[]): void;
    /**
     * Hold back the shell the terminal opens for a panel that would otherwise be empty: an
     * extension has tabs of its own on the way and the reader is about to have one.
     *
     * `codelet/extensions/live` is the case and the reason this is not a race the terminal
     * could win on its own. A guest joins with the panel already open — restored from the last
     * visit, or simply opened — so its frame is asking for a first tab while the sharer's are
     * still crossing a broker, and what the reader ends up with is a local shell they never
     * asked for beside the ones they came for.
     *
     * Disposing it is saying so either way: the tabs arrived, or they are not coming. A claim
     * that lapses with the panel still onto nothing is what has the terminal open its own after
     * all, so a guest whose session shares no shell is a reader with a shell.
     */
    expect(): Disposable;
    /** Whether anything is holding it back, for the terminal deciding at the moment it asks. */
    expecting(): boolean;
    /** The last claim lapsed, which is the terminal's cue to look again. */
    onDidChangeExpecting: Event<void>;
    /**
     * A tab in the editor area for a shell, rather than a row in the panel's own strip
     * ({@link TerminalEditor}) — the other half of `workbench.action.createTerminalEditor`,
     * whose command is the terminal's and whose tab is the workbench's.
     *
     * No VSCode half in either direction, and for the same reason `profiles()` has none: there
     * the terminal is the workbench and a terminal editor is a tab it opens for itself, so
     * there is nothing for an extension to ask. Here the extension is the one holding the
     * xterm, so it asks for the tab and fills it — and `window.tabGroups` names what comes
     * back `TabInputTerminal` ({@link ./api/tabs.ts}), which is the same answer VSCode gives
     * for the same tab.
     *
     * The component is mounted when the tab is the one showing in its pane and unmounted when
     * it is not, as a view's is. So it is a mount point rather than the terminal itself: what
     * survives a tab being clicked away from is whatever the caller kept outside it.
     */
    editor(title: string, component: ViewComponent): TerminalEditor;
    /** That id asked to be shown — `Terminal.show()`, which the workbench answers in VSCode.
     * `preserveFocus` is the maker's own argument, and the difference between a tab selected and a
     * keyboard taken: an extension spawning a shell behind a conversation shows it without moving
     * the cursor out of whatever the reader is typing in. */
    onDidShowTerminal: Event<{ id: string; preserveFocus: boolean }>;
    /**
     * And asked to be hidden — `Terminal.hide()`, whose whole meaning is "close the panel if it
     * is showing me". Only the extension drawing the tabs knows whether it is, which is why the
     * host can only pass the question on.
     */
    onDidHideTerminal: Event<string>;
    /**
     * Which of {@link terminals} the reader is in, by its own id, and `undefined` for a tab that
     * is nobody's `createTerminal` — the producing half of `window.activeTerminal`. VSCode's
     * workbench answers this for itself and so has no API for saying it; here the extension
     * drawing the tabs is the only thing that knows which one is showing.
     */
    focus(id: string | undefined): void;
  };
  tasks: {
    /**
     * The terminal that task is running in — the one thing a `TaskExecution` does not carry, and
     * the reason this is over here rather than as a member of it: VSCode's interface is `task`
     * and `terminate()`, so a workbench where a running task can be *looked at* has to say so
     * somewhere that is not pretending to be VSCode's.
     *
     * What it is for is a list of running tasks whose click is the way to the output rather than
     * the way to end it (`codelet/extensions/tasks`) — `Terminal.show()` from here is the same
     * move `executeTask` already makes when it starts one.
     *
     * `undefined` for an execution that has ended, and for anything that was not one of ours.
     */
    terminalOf(execution: TaskExecution): Terminal | undefined;
  };
  scm: {
    /**
     * Every source control there is, oldest first — what `vscode.scm.createSourceControl`
     * registered, with its groups on it ({@link SourceControlRegistration}). VSCode's own
     * workbench draws this pane and so has no API for reading its registry; here the pane is an
     * extension (`codelet/extensions/scm`), which is the whole reason this half is over here and
     * the producing half is `vscode.scm`'s — the same split `terminal.profiles()` above is.
     *
     * Asked each time rather than held: a control goes when its extension is stopped, as
     * everything else an extension registered does.
     */
    sources(): readonly SourceControlRegistration[];
    /** Anything above moved — one registered or gone, a group's rows written, the box typed
     * in. The objects a provider holds are watched, so `group.resourceStates = [...]` is a
     * repaint with nothing else to call, which is what VSCode's workbench does with its own. */
    onDidChangeSources: Event<void>;
    /**
     * What the manifests put in one of the four places a source control has
     * ({@link ScmMenu}) — every item whose `when` holds of what it would be drawn on and whose
     * extension is running, in group order.
     *
     * A member of its own rather than something read off `codelet.views`, and the reason is the
     * `when`: these are resolved against VSCode's own `scmProvider`, `scmResourceGroup`,
     * `scmResourceGroupState` and `scmResourceState`, which are worked out from the objects
     * passed here and could not be handed to a general call as strings — a caller assembling
     * them would be the pane deciding what VSCode's keys mean.
     *
     * The chain is what is being drawn on: a control for `title` and `inputBox`, its group for
     * `resourceGroup`, and the row's group and state for `resourceState`. Each is also what the
     * command is run with, as VSCode runs one from these menus.
     *
     * A `type: "component"` view draws its own chrome and gets none of a tree's
     * ({@link ViewComponent}), so without this there is no way for one to see another
     * manifest's menus at all — which is what a contributed pane has to have to be a pane
     * rather than a widget.
     */
    actions(
      menu: ScmMenu,
      control: SourceControl,
      group?: SourceControlResourceGroup,
      state?: SourceControlResourceState,
    ): readonly SourceControlAction[];
    /**
     * That file's base text, which is the first `QuickDiffProvider` to answer for it read
     * through — the same call, in the same order, that paints the bars in the gutter beside the
     * file showing ({@link ../workbench/components/quickDiff.ts}). `undefined` is every honest
     * way of having no base: nothing registered, nothing that answers for this path, or a
     * provider that failed.
     *
     * **Here rather than in the caller** because a provider answers with a `Uri` and reading one
     * is opening a document: a served document is held while something is showing it
     * ({@link ../extensions/host.ts}), so an extension doing this for itself would leak one per
     * file it asked about. This opens and closes around the read, as the gutter does.
     *
     * The reading half of `vscode.scm` again, and the second thing here with no VSCode
     * counterpart — its own workbench is what draws a patch, so nothing there ever has to ask.
     * `codelet/extensions/bash` is what asks: `git diff` in the terminal and the gutter beside
     * the line are then one reading of one base rather than two
     * ({@link ../../.agents/extensions/bash.md}).
     */
    original(path: string): Promise<string | undefined>;
  };
  /**
   * What is running, and where to reach it: one list of {@link Port}s, written by whoever opened
   * one and read by whoever draws them.
   *
   * **The same split {@link scm} above is**, and for the same reason — `codelet/extensions/ports`
   * is the pane, so it reads this registry and never learns who filled it. A shell with a machine
   * behind it registers what its machine opens (`codelet/extensions/bash`); a remote host or a
   * live-share guest can publish theirs later and the pane draws them without knowing either
   * exists.
   *
   * No VSCode half in either direction. Its Ports view is the remote extension's own, filled
   * over a tunnel its workbench holds — there is nothing to register with and nothing to read
   * back, which is exactly the shape this is here to give a page.
   */
  ports: {
    /**
     * A server is up. What comes back carries {@link Port.open}, which is the registry's answer
     * about it and the whole reason a producer asks rather than deciding.
     *
     * Hung on the registering extension's own context, so stopping it takes its ports out of the
     * pane — a row pointing at a machine nothing is left running to explain would be worse than
     * no row.
     */
    register(port: PortRegistration): Port;
    /** Every port there is, oldest first. Asked each time rather than held, as
     * {@link scm.sources} is. */
    servers(): readonly Port[];
    /** One registered or gone, or one of the four writable members written. */
    onDidChangeServers: Event<void>;
  };
  extensions: {
    /**
     * Stop one, or start it again — `deactivate()` and every subscription it hung on its
     * context, then a fresh context if it comes back. VSCode has no such call, an extension
     * there being enabled by the reader through chrome no extension can reach, which is why
     * it is on this side. Nothing answers for the extension asking about itself: disposing
     * the view that the click is being handled in would leave the gesture nowhere to return.
     */
    setActive(id: string, active: boolean): void;
    /**
     * One the workbench was not built with, into the one that is running — the gesture behind
     * `codelet/extensions/vsix`, and the reason an {@link Extension} is a plain object rather
     * than something a build produces. Its contributions are read as everyone else's were and
     * it is started where the rest are.
     *
     * **For the window it is in and no longer.** Nothing persists it: a reload is a workbench
     * with what it was built with, and a host wanting more than that keeps the archive rather
     * than anything this returns.
     *
     * What comes back removes it again, and it is the caller's to hold rather than the
     * context's — an extension that installed another and was then stopped itself should
     * leave the reader with what they installed.
     */
    install(extension: Extension): Disposable;
  };
}

/**
 * `manifest` is data on the object rather than something `activate` returns: the server
 * renders the activity bar and the view titles without activating anything.
 *
 * `components` is the same rule for what fills a `type: "component"` view, and it is there for
 * the same reason.
 */
export interface Extension {
  manifest: ExtensionManifest;
  /**
   * What a `type: "component"` view this extension declared is drawn with before anything has
   * activated, keyed by view id — data beside the manifest rather than something `activate`
   * registers, so `renderWorkbench()` draws the pane rather than its `viewsWelcome`.
   *
   * A `registerComponentView` for the same id replaces it, which is what makes this the
   * pre-activation half of one view rather than a second API to keep in step. Only for a view
   * this extension's own manifest declared: a component for anything else is dropped.
   *
   * **This code runs on the server**, where every other contribution is data the server reads.
   * So the render has to be deterministic and effect-free — no `document`, no `window`, no
   * clock, no randomness, and no error boundary either, a throw here being one out of
   * `renderWorkbench()` rather than a column down the side. `useTheme()` is fine, the server
   * tree carrying the same provider. What it draws has to be identical either side of the
   * hydration, so in practice this is a designed empty state, or a pane read off the tree and
   * the manifests — which is the whole of what a server has, and what {@link StaticView} hands
   * over for the half of it no extension holds itself.
   */
  components?: Record<string, StaticViewComponent>;
  activate(context: ExtensionContext, vscode: VSCodeApi, codelet: CodeletApi): void;
  deactivate?(): void;
}

/** Identity, for the contextual typing of `activate`'s parameters at the definition site. */
export const defineExtension = (extension: Extension) => extension;

/**
 * A built-in's `homepage`: one page per extension, under the page they are indexed on. For
 * this package's own extensions alone — anything written elsewhere writes its own URL out,
 * there being nowhere else this could point.
 */
export const docs = (page: string) => `https://docs.codelet.sh/extensions/${page}`;

/**
 * A built-in's `icon`: iconify's CDN, named `set/icon` as iconify names it. Nothing is bundled
 * and no host serves an image — a page that cannot reach the CDN draws the name alone.
 *
 * `codicon` is VSCode's own set and one stroke colour, so it is asked for in a grey that reads
 * on either theme; a brand's set (`logos`) carries its own colours and is asked for as it is.
 */
export const cdnIcon = (name: `${string}/${string}`) =>
  `https://api.iconify.design/${name}.svg` +
  (name.startsWith("codicon/") ? "?color=%23888888" : "");

/**
 * Every `contributes.directories` in that list, made in the tree. Where a workbench is built
 * rather than where one activates — `Workbench`'s constructor and `renderWorkbench` both — so
 * the markup a server writes is the one the first client render agrees with. A path something
 * already holds is left alone: the host's own file wins over an empty directory nobody asked
 * for yet.
 */
export function seedDirectories(fs: FileSystem, extensions: readonly Extension[] = []): void {
  for (const { manifest } of extensions) {
    for (const path of manifest.contributes?.directories ?? []) {
      if (!fs.stat(path)) fs.createDirectory(path);
    }
  }
}
