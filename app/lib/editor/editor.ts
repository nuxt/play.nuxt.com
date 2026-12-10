import { historyField } from "@codemirror/commands";
import { Compartment, EditorSelection, EditorState, Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isMobile, onMobileChange } from "../mobile.ts";
import { lightTheme, type Theme } from "../theme.ts";
import type { ViewUpdate } from "../types.ts";
import { rangiLanguageExtension } from "./rangi.ts";
import { type Cursor, cursorOf, cursorRange } from "./select.ts";
import { defaultSetup, sizeFor, themeFor, wrapFor } from "./setup.ts";

export interface EditorOptions {
  parent: HTMLElement;
  doc?: string;
  /** Highlighted with the rangi grammar of that name — `ts`, `python`, `yml`. Plain when omitted. */
  lang?: string;
  /** Defaults to `lightTheme`. Hold the object rather than building one per call — the styles
   * a theme carries are cached on its identity. */
  theme?: Theme;
  readOnly?: boolean;
  /** Wrap long lines rather than scroll them sideways. Unset, the viewport answers — wrapped
   * narrow and not wide — and keeps answering as it changes; set, it is the host's for good. */
  wrap?: boolean;
  onChange?: (value: string, update: ViewUpdate) => void;
  /** Selected and scrolled to on creation. Only ever the initial one. */
  cursor?: Cursor;
  /** Where the editor is looking, whenever that changes. */
  onCursor?: (cursor: Cursor) => void;
  /**
   * An earlier editor's {@link Editor.history} over the same document — what a host hands back
   * so undo outlives the view rather than the tab. Recorded against the document it was read
   * from, so a `doc` that has since moved on has to be given none: the changes would be
   * replayed at offsets that are somebody else's now.
   */
  history?: unknown;
}

export class Editor {
  readonly view: EditorView;

  #theme = new Compartment();
  #themeValue: Theme;
  #size = new Compartment();
  #wrap = new Compartment();
  /** Undefined for as long as nobody has said: the viewport is what answers below. */
  #wrapValue: boolean | undefined;
  #readOnly = new Compartment();
  #lang = new Compartment();
  #langName: string | undefined;
  #stopMobile: () => void;

