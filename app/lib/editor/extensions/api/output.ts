/**
 * A channel of an extension's own lines, which is how VSCode has one say anything that is not
 * about a file. Where they land is the workbench's, not the channel's: the Logs panel when
 * `codelet/extensions/logs` is running, and the console when nothing is there to show them.
 *
 * `show` takes VSCode's `preserveFocus` and drops it — the panel opens where the reader was
 * already looking, and there is no editor group to take focus from.
 */
export interface OutputChannel {
  readonly name: string;
  /** Not a line yet: it builds one, which `appendLine` or the next log call finishes. */
  append(value: string): void;
  appendLine(value: string): void;
  /** Everything this channel has said, replaced by this. */
  replace(value: string): void;
  /** This channel's lines, and no other's — a panel holds what everything else said too. */
  clear(): void;
  show(preserveFocus?: boolean): void;
  hide(): void;
  /**
   * Nothing further is written. What was written stays: VSCode's channel is a document of its
   * own and goes with it, where here the rows are one stream and an extension that stopped is
   * the thing its last lines are most likely to be about.
   */
  dispose(): void;
}

/**
 * The same channel with the five methods a log has, which is what `{ log: true }` asks for.
 * `trace` lands as `debug`, the panel's quietest row, there being no fifth level here.
 *
 * `logLevel` and `onDidChangeLogLevel` are left out rather than stubbed. VSCode's says whether
 * a call is recorded at all, and nothing here decides that — every line is kept and every line
 * is a row. The Logs panel does have a severity control, and it is not this: it narrows rows
 * already kept, it is the reader's own rather than an extension's, and it belongs to an
 * extension a workbench need not carry — so a channel reading it would answer `Info` in a page
 * with no panel and mean something else in one that has it.
 */
export interface LogOutputChannel extends OutputChannel {
  trace(message: string, ...args: any[]): void;
  debug(message: string, ...args: any[]): void;
  info(message: string, ...args: any[]): void;
  warn(message: string, ...args: any[]): void;
  error(error: string | Error, ...args: any[]): void;
}
