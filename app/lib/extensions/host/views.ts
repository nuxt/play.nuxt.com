import { type Disposable, EventEmitter } from "../api/disposable.ts";
import type { TreeDragAndDropController, TreeItemCheckboxState } from "../api/tree.ts";
import type { TreeView } from "../api/types.ts";
import type {
  ComponentView,
  Extension,
  ViewComponent,
  ViewContainer,
  ViewContribution,
  ViewFilter,
  WelcomeContribution,
  WelcomeFooterContribution,
  WelcomeItem,
} from "../define.ts";

/** The view an extension holds, plus the half only the renderer gets. */
export interface TreeViewEntry {
  view: TreeView<any>;
  check(element: unknown, state: TreeItemCheckboxState): void;
  rows: TreeRows;
  /** The controller its options carried, where they carried one. Held apart from `rows`,
   * being the one thing a drag reads about a view other than the one it started in. */
  drag?: TreeDragAndDropController<any>;
}

/**
 * The mime type a tree's own drag carries, VSCode's own shape — and what a controller taking
 * a drop from another tree names in its `dropMimeTypes`.
 */
export const treeMime = (viewId: string) => `application/vnd.code.tree.${viewId.toLowerCase()}`;

/** What a `reveal` asks of the pane, with VSCode's own defaults already filled in. */
export type RevealRows = (
  element: unknown,
  options: { select: boolean; focus: boolean; expand: boolean | number },
) => Promise<void>;

/**
 * The pane's side of a `TreeView`: the two options it draws itself by, what it reports back,
 * and the `reveal` it offers to carry out while it is mounted. Everything here is about rows,
 * and rows are the renderer's — which is why a view with no pane answers none of it.
 */
export interface TreeRows {
  readonly showCollapseAll: boolean;
  readonly canSelectMany: boolean;
  /** Whether the rows drag at all, which is whether the view was given a controller. */
  readonly draggable: boolean;
  visibility(visible: boolean): void;
  select(elements: readonly unknown[]): void;
  expansion(element: unknown, expanded: boolean): void;
  attach(reveal: RevealRows): Disposable;
}

/** The same two halves for the third kind of view: what the renderer draws, and what the
 * extension writes the chrome around it on. */
export interface ComponentViewEntry {
  component: ViewComponent;
  view: ComponentView;
}

/** A container and the views contributed into it, both in manifest order. */
export interface ViewRegistration {
  container: ViewContainer;
  views: ViewContribution[];
}

/**
 * The value and its event as one object, plus the setter only the workbench gets. Both of a
 * view's controls are this: a box starts empty and a dropdown starts on its first option.
 */
export function viewFilter(initial = "", focused: () => void = () => {}) {
  const emitter = new EventEmitter<string>();
  let value = initial;
  const set = (next: string) => {
    if (next === value) return;
    value = next;
    emitter.fire(next);
  };
  return {
    filter: {
      get value() {
        return value;
      },
      onDidChange: emitter.event,
      focus(next?: string) {
        if (next !== undefined) set(next);
        focused();
      },
    } satisfies ViewFilter,
    set,
    dispose: () => emitter.dispose(),
  };
}

/**
 * The shell's own tree as a manifest names it. VSCode's id for the explorer is `explorer` and
 * codelet's is `files`, and this is the one line the two meet in: a welcome is the only
 * contribution that can name a view no manifest declared, so
 * `{"view": "explorer", "when": "workbenchState == empty"}` — how VSCode's Git extension offers
 * a clone in an empty window — lands on the pane the reader is already looking at. `files`
 * answers too, that being what every other contribution against this view already writes.
 */
export const EXPLORER = "files";

/** One `viewsWelcome`: what it says, when it says it, and where it sits among the rest. */
export interface WelcomeRegistration {
  /** Who contributed it, so a runtime install takes its own away again. */
  extension: Extension;
  contents: string;
  when?: string;
  group?: string;
  order: number;
}

/** One `contributes.welcome`: the column, who put it there, and where it sits among the rest. */
export interface SectionRegistration {
  extension: Extension;
  contribution: WelcomeContribution;
  group?: string;
  order: number;
}

/** One `contributes.welcomeFooter`: the line, and the same three things about it. */
export interface FooterRegistration {
  extension: Extension;
  contribution: WelcomeFooterContribution;
  group?: string;
  order: number;
}

/**
 * A welcome column as the shell draws it — heading and rows, whichever half answered for them
 * ({@link ExtensionHost.welcomeSections}). Not a `WelcomeContribution`: `when` has been read,
 * a provider's rows have taken the manifest's place where there are any, and what is left is
 * only what {@link ../workbench/components/Welcome.tsx} paints.
 */
export interface WelcomeSection {
  id: string;
  title: string;
  items: readonly WelcomeItem[];
}

/**
 * How a view's welcomes are ordered: by group name, then by the `@order` within one, with
 * anything ungrouped after all of them — which is VSCode's order for these and not
 * {@link byGroup}'s, where a menu naming no group sorts first. The welcome screen's own
 * columns are ordered the same way, being written in the same `group@order`.
 */
export function byWelcome(
  a: { group?: string; order: number },
  b: { group?: string; order: number },
) {
  if (!a.group || !b.group) return (a.group ? 0 : 1) - (b.group ? 0 : 1) || a.order - b.order;
  return (a.group < b.group ? -1 : a.group > b.group ? 1 : 0) || a.order - b.order;
}
