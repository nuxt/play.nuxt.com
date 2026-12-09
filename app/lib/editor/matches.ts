import { EditorSelection, type EditorState, type StateCommand } from "@codemirror/state";

import { Decoration, type DecorationSet, EditorView, ViewPlugin } from "@codemirror/view";

import type { Extension, ViewUpdate } from "../types.ts";

/** Past this the selection is prose, not a token worth finding again. */
const MAX_LENGTH = 100;

/** Past this the page is striped rather than told anything, so nothing is painted at all. */
const MAX_MATCHES = 100;

const MATCH = Decoration.mark({ class: "cm-selectionMatch" });

/** What a selection asks to be shown: one range, non-empty, and within one line. */
function query(state: EditorState): string | null {
  const { ranges, main } = state.selection;
  if (ranges.length !== 1 || main.empty || main.to - main.from > MAX_LENGTH) return null;
  const text = state.sliceDoc(main.from, main.to);
  return text.includes("\n") ? null : text;
}

/** Only the viewport is scanned: what is not on screen has nothing to paint. */
function matches(view: EditorView): DecorationSet {
  const { state } = view;
  const text = query(state);
  if (!text) return Decoration.none;

  const { main } = state.selection;
  const found = [];
  for (const part of view.visibleRanges) {
    const slice = state.sliceDoc(part.from, part.to);
    for (let at = slice.indexOf(text); at >= 0; at = slice.indexOf(text, at + text.length)) {
      const from = part.from + at;
      // Not the selection itself, which already carries a background of its own.
      if (from < main.to && from + text.length > main.from) continue;
      if (found.length === MAX_MATCHES) return Decoration.none;
      found.push(MATCH.range(from, from + text.length));
    }
  }
  // In order: the visible ranges are, and so is a scan of each.
  return Decoration.set(found);
}

/**
 * `highlightSelectionMatches` without `@codemirror/search`, which is a search panel the
 * workbench replaces (`codelet/extensions/search`) around the two things this file is.
 */
export const selectionMatches: Extension = ViewPlugin.define(
  (view) => ({
    decorations: matches(view),
    update(update: ViewUpdate) {
      if (update.selectionSet || update.docChanged || update.viewportChanged) {
        this.decorations = matches(update.view);
      }
    },
  }),
  { decorations: (plugin) => plugin.decorations },
);

const select = (state: EditorState, selection: EditorSelection) =>
  state.update({ selection, scrollIntoView: true, userEvent: "select" });

/**
 * The next one after the last range, wrapping once. Whole words only where the selection is
 * itself a whole word — else adding an occurrence of `id` would take the one inside `width`.
 */
function nextOccurrence(state: EditorState, text: string): number | null {
  const { ranges, main } = state.selection;
  const word = state.wordAt(main.head);
  const whole = word !== null && word.from === main.from && word.to === main.to;
  const taken = new Set(ranges.map((range) => range.from));
  const doc = state.doc.toString();

  let at = ranges[ranges.length - 1]!.to;
  for (let wrapped = false; ;) {
    const found = doc.indexOf(text, at);
    // Everything after the last range has been passed; anything left is behind it.
    if (found < 0) {
      if (wrapped) return null;
      [at, wrapped] = [0, true];
      continue;
    }
    at = found + 1;
    // A wrapped pass runs back over the ranges that are already selected.
    if (taken.has(found)) continue;
    if (!whole) return found;
    const around = state.wordAt(found);
    if (around?.from === found && around.to === found + text.length) return found;
  }
}

/**
 * `Mod-d`: the word around each caret on the first press, one more occurrence of it on
 * every press after — `selectNextOccurrence` as the search package binds it.
 */
export const selectNextOccurrence: StateCommand = ({ state, dispatch }) => {
  const { ranges, mainIndex } = state.selection;
  if (ranges.some((range) => range.empty)) {
    const words = EditorSelection.create(
      ranges.map((range) => state.wordAt(range.head) ?? EditorSelection.cursor(range.head)),
      mainIndex,
    );
    // A caret sitting where there is no word leaves the selection as it was.
    if (words.eq(state.selection)) return false;
    dispatch(select(state, words));
    return true;
  }

  const text = state.sliceDoc(ranges[0]!.from, ranges[0]!.to);
  if (ranges.some((range) => state.sliceDoc(range.from, range.to) !== text)) return false;
  const next = nextOccurrence(state, text);
  if (next === null) return false;

  dispatch(
    select(
      state,
      EditorSelection.create(
        [...ranges, EditorSelection.range(next, next + text.length)],
        ranges.length,
      ),
    ),
  );
  return true;
};
