import type { Diagnostic } from "../../extensions/api/languages.ts";
import { darkTheme, lightTheme } from "../../theme.ts";
import type { IconName } from "./icons.ts";

/**
 * In `DiagnosticSeverity` order, whose numbers are the contract: what each severity is
 * called, the glyph that stands for it, and the colour it paints on a light theme and on a
 * dark one — VSCode's own error, warning and info, and the palette's muted for a hint. The
 * colours are written out rather than taken from a `Theme` because a severity is not chrome:
 * a host matching its own does not want these to move.
 *
 * Its own module, and one that reaches for nothing: the squiggles are a chunk no workbench
 * fetches until a diagnostic arrives (`diagnostics.ts`), while the panel's rows are in the
 * shell from the start — a table held by either would have pulled the one into the other.
 */
export const SEVERITY = [
  { name: "error", icon: "error", light: "#e51400", dark: "#f14c4c" },
  { name: "warning", icon: "warning", light: "#bf8803", dark: "#cca700" },
  { name: "info", icon: "info", light: "#1a85ff", dark: "#3794ff" },
  { name: "hint", icon: "info", light: lightTheme.muted, dark: darkTheme.muted },
] as const satisfies readonly { name: string; icon: IconName; light: string; dark: string }[];

/** A severity outside the four reads as an error, which is what a missing one means too. */
export const severityOf = ({ severity }: Diagnostic) => SEVERITY[severity] ?? SEVERITY[0];

/**
 * `ts(2304)`, as VSCode writes it. The object form of a code also names a page to read about
 * it; only its value is ever shown.
 */
export function sourceOf({ source, code }: Diagnostic): string | undefined {
  const value = typeof code === "object" ? code.value : code;
  if (value === undefined) return source;
  return source ? `${source}(${value})` : String(value);
}
