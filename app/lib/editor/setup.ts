import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";

import { bracketMatching, HighlightStyle, syntaxHighlighting } from "@codemirror/language";

import { EditorState } from "@codemirror/state";

import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
  scrollPastEnd,
} from "@codemirror/view";

import { fontSize, mobileFontSize, type Theme } from "../theme.ts";
import type { Extension } from "../types.ts";
import { brackets, bracketsKeymap } from "./brackets.ts";
import { completion, completionSources, documentCompletions } from "./complete.ts";
import { find } from "./find.ts";
import { folding } from "./fold.ts";
import { indentation } from "./indent.ts";
import { selectionMatches, selectNextOccurrence } from "./matches.ts";
import { TOKEN_TAGS } from "./rangi.ts";
import { lineSelection } from "./select.ts";

/**
 * Smaller than CodeMirror's `basicSetup`, and none of it CodeMirror's: no lint, and the
 * completion popup, the find widget, the selection matches with `Mod-d` and bracket closing
 * are `complete.ts`, `find.ts`, `matches.ts` and `brackets.ts` rather than the three packages
 * that carry them.
 */
export const defaultSetup: Extension = [
  lineSelection,
  folding,
  highlightActiveLineGutter(),
  highlightActiveLine(),
  highlightSpecialChars(),
  selectionMatches,
  history(),
  drawSelection(),
  dropCursor(),
  scrollPastEnd(),
  bracketMatching(),
  brackets,
  // Ahead of `indentation` and of the keymap below, both of which bind keys an open popup
  // owns: Tab is indent's, Enter and Escape the default keymap's. The words in the document
  // are the only source an editor on its own has; the workbench adds a server's to them.
  completion,
  completionSources.of(documentCompletions),
  // After completion, whose popup owns Escape while it is up, and before the keymap below,
  // where the default binding for Escape only simplifies the selection.
  find,
  indentation,
  // Alt-drag draws a column, Mod-click adds a cursor, Mod-d adds the next occurrence —
  // none of which can hold more than one range without this.
  EditorState.allowMultipleSelections.of(true),
  rectangularSelection(),
  crosshairCursor(),
  keymap.of([
    // Before the default keymap: both bind Backspace, and only this one deletes a bracket
    // together with the one it closed.
    ...bracketsKeymap,
    ...defaultKeymap,
    ...historyKeymap,
    { key: "Mod-d", run: selectNextOccurrence, preventDefault: true },
  ]),
];

/**
 * The chrome and the token colours. Built once per theme and cached on its identity: both an
 * `EditorView.theme` and a `HighlightStyle` carry a style module injected when first used, so
 * building a pair per reconfigure would add the same rules to the document again and again.
 */
export function themeFor(theme: Theme): Extension {
  let extension = built.get(theme);
  if (!extension) {
    // `theme.ts`'s token table as the style the view paints, through the tags `rangi.ts` gives
    // each token type — so the style still maps standard highlight tags and knows no grammar
    // is behind them, and the stand-in reads the same table without reaching CodeMirror for it.
    extension = [
      chrome(theme),
      syntaxHighlighting(
        HighlightStyle.define(
          // A token type this grammar has no tag for is dropped rather than defined against
          // `undefined`: a theme is an object anyone may write, and rangi may name one more.
          Object.entries(theme.tokens)
            .filter(([type]) => TOKEN_TAGS[type])
            .map(([type, style]) => ({ tag: TOKEN_TAGS[type]!, ...style })),
        ),
      ),
    ];
    built.set(theme, extension);
  }
  return extension;
}

const built = new WeakMap<Theme, Extension>();

/**
 * Its own extension, not part of `chrome`: it follows the viewport, not an option. A
 * `@media` rule can't be scoped to one view — style-mod leaves it unprefixed, reaching
 * every editor on the page.
 */
export const sizeFor = (mobile: boolean): Extension =>
  EditorView.theme({ "&": { fontSize: `${mobile ? mobileFontSize : fontSize}px` } });

/**
 * Its own extension for the same reason, and follows the viewport the same way unless a host
 * says otherwise: a line off the right of a phone is a line that has to be dragged into view,
 * and the one gesture along the row there is the scroll.
 */
export const wrapFor = (wrap: boolean): Extension => (wrap ? EditorView.lineWrapping : []);

/**
 * The only theme over the view's base one, which `theme.dark` picks the half of that applies —
 * a base theme is the lower precedence, so every selector here wins where the two meet.
 * `height: 100%` fills a parent of definite height, else resolves to `auto` and grows with it.
 */
