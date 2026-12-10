import {
  EditorSelection,
  type EditorState,
  type Range,
  RangeSet,
  type SelectionRange,
  type Text,
} from "@codemirror/state";

import {
  Decoration,
  EditorView,
  GutterMarker,
  gutterLineClass,
  lineNumbers,
} from "@codemirror/view";

import type { Extension } from "../types.ts";

/**
 * A place in a document, 1-based. No column means the line's edge — near end for a
 * selection's start, far end for its end — so whole-line ranges need no column at all.
 */
export type Place = [line: number, column?: number];

/**
 * Where an editor is looking, in the terms that survive being written down and read back
 * into a document that has since been edited. A caret has no `to`.
 */
export interface Cursor {
  from: Place;
  to?: Place;
}

/** Columns only where they say something a line number does not. */
export function cursorOf(state: EditorState): Cursor {
  const { from, to, empty } = state.selection.main;
  const start = state.doc.lineAt(from);
  const column = (line: { from: number }, at: number) => at - line.from + 1;
  if (empty) return { from: [start.number, column(start, from)] };

  const end = state.doc.lineAt(to);
  return {
    from: from === start.from ? [start.number] : [start.number, column(start, from)],
    to: to === end.to ? [end.number] : [end.number, column(end, to)],
  };
}

/** Clamped throughout: a cursor can come from somewhere as loose as a URL. */
export function cursorRange(doc: Text, cursor: Cursor): SelectionRange {
  const anchor = offset(doc, cursor.from, false);
  return cursor.to
    ? EditorSelection.range(anchor, offset(doc, cursor.to, true))
    : EditorSelection.cursor(anchor);
}

function offset(doc: Text, [number, column]: Place, far: boolean): number {
  const line = doc.line(clamp(doc.lines, number));
  if (column === undefined) return far ? line.to : line.from;
  return line.from + clamp(line.length + 1, column) - 1;
}

const clamp = (max: number, value: number) => Math.min(Math.max(Math.trunc(value) || 1, 1), max);

/** Where every line a selection covers begins. `flush` drops one it only starts partway into. */
function selectedLines(state: EditorState, flush?: boolean): number[] {
  const starts: number[] = [];
  for (const range of state.selection.ranges) {
    if (range.empty) continue;
    const begin = state.doc.lineAt(range.from);
    const end = state.doc.lineAt(range.to);
    // A selection ending where a line begins covers everything above it, not that line.
    const last = end.from === range.to && end.length > 0 ? end.number - 1 : end.number;
    const first = begin.number + (flush && range.from !== begin.from ? 1 : 0);
    for (let line = first; line <= last; line++) starts.push(state.doc.line(line).from);
  }
  return starts;
}

const selectedGutter = new (class extends GutterMarker {
  override elementClass = "cm-selectedLineGutter";
})();

/**
 * The gutters sit above the selection layer, so nothing else ever tints them —
 * `highlightActiveLineGutter` only marks the head's line; this marks every selected one.
 */
const selectedLineGutter = gutterLineClass.compute(["selection"], (state) =>
  RangeSet.of(
    selectedLines(state).map((from): Range<GutterMarker> => selectedGutter.range(from)),
    true,
  ),
);

/**
 * The line padding a `coordsAtPos` rectangle leaves out, which would otherwise be a gap
 * next to the tinted gutter. `flush`, since a selection starting mid-line has nothing there.
 */
const selectedLinePad = EditorView.decorations.compute(["selection"], (state) =>
  RangeSet.of(
    selectedLines(state, true).map((from) => SELECTED_LINE.range(from)),
    true,
  ),
);

const SELECTED_LINE = Decoration.line({ class: "cm-selectedLine" });

/**
 * Selecting whole lines from the line-number gutter, GitHub-style. Replaces `lineNumbers()`
 * rather than sitting beside it, since `domEventHandlers` binds to one gutter column.
 * `pointerdown`, not `mousedown`: a tap's compatibility mouse events arrive late or not at all.
 */
export const lineSelection: Extension = [
  lineNumbers({
    domEventHandlers: {
      pointerdown: (view, line, event) => {
        const pointer = event as PointerEvent;
        if (pointer.button !== 0) return false;
        // A shift-click extends whatever the selection already holds, wherever it was made.
        anchor = pointer.shiftKey ? view.state.selection.main.anchor : line.from;
        if (pointer.pointerType === "touch") return tap(view, line.from);
        select(view, line.from);
        view.focus();
        drag(view);
        // Or the browser starts a text drag of the number that was pressed.
        return true;
      },
    },
  }),
  selectedLineGutter,
  selectedLinePad,
];

/** Where the range being dragged started. One pointer, so one of these. */
let anchor = 0;

function select(view: EditorView, head: number) {
  view.dispatch({
    selection: lines(view.state, anchor, head),
    scrollIntoView: true,
    userEvent: "select.pointer",
  });
}

/**
 * The anchor's line and the head's line, whole, stopping before the line break: the break
 * belongs to the next line, and a head there would draw the caret on the wrong one.
 */
function lines(state: EditorState, from: number, to: number): SelectionRange {
  const a = state.doc.lineAt(from);
  const head = state.doc.lineAt(to);
  return head.number < a.number
    ? EditorSelection.range(a.to, head.from)
    : EditorSelection.range(a.from, head.to);
}

function drag(view: EditorView) {
  const doc = view.dom.ownerDocument;
  const move = (event: PointerEvent) => {
    // The pointer leaves the gutter as it moves, so the line comes from the height rather
    // than from whatever it is over.
    select(view, view.lineBlockAtHeight(event.clientY - view.documentTop).from);
  };
  const up = () => {
    doc.removeEventListener("pointermove", move);
    doc.removeEventListener("pointerup", up);
  };
  doc.addEventListener("pointermove", move);
  doc.addEventListener("pointerup", up);
}

/**
 * A press might still turn into a scroll, so the default is kept and the line is taken only
 * on the lift. No `focus()` either: on a phone that would raise the keyboard over the selection.
 */
function tap(view: EditorView, head: number): false {
  const doc = view.dom.ownerDocument;
  const end = (event: Event) => {
    doc.removeEventListener("pointerup", end);
    doc.removeEventListener("pointercancel", end);
    if (event.type === "pointerup") select(view, head);
  };
  doc.addEventListener("pointerup", end);
  doc.addEventListener("pointercancel", end);
  return false;
}
