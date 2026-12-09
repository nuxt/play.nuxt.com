import type { Event } from "./disposable.ts";
import { ThemeIcon } from "./tree.ts";
import type { Uri } from "./uri.ts";

/**
 * What a row is. An object rather than a TypeScript `enum`, as `StatusBarAlignment` is: an
 * enum is nominal, so VSCode's own would not be assignable to it in either direction.
 */
export const QuickPickItemKind = {
  Separator: -1,
  Default: 0,
} as const;

export type QuickPickItemKind = (typeof QuickPickItemKind)[keyof typeof QuickPickItemKind];

/**
 * VSCode's own `IconPath`: one of codelet's own glyphs named by a `ThemeIcon`, a file an
 * `<img>` loads, or one of those per theme. An id outside codelet's set draws an empty glyph,
 * as a `TreeItem`'s does ({@link ./tree.ts}).
 */
export type IconPath = Uri | { readonly light: Uri; readonly dark: Uri } | ThemeIcon;

/**
 * A row in the picker. `label` is what the query matches and the row shows; `description`
 * sits muted after it, as the palette's directory does, and `detail` is a second line under
 * both. A `Separator` is a heading rather than a row: it never matches a query, the arrows
 * step over it, and its `label` is the only member that is read.
 */
export interface QuickPickItem {
  label: string;
  kind?: QuickPickItemKind;
  iconPath?: IconPath;
  description?: string;
  detail?: string;
  /** The file the row stands for, which is what gives it the explorer's own icon. */
  resourceUri?: Uri;
  /** Ticked when the list opens, which only a list choosing several has anywhere to show. */
  picked?: boolean;
  /** Listed whatever the query is: a row that is an answer rather than a match. */
  alwaysShow?: boolean;
  /** Drawn at the end of the row, and a click on one is `onDidTriggerItemButton` rather than
   * the row being chosen. */
  buttons?: readonly QuickInputButton[];
}

/**
 * A button in the field's own chrome — beside the title, or at the end of a row. VSCode's
 * `location` and `toggle` are left out: there is one place a title button goes here, and a
 * button whose checked state the workbench writes back would be state in the chrome.
 */
export interface QuickInputButton {
  readonly iconPath: IconPath;
  readonly tooltip?: string;
}

/**
 * VSCode's one predefined button, and the only thing it is: identity. An extension puts it in
 * `buttons` and compares what `onDidTriggerButton` fires against it, so what matters is that
 * this is one object rather than what it is drawn as.
 *
 * A value rather than a class: VSCode's has a private constructor, so nothing declared here
 * could ever be one — what an extension reaches is the static, and that is what this is.
 */
export const QuickInputButtons: { readonly Back: QuickInputButton } = {
  Back: { iconPath: new ThemeIcon("back"), tooltip: "Back" },
};

/** Which of a row's own buttons was pressed, and on which row. */
export interface QuickPickItemButtonEvent<T extends QuickPickItem> {
  readonly button: QuickInputButton;
  readonly item: T;
}

/** How bad what is in the field is. The numbers are the contract, as every other kind's are. */
export const InputBoxValidationSeverity = {
  Info: 1,
  Warning: 2,
  Error: 3,
} as const;

export type InputBoxValidationSeverity =
  (typeof InputBoxValidationSeverity)[keyof typeof InputBoxValidationSeverity];

/**
 * What is wrong with what has been typed, said at a severity. `Error` is the one that refuses
 * Enter; the other two are a line under the field and nothing more, which is VSCode's rule.
 */
export interface InputBoxValidationMessage {
  readonly message: string;
  readonly severity: InputBoxValidationSeverity;
}

/**
 * Everything a quick pick and an input box are both. What the caller writes here is what the
 * field draws from the next frame on, which is the whole difference between these and the two
 * one-shot calls below.
 *
 * VSCode's `enabled` is left out: it is a field the reader may look at and not type in, and
 * `busy` is that moment said in the way this one can show it.
 */
