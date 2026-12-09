/**
 * Where a long thing says how it is going. An object rather than a TypeScript `enum`, as
 * `StatusBarAlignment` is: an enum is nominal, so VSCode's own would satisfy neither side.
 *
 * Two of VSCode's three, and the numbers are its own. `Window` is a line in the footer, which
 * is where something the reader is not waiting on belongs; `Notification` is a card in the
 * corner, and the one thing in that corner that moves — what `showInformationMessage` said is
 * fixed the moment it is said, so a task with a figure that keeps changing has nowhere else to
 * put it. `SourceControl` is a badge on a view rather than either of those, and is not here to
 * be named — an extension written against this namespace has the two places this workbench
 * draws. An installed archive reads VSCode's own three off the shim it is handed, and the host
 * takes anything that is not the corner as the footer rather than drawing it nowhere.
 */
export const ProgressLocation = {
  Notification: 15,
  Window: 10,
} as const;

export type ProgressLocation = (typeof ProgressLocation)[keyof typeof ProgressLocation];

/** What the task is handed to say how it is going. VSCode's own, and nothing added. */
export interface Progress<T> {
  report(value: T): void;
}

/** What a report may carry: a line to show, and how much further along this leaves it. */
export interface ProgressStep {
  message?: string;
  /** Percent of the whole, added to what has been reported so far. */
  increment?: number;
}

export interface ProgressOptions {
  location: ProgressLocation;
  /** Shown ahead of whatever the task's own reports say. */
  title?: string;
  /**
   * The reader may say stop: the card's close fires the task's token rather than taking the
   * card away, what is still running being the task's to end. A card alone, as in VSCode — a
   * footer line has nothing to press, and a token nobody can fire is one an author would
   * write against and never see fire.
   */
  cancellable?: boolean;
}

/**
 * One task in the air, as the chrome reads it. Not an extension's to hold: `withProgress` is
 * the whole of the surface, and this is what the footer and the corner draw from.
 */
export interface ProgressEntry {
  /** Stable while it runs, so the bar it draws is not remounted by a report. */
  readonly id: number;
  /** Which of the two draws it — one registry, and each end of the shell reads its own out. */
  readonly location: ProgressLocation;
  readonly title?: string;
  readonly message?: string;
  /** `0`–`100` once anything has said so, and nothing at all while it is only known to run. */
  readonly percent?: number;
  /** There is a close on the card, and it fires the task's token. */
  readonly cancellable?: boolean;
}
