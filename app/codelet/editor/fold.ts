import { foldGutter, foldKeymap, foldService } from "@codemirror/language";

import type { EditorState } from "@codemirror/state";

import { keymap } from "@codemirror/view";

import type { Extension } from "../types.ts";
import { indentOf } from "./column.ts";

/**
 * Folding by indentation: a rangi grammar's tree is flat, with no block node to hang a
 * fold range on. Indentation also covers Python and YAML, which have no braces at all.
 */
export const folding: Extension = [
  foldService.of(foldByIndent),
  foldGutter(),
  keymap.of(foldKeymap),
];

/** From the end of the line to the last line indented deeper than it. */
function foldByIndent(state: EditorState, lineStart: number, lineEnd: number) {
  const { doc, tabSize } = state;
  const start = doc.lineAt(lineStart);
  const base = indentOf(start.text, tabSize);
  if (base === null) return null;

  let to: number | null = null;
  for (let number = start.number + 1; number <= doc.lines; number++) {
    const line = doc.line(number);
    const indent = indentOf(line.text, tabSize);
    // A blank line neither ends the block nor extends it: the next real line decides.
    if (indent === null) continue;
    if (indent <= base) break;
    to = line.to;
  }

  return to === null ? null : { from: lineEnd, to };
}