const chrome = (theme: Theme): Extension => {
  // What everything floating over the code wears, written once so the three surfaces cannot
  // drift: the tint is barely a tint and the blur is what makes it a surface at all, which
  // is what leaves the code beneath as colour rather than as something still being read.
  // Prefixed, unlike the gutters': a browser ignoring this is left with 15% of a panel.
  const glass = {
    background: `${theme.panel}14`,
    backdropFilter: "blur(16px) saturate(180%)",
    WebkitBackdropFilter: "blur(16px) saturate(180%)",
  };

  return EditorView.theme(
    {
      "&": {
        height: "100%",
        background: "transparent",
        color: theme.fg,
        // Kills the double-tap zoom a phone fires past the end of a line, without touching
        // pinch or pan. The zoom a tap itself triggers is the page's `maximum-scale` to stop
        // — see `.agents/editor.md`.
        touchAction: "manipulation",
      },
      "&.cm-focused": { outline: "none" },
      // Content scrolls under the fixed gutters, so they carry their own blurred
      // background — a long line passing beneath reads as depth, not through the numbers.
      ".cm-gutters": {
        background: `${theme.bg}d9`,
        backdropFilter: "blur(2px)",
        border: "0",
        color: theme.muted,
      },
      // Not selectable text: on a phone a long press would raise the selection magnifier
      // over the wrong thing, since these numbers already select their line.
      ".cm-lineNumbers .cm-gutterElement": {
        cursor: "pointer",
        WebkitUserSelect: "none",
        userSelect: "none",
      },
      ".cm-activeLine, .cm-activeLineGutter": { background: theme.hover },
      // After the active line, which the last line of a selection is: of two backgrounds on
      // one element it is the later rule that shows.
      ".cm-selectedLineGutter": { background: theme.selection },
      // The line's own `padding-left`, which its selection rectangle starts after. A shadow
      // rather than a background, so the active line keeps the one it has.
      ".cm-selectedLine": { boxShadow: `inset 6px 0 0 ${theme.selection}` },
      // The base theme's own selector, which is this specific; the palette owns the colour
      // because `renderEditorHTML` paints the same one before the view exists.
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
        { background: theme.selection },
      // Defaults to a green that belongs to no palette. `.cm-documentHighlight` is the same
      // thing a provider answered rather than the text matched — every other occurrence of the
      // name under the caret — so it takes the same tint, and the one written to takes it
      // louder. Here rather than beside the code that draws them (`components/language.ts`),
      // that file being appended to a view whose theme it must not name.
      ".cm-selectionMatch, .cm-documentHighlight": { background: `${theme.accent}33` },
      ".cm-documentHighlightWrite": { background: `${theme.accent}59` },
      // What a provider wrote into the line and the file does not hold, in the colour a
      // comment already reads as: it has to be legible and it must not read as code.
      ".cm-inlayHint": {
        color: theme.muted,
        background: `${theme.muted}1f`,
        borderRadius: "3px",
        padding: "0 2px",
        fontSize: "90%",
      },
      // Every popup anything raises — a hover, a diagnostic, the completion list — is one of
      // these. The view's base theme paints it a grey of its own; this is what shows instead.
      ".cm-tooltip": {
        ...glass,
        border: `1px solid ${theme.line}`,
        borderRadius: "4px",
        color: theme.fg,
        boxShadow: "0 2px 8px #0000002e",
      },
      // The completion popup's own palette; its structure is `complete.ts`'s. The letter
      // beside a label is coloured by the highlight style rather than from here, being the
      // colour that kind of thing already wears in the document.
      ".cm-completions li[aria-selected]": { background: theme.selection },
      ".cm-completionDetail": { color: theme.muted },
      ".cm-completionMatch": { color: theme.accent },
      ".cm-completionInfo": { borderLeft: `1px solid ${theme.line}`, padding: "4px 8px" },
      // The parameter hints' palette; `signature.ts` lays them out. The argument being
      // written is the accent the same way a matched character in the list is.
      ".cm-signatureActive": { color: theme.accent },
      ".cm-signatureCount": { color: theme.muted },
      // The find widget's palette; `find.ts` lays it out. It floats over the content, so it
      // carries the panel's own background rather than the base theme's full-width bar.
      ".cm-find": {
        ...glass,
        border: `1px solid ${theme.line}`,
        color: theme.fg,
        boxShadow: "0 2px 8px #0000002e",
      },
      // The field is the box around the input, the toggles inside it included, so the ring a
      // focus draws belongs to the box rather than to what has the caret.
      ".cm-find-box": {
        background: theme.bg,
        border: `1px solid ${theme.line}`,
        color: theme.fg,
      },
      ".cm-find-box:focus-within": { borderColor: theme.accent },
      ".cm-find-count": { color: theme.muted },
      ".cm-find-button:hover": { background: theme.hover },
      // The same tint the matches themselves take, an option being what puts them there.
      ".cm-find-on": { background: `${theme.accent}33` },
      ".cm-findMatch": { background: `${theme.accent}33` },
      // The one being looked at, which the selection is also on: what shows over it has to be
      // the outline rather than a second fill.
      ".cm-findMatch-current": { outline: `1px solid ${theme.accent}` },
      // Hovers stack into one popup, a section each; only the base theme rules a light one.
      ".cm-tooltip-section:not(:first-child)": { borderTop: `1px solid ${theme.line}` },
      // A doc comment's inline markdown. Here rather than with the structure that produces it,
      // for the same reason `.cm-tooltip` is: these are the two colours the popup wears.
      ".cm-tooltip code": { background: theme.line, borderRadius: "3px", padding: "0 3px" },
      ".cm-tooltip a": { color: theme.accent },
      ".cm-foldPlaceholder": {
        background: theme.hover,
        border: "0",
        color: theme.muted,
        padding: "0 4px",
      },
    },
    { dark: theme.dark },
  );
};
