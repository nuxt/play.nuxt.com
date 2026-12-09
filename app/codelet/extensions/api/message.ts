/**
 * Which of the three `show*Message` calls raised one, in the vocabulary the chrome already
 * draws a severity in: `components/severity.ts`'s glyph and colour, so an error in the corner
 * is the red an error in the Problems panel is. Three and no more — a notification is
 * something to answer, where a level under these is a row to skim and belongs in the Logs
 * panel that keeps them.
 */
export type MessageSeverity = "error" | "warning" | "info";

/**
 * VSCode's own, both members and no others. `modal` is the difference between something said
 * and something asked: a card in the corner is there to be ignored, and a question the reader
 * has to answer before they carry on is a dialog over the whole shell. `detail` is the second
 * line of one, and VSCode draws it in a modal alone — so it is written beside `modal` or not
 * at all.
 */
export interface MessageOptions {
  modal?: boolean;
  detail?: string;
}

/**
 * One notification the reader has not answered yet, as the chrome reads it. Not an
 * extension's to hold, the three calls being the whole surface — the shape `ProgressEntry`
 * has, and read out of the host the same way; the shell answers it by {@link id}.
 */
export interface Notification {
  /** Stable while it shows, so a second one arriving does not remount the first. */
  readonly id: number;
  readonly severity: MessageSeverity;
  readonly message: string;
  /** The buttons, in the order they were passed. What is answered is the one clicked. */
  readonly items: readonly string[];
  /** A dialog over the shell rather than a card in the corner, which is what a question is.
   * One at a time and the oldest first: two dialogs at once is one nobody can answer. */
  readonly modal?: boolean;
  /** The second line, and a modal's alone — as it is in VSCode. */
  readonly detail?: string;
}
