/**
 * A module of its own so the server's stand-in can measure indentation without importing
 * `@codemirror/state` for `countColumn` — one function that would otherwise pull the whole
 * editor into a bundle that only renders a string.
 *
 * `countColumn` walks grapheme clusters, which cannot occur in what is measured here: a
 * line's indentation is spaces and tabs, one column each, tabs widened to the next stop.
 */
export function indentOf(text: string, tabSize: number): number | null {
  const at = text.search(/\S/);
  if (at < 0) return null;

  let column = 0;
  for (let i = 0; i < at; i++)
    column += text.charCodeAt(i) === 9 ? tabSize - (column % tabSize) : 1;
  return column;
}
