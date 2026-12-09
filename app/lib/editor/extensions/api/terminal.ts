import type { Event } from "./disposable.ts";
import type { ProviderResult } from "./types.ts";

/** How wide the terminal is, in cells. VSCode's own shape, and what a `resize` carries. */
export interface TerminalDimensions {
  readonly columns: number;
  readonly rows: number;
}

/**
 * What is on the other end of a terminal — VSCode's own `Pseudoterminal`, which is the
 * interface a shell running anywhere is already written against: `onDidWrite` is what the
 * reader sees, `handleInput` what they typed, and neither says where either of them came
 * from. A socket to a server, a worker, an interpreter in the page: all of them are this.
 *
 * `open` is called once the tab exists and is handed the size it opened at; `close` is the
 * reader killing the tab or the extension stopping, and `onDidClose` the other way round —
 * the shell ending on its own, which takes the tab with it.
 */
export interface Pseudoterminal {
  readonly onDidWrite: Event<string>;
  /** The shell ended, with the code it ended on where it has one — which is what a terminal's
   * {@link TerminalExitStatus} is read off. */
  readonly onDidClose?: Event<number | void>;
  /** What the tab is called now: a shell that has `cd`'d somewhere, or `ssh`'d somewhere else.
   * The tab's title and `Terminal.name` both follow it. */
  readonly onDidChangeName?: Event<string>;
  /** The size the shell wants rather than the one the pane has — `undefined` puts it back to
   * fitting the box. VSCode's own note holds here too: an override is only worth asking for
   * below the real size, since neither terminal grows a scrollbar sideways. */
  readonly onDidOverrideDimensions?: Event<TerminalDimensions | undefined>;
  open(initialDimensions?: TerminalDimensions): void;
  close(): void;
  handleInput?(data: string): void;
  setDimensions?(dimensions: TerminalDimensions): void;
}

/**
 * Why a terminal ended, and every value VSCode's own has. Four of the five are reachable here:
 * `Process` is the pty's own `onDidClose`, `User` is the reader closing the tab, `Extension` is
 * `Terminal.dispose()`, and `Unknown` is the fallback nothing currently reaches. `Shutdown` is
 * a window closing, which is a page unloading — nothing runs to report it.
 */
export const TerminalExitReason = {
  Unknown: 0,
  Shutdown: 1,
  Process: 2,
  User: 3,
  Extension: 4,
} as const;
export type TerminalExitReason = (typeof TerminalExitReason)[keyof typeof TerminalExitReason];

/**
 * How a terminal ended, which is what `onDidCloseTerminal` is usually asked about. The code is
 * the one the pty's `onDidClose` carried and `undefined` where it carried none — a tab closed
 * under a running shell, which is exactly the case VSCode also has no code for.
 */
export interface TerminalExitStatus {
  readonly code: number | undefined;
  readonly reason: TerminalExitReason;
}

/**
 * VSCode's own state, both members of it. `shell` is a shell type a workbench sniffed out of a
 * process, and a `Pseudoterminal` is not a process — `undefined` is what VSCode answers for one
 * of these as well, so it is the honest answer rather than a gap.
 */
export interface TerminalState {
  readonly isInteractedWith: boolean;
  readonly shell: string | undefined;
}

/**
 * A terminal whose bytes are an extension's rather than a process's. VSCode's own, and the
 * only half of its `TerminalOptions` union codelet can answer: a shell path and its arguments
 * name something to spawn, and there is nothing here to spawn it.
 */
export interface ExtensionTerminalOptions {
  name: string;
  pty: Pseudoterminal;
}

/**
 * A terminal that exists — one an extension made with `window.createTerminal` and holds the far
 * end of, which is the only kind here.
 *
 * `creationOptions` is the one member of VSCode's left out, and it is left out rather than
 * narrowed. VSCode's is a `Readonly<TerminalOptions | ExtensionTerminalOptions>`, so reading
 * `.pty` off one there means narrowing the union first; codelet only ever makes the second half,
 * and declaring that half alone would be a `terminal.creationOptions.pty` that compiles here and
 * not there — the one thing the subset rule exists to prevent. Declaring the union instead would
 * mean declaring a `TerminalOptions`, which is a shell path and its arguments and nothing in a
 * page to spawn either with.
 */
export interface Terminal {
  readonly name: string;
  /**
   * There is no process behind a `Pseudoterminal`, so this resolves with `undefined` — which is
   * not a gap but VSCode's own answer for an extension terminal, and why its type says so.
   */
  readonly processId: PromiseLike<number | undefined>;
  /** How it ended, and `undefined` while it is running. */
  readonly exitStatus: TerminalExitStatus | undefined;
  readonly state: TerminalState;
  /** Typed into it, as the reader would have. `shouldExecute` is VSCode's own default: a
   * newline after it, which is what makes a line a command. */
  sendText(text: string, shouldExecute?: boolean): void;
  /** The panel, opened on this one. `preserveFocus` is VSCode's own, and means what it means
   * there: the tab is selected and the keyboard is left where the reader had it. What a shell
   * spawned behind a conversation asks for — a window onto the machine, not the cursor out of the
   * message box ({@link ../pi-agent/shell.ts}). */
  show(preserveFocus?: boolean): void;
  /** The panel closed, and only where this terminal is the one it is showing — VSCode's own
   * condition, and what keeps a toggle from standing in for a pair: a terminal nobody is
   * looking at asking for this does nothing rather than taking a pane away. */
  hide(): void;
  /** The tab goes. `Pseudoterminal.close()` is called, as VSCode calls it. */
  dispose(): void;
}

/**
 * What "New Terminal" opens, as VSCode wraps it. A class for the reason `Disposable` is one:
 * an extension writes `new vscode.TerminalProfile(…)` and what that makes must be what
 * VSCode's would have been, which a bare object shape could not promise in both directions.
 */
export class TerminalProfile {
  constructor(public options: ExtensionTerminalOptions) {}
}

/**
 * The other half of a `contributes.terminal.profiles` entry: the manifest says a shell can be
 * opened and names it, and this is what opens one, asked once per tab.
 *
 * VSCode's `token` is left out, as every other token here is — nothing in codelet cancels a
 * provider, and a parameter that is always ignored is worse than one that is not there.
 */
export interface TerminalProfileProvider {
  provideTerminalProfile(): ProviderResult<TerminalProfile>;
}
