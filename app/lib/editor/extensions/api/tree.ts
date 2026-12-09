import type { ThemeColor } from "./decoration.ts";
import type { CancellationToken } from "./languages.ts";
import type { DataTransfer } from "./transfer.ts";
import { Uri } from "./uri.ts";

/** A label and, optionally, the ranges of it a filter matched. */
export interface TreeItemLabel {
  label: string;
  highlights?: [number, number][];
}

export interface Command {
  title: string;
  command: string;
  tooltip?: string;
  arguments?: any[];
}

/**
 * An object rather than a TypeScript `enum`: an enum is nominal, so VSCode's own would not
 * be assignable to it in either direction, and the numbers are the contract.
 */
export const TreeItemCollapsibleState = {
  None: 0,
  Collapsed: 1,
  Expanded: 2,
} as const;

export type TreeItemCollapsibleState =
  (typeof TreeItemCollapsibleState)[keyof typeof TreeItemCollapsibleState];

/** The same shape and for the same reason as the state above: the numbers are the contract. */
export const TreeItemCheckboxState = {
  Unchecked: 0,
  Checked: 1,
} as const;

export type TreeItemCheckboxState =
  (typeof TreeItemCheckboxState)[keyof typeof TreeItemCheckboxState];

/**
 * An icon named rather than drawn. codelet resolves the `id` against its own icon set, and
 * `color` against the same table a `FileDecoration`'s is resolved against — a glyph is drawn
 * in `currentColor`, so what a row paints one in is the whole of what a colour here changes.
 */
export class ThemeIcon {
  static readonly File = new ThemeIcon("file");
  static readonly Folder = new ThemeIcon("folder");

  constructor(
    readonly id: string,
    readonly color?: ThemeColor,
  ) {}
}

/**
 * What a screen reader is to make of something the eye reads at a glance: the label it is
 * read out by, and the role it behaves as where that is not the role it is drawn as.
 */
export interface AccessibilityInformation {
  readonly label: string;
  /** An ARIA role. Unwritten is the one the renderer would have picked, which is a row. */
  readonly role?: string;
}

/**
 * A row, as a `TreeDataProvider` hands it over. Only the members codelet's renderer
 * honours: `iconPath` is a name or a `ThemeIcon`, never an image, and `tooltip` is text.
 */
export class TreeItem {
  label?: string | TreeItemLabel;
  id?: string;
  iconPath?: string | ThemeIcon;
  description?: string | boolean;
  resourceUri?: Uri;
  tooltip?: string;
  command?: Command;
  collapsibleState?: TreeItemCollapsibleState;
  contextValue?: string;
  /**
   * A checkbox before the row. VSCode also takes an object carrying a tooltip for it, which
   * a checkbox here has nowhere to show; the state alone is what the renderer honours.
   * Flipping one fires `TreeView.onDidChangeCheckboxState` — what redraws the row is the
   * provider firing `onDidChangeTreeData`, as it is for every other member.
   */
  checkboxState?: TreeItemCheckboxState;
  /**
   * What the row is to a screen reader, for one whose label is not the whole of what it says
   * — a glyph, a count, a badge. Nothing here is the label read as it is drawn.
   */
  accessibilityInformation?: AccessibilityInformation;

  constructor(label: string | TreeItemLabel, collapsibleState?: TreeItemCollapsibleState);
  constructor(resourceUri: Uri, collapsibleState?: TreeItemCollapsibleState);
  constructor(
    labelOrUri: string | TreeItemLabel | Uri,
    collapsibleState?: TreeItemCollapsibleState,
  ) {
    if (labelOrUri instanceof Uri) this.resourceUri = labelOrUri;
    else this.label = labelOrUri;
    this.collapsibleState = collapsibleState;
  }
}

/**
 * How a view's rows drag, and what it does with something dropped on one. Given to
 * `createTreeView` rather than registered, since it is about that view's rows.
 *
 * The rows drag as soon as a view has one of these, whether or not it wrote a `handleDrag`:
 * the tree's own mime type — `application/vnd.code.tree.<viewid>`, VSCode's own shape — is
 * put on the transfer either way, and what it carries is the very elements the provider
 * handed over. This is one page rather than two processes, so nothing is serialised and
 * `value` on the far side is the object it was on the near one, which is what makes a drop
 * between two views of the same extension worth anything.
 *
 * `dragMimeTypes` is carried rather than read. It says what a drag announces to whatever is
 * outside the application, and a page's drag never leaves the page — the transfer's own keys
 * are what a drop is matched on here.
 */
export interface TreeDragAndDropController<T> {
  /** An exact type, an `image/*` wildcard, or `files` for anything dropped from outside. */
  readonly dropMimeTypes: readonly string[];
  readonly dragMimeTypes: readonly string[];
  /** Anything of the extension's own to put on the transfer, beside the rows themselves. */
  handleDrag?(
    source: readonly T[],
    dataTransfer: DataTransfer,
    token: CancellationToken,
  ): PromiseLike<void> | void;
  /**
   * Something dropped on a row. What changes about the tree is the extension's own to make
   * and to announce — `onDidChangeTreeData` is what redraws, as it is for everything else.
   */
  handleDrop?(
    target: T | undefined,
    dataTransfer: DataTransfer,
    token: CancellationToken,
  ): PromiseLike<void> | void;
}
