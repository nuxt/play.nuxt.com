import { EditorSelection, type EditorState, type StateCommand } from "@codemirror/state";

import { EditorView, type KeyBinding } from "@codemirror/view";

import type { Extension } from "../types.ts";

/** An opener to the closer it wants; a quote closes itself. */
const PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "'": "'",
  '"': '"',
  "`": "`",
};

const CLOSERS = new Set(Object.values(PAIRS));

/** What a pair may open before: nothing, space, or something that already closes. */
const BEFORE = /^[\s)\]}>,;:]?$/;

/** A quote after one of these is an apostrophe, not the start of a string. */
const WORD = /[\w$]/;

const after = (state: EditorState, pos: number): string => state.sliceDoc(pos, pos + 1);

/** A closer already sitting where one would be typed is stepped past, not doubled. */
function typeOver(view: EditorView, text: string): boolean {
  const { state } = view;
  if (!state.selection.ranges.every((r) => r.empty && after(state, r.head) === text)) return false;

  view.dispatch(
    state.update(
      state.changeByRange((range) => ({ range: EditorSelection.cursor(range.head + 1) })),
      { scrollIntoView: true, userEvent: "move.character" },
    ),
  );
  return true;
}

/** The pair around a selection, or around the caret wherever one reads as a pair at all. */
function open(view: EditorView, text: string, closer: string): boolean {
  const { state } = view;
  const opens = (r: { head: number }) =>
    BEFORE.test(after(state, r.head)) &&
    // A quote is its own closer, so nothing but what precedes it says which one it is.
    !(text === closer && WORD.test(state.sliceDoc(r.head - 1, r.head)));

  const wrapping = state.selection.ranges.some((r) => !r.empty);
  if (!wrapping && !state.selection.ranges.every(opens)) return false;

  view.dispatch(
    state.update(
      // Both inserts land on the caret where a range is empty, leaving it between them.
      state.changeByRange((range) => ({
        changes: [
          { from: range.from, insert: text },
          { from: range.to, insert: closer },
        ],
        range: EditorSelection.range(range.from + 1, range.to + 1),
      })),
      { scrollIntoView: true, userEvent: "input.type" },
    ),
  );
  return true;
}

/** An empty pair goes as the pair it is, where Backspace would take one character of it. */
const deletePair: StateCommand = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const paired = (r: { empty: boolean; head: number }) =>
    r.empty && PAIRS[state.sliceDoc(r.head - 1, r.head)] === after(state, r.head);
  if (!state.selection.ranges.every(paired)) return false;

  dispatch(
    state.update(
      state.changeByRange((range) => ({
        changes: { from: range.head - 1, to: range.head + 1 },
        range: EditorSelection.cursor(range.head - 1),
      })),
      { scrollIntoView: true, userEvent: "delete.backward" },
    ),
  );
  return true;
};

/**
 * Closing brackets by hand rather than through `@codemirror/autocomplete`, which is a
 * completion engine `defaultSetup` wants none of for the 3.6kB it costs. Less than that
 * package does: a closer is typed over whenever one is already there, rather than only where
 * this put it, which is what leaves nothing to remember between keystrokes.
 */
export const brackets: Extension = EditorView.inputHandler.of((view, from, to, text) => {
  const main = view.state.selection.main;
  // Only a keystroke over the selection the state holds — a paste, a composition or a
  // replacement the view is already resolving is its own business.
  if (view.compositionStarted || view.state.readOnly) return false;
  if (text.length !== 1 || from !== main.from || to !== main.to) return false;

  if (CLOSERS.has(text) && typeOver(view, text)) return true;
  const closer = PAIRS[text];
  return closer ? open(view, text, closer) : false;
});

/** Its own export: Backspace has to be bound ahead of `defaultKeymap`, which also binds it. */
export const bracketsKeymap: readonly KeyBinding[] = [{ key: "Backspace", run: deletePair }];
