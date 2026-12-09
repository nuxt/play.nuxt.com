import type { LogOutputChannel } from "../api/output.ts";
// Type-only, and the one thing the host takes from an extension: the severities a row can be
// written at are the panel's vocabulary, and a console method is called each of them too.
/** What `logs.ts` (not ported) filters by. */
export type LogLevel = "error" | "warn" | "info" | "debug";

/**
 * The three commands `codelet/extensions/logs` answers a channel with. Names rather than an
 * import: the panel is one extension among the list a workbench was handed, and the host has
 * to go on working when it is not in it.
 */
export const LOGS = { write: "logs.write", clear: "logs.clear", toggle: "logs.toggle" } as const;


/**
 * A channel's own end of `createOutputChannel`. `sink` is where its lines actually go, which
 * is the panel's or the console's and never this object's business; `pending` is the line
 * `append` is halfway through building, which whatever is written next finishes.
 */
export function outputChannel(
  name: string,
  sink: {
    write: (level: LogLevel, args: readonly unknown[]) => void;
    clear: () => void;
    reveal: (show: boolean) => void;
  },
): LogOutputChannel {
  let pending = "";
  let disposed = false;
  const take = () => {
    const text = pending;
    pending = "";
    return text;
  };
  const write = (level: LogLevel, args: readonly unknown[]) => {
    if (!disposed) sink.write(level, args);
  };
  const line =
    (level: LogLevel) =>
    (message: unknown, ...args: unknown[]) => {
      // A half-built line is finished by the log call after it rather than left stranded.
      if (pending) write("info", [take()]);
      write(level, [message, ...args]);
    };
  return {
    name,
    append: (value) => {
      pending += value;
    },
    appendLine: (value) => write("info", [take() + value]),
    replace: (value) => {
      take();
      if (!disposed) sink.clear();
      write("info", [value]);
    },
    clear: () => {
      take();
      if (!disposed) sink.clear();
    },
    show: () => {
      if (!disposed) sink.reveal(true);
    },
    hide: () => {
      if (!disposed) sink.reveal(false);
    },
    dispose: () => {
      disposed = true;
    },
    trace: line("debug"),
    debug: line("debug"),
    info: line("info"),
    warn: line("warn"),
    error: line("error"),
  };
}