export interface QuickInput {
  title: string | undefined;
  /** Which of several this is, drawn after the title as `(2/5)` — VSCode's own multi-step
   * field, which is a caller reusing one object rather than opening five. */
  step: number | undefined;
  totalSteps: number | undefined;
  /** A spinner in the field, for a list still being filled. */
  busy: boolean;
  /** A click outside is not an answer, so it does not close this. Escape still does. */
  ignoreFocusOut: boolean;
  show(): void;
  /** Off the screen, which fires {@link onDidHide} — as VSCode's does, and as every other way
   * out of the field does. */
  hide(): void;
  readonly onDidHide: Event<void>;
  dispose(): void;
}

/**
 * The field over a list the caller goes on writing to. `showQuickPick` is one call over this
 * and hides on the answer; this one does nothing on Enter but say so, the caller deciding
 * whether that was the end of it.
 *
 * `keepScrollPosition` is left out — the list is rebuilt from the query and the query alone,
 * so there is no scroll of a previous set to keep.
 */
export interface QuickPick<T extends QuickPickItem> extends QuickInput {
  /** What is in the field. Written here it is not the reader typing, so
   * {@link onDidChangeValue} is theirs alone. */
  value: string;
  placeholder: string | undefined;
  /** A line under the field saying what is being chosen between. */
  prompt: string | undefined;
  readonly onDidChangeValue: Event<string>;
  /** Enter, or a click on a row. What is chosen is {@link selectedItems}. */
  readonly onDidAccept: Event<void>;
  buttons: readonly QuickInputButton[];
  readonly onDidTriggerButton: Event<QuickInputButton>;
  readonly onDidTriggerItemButton: Event<QuickPickItemButtonEvent<T>>;
  /** Writing this puts the row in hand back on the first of them and unticks everything: the
   * indices a reader's choice was made of are about the list they were made in. */
  items: readonly T[];
  /** A tick per row and Enter for the lot of them, rather than one row being the answer. */
  canSelectMany: boolean;
  matchOnDescription: boolean;
  matchOnDetail: boolean;
  /** The row in hand — one, the arrows moving between them. */
  activeItems: readonly T[];
  readonly onDidChangeActive: Event<readonly T[]>;
  selectedItems: readonly T[];
  readonly onDidChangeSelection: Event<readonly T[]>;
}

/** The same field with nothing under it to choose from, and the same lifecycle over it. */
export interface InputBox extends QuickInput {
  value: string;
  /** What of `value` opens selected. The whole of it where nothing says otherwise, which is
   * what makes a default something to take with Enter or type over. */
  valueSelection: readonly [number, number] | undefined;
  placeholder: string | undefined;
  password: boolean;
  readonly onDidChangeValue: Event<string>;
  readonly onDidAccept: Event<void>;
  buttons: readonly QuickInputButton[];
  readonly onDidTriggerButton: Event<QuickInputButton>;
  prompt: string | undefined;
  /** Pushed rather than asked for, which is the difference between this and `showInputBox`'s
   * `validateInput` — that one is this written by the host on every keystroke. */
  validationMessage: string | InputBoxValidationMessage | undefined;
}

/** One list put to the reader, for a caller with nothing to change while it is up. */
export interface QuickPickOptions {
  /** A line above the field, which is where a caller says what is being chosen between. */
  title?: string;
  placeHolder?: string;
  /** A line under it, for whatever the title had no room for. */
  prompt?: string;
  /** Widen what the query is matched against; the label alone by default, as VSCode's is. */
  matchOnDescription?: boolean;
  matchOnDetail?: boolean;
  /** A click outside leaves the field up. Escape still answers nothing. */
  ignoreFocusOut?: boolean;
  /** A tick per row, and the answer is the array of them — which is why the call has two
   * signatures rather than one. `picked` is what a row opens ticked by. */
  canPickMany?: boolean;
  /** Whenever a row comes into hand, for a caller showing what taking it would do — VSCode's
   * own theme picker paints the theme as the reader moves, and puts back the one they had. */
  onDidSelectItem?(item: QuickPickItem | string): any;
}

