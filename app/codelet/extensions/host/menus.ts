import type { IconName } from "../../workbench/components/icons.ts";
import { Disposable } from "../api/disposable.ts";
import type {
  CommandContribution,
  Extension,
  MenuContribution,
  MenuRow,
  ScmMenu,
  SourceControlAction,
  SubmenuContribution,
} from "../define.ts";
import type {
  SourceControl,
  SourceControlResourceGroup,
  SourceControlResourceState,
} from "../api/scm.ts";
import { panelKeys, type WebviewPanelEntry } from "./webview.ts";

/**
 * VSCode's context-key expression, over the keys the host sets — the window's own, and the
 * resource the expression is being read about. What is read is a key on its own, a `!` in
 * front of one, `==` and `!=` against a value, and `&&` and `||` between those — which is the
 * whole of what an `editor/title` `when` is written in.
 *
 * A key nothing set is false, as an unset key is in VSCode: `!notebookEditorFocused` is true
 * here for the honest reason that there are no notebooks. Anything the grammar above does not
 * reach — parentheses, `in`, `=~` — is false rather than guessed at, a button that ran a
 * command in the wrong place being worse than one that never appeared.
 */
export function whenMatches(expression: string | undefined, keys: Record<string, string>): boolean {
  if (!expression) return true;
  return expression
    .split("||")
    .some((term) => term.split("&&").every((one) => holds(one.trim(), keys)));
}

/** A key is what VSCode lets one be: `.` for the namespaced ones it sets itself, and `:` and `-`
 * for the ones an extension names its own with — `slidev:preview:has-prev-click` being a real
 * one, and a charset that stopped at `\w.` reading every clause over it as false. */
const KEY = /^[\w.:-]+$/;

const COMPARISON = /^([\w.:-]+)\s*(==|!=)\s*(.+)$/;

