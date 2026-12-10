import { indentLess, indentMore } from "@codemirror/commands";

import {
  getIndentUnit,
  type IndentContext,
  indentOnInput,
  indentService,
  indentString,
} from "@codemirror/language";

import { countColumn, EditorSelection, EditorState, type StateCommand } from "@codemirror/state";

import { keymap } from "@codemirror/view";

import type { Extension } from "../types.ts";

/** A line whose last character opens a block, in every language that has the notion. */
const OPENS = /[([{:]$/;

/** A line that starts by closing one, `\s*` because it is what has been typed so far. */
const CLOSES = /^\s*[)\]}]/;

/**
 * Tab where the cursor is, not where the line starts. `indentWithTab` runs `indentMore`
 * for a caret too, which would shift the whole line instead of inserting whitespace.
 */
const indent: StateCommand = ({ state, dispatch }) => {
  if (state.selection.ranges.some((range) => !range.empty)) return indentMore({ state, dispatch });
  if (state.readOnly) return false;

  const unit = getIndentUnit(state);
  dispatch(
    state.update(
      state.changeByRange((range) => {
        const line = state.doc.lineAt(range.from);
        const column = countColumn(line.text.slice(0, range.from - line.from), state.tabSize);
        const insert = indentString(state, unit - (column % unit));
        return {
          changes: { from: range.from, insert },
          range: EditorSelection.cursor(range.from + insert.length),
        };
      }),
      { scrollIntoView: true, userEvent: "input" },
    ),
  );
  return true;
};

/**
 * Indentation by brackets, for the same reason `fold.ts` folds by them: no block node to
 * hang an `indentNodeProp` on. The trailing `:` covers Python and YAML, which open a block
 * with no bracket at all.
 */
export const indentation: Extension = [
  indentService.of(indentByBrackets),
  // Not attached to a language, so typing a closer re-indents its line whether or not the
  // document has a grammar.
  EditorState.languageData.of(() => [{ indentOnInput: /^\s*[)\]}]$/ }]),
  indentOnInput(),
  keymap.of([{ key: "Tab", run: indent, shift: indentLess }]),
];

function indentByBrackets(cx: IndentContext, pos: number): number {
  const doc = cx.state.doc;
  const line = doc.lineAt(pos);

  // What `pos` continues: the part of its own line that precedes it, or — when that is
  // only space, as it is for a line being re-indented — the last line holding anything.
  let head = doc.sliceString(line.from, pos).trimEnd();
  let from = line.from;
  for (let number = line.number - 1; head === "" && number >= 1; number--) {
    const above = doc.line(number);
    head = above.text.trimEnd();
    from = above.from;
  }
  if (head === "") return 0;

  // Empty across a simulated break, which is what keeps the line Enter opens between a
  // pair of brackets indented rather than closed.
  const closes = CLOSES.test(cx.textAfterPos(pos));
  const columns = cx.lineIndent(from) + (OPENS.test(head) ? cx.unit : 0) - (closes ? cx.unit : 0);
  return Math.max(0, columns);
}
