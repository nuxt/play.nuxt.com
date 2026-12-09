import type { ThemeColor } from "./decoration.ts";
import type { DocumentSelector, MarkdownString } from "./languages.ts";
import type { Command } from "./tree.ts";

/**
 * Which end of the status bar an item belongs to. An object rather than a TypeScript `enum`,
 * as `DiagnosticSeverity` is: an enum is nominal, so VSCode's own would not be assignable to
 * it in either direction.
 */
export const StatusBarAlignment = {
  Left: 1,
  Right: 2,
} as const;

export type StatusBarAlignment = (typeof StatusBarAlignment)[keyof typeof StatusBarAlignment];

/**
 * A line of text in the status bar, hidden until `show()`. One carrying a `command` is a
 * button, as VSCode's is — that is the only control the status bar has; a picker is a
 * command that opens one.
 *
 * `accessibilityInformation` is left out: what a screen reader hears here is the `tooltip`
 * and failing that the `name`, which is what VSCode reads when an item declares neither.
 */
export interface StatusBarItem {
  /** What `createStatusBarItem` was given, or `""` for one created without a name for it. */
  readonly id: string;
  readonly alignment: StatusBarAlignment;
  /** Higher shows further left within its group, as VSCode's does. */
  readonly priority: number | undefined;
  /** What the item is called when something has to list it, rather than what it shows. */
  name?: string;
  /** `$(name)` is an icon, as VSCode reads codicons there — one of codelet's own by name. */
  text: string;
  /**
   * The line a pointer resting on it gets, and what a screen reader reads. A `MarkdownString`
   * is taken for the extension written against VSCode and read as its text: a `title` is
   * text, and there is nowhere in a footer to render a document.
   */
  tooltip?: string | MarkdownString;
  /** A CSS colour, or a `ThemeColor` resolved against the same table a decoration's is. */
  color?: string | ThemeColor;
  /**
   * Behind the text. VSCode narrows this to `statusBarItem.errorBackground` and
   * `statusBarItem.warningBackground`; an id the table has no colour for paints nothing,
   * which is what a file decoration naming one already does.
   */
  backgroundColor?: ThemeColor;
  /** Run on click. Declare it in the manifest too and the palette offers it as well. */
  command?: string | Command;
  show(): void;
  hide(): void;
  dispose(): any;
}

/**
 * How loudly a {@link LanguageStatusItem} says what it says. An object rather than a
 * TypeScript `enum`, for the reason {@link StatusBarAlignment} is one.
 */
export const LanguageStatusSeverity = {
  Information: 0,
  Warning: 1,
  Error: 2,
} as const;

export type LanguageStatusSeverity =
  (typeof LanguageStatusSeverity)[keyof typeof LanguageStatusSeverity];

/**
 * What a language has to say about the file showing — "TypeScript 5.4", a server still
 * starting, a config it could not read. Nearer a {@link StatusBarItem} than a provider: the
 * selector says *when it shows* rather than what it answers, and an item is in the bar
 * exactly while the active editor's document matches it.
 *
 * There is no `show()`: an item shows from the moment it is made, as VSCode's does, and the
 * way to take one out of the bar is `dispose()` or a selector nothing matches.
 *
 * `accessibilityInformation` is left out, as {@link StatusBarItem}'s is: what a screen reader
 * hears is the tooltip the bar builds out of `name` and `detail`.
 */
export interface LanguageStatusItem {
  /** What `createLanguageStatusItem` was given. */
  readonly id: string;
  /** What the item is called when something has to list it, rather than what it shows. */
  name?: string;
  /** Which documents it is about; writable, a language client narrowing one as it learns. */
  selector: DocumentSelector;
  /** `Information` unless something says otherwise, which is what VSCode defaults to. */
  severity: LanguageStatusSeverity;
  /** `$(name)` is an icon, read the way a {@link StatusBarItem}'s text is. */
  text: string;
  /**
   * The longer half. VSCode gives an item a popover to put this in; there is no popover in a
   * footer, so it is the line a pointer resting on the item gets.
   */
  detail?: string;
  /** Draws a spinner ahead of the text, for a language that is not ready to answer yet. */
  busy: boolean;
  /** Run on click, which makes the item a button. A `Command` alone, as VSCode has it. */
  command?: Command;
  dispose(): void;
}
