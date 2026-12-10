import {
  type Range as CmRange,
  RangeSet,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import type { ThemableDecorationAttachmentRenderOptions } from "../../extensions/api/decoration.ts";
import type { Position } from "../../extensions/api/position.ts";
import type { EditorDecoration } from "../../extensions/host.ts";

/**
 * What an editor reads its decorations through, scoped to the file it is showing — the shape
 * `DiagnosticSource` has and built over the extension host the same way. A peer's caret is
 * what it is for; nothing else in the workbench knows what a decoration type is.
 */
export interface DecorationSource {
  read(): readonly EditorDecoration[];
  onDidChange(listener: () => void): () => void;
}

/**
 * Clamped rather than dropped, and for the same reason `diagnostics.ts` clamps: what named
 * this position was answering about the text it last saw, which is a keystroke behind this
 * one. Written out again here rather than shared — a page drawing carets should not load the
 * squiggles and their tooltip to get four lines of arithmetic.
 */
function offsetOf(doc: Text, position: Position): number {
  const line = doc.line(Math.min(Math.max(position.line, 0) + 1, doc.lines));
  return Math.min(line.from + Math.max(position.character, 0), line.to);
}

/**
 * Every option that is a CSS declaration, against the property it is written as — the mark's
 * and the attachment's together, no name meaning two things across the two. A table rather
 * than a line each: the option sets are nothing but this, so adding one is a row.
 */
const PROPERTIES: Record<string, string> = {
  backgroundColor: "background-color",
  color: "color",
  opacity: "opacity",
  letterSpacing: "letter-spacing",
  fontStyle: "font-style",
  fontWeight: "font-weight",
  textDecoration: "text-decoration",
  cursor: "cursor",
  border: "border",
  borderColor: "border-color",
  borderRadius: "border-radius",
  borderSpacing: "border-spacing",
  borderStyle: "border-style",
  borderWidth: "border-width",
  outline: "outline",
  outlineColor: "outline-color",
  outlineStyle: "outline-style",
  outlineWidth: "outline-width",
  width: "width",
  height: "height",
  margin: "margin",
};

/**
 * The options as one inline style: every value is a CSS string and goes through as written.
 * Several layers, the later winning — which is the ordinary rule for a repeated declaration,
 * so a `dark` half is written after the options it overrides rather than merged into them.
 */
const styleOf = (...layers: (object | undefined)[]): string => {
  const declarations: string[] = [];
  for (const layer of layers) {
    for (const [name, value] of Object.entries(layer ?? {})) {
      const property = PROPERTIES[name];
      if (property && typeof value === "string") declarations.push(`${property}:${value}`);
    }
  }
  return declarations.join(";");
};

/** The same for a label, whose themed half overrides property by property rather than whole. */
const attachmentOf = (
  ...layers: (ThemableDecorationAttachmentRenderOptions | undefined)[]
): ThemableDecorationAttachmentRenderOptions | undefined =>
  layers.some(Boolean) ? Object.assign({}, ...layers) : undefined;

/**
 * The one thing drawn as an element rather than as a style over text: a label either side of
 * the range, and — where the range is empty — the range itself. A caret is a decoration of no
 * width, and a mark of no width paints nothing, so what stands in for one is a span the type's
 * own `border` is drawn on. The style codelet writes goes first, so anything the extension said
 * about the same property wins on the ordinary CSS rule.
 *
 * **A label is drawn out of the line's flow**, in a bubble over the text rather than inside it.
 * An extension asks for a word in one colour on another ({@link ThemableDecorationAttachmentRenderOptions})
 * and what that looks like is this file's, as what a `ThemeIcon` looks like is `Icon.tsx`'s —
 * which is the only reason the shape can be this without widening an API that is a subset of
 * VSCode's on purpose. In the flow it could not stay: a name tag between two characters pushes
 * the rest of the line sideways, so every peer's caret would move the code it is pointing at,
 * and two peers on one line would push it twice.
 *
 * `first` is what a bubble on the top line does instead, that being the one place there is
 * nothing above to draw over.
 *
 * A hint is the case this is not: it has to sit in the flow, which is why
 * `components/language.ts` draws one with a widget of its own rather than reusing this.
 */
class Attachment extends WidgetType {
  constructor(
    readonly style: string,
    readonly text: string,
    readonly first = false,
  ) {
    super();
  }

  override eq(other: Attachment): boolean {
    return other.style === this.style && other.text === this.text && other.first === this.first;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    // A line tall and no width at all. The height is the whole of what makes either shape
    // work: an empty inline-block is **zero** high, so a caret's border would be a 2px stud
    // sitting on the baseline and a tag placed above the box would be placed above nothing.
    // `1lh` is the line box exactly, so a box of it can never grow one — and the `1.4em` before
    // it is that same number written for a browser with no `lh` yet, 1.4 being CodeMirror's own
    // base `line-height`. Aligned to the top for the same reason: the box is the line.
    const line = "display:inline-block;width:0;height:1.4em;height:1lh;vertical-align:top";
    if (!this.text) {
      span.style.cssText = `${line};${this.style}`;
      return span;
    }
    span.style.cssText = `${line};position:relative`;
    const bubble = span.appendChild(document.createElement("span"));
    bubble.textContent = this.text;
    // Up and to the right of the caret, clear of it by a couple of pixels on both, and square
    // on the corner nearest it so the tag reads as that caret's rather than as a thing floating
    // over the line. Nothing here takes a click: it hangs over the line above, where the
    // reader's pointer is still the document's.
    bubble.style.cssText =
      `position:absolute;left:2px;${this.first ? "top" : "bottom"}:calc(100% + 2px);` +
      `border-radius:${this.first ? "0 4px 4px 4px" : "4px 4px 4px 0"};` +
      "padding:0 4px;font-size:10px;line-height:15px;font-weight:500;white-space:nowrap;" +
      // Glass: the colour the extension gave is meant to be translucent, so what is under the
      // tag is blurred rather than merely tinted, a white rim catches the edge, and a highlight
      // falls down the top half of it. All three are inert if the colour handed over is opaque —
      // it stays a flat tag, which is what an extension asking for one gets.
      "backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);" +
      "border:1px solid #ffffff40;background-image:linear-gradient(#ffffff40,#ffffff00 60%);" +
      // One shadow layer where a panel gets the shell's two: what this has to lift off is a
      // line of code a few pixels under it, not a whole surface.
      `box-shadow:0 1px 3px #00000029;pointer-events:none;user-select:none;z-index:2;${this.style}`;
    return span;
  }
}

const setEffect = StateEffect.define<DecorationSet>();

/** Held and mapped through every edit after, so what is showing stays put until the next set. */
const field = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    for (const effect of tr.effects) if (effect.is(setEffect)) return effect.value;
    return set.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * Pushed straight into the view, with the extension arriving on the push: nothing has to be in
 * the editor's setup for this to work, which is what keeps every byte of it out of a workbench
 * that decorates nothing. The same arrangement `showDiagnostics` is attached by.
 */
export function showEditorDecorations(
  view: EditorView,
  decorations: readonly EditorDecoration[],
  dark = false,
): void {
  const doc = view.state.doc;
  const ranges: CmRange<Decoration>[] = [];
  for (const { options, ranges: found } of decorations) {
    // Read once per type rather than per range, and here rather than by the extension: the
    // workbench is what holds the theme, which is the whole reason these two members exist.
    const themed = dark ? options.dark : options.light;
    const style = styleOf(options, themed);
    const line = options.isWholeLine === true;
    const labels = (["before", "after"] as const).map((side) => {
      const attachment = attachmentOf(options[side], themed?.[side]);
      return attachment?.contentText ? attachment : undefined;
    });
    for (const range of found) {
      const from = offsetOf(doc, range.start);
      const to = Math.max(offsetOf(doc, range.end), from);
      if (style && line) {
        // A line decoration is a class on the line box, so it can only be placed at a line's
        // start — and a range covering three lines paints all three, as VSCode's does.
        const decoration = Decoration.line({ attributes: { style } });
        const last = doc.lineAt(to).number;
        for (let number = doc.lineAt(from).number; number <= last; number++) {
          ranges.push(decoration.range(doc.line(number).from));
        }
      } else if (style) {
        ranges.push(
          from < to
            ? Decoration.mark({ attributes: { style } }).range(from, to)
            : // Side 1: after anything already sitting at that offset, and before the label.
              Decoration.widget({ widget: new Attachment(style, ""), side: 1 }).range(from),
        );
      }
      // The labels sit either side of the range, as VSCode's two do — and either side of the
      // caret where the range is one. Which line each lands on is read here rather than in the
      // widget: a widget is built from what it was given and knows nothing of the document.
      const [before, after] = labels;
      if (before) {
        const first = doc.lineAt(from).number === 1;
        const widget = new Attachment(styleOf(before), before.contentText!, first);
        ranges.push(Decoration.widget({ widget, side: -1 }).range(from));
      }
      if (after) {
        const first = doc.lineAt(to).number === 1;
        const widget = new Attachment(styleOf(after), after.contentText!, first);
        ranges.push(Decoration.widget({ widget, side: 2 }).range(to));
      }
    }
  }
  const effects: StateEffect<unknown>[] = [setEffect.of(RangeSet.of(ranges, true))];
  if (view.state.field(field, false) === undefined) {
    effects.push(StateEffect.appendConfig.of(field));
  }
  view.dispatch({ effects });
}
