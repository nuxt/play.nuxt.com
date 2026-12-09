import { RangeSet, type Range, StateEffect, StateField, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, hoverTooltip } from "@codemirror/view";
import {
  type Diagnostic,
  DiagnosticSeverity,
  DiagnosticTag,
} from "../../extensions/api/languages.ts";
import type { Position } from "../../extensions/api/position.ts";
import { SEVERITY, severityOf, sourceOf } from "./severity.ts";

/**
 * What an editor reads its diagnostics through, scoped to the file it is showing. The shell
 * builds it over the extension host; nothing else in the workbench knows what a diagnostic is.
 */
export interface DiagnosticSource {
  read(): readonly Diagnostic[];
  onDidChange(listener: () => void): () => void;
}

const nameOf = (diagnostic: Diagnostic): string => severityOf(diagnostic).name;

/**
 * What one is drawn as. A tag is a second thing to say beside the severity — the span is
 * unused, or it is deprecated — so both are drawn, and VSCode's own reading of the pair is
 * the one here: a hint that already says what it is by fading or by a line through it does
 * not also squiggle, having nothing left to add. Anything worse than a hint keeps its colour.
 */
function classOf(diagnostic: Diagnostic): string {
  const tags = diagnostic.tags ?? [];
  const found: string[] = [];
  if (tags.includes(DiagnosticTag.Unnecessary)) found.push("cm-diagnosticUnnecessary");
  if (tags.includes(DiagnosticTag.Deprecated)) found.push("cm-diagnosticDeprecated");
  if (found.length === 0 || diagnostic.severity !== DiagnosticSeverity.Hint) {
    found.push("cm-diagnosticRange", `cm-diagnosticRange-${nameOf(diagnostic)}`);
  }
  return found.join(" ");
}

/**
 * A place that is off the end of a line, or of the document, is clamped rather than dropped:
 * a server answers about the text it was last sent, which is a keystroke behind this one.
 */
function offsetOf(doc: Text, position: Position): number {
  const line = doc.line(Math.min(Math.max(position.line, 0) + 1, doc.lines));
  return Math.min(line.from + Math.max(position.character, 0), line.to);
}

/**
 * An empty range is widened to a character, the way VSCode draws one: a mark of no width
 * paints nothing, and the place a server means by it — the caret before a missing brace —
 * is exactly where something has to show. An empty line has no character to widen onto, and
 * that one diagnostic is dropped rather than answered with a mark nobody can see or hover.
 */
function rangeOf(doc: Text, diagnostic: Diagnostic): [number, number] {
  const from = offsetOf(doc, diagnostic.range.start);
  let to = offsetOf(doc, diagnostic.range.end);
  if (to > from) return [from, to];
  const line = doc.lineAt(from);
  to = Math.min(from + 1, line.to);
  return to > from ? [from, to] : [Math.max(from - 1, line.from), from];
}

const setEffect = StateEffect.define<DecorationSet>();

/**
 * The whole of what is held: a mark per diagnostic, carrying the diagnostic it came from so
 * the tooltip has somewhere to read it. Overlapping ones are left overlapping rather than cut
 * into segments — CodeMirror nests the marks, and `between` finds every one under a position.
 */
const field = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    for (const effect of tr.effects) if (effect.is(setEffect)) return effect.value;
    return set.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Two pixels of a wave, repeated along the bottom of the range. */
const squiggle = (colour: string) =>
  `url('data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="6" height="3"><path d="m0 2.5 l2 -1.5 l1 0 l2 1.5 l1 0" stroke="${colour}" fill="none" stroke-width=".7"/></svg>`,
  )}')`;

/**
 * A base theme rather than the editor's, for the one thing only a base theme can say:
 * `&light`/`&dark` resolve against the class the view carries, so a severity colour follows
 * the dark toggle. This is appended to the view and never reconfigured, so an
 * `EditorView.theme` here would be stuck on whichever palette was showing when it arrived.
 * The tooltip's own chrome is not written here at all — `.cm-tooltip` is the editor's, as
 * the hover tooltip's is.
 */
