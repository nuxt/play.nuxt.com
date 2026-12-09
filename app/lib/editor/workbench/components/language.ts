import { foldService, highlightingFor, language } from "@codemirror/language";
import { type EditorState, type Extension, Prec, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  hoverTooltip,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { detectLanguage, tokenize } from "rangi";
import {
  applyCompletion,
  type Completion,
  type CompletionSource,
  completionSources,
  type CompletionType,
} from "../../editor/complete.ts";
import { grammars } from "../../editor/grammars.ts";
import { TOKEN_TAGS } from "../../editor/rangi.ts";
import type { Cursor } from "../../editor/select.ts";
import {
  signatureHelp,
  type SignatureResult,
  type SignatureSource,
  signatureSources,
} from "../../editor/signature.ts";
import {
  type CodeLens,
  Color,
  type ColorInformation,
  type CompletionContext,
  type CompletionItem,
  CompletionItemKind,
  CompletionTriggerKind,
  type DocumentHighlight,
  DocumentHighlightKind,
  type DocumentLink,
  type FoldingRange,
  hasLanguage,
  type Hover,
  type InlayHint,
  languageIdOf,
  type Location,
  type MarkdownString,
  type ParameterInformation,
  type SignatureHelp,
  type SignatureHelpContext,
  SignatureHelpTriggerKind,
} from "../../extensions/api/languages.ts";
import { Position, Range } from "../../extensions/api/position.ts";
import type { DataTransfer as Carried } from "../../extensions/api/transfer.ts";
import type { Command } from "../../extensions/api/tree.ts";
import { pathOf } from "../../extensions/api/uri.ts";
import type { AskKind, GoToKind } from "../../extensions/host/languages.ts";
import { iconNameOf, iconStroke } from "./icons.ts";
import { mimesCarried, transferOf } from "./transfer.ts";

/**
 * What a file whose name says nothing looks like. rangi scores the text against every
 * grammar it has and answers `plain` when none of them fits, which is no answer — as is a
 * name that maps to no id here. It is given the whole document: some languages are told
 * apart by how they open and close.
 *
 * The workbench's rather than the host's, since `codelet/extensions` carries no grammars
 * and this is the one thing on the page that already does.
 */
export function detectLanguageId(text: string): string | undefined {
  const id = languageIdOf(detectLanguage(text));
  return hasLanguage(id) && id !== "plaintext" ? id : undefined;
}

/**
 * What an editor asks about the file it is showing. The shell builds it over the extension
 * host, so nothing under `components/` knows what a provider is; both answer `undefined`
 * when no extension registered one, which is what makes attaching this unconditional.
 */
export interface LanguageServices {
  /** All four "go to" gestures, which are one request under four names ({@link GoToKind}). */
  goTo(position: Position, signal: AbortSignal, kind: GoToKind): Promise<Location | undefined>;
  /**
   * Everywhere the name is used, handed to whatever draws a list of places. Nothing of it is
   * drawn in the editor: a reference is as often in another file, and a peek is not a widget
   * this has. Answers whether it was asked, never whether anything came back.
   */
  showReferences(position: Position, name: string): void;
  /**
   * The three gestures that write, and each of them is the whole of one: the host asks the
   * reader for the new name, puts the actions to them, and applies whatever came back itself —
   * the field and the list being the shell's own chrome. So all three answer whether they were
   * asked, as {@link showReferences} does, rather than whether anything was written.
   */
  format(range?: Range): void;
  rename(position: Position): void;
  codeActions(range: Range): void;
  /**
   * Whether anything is offered at that place, for the bulb that says so — the one question
   * the editor cannot answer itself, a provider being the only thing that knows. Bounded by
   * the shell rather than here: a bulb is drawn beside a squiggle, and what the squiggles are
   * is not the editor's to know either.
   */
  codeActionsAt(range: Range, signal: AbortSignal): Promise<boolean>;
  hoverAt(position: Position, signal: AbortSignal): Promise<Hover | undefined>;
  completionsAt(
    position: Position,
    context: CompletionContext,
    signal: AbortSignal,
  ): Promise<{ items: CompletionItem[]; incomplete: boolean }>;
  /** The rest of one item, which is what a server holds back from a list of two thousand. */
  resolveCompletion(item: CompletionItem, signal: AbortSignal): Promise<CompletionItem>;
  /** The command an accepted item carried, run after its text is in — a server's own way of
   * finishing the job the insert started. Nothing else here runs one, `runCodeLens` being the
   * gesture rather than the command. */
  runCompletionCommand(command: Command): void;
  /** What opens a list where no word is being typed — `.` for most languages that have it. */
  completionTriggers(): readonly string[];
  /** What the call being written takes, and which argument of it the caret is in. */
  signatureHelpAt(
    position: Position,
    context: SignatureHelpContext,
    signal: AbortSignal,
  ): Promise<SignatureHelp | undefined>;
  /** What opens that popup — `(` and `,` for most languages that have calls. */
  signatureTriggers(): readonly string[];
  /** Every other occurrence of the name the caret is resting on, which the editor paints. */
  documentHighlightsAt(
    position: Position,
    signal: AbortSignal,
  ): Promise<readonly DocumentHighlight[]>;
  /** Where the file folds, for a provider that knows its syntax rather than its indentation. */
  foldingRanges(signal: AbortSignal): Promise<readonly FoldingRange[]>;
  /** What is written into the lines showing and is not in the file, asked about the span
   * showing: a hint per inferred type over a whole file is more than any server would answer. */
  inlayHintsAt(range: Range, signal: AbortSignal): Promise<readonly InlayHint[]>;
  /** The rest of one hint — its tooltip — which a server holds back from a screenful. */
  resolveInlayHint(hint: InlayHint, signal: AbortSignal): Promise<InlayHint>;
  /** The rows drawn above a line, each of them resolved: a lens with no title is no row. */
  codeLenses(signal: AbortSignal): Promise<readonly CodeLens[]>;
  /** A click on one, which is its command run — the host's, as a code action's is. */
  runCodeLens(lens: CodeLens): void;
  /** The spans of the file that lead somewhere, which the editor underlines. */
  documentLinks(signal: AbortSignal): Promise<readonly DocumentLink[]>;
  /** One followed: a tab where the workbench can reach it, a window where it is a page. */
  openLink(link: DocumentLink): void;
  /** The colour literals in the file, which the editor draws a swatch beside. */
  documentColors(signal: AbortSignal): Promise<readonly ColorInformation[]>;
  /** One picked, written back in the notation the provider says this file uses. */
  pickColor(found: ColorInformation, color: Color): void;
  /** Where the selection grows to, innermost first — the chain `Shift+Alt+Right` walks. */
  selectionRangesAt(position: Position, signal: AbortSignal): Promise<readonly Range[]>;
  /** The formatter a keystroke asks for, and the characters worth asking about at all. */
  onTypeFormat(position: Position, ch: string): void;
  onTypeFormattingTriggers(): readonly string[];
  /**
   * Whether anything would be asked about a paste or a drop carrying these mime types. Asked
   * before the gesture rather than after it, and the reason the pair is split in two: taking
   * a paste over is what makes it asynchronous, so an editor nothing would answer for never
   * takes one and every ordinary paste is the editor's own.
   */
  wantsTransfer(kind: "paste" | "drop", mimes: readonly string[]): boolean;
  /** What is inserted instead, or nothing where every provider declined and what the
   * clipboard or the drag carried is still the answer. */
  pasteEdit(
    ranges: readonly Range[],
    transfer: Carried,
    signal: AbortSignal,
  ): Promise<string | undefined>;
  dropEdit(position: Position, transfer: Carried, signal: AbortSignal): Promise<string | undefined>;
  /**
   * The two above may have moved for a reason no edit says — a provider registering, one
   * finishing a parse, one going away. Answers the way to stop listening, as a decoration
   * source does: nothing under `components/` holds a `Disposable`.
   */
  onDidChangeProviders(listener: () => void): () => void;
  /**
   * Where a definition lands: a file this editor is not showing, or — carrying a scheme —
   * a document no file in the tree holds, which a provider is what serves.
   */
  open(path: string, cursor: Cursor): void;
  /**
   * Whether {@link open} would land anywhere at all. A provider answers about whatever it
   * can see, which is not always somewhere the workbench can reach — a stub declaration held
   * in a worker's memory is nowhere — and a tab onto that is a tab onto nothing.
   */
  canOpen(path: string): boolean;
  /**
   * Whether anything would answer about this file at all, which the two gestures never need
   * — asking is what finds out — and a menu drawn before the asking does: the row is left out
   * where no extension has that answer to give, and for references where nothing would draw
   * the list either.
   */
  answers(kind: AskKind): boolean;
}

/** CodeMirror counts lines from 1 and characters from 0; a `Position` counts both from 0. */
const positionAt = (state: EditorState, offset: number): Position => {
  const line = state.doc.lineAt(offset);
  return new Position(line.number - 1, offset - line.from);
};

/** The other way, clamped: a server answers about the text it was last sent, not this one. */
function offsetAt(state: EditorState, position: Position): number {
  const doc = state.doc;
  const line = doc.line(Math.min(Math.max(position.line, 0) + 1, doc.lines));
  return Math.min(line.from + Math.max(position.character, 0), line.to);
}

/**
 * Whether this is the modifier that means "go there" — Cmd on a Mac, Ctrl elsewhere, as
 * VSCode reads them. Ctrl is not it on a Mac: the platform turns a held one into the context
 * menu, and a click that both jumped and opened a menu would leave the file it was meant for.
 */
const jumping = (event: { metaKey: boolean; ctrlKey: boolean }) =>
  APPLE ? event.metaKey : event.ctrlKey;

const APPLE = /mac|iphone|ipad/i.test(globalThis.navigator?.platform ?? "");

const LINK = Decoration.mark({ class: "cm-definitionLink" });

/** The one word a held modifier is pointing at, or nothing. */
const setLink = StateEffect.define<{ from: number; to: number } | undefined>();

const definitionLink = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(link, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setLink)) {
        return effect.value
          ? Decoration.set([LINK.range(effect.value.from, effect.value.to)])
          : Decoration.none;
      }
    }
    // Dropped rather than mapped: an edit under the pointer is a word that has to be asked
    // about again, and the next move asks.
    return transaction.docChanged ? Decoration.none : link;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * A stroke in `Icon.tsx`'s own hand — the 24 grid, `currentColor`, a 1.5 width — written out as
 * markup rather than taken from there: that file is preact and these are nodes in a CodeMirror
 * line. Sized in `em` so a glyph follows the editor's font, the phone's included.
 */