  constructor(options: EditorOptions) {
    const { onChange, onCursor } = options;
    this.#langName = options.lang;
    this.#themeValue = options.theme ?? lightTheme;
    this.#wrapValue = options.wrap;
    // A `Text` rather than the string, so `cursor` can be resolved to offsets before the
    // state exists — a selection dispatched afterwards would report itself back.
    const doc = Text.of((options.doc ?? "").split("\n"));
    let reported = key(options.cursor);

    const selection = options.cursor && cursorRange(doc, options.cursor);
    const extensions = [
      defaultSetup,
      this.#lang.of(rangiLanguageExtension(options.lang)),
      this.#theme.of(themeFor(this.#themeValue)),
      // Read at build time rather than passed in: the size is the viewport's, and the
      // view only ever exists on a client that can answer for it.
      this.#size.of(sizeFor(isMobile())),
      this.#wrap.of(wrapFor(options.wrap ?? isMobile())),
      this.#readOnly.of(EditorState.readOnly.of(options.readOnly ?? false)),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChange?.(update.state.doc.toString(), update);
        if (!onCursor || !(update.selectionSet || update.docChanged)) return;
        // Every mouse move of a drag is a selection change, and most of them land on
        // the same lines as the one before.
        const cursor = cursorOf(update.state);
        if (key(cursor) === reported) return;
        reported = key(cursor);
        onCursor(cursor);
      }),
    ];

    this.view = new EditorView({
      parent: options.parent,
      // The stack a host kept is a field's value rather than an option, so a state carrying
      // one is built the only way there is to build one — `fromJSON` wants both halves of the
      // state written out, which is why the plain path stays as it was.
      state:
        options.history === undefined
          ? EditorState.create({ doc, selection, extensions })
          : EditorState.fromJSON(
              {
                doc: doc.toString(),
                selection: (selection
                  ? EditorSelection.create([selection])
                  : EditorSelection.single(0)
                ).toJSON(),
                history: options.history,
              },
              { extensions },
              { history: historyField },
            ),
    });

    this.#stopMobile = onMobileChange((mobile) => {
      this.view.dispatch({
        effects: [
          this.#size.reconfigure(sizeFor(mobile)),
          // Only while nobody has answered for it: a reader who turned wrapping off is not
          // asking for it back because the window was resized.
          ...(this.#wrapValue === undefined ? [this.#wrap.reconfigure(wrapFor(mobile))] : []),
        ],
      });
    });

    if (options.cursor) {
      this.view.dispatch({
        effects: EditorView.scrollIntoView(this.view.state.selection.main.from, { y: "center" }),
      });
    }
  }

  get value(): string {
    return this.view.state.doc.toString();
  }

  /** What has been done to this document and what has been undone, as data: a host that
   * re-creates an editor over the same file hands it back as {@link EditorOptions.history}
   * and the reader's undo outlives the view. */
  get history(): unknown {
    return this.view.state.toJSON({ history: historyField })["history"];
  }

  /** No-op when `next` already matches the document. */
  setValue(next: string): void {
    const text = this.view.state.doc.toString();
    // The guard is what keeps an echoed change from looping: a renderer hands this the value
    // it was just told about, on every keystroke.
    if (next === text) return;
    // Only the middle that actually moved is dispatched. Replacing the whole document maps
    // every position in it to the end of the file — the reader's cursor, a peer's, a
    // decoration — which is what any foreign write would otherwise cost: a mirror pulling a
    // file in, a shell's `sed -i`, a peer typing on line 1.
    let head = 0;
    // Neither scan may pass what the other claimed, or a short string's one changed character
    // is counted twice and the change reads as an insert of text already there.
    const room = Math.min(text.length, next.length);
    while (head < room && text[head] === next[head]) head++;
    let tail = 0;
    while (tail < room - head && text.at(-1 - tail) === next.at(-1 - tail)) tail++;
    this.view.dispatch({
      changes: {
        from: head,
        to: text.length - tail,
        insert: next.slice(head, next.length - tail),
      },
    });
  }

  /** Selects it and scrolls to it. A no-op when the selection is already there. */
  setCursor(cursor: Cursor): void {
    const range = cursorRange(this.view.state.doc, cursor);
    if (range.eq(this.view.state.selection.main)) return;
    this.view.dispatch({
      selection: range,
      effects: EditorView.scrollIntoView(range.from, { y: "center" }),
    });
  }

  /** A no-op when it is already that language: reconfiguring re-parses the whole document. */
  setLang(lang?: string): void {
    if (lang === this.#langName) return;
    this.#langName = lang;
    this.view.dispatch({ effects: this.#lang.reconfigure(rangiLanguageExtension(lang)) });
  }

  /** A no-op when it is already that theme, which is every render of a host holding one. */
  setTheme(theme: Theme): void {
    if (theme === this.#themeValue) return;
    this.#themeValue = theme;
    this.view.dispatch({ effects: this.#theme.reconfigure(themeFor(theme)) });
  }

  /** From here on the viewport no longer answers for it. A no-op when it already is that. */
  setWrap(wrap: boolean): void {
    if (wrap === this.#wrapValue) return;
    this.#wrapValue = wrap;
    this.view.dispatch({ effects: this.#wrap.reconfigure(wrapFor(wrap)) });
  }

  setReadOnly(readOnly: boolean): void {
    this.view.dispatch({
      effects: this.#readOnly.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }

  destroy(): void {
    this.#stopMobile();
    this.view.destroy();
  }
}

/** Enough to tell one cursor from another, and a caret on a line from that line selected. */
const key = (cursor?: Cursor) => `${cursor?.from}/${cursor?.to}`;
