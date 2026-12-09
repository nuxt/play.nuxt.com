import type { Event } from "./disposable.ts";
import type { Uri } from "./uri.ts";

/**
 * What is open, as against what is showing. `window.activeTextEditor` is one file and says
 * nothing about the four tabs beside it, and the strip itself is chrome no extension can
 * reach — which is exactly what VSCode's own `window.tabGroups` is for, so it is what codelet
 * says this in rather than a call of its own.
 *
 * A workbench starts with one editor group and may come to have several — today a tab the reader
 * took out into a window floating over the shell, and a pane split beside it would be the same
 * list saying something else — so `all` is the strips in the order they are drawn, and the same
 * file open in two of them is two `Tab`s, told apart by the group they name.
 *
 * What a tab is showing is the input, as VSCode has it: a document, two of them beside one
 * another, a file an extension draws itself, a frame over no file at all, or a shell taken out
 * of the panel into the editor area.
 */

/** A tab showing a document as text: a file in the tree, or one a provider serves. */
export class TabInputText {
  constructor(readonly uri: Uri) {}
}

/** A tab showing two of them beside one another — what `vscode.diff` opened, which is a tab
 * kind of the workbench's own here as it is there ({@link ./diff.ts}). */
export class TabInputTextDiff {
  constructor(
    readonly original: Uri,
    readonly modified: Uri,
  ) {}
}

/** One an extension shows the file in itself — a `contributes.customEditors` claim. */
export class TabInputCustom {
  constructor(
    readonly uri: Uri,
    readonly viewType: string,
  ) {}
}

/** And one over no file at all: what `createWebviewPanel` opened, which is what a preview is. */
export class TabInputWebview {
  constructor(readonly viewType: string) {}
}

/**
 * A shell in the editor area rather than in the panel under it — `workbench.action.createTerminalEditor`
 * and `workbench.action.terminal.moveToEditor`, VSCode's own two, which mean here what they mean
 * there ({@link ../terminal/index.ts}).
 *
 * Carries nothing, as VSCode's own does: there is no address for a terminal and no document
 * behind it, so the kind is the whole of what a reader of this can learn. Which terminal it is
 * showing is `codelet.terminal`'s to answer, being the half of the workbench that knows.
 */
export class TabInputTerminal {}

/** The five, for whoever builds one. `Tab.input` is `unknown` as VSCode declares it — a kind
 * is a class to test against rather than a union to switch on, which is what lets VSCode grow
 * a sixth without every extension that reads one breaking. */
export type TabInput =
  | TabInputText
  | TabInputTextDiff
  | TabInputCustom
  | TabInputWebview
  | TabInputTerminal;

/** One tab of the strip. Read through rather than copied: the same object for as long as the
 * tab is open, so `tab === group.activeTab` is a question worth asking. */
export interface Tab {
  /** The file's name, or the title a panel was opened under. */
  readonly label: string;
  readonly group: TabGroup;
  /** One of the four above, tested with `instanceof` as VSCode's own is. */
  readonly input: unknown;
  /** The one the reader is looking at, which is also `window.activeTextEditor`'s file. */
  readonly isActive: boolean;
  readonly isDirty: boolean;
  /** VSCode's preview tab: the slot a click in a view opens into and the next click takes
   * back, which is what keeps browsing a tree from leaving a trail of tabs. One slot per
   * group. */
  readonly isPreview: boolean;
  /** Always false. Pinning shrinks a tab and holds it at the head of the strip, and codelet's
   * strip has no such gesture — so no tab here is one, which is a fact rather than a gap. */
  readonly isPinned: boolean;
}

/** One editor group: a strip of tabs and the one showing in it. */
export interface TabGroup {
  /** Whether this is the group the reader is in, of which there is exactly one. */
  readonly isActive: boolean;
  readonly activeTab: Tab | undefined;
  /** In the order the strip draws them. */
  readonly tabs: readonly Tab[];
}

/** What moved. A tab whose file was closed is in `closed` and is not in `tabs` any more; one
 * that merely became the active tab, went dirty or lost the preview slot is in `changed`. */
export interface TabChangeEvent {
  readonly opened: readonly Tab[];
  readonly closed: readonly Tab[];
  readonly changed: readonly Tab[];
}

/** The same for the groups: one made or unmade is `opened`/`closed`, and one that merely
 * changed which tab it is showing — or became the group the reader is in — is `changed`. */
export interface TabGroupChangeEvent {
  readonly opened: readonly TabGroup[];
  readonly closed: readonly TabGroup[];
  readonly changed: readonly TabGroup[];
}

export interface TabGroups {
  readonly all: readonly TabGroup[];
  readonly activeTabGroup: TabGroup;
  onDidChangeTabs: Event<TabChangeEvent>;
  onDidChangeTabGroups: Event<TabGroupChangeEvent>;
  /**
   * Close those tabs, and ask the reader first about anything unsaved in them — one question
   * for the whole set, which is what the strip's own close does. Answers whether they went:
   * `false` is Cancel, and is the same `false` VSCode answers there.
   *
   * Tabs spanning two groups are two questions, asked one after the other. VSCode's
   * `preserveFocus` is left off, this having no gesture that moves the focus without moving
   * the reader.
   */
  close(tab: Tab | readonly Tab[]): PromiseLike<boolean>;
}