function holds(term: string, keys: Record<string, string>): boolean {
  const comparison = COMPARISON.exec(term);
  if (comparison) {
    const [, key, operator, value] = comparison;
    // A value is written bare or quoted, and both mean the string it is.
    const equal = keys[key!] === value!.trim().replace(/^(['"])(.*)\1$/, "$2");
    return operator === "==" ? equal : !equal;
  }
  const negated = term.startsWith("!");
  const key = negated ? term.slice(1).trim() : term;
  if (!KEY.test(key)) return false;
  // A key an extension set to `false` is written as the string, so bare truthiness has to read
  // it as false: `setContext("x", false)` and `when: "x"` are one sentence in VSCode.
  const held = keys[key] !== undefined && keys[key] !== "" && keys[key] !== "false";
  return negated ? !held : held;
}

/**
 * A menu item as the chrome draws one: what it says, what it looks like, and either what it
 * runs or the rows it opens — never both, as the workbench's own `MenuItem` is never both
 * ({@link ../workbench/components/ContextMenu.tsx}). `items` is a `contributes.submenus`
 * resolved against the same keys its own place was, and it is never empty: a submenu with
 * nothing under it is left out rather than handed on as a door to an empty box.
 */
export type TitleAction = {
  title: string;
  icon?: IconName;
  /** Which group it was contributed to, for a menu drawing a rule where one ends: the sort has
   * already happened, so a caller only ever compares this with the row above. A button reads
   * nothing here, `navigation` being the whole of what it could say. */
  group?: string;
  /** Whether it is *on*: the item's own `toggled` read against the keys its `when` was
   * ({@link ./define.ts | MenuContribution}). Undefined where the manifest said nothing, so a
   * caller can tell a button that is off from one that never claimed to be either. The activity
   * bar is the one place that draws it. */
  toggled?: boolean;
} & (
  | { command: string; items?: never; run?: never }
  | { command?: never; items: readonly TitleAction[]; run?: never }
  /** A row an extension answered for at the moment the menu opened rather than one a manifest
   * placed ({@link ./define.ts | CodeletApi.window.registerMenuItems}): what it does is the
   * call it came with, there being no id for the workbench to look one up by. */
  | { command?: never; items?: never; run: () => void }
);

/** An `editor/title` item, its order within the bar, and who to stop showing it with. */
export interface MenuRegistration {
  item: MenuContribution;
  extension: Extension;
  order: number;
  /** The half of `group@order` before the `@`, which is what sorts a context menu. */
  group?: string;
}

/** Which half of a title bar an item is drawn in: `navigation` is the buttons, and every other
 * group the `…` menu at the end of them. A context menu is one place and asks for neither. */
export type MenuPlace = "bar" | "overflow";

/** How a menu is ordered: by group name, then by the `@order` within one. */
export const byGroup = (a: MenuRegistration, b: MenuRegistration) =>
  (a.group! < b.group! ? -1 : a.group! > b.group! ? 1 : 0) || a.order - b.order;

/**
 * What the registries below need of the host around them. A menu is a manifest read against
 * keys and filtered by what is still running, so the seam is only the three things none of
 * that is: the keys themselves, whether an extension is up, and what a command was declared
 * as ({@link ../host.ts}).
 */
export interface MenuSeam {
  /** The keys that are about the window rather than about a resource. */
  window(): Record<string, string>;
  /** And the ones about a file — the five VSCode names, the editor's own among them. */
  resource(path: string, editor?: boolean): Record<string, string>;
  /** Whether whoever placed an item is still running, an item of a stopped one being no row. */
  active(extension: Extension): boolean;
  /** What a command was declared as, which is where a row's title and glyph come from. */
  declared(command: string): CommandContribution | undefined;
  /** The frame a tab is showing, where that tab is an extension's own rather than a file. */
  panel(path: string): WebviewPanelEntry | undefined;
  /** A source control row run, which is the one place these are bound rather than named. */
  execute(command: string, argument: unknown): void;
  /** Somebody registered or dropped rows nothing but a running extension could have. */
  changed(): void;
}

/**
 * Every menu place a manifest can write to, and every menu the chrome draws
 * ({@link ../host.ts}). Eleven registries of `contributes.menus` items, the submenus they may
 * open, and the one resolution all of them share: what is still contributed, still running,
 * and still true of the keys it is read against.
 *
 * Read in the render rather than held, on both sides of a hydration: contributions are static,
 * so the server's markup already holds whatever a manifest put anywhere here, and `setContext`
 * is exactly the thing a `when` is written against.
 */
export class Menus {
  #seam: MenuSeam;
  /** The manifests' `editor/title` items: `navigation` is the bar itself, in the order it draws
   * them, and every other group is the `…` at the end of it. */
  #title: MenuRegistration[] = [];
  /** The same for `view/title`, whose `when` names the view rather than the file showing. */
  #view: MenuRegistration[] = [];
  /** The `contributes.submenus` there are, by id — what an item naming one is drawn as. First
   * declaration wins, as a command's does. */
  #submenus = new Map<string, { contribution: SubmenuContribution; extension: Extension }>();
  /** And what is in each of them: a submenu is a place a manifest named for itself, so its
   * rows arrive under that id in `contributes.menus` like any other place's — from the manifest
   * that declared it or from another one entirely, in whichever order they were read. */
  #submenuItems = new Map<string, MenuRegistration[]>();
  /** And whoever answers for the rest of one's rows when it opens: the half a manifest cannot
   * write, a list that is only known while the workbench is running. */
  #submenuProviders = new Map<string, { extension: Extension; items: () => readonly MenuRow[] }>();
  /** And for `explorer/context`, whose `when` names the row that was right-clicked. */
  #explorer: MenuRegistration[] = [];
  /** And for `editor/title/context`, whose `when` names the tab that was — the same file read
   * the same way, a tab and a row being two places one resource is drawn. */
  #tab: MenuRegistration[] = [];
  /** And for `editor/tab`, the buttons drawn *in* a tab rather than in the bar beside it: the
   * same `when` a right-click reads, over every tab of the strip at once ({@link tabButtons}). */
  #tabButtons: MenuRegistration[] = [];
  /** And for `editor/context`, the menu the document itself opens: the one of the three read
   * against the file showing rather than a resource clicked, and so the one that has an editor. */
  #editor: MenuRegistration[] = [];
  /** And for `view/item/context`, the row of a contributed tree: the one context menu whose
   * resource may be no file at all, `viewItem` being whatever that view's provider called it. */
  #item: MenuRegistration[] = [];
  /** And for `globalActivity`, the gear at the foot of the activity bar: VSCode's own id for
   * the one menu that is about the workbench rather than about anything in it, so nothing but
   * the window's own keys is read against it ({@link manageActions}). */
  #manage: MenuRegistration[] = [];
  /** And the four a source control has, the one set drawn by an extension rather than by the
   * chrome: `scm/title` over a provider's heading, `scm/inputBox` beside its commit box, and
   * the two context menus on a group and on a row ({@link scmActions}). Keyed by the place
   * they are asked for, there being nothing else to tell them apart by. */
  #scm: Record<ScmMenu, MenuRegistration[]> = {
    title: [],
    inputBox: [],
    resourceGroup: [],
    resourceState: [],
  };
  /** And for `commandPalette`, the one place that draws nothing — an item there is about
   * whether the command it names is offered at all. */
  #palette: MenuRegistration[] = [];

  constructor(seam: MenuSeam) {
    this.#seam = seam;
  }

  /**
   * One manifest's places, VSCode's `group@order` sorting all of them: in a title bar
   * `navigation` is the bar itself and every other group is the `…` at the end of it; a
   * context menu is where that overflow already went, so every group renders there and the
   * name is what orders them — VSCode's own `1_`/`7_`/`z_` prefixes being written to sort as
   * strings, which is all this does with them.
   *
   * The submenus are declared before the items are read, so a submenu's own rows land in it
   * whichever order the two were written in — and before another manifest's, first declaration
   * winning.
   */
  contribute(extension: Extension): void {
    const { contributes } = extension.manifest;
    for (const submenu of contributes?.submenus ?? []) {
      if (!this.#submenus.has(submenu.id)) {
        this.#submenus.set(submenu.id, { contribution: submenu, extension });
      }
    }
    const places: Record<string, MenuRegistration[] | undefined> = {
      "editor/title": this.#title,
      "view/title": this.#view,
      "explorer/context": this.#explorer,
      "editor/title/context": this.#tab,
      "editor/tab": this.#tabButtons,
      "editor/context": this.#editor,
      "view/item/context": this.#item,
      globalActivity: this.#manage,
      "scm/title": this.#scm.title,
      "scm/inputBox": this.#scm.inputBox,
      "scm/resourceGroup/context": this.#scm.resourceGroup,
      "scm/resourceState/context": this.#scm.resourceState,
      commandPalette: this.#palette,
    };
    for (const [place, items] of Object.entries(contributes?.menus ?? {})) {
      // A place the workbench draws, or — any other name — the rows of a submenu, which is a
      // place a manifest named for itself. A name that is neither is a bucket nothing reads,
      // which is what a place codelet does not draw was already.
      let into = places[place];
      if (!into) {
        into = this.#submenuItems.get(place) ?? [];
        this.#submenuItems.set(place, into);
      }
      for (const item of items) {
        const [group, order] = (item.group ?? "").split("@");
        into.push({ item, extension, order: Number(order) || 0, group });
      }
    }
    // Stable, so items of one order stay in the order their manifests were passed in — and one
    // installed at runtime sorts among them rather than onto the end.
    for (const menus of this.#all) menus.sort(byGroup);
  }

  /** Everything one extension placed, gone: what a stop or an uninstall leaves. */
  remove(extension: Extension): void {
    for (const menus of this.#all) {
      for (let at = menus.length - 1; at >= 0; at--) {
        if (menus[at]?.extension === extension) menus.splice(at, 1);
      }
    }
    // And the names it declared for those places. Whoever put rows in one keeps them — the
    // bucket is still there, and nothing draws it while there is no declaration to draw it as.
    for (const [id, held] of this.#submenus) {
      if (held.extension === extension) this.#submenus.delete(id);
    }
    for (const [id, held] of this.#submenuProviders) {
      if (held.extension === extension) this.#submenuProviders.delete(id);
    }
  }

  /** Every place, for the two things done to all of them alike: sorted as each manifest is
   * read, and emptied of an extension's own where one is stopped ({@link remove}). */
  get #all(): MenuRegistration[][] {
    return [
      this.#title,
      this.#view,
      this.#explorer,
      this.#tab,
      this.#editor,
      this.#item,
      this.#manage,
      ...Object.values(this.#scm),
      this.#palette,
      // A submenu's rows sort and go the same way its place's do, being the same list under a
      // name a manifest chose rather than one the workbench draws.
      ...this.#submenuItems.values(),
    ];
  }

  /** The rows a running extension answers for when a submenu opens, which no manifest could
   * have written ({@link ../define.ts | CodeletApi.window.registerMenuItems}). */
  registerItems(
    submenuId: string,
    extension: Extension,
    items: () => readonly MenuRow[],
  ): Disposable {
    this.#submenuProviders.set(submenuId, { extension, items });
    this.#seam.changed();
    return new Disposable(() => {
      if (this.#submenuProviders.get(submenuId)?.items !== items) return;
      this.#submenuProviders.delete(submenuId);
      this.#seam.changed();
    });
  }

  /** The half the ten share: what is still contributed, still running, and still true of the
   * keys it is read against — the window's own under whatever the caller knows about a
   * resource. Undeclared is unnamed — a row and a button both have a title to show — so a
   * command no manifest declared is left out wherever it was placed. `where` is the title
   * bars' alone, they being the two places drawn in halves. */
  #actions(
    menus: MenuRegistration[],
    resource: Record<string, string>,
    where?: MenuPlace,
    /** The submenus already being resolved, so one holding itself ends rather than recurs. */
    inside: readonly string[] = [],
  ): TitleAction[] {
    const found: TitleAction[] = [];
    if (menus.length === 0) return found;
    const keys = { ...this.#seam.window(), ...resource };
    for (const { item, extension, group } of menus) {
      if (where && (group === "navigation") !== (where === "bar")) continue;
      if (!this.#seam.active(extension)) continue;
      if (!whenMatches(item.when, keys)) continue;
      if (item.submenu !== undefined) {
        const id = item.submenu;
        const declared = this.#submenus.get(id);
        // Undeclared is unnamed, as an unregistered command is: there is nothing to draw it as.
        // A submenu already open above this one is where the walk stops.
        if (!declared || inside.includes(id)) continue;
        if (!this.#seam.active(declared.extension)) continue;
        // Its own rows, against the same keys and with no `where`: a place is a bar or a menu,
        // and everything inside a submenu is a row of the menu it opens either way.
        const items: TitleAction[] = this.#actions(
          this.#submenuItems.get(id) ?? [],
          resource,
          undefined,
          [...inside, id],
        );
        // And whatever is only known while this is running, after them: a manifest's rows are
        // what a submenu is, and these are what it has *become* — asked for here rather than
        // held, since a list that could be held would have been a contribution.
        const provider = this.#submenuProviders.get(id);
        if (provider && this.#seam.active(provider.extension)) {
          for (const row of provider.items()) {
            items.push({ title: row.label, icon: row.icon, group: row.group, run: row.run });
          }
        }
        // Nothing under it is nothing to open, and VSCode leaves one out on the same terms.
        if (items.length === 0) continue;
        const { label, icon } = declared.contribution;
        found.push({ title: label, icon, group, items });
        continue;
      }
      const command = this.#seam.declared(item.command);
      if (!command) continue;
      found.push({
        command: item.command,
        title: command.title,
        icon: command.icon,
        group,
        // A submenu is never on — there is nothing for a button that opens rows to be marking —
        // so this is the command's alone.
        toggled: item.toggled === undefined ? undefined : whenMatches(item.toggled, keys),
      });
    }
    return found;
  }

  /**
   * `floating` is which bar is asking — a window over the shell, or the pane below it — and sets
   * `isAuxiliaryWindow`, VSCode's own key for a window that is not the main one. It is the whole
   * of what a `when` can say about the box a button is drawn in, and what lets an item about the
   * workbench rather than about the file stay out of a window with no room for it
   * ({@link ../chat/index.ts}).
   */
  titleActions(path: string, where: MenuPlace, floating: boolean): TitleAction[] {
    if (this.#title.length === 0 || !path) return [];
    const panel = this.#seam.panel(path);
    const keys = panel ? panelKeys(panel) : this.#seam.resource(path);
    // Unset is false, as it is in VSCode: the pane's own bar says nothing rather than `false`.
    if (floating) keys.isAuxiliaryWindow = "true";
    return this.#actions(this.#title, keys, where);
  }

  /**
   * The same for a view: every `view/title` item whose `when` holds of this view —
   * `view == logs.output`, which is the one key VSCode writes those against — and whose
   * extension is running. No `where` is both halves at once, in group order: a view drawing
   * every contributed item as a row rather than splitting them ({@link ../host.ts | viewMenu}).
   */
  viewActions(viewId: string, where?: MenuPlace): TitleAction[] {
    return this.#actions(this.#view, { view: viewId }, where);
  }

  /**
   * And the gear at the foot of the activity bar: every `globalActivity` item whose `when`
   * holds and whose extension is running, in group order. The one menu with no resource at
   * all — VSCode reads its items against the window and so does this, which is what makes it
   * the place a gesture about the workbench goes rather than one about a file. A command run
   * from it is handed nothing, there being nothing it could be about.
   *
   * Everything but {@link manageButtons} below, which is the split a title bar already makes:
   * a `navigation` item with a glyph is drawn in the bar rather than behind the gear, and one
   * without a glyph stays a row here — a button in this bar *is* its glyph.
   */
  manageActions(): TitleAction[] {
    return this.#actions(this.#manage, {}).filter(
      (action) => !(action.group === "navigation" && action.icon),
    );
  }

  /**
   * And the items of the bar itself, above the accounts and the gear: `globalActivity`'s
   * `navigation` group, read against the same nothing the rows are. VSCode's own rule for
   * every other menu place — `navigation` is the buttons and the rest is the menu at the end
   * of them — in the one place VSCode has no buttons to make of it, and the whole of why it is
   * here: a gesture a reader is meant to *find* is a mark on the bar, where a row behind the
   * gear is one they already knew was there.
   *
   * A glyph is what makes one: an item that declared none has nothing to draw, so it is left
   * to {@link manageActions} rather than drawn as a blank square.
   */
  manageButtons(): TitleAction[] {
    return this.#actions(this.#manage, {}, "bar").filter((action) => action.icon);
  }

  /**
   * The same again for a row of the explorer, read on the click rather than in a render, a
   * menu existing only once there is a row under it.
   */
  explorerActions(path: string, folder: boolean): TitleAction[] {
    if (this.#explorer.length === 0) return [];
    const keys = this.#seam.resource(path, false);
    // VSCode's own key for the difference, and the one thing a row is that a tab never is.
    if (folder) keys.explorerResourceIsFolder = "true";
    return this.#actions(this.#explorer, keys);
  }

  /**
   * And for a tab of the strip, read against the file that tab stands for rather than the file
   * showing — the one the reader clicked is the one they meant, whichever of them has the
   * editor. A tab an extension opened for itself is no file and gets none, as it gets no
   * button in the bar above it: there is no resource for a `when` to be true of.
   */
  tabActions(path: string): TitleAction[] {
    if (this.#tab.length === 0 || this.#seam.panel(path)) return [];
    return this.#actions(this.#tab, this.#seam.resource(path, false));
  }

  /**
   * And what a tab draws *inside* itself: read against the file that tab stands for, as the
   * right-click above is, so every matching tab of the strip carries the button at once rather
   * than only whichever has the editor.
   *
   * A tab an extension opened for itself is read all the same, against what such a tab is
   * ({@link panelKeys}) — every key this place sets is about the tab rather than about the
   * editor, `resourceLangId` included.
   */
  tabButtons(path: string): TitleAction[] {
    if (this.#tabButtons.length === 0 || !path) return [];
    const panel = this.#seam.panel(path);
    const keys = panel ? panelKeys(panel) : this.#seam.resource(path, false);
    // The one place that takes no submenu, and the same reason it takes no `…`: a tab is one
    // row of text with nothing to overflow into, so there is nowhere for rows to open and a
    // button that opened some would be a menu hanging off a strip that scrolls.
    return this.#actions(this.#tabButtons, keys).filter((action) => !action.items);
  }

  /**
   * And for the document itself: the one menu whose resource *is* the editor, so
   * `editorLangId` is set and a `when` may be written the way an `editor/title` item's is.
   * Only over a document — a tab holding a frame is drawing no text.
   */
  editorActions(path: string): TitleAction[] {
    if (this.#editor.length === 0 || !path || this.#seam.panel(path)) return [];
    return this.#actions(this.#editor, this.#seam.resource(path));
  }

  /**
   * And for a row of a contributed tree, the one context menu whose resource may be no file at
   * all. What a `when` names is the view and the row — `viewItem` being the `contextValue` that
   * view's provider gave the item. A row carrying a `resourceUri` is a resource as well, so the
   * four keys an explorer row sets are under it.
   */
  viewItemActions(viewId: string, contextValue?: string, path?: string): TitleAction[] {
    if (this.#item.length === 0) return [];
    return this.#actions(this.#item, {
      ...(path !== undefined && this.#seam.resource(path, false)),
      view: viewId,
      ...(contextValue !== undefined && { viewItem: contextValue }),
    });
  }

  /**
   * And the four places a source control has — the one set an extension draws rather than the
   * chrome. The keys are VSCode's own, each read off the object it is about, and a place
   * further in sets the ones outside it, so a row's `when` may name the group it is in as
   * git's own menus do.
   *
   * `run` is bound here rather than handed back as an id, because the argument is the half the
   * pane could not supply: VSCode runs a command from one of these with the object it was drawn
   * on, and the object nearest in is that one.
   */
  scmActions(
    menu: ScmMenu,
    control: SourceControl,
    group?: SourceControlResourceGroup,
    state?: SourceControlResourceState,
  ): SourceControlAction[] {
    const menus = this.#scm[menu];
    if (menus.length === 0) return [];
    const on = state ?? group ?? control;
    const keys: Record<string, string> = { scmProvider: control.id };
    if (group) keys.scmResourceGroup = group.id;
    if (group?.contextValue !== undefined) keys.scmResourceGroupState = group.contextValue;
    if (state?.contextValue !== undefined) keys.scmResourceState = state.contextValue;
    return (
      this.#actions(menus, keys)
        // A `SourceControlAction` is a thing to run and a provider's pane draws it as one, so
        // there is nowhere here for a submenu to open ({@link ../define.ts | SourceControlAction}).
        .filter((action) => action.command !== undefined)
        .map((action) => ({
          title: action.title,
          icon: action.icon,
          group: action.group,
          run: () => this.#seam.execute(action.command!, on),
        }))
    );
  }

  /**
   * The one menu that draws nothing: a `commandPalette` item is about whether the command it
   * names is offered at all, which is how VSCode writes one that is only ever reached from a
   * button, a key or another extension — `when: "false"`, and the row is gone.
   *
   * A command no item names is listed, as it is in VSCode; one that is named is listed where
   * any of its items holds, several being how a command says two ways of being reachable. Read
   * against the window's keys and the file showing, that being what a palette opened over an
   * editor is about.
   */
  hiddenFromPalette(path: string | undefined): Set<string> {
    const hidden = new Set<string>();
    if (this.#palette.length === 0) return hidden;
    const keys = { ...this.#seam.window(), ...(path !== undefined && this.#seam.resource(path)) };
    const shown = new Set<string>();
    for (const { item, extension } of this.#palette) {
      // The palette is a list of commands and nothing else: a submenu placed here names no
      // command to show or hide, which is VSCode's own reading of one there too.
      if (item.command === undefined || !this.#seam.active(extension)) continue;
      if (whenMatches(item.when, keys)) shown.add(item.command);
      else hidden.add(item.command);
    }
    for (const command of shown) hidden.delete(command);
    return hidden;
  }
}