/**
 * The same field with nothing under it to choose from. `value` is what it opens holding,
 * `prompt` the line under it saying what is being asked, and `placeHolder` what stands in
 * the field while it is empty.
 */
export interface InputBoxOptions {
  /** A line above the field, as the picker's own is. */
  title?: string;
  value?: string;
  /** What of `value` opens selected; the whole of it where nothing says. */
  valueSelection?: [number, number];
  prompt?: string;
  placeHolder?: string;
  /** The characters are hidden, for a field being asked for a secret rather than a name. */
  password?: boolean;
  /** A click outside leaves the field up, as the picker's own does. */
  ignoreFocusOut?: boolean;
  /**
   * What is wrong with what has been typed, or nothing where it is fine: the message shows
   * under the field and Enter is refused for as long as an `Error` is showing. Asked on every
   * keystroke, and the answer to the newest one is the only answer drawn — and asked once more
   * of the value being accepted, so a validator still thinking is never typed past.
   */
  validateInput?(
    value: string,
  ):
    | string
    | InputBoxValidationMessage
    | undefined
    | null
    | PromiseLike<string | InputBoxValidationMessage | undefined | null>;
}

/** There is one folder, so this asks about the one there is. */
export interface WorkspaceFolderPickOptions {
  placeHolder?: string;
  ignoreFocusOut?: boolean;
}

/**
 * A quick input the workbench is showing. The host owns the object and writes its fields in
 * place; the shell reads them and writes none of them, and every gesture is one of the calls
 * below. {@link QuickInputHandle.refresh} is the host saying a field has moved.
 */
export interface QuickInputSession {
  title: string | undefined;
  step: number | undefined;
  totalSteps: number | undefined;
  placeholder: string | undefined;
  prompt: string | undefined;
  busy: boolean;
  ignoreFocusOut: boolean;
  buttons: readonly QuickInputButton[];
  value: string;
  /** The reader typed. */
  onValue(value: string): void;
  /** Enter, or a click on a row. Never a close: what an answer is worth is the host's, and
   * `showQuickPick` is the only caller that hides on one. */
  onAccept(): void;
  onButton(button: QuickInputButton): void;
  /**
   * The field is gone and nobody here decided it — escape, a click outside, a `Mod-P`, an
   * unmount. Never {@link QuickInputHandle.close}, which is the host taking it away.
   */
  onHide(): void;
}

/** The list half of one: indices into {@link items} rather than the rows themselves, the
 * workbench having no use for anything else a row carries. */
export interface QuickPickSession extends QuickInputSession {
  items: readonly QuickPickItem[];
  canSelectMany: boolean;
  matchOnDescription: boolean;
  matchOnDetail: boolean;
  /** Ticked, and the one in hand. */
  selected: readonly number[];
  active: readonly number[];
  onActive(indexes: readonly number[]): void;
  onSelected(indexes: readonly number[]): void;
  onItemButton(item: number, button: QuickInputButton): void;
}

export interface InputSession extends QuickInputSession {
  password: boolean;
  valueSelection: readonly [number, number] | undefined;
  /** What is wrong with what is in the field. `validateInput` is the host's own half of this
   * and lands here as its answer, so the field only ever draws one thing. */
  validationMessage: string | InputBoxValidationMessage | undefined;
}

/** The field on screen: `refresh` says the session has changed under it, `close` takes it
 * away — which is not a way out the reader took, so it fires nothing. */
export interface QuickInputHandle {
  refresh(): void;
  close(): void;
}

/** What a quick input opens as: the nine fields both kinds of field have, at nothing. Here
 * rather than in either half — the host builds a session and so does the workbench, for the
 * three pickers of its own that are a `showQuickPick` in everything but who asked. */
export const blankInput = () => ({
  title: undefined,
  step: undefined,
  totalSteps: undefined,
  placeholder: undefined,
  prompt: undefined,
  busy: false,
  ignoreFocusOut: false,
  buttons: [] as readonly QuickInputButton[],
  value: "",
});