const svg = (path: string, filled = false) =>
  `<svg viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}"` +
  ` stroke="${filled ? "none" : "currentColor"}" stroke-width="1.5"` +
  ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"` +
  ` style="width:1.15em;height:1.15em;display:block">` +
  `<path d="${path}"/></svg>`;

/** VSCode's lightbulb, which is the one glyph here that is nobody's codicon: the set has no
 * bulb in it, this being the only place one is drawn. */
const BULB = svg("M12 3a5.5 5.5 0 0 0-3 10.1V16h6v-2.9A5.5 5.5 0 0 0 12 3zM10 19h4");

/** `$(name)` in a title, which is how VSCode writes a codicon into one. */
const ICON = /\$\(([^)]+)\)/g;

/**
 * A lens's title as the nodes it is drawn from: the glyphs an extension named and the text
 * between them. `$(run)` in a title is a stroke here as it is one in a status bar item
 * ({@link ./Icon.tsx | iconNameOf}), and a name this set has nothing for is left as the text it
 * was written as — an author who meant an icon reads their own markup back, which is the one
 * answer that says which name to write instead.
 */
/** The columns between the code and a lens sitting on the end of it: the `.cm-codeLens` margin
 * below, and one of the columns {@link widthOf} adds up. */
const BESIDE = 2;

/**
 * Roughly what a lens takes on the end of a line, in the editor's own columns: the titles, the
 * ` | ` between them, and the space in front of the first. A `$(name)` counts as the two columns
 * its stroke is drawn in rather than the six it is written in.
 *
 * Rough on purpose. What it decides is whether the whole thing goes above the line instead, and a
 * column either way is not what decides that — measuring it properly means rendering it first.
 */
const widthOf = (rows: readonly { title: string }[]) =>
  rows.reduce((n, row, at) => n + (at > 0 ? 3 : 0) + row.title.replace(ICON, "##").length, BESIDE);

const titled = (title: string): (string | HTMLElement)[] => {
  const out: (string | HTMLElement)[] = [];
  let at = 0;
  for (const match of title.matchAll(ICON)) {
    const stroke = iconNameOf(match[1]!);
    if (!stroke) continue;
    if (match.index > at) out.push(title.slice(at, match.index));
    const glyph = document.createElement("span");
    const { path, filled } = iconStroke(stroke);
    glyph.innerHTML = svg(path, filled);
    out.push(glyph);
    at = match.index + match[0].length;
  }
  if (at < title.length) out.push(title.slice(at));
  return out;
};

/**
 * VSCode's lightbulb: the affordance that says there is something to fix here, and the same
 * picker the key opens. Three of CodeMirror's four ways to put something beside a line are not
 * this. A `gutter()` is a column, which is either standing empty down the whole file or
 * appearing the moment one bulb does and pushing every line in the document sideways with it.
 * A line decoration can only style the line it is on, and a `::before` on one carries neither a
 * label nor a handler and would push the text right. `showTooltip` is positioned at a place in
 * the document, so it floats over the code it is about rather than beside it. What is left is a
 * widget, and it goes at the end of the caret's line: nothing follows it there, so no text
 * moves — and the margin on the other side belongs to the gutters, which are painted over the
 * content with a background of their own, so a bulb reaching into it would be behind the line
 * numbers.
 */
class Bulb extends WidgetType {
  constructor(readonly open: (view: EditorView) => void) {
    super();
  }

  /** One bulb at a time, so any two are the same one: what moves is where the field puts it. */
  override eq(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement("button");
    dom.className = "cm-quickFix";
    dom.title = `Quick Fix… (${APPLE ? "⌘" : "Ctrl+"}.)`;
    dom.setAttribute("aria-label", "Quick Fix");
    dom.innerHTML = BULB;
    // The caret stays where the actions were asked about: a click that moved it would put a
    // list about one place in front of a reader looking at another.
    dom.addEventListener("mousedown", (event) => event.preventDefault());
    dom.addEventListener("click", () => this.open(view));
    return dom;
  }
}

/** The bulb, or nothing at all — a set of one, as the mark above is. */
const setBulb = StateEffect.define<DecorationSet>();