const theme = (() => {
  const rules: Record<string, Record<string, string>> = {
    ".cm-diagnosticRange": {
      backgroundPosition: "left bottom",
      backgroundRepeat: "repeat-x",
      paddingBottom: "0.7px",
    },
    // What a tag draws instead of a colour: VSCode's own two, and the whole of why a
    // diagnostic carries them — an unused import that faded says more than a squiggle under it.
    ".cm-diagnosticUnnecessary": { opacity: "0.6" },
    ".cm-diagnosticDeprecated": { textDecoration: "line-through" },
    ".cm-tooltip-diagnostic": { padding: "4px 8px", maxWidth: "min(60ch, 90vw)" },
    ".cm-diagnostic": { borderLeft: "3px solid transparent", paddingLeft: "6px" },
    ".cm-diagnostic + .cm-diagnostic": { marginTop: "4px" },
    ".cm-diagnosticSource": { fontSize: "90%", opacity: "0.7" },
  };
  for (const { name, light, dark } of SEVERITY) {
    rules[`&light .cm-diagnosticRange-${name}`] = { backgroundImage: squiggle(light) };
    rules[`&dark .cm-diagnosticRange-${name}`] = { backgroundImage: squiggle(dark) };
    rules[`&light .cm-diagnostic-${name}`] = { borderLeftColor: light };
    rules[`&dark .cm-diagnostic-${name}`] = { borderLeftColor: dark };
  }
  return EditorView.baseTheme(rules);
})();

/** One row per diagnostic under the pointer, its severity in the rule down the left. */
function tooltipFor(found: readonly Diagnostic[]): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "cm-tooltip-diagnostic";
  for (const diagnostic of found) {
    const row = document.createElement("div");
    row.className = `cm-diagnostic cm-diagnostic-${nameOf(diagnostic)}`;
    row.textContent = diagnostic.message;
    const source = sourceOf(diagnostic);
    if (source) {
      const span = document.createElement("span");
      span.className = "cm-diagnosticSource";
      span.textContent = ` ${source}`;
      row.append(span);
    }
    dom.append(row);
  }
  return dom;
}

const extension = [
  field,
  hoverTooltip((view, pos, side) => {
    const found: Diagnostic[] = [];
    let from = pos;
    let to = pos;
    view.state.field(field).between(pos, pos, (start, end, { spec }) => {
      // The edges belong to whichever side the pointer came in from, else a tooltip shows
      // for a range the pointer is only next to.
      if ((pos > start || side > 0) && (pos < end || side < 0)) {
        found.push(spec.diagnostic);
        from = Math.min(from, start);
        to = Math.max(to, end);
      }
    });
    if (found.length === 0) return null;
    return { pos: from, end: to, create: () => ({ dom: tooltipFor(found) }) };
  }),
  theme,
];

/**
 * Pushed straight into the view, and the extension arrives with the push: nothing has to be
 * in the editor's setup for this to work, which is what keeps every byte of this out of a
 * workbench that never sees a diagnostic. A field appended by a transaction still sees that
 * transaction's own effects, so the first publish shows in the same dispatch that enables it.
 * CodeMirror maps the ranges through every edit after, so what is showing stays put until
 * the next publish.
 */
export function showDiagnostics(view: EditorView, diagnostics: readonly Diagnostic[]): void {
  const doc = view.state.doc;
  const ranges: Range<Decoration>[] = [];
  for (const diagnostic of diagnostics) {
    const [from, to] = rangeOf(doc, diagnostic);
    if (from >= to) continue;
    ranges.push(Decoration.mark({ class: classOf(diagnostic), diagnostic }).range(from, to));
  }
  const effects: StateEffect<unknown>[] = [setEffect.of(RangeSet.of(ranges, true))];
  if (view.state.field(field, false) === undefined) {
    effects.push(StateEffect.appendConfig.of(extension));
  }
  view.dispatch({ effects });
}