const quickFix = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(bulb, transaction) {
    for (const effect of transaction.effects) if (effect.is(setBulb)) return effect.value;
    // Dropped on an edit and on a move of the caret, in the transaction that made either: the
    // place it was asked about is not the place any more, and the caret settling is what asks
    // again. Nothing is dispatched to take it away, which an update listener could not do.
    return transaction.docChanged || transaction.selection ? Decoration.none : bulb;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Every other occurrence of the name under the caret; the second where it is written to.
 * Both palettes are `editor/setup.ts`'s, that being the only theme a toggle reaches. */
const HIGHLIGHT = Decoration.mark({ class: "cm-documentHighlight" });
const WRITTEN = Decoration.mark({ class: "cm-documentHighlightWrite" });

const setHighlights = StateEffect.define<DecorationSet>();

const documentHighlights = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    for (const effect of transaction.effects) if (effect.is(setHighlights)) return effect.value;
    // Dropped on an edit and kept through a move: what a provider named is about the text
    // before the keystroke, where a caret that only moved leaves marks that are still true of
    // the word they are on until the answer about the new one lands. Blanking them per
    // arrow key would be the whole page blinking down a file.
    return transaction.docChanged ? Decoration.none : marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const setFolds = StateEffect.define<readonly FoldingRange[]>();

const providedFolds = StateField.define<readonly FoldingRange[]>({
  create: () => [],
  update(ranges, transaction) {
    for (const effect of transaction.effects) if (effect.is(setFolds)) return effect.value;
    // Lines rather than offsets, so there is nothing to map: one line inserted at the top
    // renumbers every range in the file, and the request after the edit is what says where.
    return transaction.docChanged ? [] : ranges;
  },
});

/**
 * A second fold service over what a provider answered, ahead of the editor's own. CodeMirror
 * asks each in turn and takes the first with something to say, so this narrows rather than
 * replaces: a line no range begins at still folds by indentation (`editor/fold.ts`), which is
 * what a language with a provider for half its shapes needs.
 */
const foldByProvider = Prec.high(
  foldService.of((state, lineStart, lineEnd) => {
    const line = state.doc.lineAt(lineStart).number - 1;
    for (const range of state.field(providedFolds)) {
      if (range.start !== line) continue;
      // The whole of the last line is hidden and the whole of the first is kept, which is
      // what a `FoldingRange` says and why it carries no columns.
      const to = state.doc.line(Math.min(range.end + 1, state.doc.lines)).to;
      return to > lineEnd ? { from: lineEnd, to } : null;
    }
    return null;
  }),
);

const setHints = StateEffect.define<DecorationSet>();

const inlayHints = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(hints, transaction) {
    for (const effect of transaction.effects) if (effect.is(setHints)) return effect.value;
    // Mapped rather than dropped, unlike everything else here: a hint sits in the line being
    // typed, and blanking the screenful on each character would make typing flicker.
    return hints.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * A hint drawn **in** the line rather than over it — the one thing in the workbench that is,
 * and the whole point of it. A parameter's name before an argument and an inferred type after
 * a name have to sit where the text sits, so the code around them moves as it does in VSCode;
 * that is the opposite of what a peer's name tag needs, which is why the tag out of the flow
 * (`components/editorDecorations.ts`) is a different widget rather than this one reused.
 *
 * Nothing in it takes a click: a `location` and a `command` on a label part are carried and
 * not acted on, so what the pointer is over is still the document.
 */
class Hint extends WidgetType {
  constructor(
    readonly text: string,
    readonly margin: string,
    readonly tooltip: () => Promise<string | undefined>,
  ) {
    super();
  }

  override eq(other: Hint): boolean {
    return other.text === this.text && other.margin === this.margin;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-inlayHint";
    span.textContent = this.text;
    span.style.margin = this.margin;
    // Asked for once and only where the pointer stopped: what a tooltip holds is what a
    // server keeps back from a screenful of these, and filling them all in on arrival is the
    // request storm `resolveInlayHint` exists to avoid.
    span.addEventListener(
      "mouseenter",
      () => {
        void this.tooltip().then((text) => {
          if (text) span.title = text;
        });
      },
      { once: true },
    );
    return span;
  }
}

const setLenses = StateEffect.define<DecorationSet>();

const codeLenses = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(lenses, transaction) {
    for (const effect of transaction.effects) if (effect.is(setLenses)) return effect.value;
    // Dropped rather than mapped, unlike the hints: a lens sits on the end of the line it is
    // about or at the start of one, and an edit that joins two lines leaves it in the middle of
    // the one that is left — where it is also the wrong one of the two placements to be.
    return transaction.docChanged ? Decoration.none : lenses;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * VSCode's code lens: the commands about a line — "3 references", "Run test".
 *
 * **On the end of the line where it fits, and above it where it does not**, which is where VSCode
 * is departed from: it puts every lens above. The end of a line is the one place in a document
 * nothing has to move to make room — a block widget between two lines is a row inserted, so a
 * file gets taller as answers arrive and the code slides down under a reader already looking at
 * it, on every pause in typing, these being asked for again on each. The bulb sits there for the
 * same reason ({@link Bulb}), and the margin the other side of the text belongs to the gutters.
 *
 * A line the code already fills is where that stops working, there being no line wrapping here:
 * the button would be off the right of what is showing, and a gesture the reader has to scroll
 * sideways to find is worse than a row that pushed the file down. So the fit is measured
 * ({@link widthOf}) and a long line gets VSCode's own placement — where the row is indented to
 * where the line's own text starts, in `ch` against the editor's monospace, so a lens over a
 * nested method sits above the method rather than out at the margin.
 *
 * `indent` is which of the two this one is: the column to line the row up under, or `undefined`
 * for the end of the line, where nothing is lined up with anything.
 */
class Lens extends WidgetType {
  constructor(
    readonly rows: readonly { title: string; run: () => void }[],
    readonly indent?: number,
  ) {
    super();
  }

  // No `eq`, unlike the hints: what a row does is a closure over the lens it was built from,
  // and a widget kept for looking the same would keep the command of a lens that has since
  // been answered again. A round of these is asked for on a pause rather than on a keystroke,
  // so what that costs is a handful of buttons rebuilt when the reader stops typing.

  toDOM(): HTMLElement {
    const above = this.indent !== undefined;
    const dom = document.createElement(above ? "div" : "span");
    dom.className = above ? "cm-codeLens cm-codeLensAbove" : "cm-codeLens";
    if (above) dom.style.paddingLeft = `${this.indent}ch`;
    for (const [at, row] of this.rows.entries()) {
      if (at > 0) dom.append(" | ");
      const button = document.createElement("button");
      button.className = "cm-codeLensCommand";
      button.append(...titled(row.title));
      // The caret stays where it was: a lens is about the line, not a place to put it.
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", row.run);
      dom.append(button);
    }
    return dom;
  }
}

/** Where a link is in the document as it stands, kept beside the marks so a click can ask. */
interface LinkSpan {
  from: number;
  to: number;
  link: DocumentLink;
}

interface Links {
  spans: readonly LinkSpan[];
  marks: DecorationSet;
}

const setLinks = StateEffect.define<Links>();

const EMPTY_LINKS: Links = { spans: [], marks: Decoration.none };

const documentLinks = StateField.define<Links>({
  create: () => EMPTY_LINKS,
  update(links, transaction) {
    for (const effect of transaction.effects) if (effect.is(setLinks)) return effect.value;
    // Dropped on an edit, as the marks under the caret are: what a provider read is the text
    // before the keystroke, and a link is followed rather than looked at.
    return transaction.docChanged ? EMPTY_LINKS : links;
  },
  provide: (field) => EditorView.decorations.from(field, (links) => links.marks),
});

const setSwatches = StateEffect.define<DecorationSet>();

const documentColors = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(swatches, transaction) {
    for (const effect of transaction.effects) if (effect.is(setSwatches)) return effect.value;
    return transaction.docChanged ? Decoration.none : swatches;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** A colour as `#rrggbb`, which is the one notation a browser's own picker reads and writes. */
const hexOf = (color: Color): string =>
  `#${[color.red, color.green, color.blue]
    .map((part) =>
      Math.round(Math.min(Math.max(part, 0), 1) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/**
 * VSCode's colour swatch, and the picker behind it — the browser's own, which is what
 * `<input type="color">` is: a workbench that drew its own would be a colour wheel, a hue
 * slider and an eyedropper for what every platform already has.
 *
 * Its alpha is the one thing it cannot say, so the alpha stays whatever the file said: picking
 * a colour for an `rgba(…, .5)` changes the colour and leaves the transparency alone, which is
 * the honest half of the gesture rather than a slider silently set to 1.
 */
class Swatch extends WidgetType {
  constructor(
    readonly hex: string,
    readonly pick: ((hex: string) => void) | undefined,
  ) {
    super();
  }

  // No `eq`, for the reason {@link Lens} has none — and here it is the range that goes stale:
  // a swatch kept for being the same colour would write the reader's pick over the span the
  // last round found it in. Nothing asks for a round while a picker is open, which is what
  // makes rebuilding these safe.

  toDOM(): HTMLElement {
    // A file nobody may edit gets the swatch and no picker: the colour is still worth seeing,
    // and a picker over a document that refuses edits is a gesture that does nothing.
    if (!this.pick) {
      const span = document.createElement("span");
      span.className = "cm-colorSwatch";
      span.style.background = this.hex;
      return span;
    }
    const input = document.createElement("input");
    input.type = "color";
    input.value = this.hex;
    input.className = "cm-colorSwatch";
    input.addEventListener("mousedown", (event) => event.stopPropagation());
    input.addEventListener("change", () => this.pick?.(input.value));
    return input;
  }
}

/** Long enough that a held arrow key or a run of keystrokes asks once, at the end of it. */
const SETTLE = 250;

/**
 * Go to definition on the two gestures VSCode uses for it, and the hover tooltip. Neither is
 * in the editor's default setup: the workbench appends this to the view, being the only
 * thing with providers to answer from. `dispose` is what cancels whatever is still in the
 * air — every request here carries a token, and a token that never fires is not one.
 */
export function languageServices(services: LanguageServices): {
  extension: Extension;
  dispose: () => void;
  /** The same jump the key and the modified click make, for the document's own menu to ask
   * for — a third gesture rather than a third implementation, and one token to cancel all
   * three. The menu asks about the other three registries through the same call. Answers
   * whether it was asked, never whether it landed: that is a request away. */
  jump: (view: EditorView, offset: number, kind?: GoToKind) => void;
  /** The fifth row of that menu, and the one whose answer is not a place to go. */
  references: (view: EditorView, offset: number) => void;
  /** The file, or the span where one is given — two registries and one gesture, as VSCode's
   * two commands are. */
  format: (view: EditorView, range?: { from: number; to: number }) => void;
  rename: (view: EditorView, offset: number) => void;
  /** Over the selection, or over the caret's own empty range where there is none. */
  codeActions: (view: EditorView) => void;
} {
  // One for the editor's lifetime, one for the hover in hand: moving the pointer on is the
  // other way an answer stops being wanted.
  const editor = new AbortController();
  let hovering: AbortController | undefined;

  // Where the pointer last was, what it is over, and whether that word is underlined: a
  // modifier pressed without moving the mouse has to answer about the word already under it.
  let pointer: { x: number; y: number } | undefined;
  let asked: { from: number; to: number } | undefined;
  let asking: AbortController | undefined;
  let shown = false;

  const forget = (view: EditorView) => {
    asking?.abort();
    [asking, asked] = [undefined, undefined];
    if (!shown) return;
    shown = false;
    view.dispatch({ effects: setLink.of(undefined) });
  };

  /**
   * Where a definition lands, or nothing: an answer naming somewhere the workbench cannot
   * reach is not a destination, and both gestures decline it. `pathOf`, not `fsPath`: a
   * definition can land under a scheme of its own — a `.d.ts` a provider serves — and
   * dropping it here is what would open the wrong file, or none.
   */
  const destination = (location: Location): string | undefined => {
    const path = pathOf(location.uri);
    return services.canOpen(path) ? path : undefined;
  };

  /**
   * VSCode's underline, and on the same terms: only a word a provider answers about and this
   * can open, so a comment, a keyword or a name whose definition is somewhere unreachable
   * stays what it is rather than promising a jump that goes nowhere. One request per word —
   * moving within it asks nothing, moving off it cancels.
   */
  const consider = (view: EditorView, held: boolean) => {
    if (!held || !pointer) return forget(view);
    const offset = view.posAtCoords(pointer);
    const word = offset === null ? null : view.state.wordAt(offset);
    if (!word) return forget(view);
    if (asked?.from === word.from && asked.to === word.to) return;

    forget(view);
    const range = { from: word.from, to: word.to };
    const request = new AbortController();
    [asking, asked] = [request, range];
    void services
      .goTo(positionAt(view.state, range.from), request.signal, "definition")
      .then((found) => {
        if (!found || !destination(found) || request.signal.aborted || editor.signal.aborted)
          return;
        shown = true;
        view.dispatch({ effects: setLink.of(range) });
      });
  };

  const jump = (view: EditorView, offset: number, kind: GoToKind = "definition"): boolean => {
    void services.goTo(positionAt(view.state, offset), editor.signal, kind).then((location) => {
      if (editor.signal.aborted || !location) return;
      const path = destination(location);
      if (!path) return;
      const { start, end } = location.range;
      services.open(path, {
        from: [start.line + 1, start.character + 1],
        to: [end.line + 1, end.character + 1],
      });
    });
    // Handled either way, and before either is known: the answer is a request away, nothing
    // else wants this gesture, and a caret the click did not move is what declining leaves.
    return true;
  };

  const span = (state: EditorState, from: number, to: number) =>
    new Range(positionAt(state, from), positionAt(state, to));

  /**
   * The three that write, and each is handled the moment it is made: the host runs the whole
   * gesture — the field, the picker, the edit — so there is nothing here to wait for and no
   * signal to pass, the reader having asked for this rather than the pointer having paused.
   */
  const format = (view: EditorView, range?: { from: number; to: number }): boolean => {
    services.format(range && span(view.state, range.from, range.to));
    return true;
  };

  const rename = (view: EditorView, offset: number): boolean => {
    services.rename(positionAt(view.state, offset));
    return true;
  };

  // A caret is the span of no width, which is what a code action is asked about where nothing
  // is selected — a fix is as often about the line under it as about a stretch of text.
  const codeActions = (view: EditorView): boolean => {
    const { from, to } = view.state.selection.main;
    services.codeActions(span(view.state, from, to));
    return true;
  };

  const bulb = new Bulb(codeActions);
  let settling: ReturnType<typeof setTimeout> | undefined;
  let offering: AbortController | undefined;
  let marking: AbortController | undefined;

  /**
   * The two things asked where the caret has come to rest: whether there is a fix here, and
   * everywhere else this name is used. A request per keystroke would be a request per
   * keystroke to a language server, which is why this waits and why the previous one is
   * dropped when the caret moves on.
   *
   * A read-only document is asked for the marks and not for the bulb — a fix with nowhere to
   * write is not a gesture, as the menu's own row already says, where a name in a file nobody
   * may edit is still a name being read.
   */
  const settle = (view: EditorView) => {
    clearTimeout(settling);
    offering?.abort();
    marking?.abort();
    settling = setTimeout(() => {
      const { from, to, head } = view.state.selection.main;
      const marks = new AbortController();
      marking = marks;
      // The head rather than either end: what is asked about is the name the caret is on, and
      // a selection made backwards has its caret at the start of it.
      void services
        .documentHighlightsAt(positionAt(view.state, head), marks.signal)
        .then((found) => {
          if (marks.signal.aborted || editor.signal.aborted) return;
          const ranges = [];
          for (const one of found) {
            const start = offsetAt(view.state, one.range.start);
            const end = offsetAt(view.state, one.range.end);
            // A mark of no width paints nothing and CodeMirror refuses one: a provider
            // answering about an empty span is answering about no occurrence.
            if (start >= end) continue;
            const kind = one.kind === DocumentHighlightKind.Write ? WRITTEN : HIGHLIGHT;
            ranges.push(kind.range(start, end));
          }
          view.dispatch({ effects: setHighlights.of(Decoration.set(ranges, true)) });
        });
      if (view.state.readOnly) return;
      const request = new AbortController();
      offering = request;
      void services.codeActionsAt(span(view.state, from, to), request.signal).then((offered) => {
        if (!offered || request.signal.aborted || editor.signal.aborted) return;
        // The line read now rather than when it was asked about: a place has to be one this
        // document still holds, and a move or an edit is what aborted above.
        const at = view.state.doc.lineAt(view.state.selection.main.head).to;
        view.dispatch({
          // `side` so the caret at the end of a line is still drawn before it.
          effects: setBulb.of(
            Decoration.set([Decoration.widget({ widget: bulb, side: 1 }).range(at)]),
          ),
        });
      });
    }, SETTLE);
  };

  let consulting: ReturnType<typeof setTimeout> | undefined;
  let folding: AbortController | undefined;
  let hinting: AbortController | undefined;
  let painting: AbortController | undefined;

  /** What a hint's label is, whichever of the two shapes a provider wrote it in. */
  const labelOf = (hint: InlayHint) =>
    typeof hint.label === "string" ? hint.label : hint.label.map((part) => part.value).join("");

  /** A `MarkdownString` as its own source: a `title` is text, and the alternative would be a
   * second tooltip layer for a line a server usually writes plain anyway. */
  const tooltipOf = (tooltip?: string | MarkdownString) =>
    typeof tooltip === "string" ? tooltip : tooltip?.value;

  /**
   * The two that are about the file rather than about the caret, after the same pause and
   * each dropping the request before it. The hints are asked about the viewport alone, which
   * is why a scroll asks again where a fold list does not.
   */
  /**
   * The three drawn about the file rather than about the caret, on the same pause and under
   * one token: a lens, a link and a colour are each a list about the whole document, so one
   * that is answered late is one the next pause has already asked for again.
   */
  const paint = (view: EditorView, signal: AbortSignal) => {
    const done = () => signal.aborted || editor.signal.aborted;

    void services.codeLenses(signal).then((found) => {
      if (done()) return;
      // One widget per line, whatever answered: two extensions with something to say about the
      // same function are two commands side by side rather than two of these on one line.
      const lines = new Map<number, CodeLens[]>();
      for (const lens of found) {
        if (!lens.command) continue;
        const line = Math.min(Math.max(lens.range.start.line, 0), view.state.doc.lines - 1);
        const held = lines.get(line);
        if (held) held.push(lens);
        else lines.set(line, [lens]);
      }
      // How wide the text is in the editor's own columns, which is what a lens has to fit inside
      // to sit on the end of a line ({@link Lens}). The content's width rather than the view's,
      // the gutters being the difference. Read once a round rather than once a lens, and read here
      // rather than in the widget: what a `toDOM` can measure is itself, and by then it is drawn.
      const room =
        view.defaultCharacterWidth > 0
          ? view.contentDOM.clientWidth / view.defaultCharacterWidth
          : Number.POSITIVE_INFINITY;
      const ranges = [...lines.entries()]
        .sort(([a], [b]) => a - b)
        .map(([line, lenses]) => {
          const text = view.state.doc.line(line + 1);
          const rows = lenses.map((lens) => ({
            title: lens.command?.title ?? "",
            run: () => services.runCodeLens(lens),
          }));
          if (text.length + widthOf(rows) > room) {
            const indent = text.text.length - text.text.trimStart().length;
            return Decoration.widget({
              widget: new Lens(rows, indent),
              block: true,
              side: -1,
            }).range(text.from);
          }
          // `side` so a caret at the end of the line is still drawn in front of it, as the bulb's
          // is — the two sit side by side there, the reader's own line being where both belong.
          return Decoration.widget({ widget: new Lens(rows), side: 1 }).range(text.to);
        });
      // Nothing to draw and nothing drawn is nothing to dispatch: three lists are asked about
      // every pause, and a workbench nobody registered one in should not update per pause.
      if (ranges.length === 0 && view.state.field(codeLenses).size === 0) return;
      view.dispatch({ effects: setLenses.of(Decoration.set(ranges)) });
    });

    void services.documentLinks(signal).then((found) => {
      if (done()) return;
      const spans: LinkSpan[] = [];
      const marks = [];
      for (const link of found) {
        const from = offsetAt(view.state, link.range.start);
        const to = offsetAt(view.state, link.range.end);
        // A mark of no width paints nothing and CodeMirror refuses one, as a highlight does.
        if (from >= to) continue;
        spans.push({ from, to, link });
        marks.push(
          Decoration.mark({
            class: "cm-documentLink",
            attributes: link.tooltip ? { title: link.tooltip } : undefined,
          }).range(from, to),
        );
      }
      if (spans.length === 0 && view.state.field(documentLinks).spans.length === 0) return;
      view.dispatch({ effects: setLinks.of({ spans, marks: Decoration.set(marks, true) }) });
    });

    void services.documentColors(signal).then((found) => {
      if (done()) return;
      const ranges = found.map((color) => {
        const widget = new Swatch(
          hexOf(color.color),
          view.state.readOnly
            ? undefined
            : (hex) => {
                const part = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255;
                // The alpha the file already said: a browser's picker has no slider for it.
                services.pickColor(color, new Color(part(1), part(3), part(5), color.color.alpha));
              },
        );
        return Decoration.widget({ widget, side: -1 }).range(
          offsetAt(view.state, color.range.start),
        );
      });
      if (ranges.length === 0 && view.state.field(documentColors).size === 0) return;
      view.dispatch({ effects: setSwatches.of(Decoration.set(ranges, true)) });
    });
  };

  const consult = (view: EditorView) => {
    clearTimeout(consulting);
    folding?.abort();
    hinting?.abort();
    painting?.abort();
    consulting = setTimeout(() => {
      const painted = new AbortController();
      painting = painted;
      paint(view, painted.signal);
      const folds = new AbortController();
      folding = folds;
      void services.foldingRanges(folds.signal).then((ranges) => {
        if (folds.signal.aborted || editor.signal.aborted) return;
        view.dispatch({ effects: setFolds.of(ranges) });
      });

      const hints = new AbortController();
      hinting = hints;
      const { from, to } = view.viewport;
      void services.inlayHintsAt(span(view.state, from, to), hints.signal).then((found) => {
        if (hints.signal.aborted || editor.signal.aborted) return;
        const ranges = found.map((hint) => {
          const margin = `0 ${hint.paddingRight ? "4px" : "0"} 0 ${hint.paddingLeft ? "4px" : "0"}`;
          const tooltip = () =>
            hint.tooltip === undefined
              ? services
                  .resolveInlayHint(hint, editor.signal)
                  .then((full) => tooltipOf(full.tooltip))
              : Promise.resolve(tooltipOf(hint.tooltip));
          const widget = new Hint(labelOf(hint), margin, tooltip);
          return Decoration.widget({ widget }).range(offsetAt(view.state, hint.position));
        });
        view.dispatch({ effects: setHints.of(Decoration.set(ranges, true)) });
      });
    }, SETTLE);
  };

  /**
   * The chain the selection grows along, and how far up it the reader is. Held rather than
   * asked for per keypress: widening is a gesture made several times in a row, and asking
   * again each time would be a request per press and a chain that disagreed with itself
   * halfway up. Dropped on an edit, the spans being offsets in the text that was there.
   */
  let chain: readonly { from: number; to: number }[] | undefined;
  let level = 0;
  let growing: AbortController | undefined;

  const at = (view: EditorView) => {
    const { from, to } = view.state.selection.main;
    return { from, to };
  };

  const same = (a: { from: number; to: number }, b: { from: number; to: number }) =>
    a.from === b.from && a.to === b.to;

  const select = (view: EditorView, span: { from: number; to: number }) => {
    view.dispatch({ selection: { anchor: span.from, head: span.to }, scrollIntoView: true });
  };

  /**
   * `Shift+Alt+Right`: the next span out, from the chain in hand or from a fresh one. Declined
   * where nothing answers about this file, which is what leaves the editor's own selection by
   * syntax on the key — this keymap is ahead of the default one and would otherwise take it
   * from every file no provider is registered for.
   */
  const grow = (view: EditorView): boolean => {
    if (!services.answers("selectionRanges")) return false;
    const current = at(view);
    if (chain && chain[level] && same(chain[level]!, current)) {
      const next = chain[level + 1];
      if (next) {
        level += 1;
        select(view, next);
      }
      return true;
    }
    growing?.abort();
    const request = new AbortController();
    growing = request;
    void services
      .selectionRangesAt(positionAt(view.state, view.state.selection.main.head), request.signal)
      .then((ranges) => {
        if (request.signal.aborted || editor.signal.aborted) return;
        const spans = ranges.map((range) => ({
          from: offsetAt(view.state, range.start),
          to: offsetAt(view.state, range.end),
        }));
        // The first span that is bigger than what is selected: a provider's chain starts at
        // the word under the caret, which is where the selection already is on a second press.
        const found = spans.findIndex(
          (span) =>
            span.from <= current.from &&
            span.to >= current.to &&
            (span.from < current.from || span.to > current.to),
        );
        if (found < 0) return;
        [chain, level] = [spans, found];
        select(view, spans[found]!);
      });
    return true;
  };

  /** `Shift+Alt+Left`: back down the chain, and nothing at all where there is none in hand. */
  const shrink = (view: EditorView): boolean => {
    if (!services.answers("selectionRanges")) return false;
    const current = at(view);
    if (!chain || level === 0 || !chain[level] || !same(chain[level]!, current)) return true;
    level -= 1;
    select(view, chain[level]!);
    return true;
  };

  /**
   * The formatter a keystroke asks for. One change of one character per transaction and only
   * where the reader typed it: an edit this or anything else applied is not a keystroke, and a
   * newline arrives with the indentation the editor put after it — the caret is where it ends.
   */
  const typed = (update: ViewUpdate) => {
    if (update.state.readOnly) return;
    const triggers = services.onTypeFormattingTriggers();
    if (triggers.length === 0) return;
    for (const transaction of update.transactions) {
      if (!transaction.docChanged || !transaction.isUserEvent("input")) continue;
      let asked = false;
      transaction.changes.iterChanges((_fromA, _toA, _fromB, toB, inserted) => {
        if (asked) return;
        const text = inserted.toString();
        const character = text.length === 1 ? text : text.startsWith("\n") ? "\n" : undefined;
        if (!character || !triggers.includes(character)) return;
        asked = true;
        services.onTypeFormat(positionAt(update.state, toB), character);
      });
    }
  };

  let transferring: AbortController | undefined;

  /**
   * A paste or a drop an extension asked to rewrite. The transfer is read while the handler
   * is on the stack — an event's own is emptied the moment it returns — and everything after
   * that is a promise, so the text lands in a transaction of its own.
   *
   * Declining is what makes the fallback necessary: the gesture has already been taken from
   * the editor by the time a provider says it has nothing, so what it would have inserted is
   * put in by hand. Which is one line rather than CodeMirror's own paste — a run of whole
   * lines pasted onto a caret goes in where the caret is rather than on a line of its own —
   * and is only ever reached by a provider that named `text/plain` and then declined.
   */
  const rewrite = (
    view: EditorView,
    data: DataTransfer,
    ask: (transfer: Carried, signal: AbortSignal) => Promise<string | undefined>,
    at?: number,
  ) => {
    const transfer = transferOf(data);
    const plain = data.getData("text/plain");
    transferring?.abort();
    const request = new AbortController();
    transferring = request;
    void ask(transfer, request.signal).then((text) => {
      const insert = text ?? plain;
      if (!insert || request.signal.aborted || editor.signal.aborted) return;
      if (at === undefined) {
        view.dispatch({ ...view.state.replaceSelection(insert), userEvent: "input.paste" });
        return;
      }
      // A drop lands where it was dropped rather than over the selection, and takes the
      // caret with it — the document was not focused when the drag started.
      const from = Math.min(at, view.state.doc.length);
      view.focus();
      view.dispatch({
        changes: { from, insert },
        selection: { anchor: from + insert.length },
        userEvent: "input.drop",
      });
    });
  };

  return {
    jump: (view, offset, kind) => {
      jump(view, offset, kind);
    },
    // The word is the title's, not the request's: a provider is asked about a position, and
    // what the list is called is the one thing only the document can say.
    references: (view, offset) => {
      const word = view.state.wordAt(offset);
      if (word) {
        services.showReferences(
          positionAt(view.state, word.from),
          view.state.sliceDoc(word.from, word.to),
        );
      }
    },
    format: (view, range) => {
      format(view, range);
    },
    rename: (view, offset) => {
      rename(view, offset);
    },
    codeActions: (view) => {
      codeActions(view);
    },
    dispose: () => {
      editor.abort();
      hovering?.abort();
      asking?.abort();
      offering?.abort();
      marking?.abort();
      folding?.abort();
      hinting?.abort();
      painting?.abort();
      growing?.abort();
      transferring?.abort();
      clearTimeout(settling);
      clearTimeout(consulting);
    },
    extension: [
      definitionLink,
      quickFix,
      documentHighlights,
      providedFolds,
      foldByProvider,
      inlayHints,
      codeLenses,
      documentLinks,
      documentColors,
      // What each of the four pull-based gestures is asked on. The caret coming to rest is the
      // bulb's and the marks'; the file changing under it or being scrolled is the folds' and
      // the hints', a hint being asked for about the lines showing and no others. An edit is
      // both: what a server has to say about the text is a keystroke behind it, and the pause
      // is when it has caught up.
      //
      // A plugin rather than an update listener, for the two things a listener has not got: a
      // view to ask about before anything has changed, and somewhere to give back the
      // subscription that says a provider arrived or moved its answers.
      ViewPlugin.define((view) => {
        settle(view);
        consult(view);
        const unsubscribe = services.onDidChangeProviders(() => {
          settle(view);
          consult(view);
        });
        return {
          update: (update) => {
            if (update.docChanged || update.selectionSet) settle(update.view);
            if (update.docChanged || update.viewportChanged) consult(update.view);
            // The chain is offsets in the text that was there, so an edit is the end of it —
            // and the same edit is what the formatter that runs on a keystroke reads.
            if (update.docChanged) {
              chain = undefined;
              typed(update);
            }
          },
          destroy: unsubscribe,
        };
      }),
      // VSCode's own keys for the four, and the one it binds to a chord — format selection —
      // has none: this editor has no notion of one, so the document's menu is the way to it.
      keymap.of([
        {
          key: "F12",
          run: (view) => jump(view, view.state.selection.main.head),
          preventDefault: true,
        },
        // Handled either way, so the key is taken either way and nothing below it answers.
        { key: "F2", run: (view) => rename(view, view.state.selection.main.head) },
        { key: "Shift-Alt-f", run: (view) => format(view) },
        { key: "Mod-.", run: codeActions },
      ]),
      // VSCode's own two for the selection that grows and shrinks along a provider's chain,
      // and the one keymap here that has to be ahead of the editor's own: this extension is
      // appended to the view, where `defaultKeymap` binds both to selection by syntax.
      Prec.high(
        keymap.of([
          { key: "Shift-Alt-ArrowRight", run: grow, preventDefault: true },
          { key: "Shift-Alt-ArrowLeft", run: shrink, preventDefault: true },
        ]),
      ),
      EditorView.domEventHandlers({
        // A modified click, as VSCode's is; a plain one is a caret and stays one.
        mousedown(event, view) {
          if (!jumping(event) || event.button !== 0) return false;
          const offset = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (offset === null) return false;
          event.preventDefault();
          forget(view);
          // A link first: the span says where it goes, where a definition is a question about
          // the word — and a word inside an `import` path is both.
          const span = view.state
            .field(documentLinks)
            .spans.find((one) => offset >= one.from && offset <= one.to);
          if (span) {
            services.openLink(span.link);
            return true;
          }
          return jump(view, offset);
        },
        // The underline, on the three things that change what is under the pointer: the
        // pointer, the modifier, and the editor losing either.
        mousemove(event, view) {
          pointer = { x: event.clientX, y: event.clientY };
          consider(view, jumping(event));
          return false;
        },
        mouseleave(_event, view) {
          pointer = undefined;
          forget(view);
          return false;
        },
        keydown(event, view) {
          if (event.key === (APPLE ? "Meta" : "Control")) consider(view, true);
          return false;
        },
        keyup(event, view) {
          if (event.key === "Meta" || event.key === "Control") forget(view);
          return false;
        },
        // A window the modifier was released outside of never sends the keyup.
        blur(_event, view) {
          forget(view);
          return false;
        },
        // The two an extension rewrites. Taken over only where a provider named a mime type
        // the gesture is carrying, so an ordinary paste is the editor's own and is never
        // held up: the reader's `Mod-V` is not a place to wait on a language server.
        paste(event, view) {
          const data = event.clipboardData;
          if (view.state.readOnly || !data) return false;
          if (!services.wantsTransfer("paste", mimesCarried(data))) return false;
          const ranges = view.state.selection.ranges.map((range) =>
            span(view.state, range.from, range.to),
          );
          rewrite(view, data, (transfer, signal) => services.pasteEdit(ranges, transfer, signal));
          return true;
        },
        // Stopped here rather than handled: the pane around the editor takes a dropped file
        // into the tree, and a drop this one is about to answer for is not also that. The
        // `dragover` goes with it — the pane's outline is drawn by that event, so leaving it
        // to bubble would light a pane whose drop never arrives.
        dragover(event, view) {
          const data = event.dataTransfer;
          if (view.state.readOnly || !data) return false;
          if (services.wantsTransfer("drop", mimesCarried(data))) event.stopPropagation();
          return false;
        },
        drop(event, view) {
          const data = event.dataTransfer;
          if (view.state.readOnly || !data) return false;
          if (!services.wantsTransfer("drop", mimesCarried(data))) return false;
          const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (at === null) return false;
          event.stopPropagation();
          rewrite(
            view,
            data,
            (transfer, signal) => services.dropEdit(positionAt(view.state, at), transfer, signal),
            at,
          );
          return true;
        },
      }),
      hoverTooltip(async (view, offset) => {
        hovering?.abort();
        const request = new AbortController();
        hovering = request;
        const hover = await services.hoverAt(positionAt(view.state, offset), request.signal);
        if (!hover || request.signal.aborted || editor.signal.aborted) return null;
        const range = hover.range;
        return {
          pos: range ? offsetAt(view.state, range.start) : offset,
          end: range ? offsetAt(view.state, range.end) : undefined,
          create: (target) => ({ dom: renderContents(hover.contents, target) }),
        };
      }),
      completionSources.of(completionSource(services, editor.signal)),
      // The popup and its keymap arrive with the source that fills them: an editor on its own
      // has nothing to say about what a call takes, so `defaultSetup` carries neither.
      signatureHelp,
      signatureSources.of(signatureSource(services)),
      // Structure only, no palette: `.cm-tooltip` is painted by whichever theme the editor's
      // compartment holds, and a colour written here would not follow it across a toggle.
      // Scoped to this tooltip's own class rather than `.cm-tooltip-hover`, which hosts every
      // hover source at once — a diagnostic's row is a section of the same popup.
      EditorView.theme({
        // The token's own colour underlined, as VSCode does it: the word says what it is and
        // the line under it says it can be jumped to.
        ".cm-definitionLink": { textDecoration: "underline", cursor: "pointer" },
        // The document's own colour, faded — the same terms the underline is drawn on, and the
        // only ones that survive a theme swapped under a view this was appended to. A box one
        // line high with the glyph overflowing it, so the line a bulb shows in is not a line
        // taller than the rest of the file.
        ".cm-quickFix": {
          display: "inline-block",
          height: "1em",
          lineHeight: 0,
          verticalAlign: "text-bottom",
          margin: "0 0 0 6px",
          padding: 0,
          border: 0,
          background: "none",
          color: "inherit",
          opacity: 0.55,
          cursor: "pointer",
        },
        ".cm-quickFix:hover, .cm-quickFix:focus": { opacity: 1 },
        // The document's own colour faded, as the bulb is — the only terms that survive a
        // theme swapped under a view this was appended to. Sized down and held off the end of
        // the code, which is what says it is not part of the line it is sitting on.
        ".cm-codeLens": {
          fontSize: "90%",
          opacity: 0.6,
          cursor: "default",
          marginLeft: `${BESIDE}ch`,
          // The line's own height whatever it is set to, so a widget in it never grows the row:
          // 90% of the font in a box the text's size would be the one line in the file that is
          // taller than its neighbours.
          lineHeight: 1,
          whiteSpace: "nowrap",
        },
        // The other placement, for a line with no room on the end of it: its own row, so the
        // margin above goes and the line's height comes back — this one *is* a row, and a tight
        // one would sit against the code underneath it.
        ".cm-codeLensAbove": { marginLeft: 0, lineHeight: 1.4 },
        ".cm-codeLensCommand": {
          font: "inherit",
          color: "inherit",
          background: "none",
          border: 0,
          padding: 0,
          cursor: "pointer",
          // A flex line for the sake of a `$(run)` in the title: the space an author writes after
          // one is the leading whitespace of the run beside it, which a flex container drops, so
          // `gap` is what spaces a glyph from its word either way — the status bar's own rule for
          // the same markup ({@link ./StatusBar.tsx}). A title that named no icon is one item in
          // it and looks no different.
          display: "inline-flex",
          alignItems: "center",
          gap: "0.3em",
        },
        ".cm-codeLensCommand:hover, .cm-codeLensCommand:focus": { textDecoration: "underline" },
        // The same underline a definition gets, and for the same reason: the token keeps its
        // own colour and the line under it says the modifier will follow it.
        ".cm-documentLink": { textDecoration: "underline", cursor: "pointer" },
        // The browser's own picker, shrunk to a swatch in the line: its chrome is the platform's
        // and only the box is ours, which is why the padding goes and the border is drawn here.
        ".cm-colorSwatch": {
          display: "inline-block",
          width: "0.8em",
          height: "0.8em",
          margin: "0 0.3em 0 0",
          padding: 0,
          verticalAlign: "middle",
          border: "1px solid currentColor",
          borderRadius: "2px",
          background: "none",
          cursor: "pointer",
        },
        ".cm-colorSwatch::-webkit-color-swatch-wrapper": { padding: 0 },
        ".cm-colorSwatch::-webkit-color-swatch": { border: 0 },
        ".cm-tooltip-hoverDoc": { padding: "4px 8px", maxWidth: "min(60ch, 90vw)" },
        ".cm-tooltip-hoverDoc pre": { margin: "0 0 4px", whiteSpace: "pre-wrap" },
        // `pre-wrap` so the line a `@param` is on stays its own, which is the only structure
        // a tag list has once the tags are inline emphasis.
        ".cm-tooltip-hoverDoc p": { margin: "0 0 4px", opacity: 0.8, whiteSpace: "pre-wrap" },
        ".cm-tooltip-hoverDoc :last-child": { marginBottom: "0" },
        // The same node under the parameter hints, where the popup around it is already
        // padded: here rather than in `signature.ts`, which knows nothing of this class.
        ".cm-signatureInfo .cm-tooltip-hoverDoc": { padding: "0" },
      }),
    ],
  };
}

/**
 * LSP's kinds against rangi's token types, which is the vocabulary the popup paints in — 26
 * against seven, so this is where a field, a property and an enum member become one letter.
 * The kinds naming something no grammar has a colour for (a file, a folder, a snippet) get
 * no letter rather than a borrowed one.
 */
const KINDS: Partial<Record<CompletionItemKind, CompletionType>> = {
  [CompletionItemKind.Method]: "func",
  [CompletionItemKind.Function]: "func",
  [CompletionItemKind.Constructor]: "func",
  [CompletionItemKind.Class]: "class",
  [CompletionItemKind.Interface]: "class",
  [CompletionItemKind.Struct]: "class",
  [CompletionItemKind.Enum]: "class",
  [CompletionItemKind.Module]: "class",
  [CompletionItemKind.Field]: "var",
  [CompletionItemKind.Variable]: "var",
  [CompletionItemKind.Property]: "var",
  [CompletionItemKind.EnumMember]: "var",
  [CompletionItemKind.Constant]: "var",
  [CompletionItemKind.Event]: "var",
  [CompletionItemKind.Keyword]: "kwd",
  [CompletionItemKind.Operator]: "kwd",
  [CompletionItemKind.TypeParameter]: "type",
  [CompletionItemKind.Unit]: "num",
  [CompletionItemKind.Value]: "num",
  [CompletionItemKind.Text]: "str",
};

/**
 * What the providers have to say, as the editor's own kind of option. Two things are worth
 * more than one request here and both are the same trick: an item is resolved when its row is
 * selected — which is what fills the documentation panel — and accepting it reads what came
 * back rather than asking again. A row accepted before the answer arrives writes its text
 * anyway and takes the import when it lands; waiting would swallow the keystroke.
 */
function completionSource(services: LanguageServices, editor: AbortSignal): CompletionSource {
  const resolved = new WeakMap<CompletionItem, CompletionItem>();
  const resolve = async (item: CompletionItem, signal: AbortSignal) => {
    const found = resolved.get(item) ?? (await services.resolveCompletion(item, signal));
    resolved.set(item, found);
    return found;
  };

  const rangeOf = (state: EditorState, range: Range) => ({
    from: offsetAt(state, range.start),
    to: offsetAt(state, range.end),
  });

  const editsOf = (state: EditorState, item: CompletionItem) =>
    (item.additionalTextEdits ?? []).map((edit) => ({
      ...rangeOf(state, edit.range),
      insert: edit.newText,
    }));

  /** The one edit a server sends, where it sent one: `textEdit` is `range` and `insertText` in
   * a single member and wins over both, as it does in VSCode. */
  const spanOf = (state: EditorState, item: CompletionItem) =>
    item.textEdit
      ? rangeOf(state, item.textEdit.range)
      : item.range
        ? rangeOf(state, item.range)
        : undefined;

  const option = (item: CompletionItem): Completion => ({
    label: item.label,
    insert: item.textEdit?.newText ?? item.insertText,
    type: item.kind === undefined ? undefined : KINDS[item.kind],
    detail: item.detail,
    sort: item.sortText,
    filter: item.filterText,

    info: (signal, view) =>
      resolve(item, signal).then((full) => {
        const contents: Hover["contents"] = [];
        // A signature is a block in the file's own language: an empty name is what
        // `renderContents` reads as that, rather than a language of its own.
        if (full.detail) contents.push({ language: "", value: full.detail });
        if (full.documentation) contents.push(full.documentation);
        return contents.length > 0 ? renderContents(contents, view) : undefined;
      }),

    apply: (view, at) => {
      const range = spanOf(view.state, item) ?? at;
      const insert = item.textEdit?.newText ?? item.insertText ?? item.label;
      // After the text and after the edits that belong with it, which is VSCode's order: a
      // command an item carries is about the file the insert has just left.
      const ran = (full: CompletionItem) => {
        const command = full.command ?? item.command;
        if (command) services.runCompletionCommand(command);
      };
      const known = resolved.get(item);
      if (known) {
        applyCompletion(view, range, insert, editsOf(view.state, known));
        ran(known);
        return;
      }

      applyCompletion(view, range, insert);
      void resolve(item, editor).then((full) => {
        const edits = editsOf(view.state, full);
        // Read against the document as it is now: an import lands above the caret, where the
        // insert just made has moved nothing. Nothing else is ever sent with a name.
        if (edits.length > 0 && !editor.aborted) view.dispatch({ changes: edits });
        if (!editor.aborted) ran(full);
      });
    },
  });

  return async (context) => {
    const state = context.state;
    const before = state.sliceDoc(context.pos - 1, context.pos);
    // Ctrl+Space is an invoke whatever sits before the caret: sent as the trigger character
    // instead (a `"` in `@click=""`), Volar answers nothing.
    const trigger =
      !context.explicit && services.completionTriggers().includes(before) ? before : undefined;
    const word = context.before(/[\w$]+/);
    if (!word && !trigger && !context.explicit) return null;

    const { items, incomplete } = await services.completionsAt(
      positionAt(state, context.pos),
      trigger
        ? { triggerKind: CompletionTriggerKind.TriggerCharacter, triggerCharacter: trigger }
        : { triggerKind: CompletionTriggerKind.Invoke },
      context.signal,
    );
    if (items.length === 0) return null;

    // From the word, or from the caret where a trigger character opened it: what a server
    // answers after a `.` completes nothing that is already written.
    return { from: word?.from ?? context.pos, incomplete, options: items.map(option) };
  };
}

/**
 * Where a parameter sits in the label of its signature. A server told `labelOffsetSupport`
 * sends the offsets; the older form sends the parameter's own text instead, and the first
 * place that appears is the best anything can do with it — which is why offsets are asked for.
 */
function spanOf(label: string, parameter: ParameterInformation): { from: number; to: number } {
  if (Array.isArray(parameter.label)) return { from: parameter.label[0], to: parameter.label[1] };
  const at = label.indexOf(parameter.label);
  return at < 0 ? { from: 0, to: 0 } : { from: at, to: at + parameter.label.length };
}

/**
 * What the providers have to say about the call being written, as the popup's own shape. The
 * request is made on a trigger character, or on any keystroke while a popup is already up: a
 * call is left as easily as it is typed into, and only asking again says which it was.
 */
function signatureSource(services: LanguageServices): SignatureSource {
  const info = (documentation?: string | MarkdownString) =>
    documentation === undefined || documentation === ""
      ? undefined
      : (view: EditorView) => renderContents([documentation], view);

  const helpOf = (help: SignatureHelp): SignatureResult => {
    const signature = help.signatures[help.activeSignature];
    return {
      signatures: help.signatures.map((one) => ({
        label: one.label,
        parameters: one.parameters.map((parameter) => ({
          ...spanOf(one.label, parameter),
          info: info(parameter.documentation),
        })),
        info: info(one.documentation),
      })),
      active: help.activeSignature,
      // The signature's own where it has one, as VSCode reads them: an overload can put the
      // argument being written somewhere else than the list as a whole says.
      parameter: signature?.activeParameter ?? help.activeParameter,
    };
  };

  /** The last answer, for the retrigger after it: what a popup is showing is the source's
   * own object, and the overload the reader moved to is the popup's index into it. */
  let showing: SignatureHelp | undefined;

  return async (context) => {
    const state = context.state;
    const before = state.sliceDoc(context.pos - 1, context.pos);
    const trigger = services.signatureTriggers().includes(before) ? before : undefined;
    if (!trigger && !context.active && !context.explicit) return null;

    const help = await services.signatureHelpAt(
      positionAt(state, context.pos),
      {
        triggerKind: trigger
          ? SignatureHelpTriggerKind.TriggerCharacter
          : context.explicit
            ? SignatureHelpTriggerKind.Invoke
            : SignatureHelpTriggerKind.ContentChange,
        triggerCharacter: trigger,
        isRetrigger: context.active,
        // What is on the screen, with the reader's own choice of overload on it — which is
        // the whole of what a server keeps one across a keystroke by.
        activeSignatureHelp:
          context.active && showing
            ? { ...showing, activeSignature: context.selected ?? showing.activeSignature }
            : undefined,
      },
      context.signal,
    );
    showing = help;
    return help ? helpOf(help) : null;
  };
}

// The quote among them for the attributes an image and a link are written into: what a URL
// or an alt is allowed to hold does not stop at one.
const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (character) => ESCAPES[character] ?? character);

/**
 * The named ones a service writes, and the rest are numeric. VSCode's CSS and HTML data holds
 * its prose as HTML and hands it over as markdown, so a property's syntax arrives as
 * `&lt;length&gt;`; a tooltip that only escapes shows the escaping rather than the syntax.
 */
const ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** An entity nothing here knows is the text it was written as, which is what a browser does. */
const decode = (text: string) =>
  text.replace(
    /&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi,
    (whole, decimal?: string, hex?: string, name?: string) =>
      decimal !== undefined
        ? String.fromCodePoint(Number(decimal))
        : hex !== undefined
          ? String.fromCodePoint(Number.parseInt(hex, 16))
          : (ENTITIES[name!.toLowerCase()] ?? whole),
  );

/** Prose, as text: what it names is decoded and what it is written in is escaped again. */
const plain = (text: string) => escape(decode(text));

/**
 * The editor's own colours rather than a table of this file's: rangi's token types are the
 * tags `editor/rangi.ts` maps them to, and `highlightingFor` answers what the highlight
 * style in the view's compartment paints each of them — so a fence in a tooltip and the file
 * behind it are the same green, and both follow a dark toggle without this knowing there was
 * one. A language rangi does not know highlights nothing rather than failing, which is what
 * lets a fence's info string go straight over: `typescript`, `python` and `sh` are its own
 * aliases, and anything else is plain text with its markup escaped either way.
 */
function highlight(view: EditorView, source: string, lang?: string): string {
  if (!lang) return escape(source);
  let html = "";
  for (const { text, type } of tokenize(source, { lang, languages: grammars() })) {
    const tag = type ? TOKEN_TAGS[type] : undefined;
    const className = tag ? highlightingFor(view.state, [tag]) : null;
    html += className ? `<span class="${className}">${escape(text)}</span>` : escape(text);
  }
  return html;
}

/**
 * The five spans a doc comment is written in and no more: `code`, **strong**, *emphasis*, a
 * link and an image. `_` is not emphasis here — an identifier carries them in pairs and would
 * italicise half a signature, where `*` in prose is nothing else; TypeScript writes its own
 * tags (`*@param*`) that way too. Emphasis has to open and close against a non-space, as
 * markdown itself asks, which is what keeps a `*` that is a bullet the character it was:
 * unmatched, the text comes through untouched rather than half-italicised.
 *
 * An image's own arm comes last but still wins over the link's, a match being the leftmost
 * one and only this arm starting at the `!`. Its source is a base64 `data:image/…` or an
 * `http(s)` URL, no more: VSCode's CSS and HTML services inline a Baseline badge that way,
 * and a blob that never matches is a screenful of base64 in the tooltip.
 *
 * A backslash escape comes first, as markdown reads one: what follows it is that character and
 * no arm below sees it. A service escaping the prose it hands over is why — VSCode's CSS one
 * writes a value's `*` multipliers as `\*`, and two of those left alone are a stretch of a
 * syntax italicised for having a multiplier at either end.
 */
const INLINE =
  /\\([!-/:-@[-`{-~])|`([^`]+)`|\*\*(?![\s*])([^*]*[^\s*])\*\*|\*(?![\s*])([^*\n]*[^\s*])\*|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|!\[([^\]\n]*)\]\((data:image\/[\w+.-]+;base64,[\w+/=]+|https?:\/\/[^)\s]+)\)/g;

/**
 * Every span not matched is escaped and nothing is escaped twice, so the only tags that reach
 * the tooltip are the ones written here and an `href` is only ever a URL the pattern read as
 * one. What emphasis holds goes back through this — its own pattern admits no `*`, so the
 * recursion is one level and what it finds is the code or the link inside a bold word.
 * Inline code is painted in the document's own language, a doc comment naming what is around
 * it; a fence says which itself.
 */
function markdown(text: string, paint: (source: string, lang?: string) => string): string {
  let html = "";
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, escaped, code, strong, em, label, href, alt, src] = match;
    html += plain(text.slice(last, match.index));
    last = match.index + whole.length;
    if (escaped !== undefined) html += escape(escaped);
    else if (code !== undefined) html += `<code>${paint(code)}</code>`;
    else if (strong !== undefined) html += `<strong>${markdown(strong, paint)}</strong>`;
    else if (em !== undefined) html += `<em>${markdown(em, paint)}</em>`;
    // A badge sits in the line it was written in, so it is capped rather than sized: the SVG
    // the pattern admits carries its own dimensions, and an `<img>` is where even an SVG
    // does not run a script.
    else if (src !== undefined)
      html +=
        `<img src="${escape(src)}" alt="${plain(alt!)}"` +
        ` style="max-width:100%;vertical-align:text-bottom">`;
    else html += `<a href="${escape(href!)}" target="_blank" rel="noreferrer">${plain(label!)}</a>`;
  }
  return html + plain(text.slice(last));
}

/**
 * Markdown as far as a tooltip needs it: fenced blocks are code, everything else is prose
 * with `markdown()` over its spans. Headings, lists and tables are left as the text they
 * were — a doc comment's list reads as one under `pre-wrap`, and anything finer would be a
 * markdown renderer, which is not a dependency this takes.
 */
function renderContents(contents: Hover["contents"], view: EditorView): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "cm-tooltip-hoverDoc";
  // What the file is written in, which is what a fence with no info string, and every inline
  // span, is written in too.
  const own = view.state.facet(language)?.name;
  const paint = (source: string, lang = own) => highlight(view, source, lang);

  const add = (source: string, code: boolean, lang?: string) => {
    if (!source.trim()) return;
    const element = document.createElement(code ? "pre" : "p");
    element.innerHTML = code
      ? paint(source.replace(/\n$/, ""), lang || own)
      : markdown(source.trim(), paint);
    dom.append(element);
  };

  for (const content of contents) {
    // A `MarkedString` names its language instead of fencing, and is a block either way.
    if (typeof content === "object" && "language" in content) {
      add(content.value, true, content.language);
      continue;
    }
    // Split on a capture, so the fence's info string comes back with the parts it separated:
    // the even ones are the text, alternating prose and code, each preceded by its language.
    const parts = (typeof content === "string" ? content : content.value).split(/```([\w-]*)\n?/);
    for (let index = 0; index < parts.length; index += 2) {
      add(parts[index]!, (index / 2) % 2 === 1, parts[index - 1]);
    }
  }
  return dom;
}
