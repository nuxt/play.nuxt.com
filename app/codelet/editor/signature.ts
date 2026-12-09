import { type EditorState, Facet, Prec, StateEffect, StateField } from "@codemirror/state";

import {
  type Command,
  EditorView,
  keymap,
  showTooltip,
  type Tooltip,
  type TooltipView,
  ViewPlugin,
} from "@codemirror/view";

import type { Extension, ViewUpdate } from "../types.ts";

/** Documentation, built by whoever knows the markup it is written in: this paints text. */
type Render = (view: EditorView) => Node | undefined;

/**
 * One parameter, as offsets into its signature's label. LSP also allows the parameter's own
 * text and leaves a client to find it; that ambiguity is resolved before it reaches here,
 * a label being where it lives rather than the popup.
 */
export interface SignatureParameter {
  from: number;
  to: number;
  info?: Render;
}

/** One way the call being written could be made. */
export interface Signature {
  label: string;
  parameters: readonly SignatureParameter[];
  info?: Render;
}

export interface SignatureResult {
  signatures: readonly Signature[];
  /** Which of them fits what has been written, as the source read it. */
  active: number;
  /** Which parameter of it the caret is in, where it is in one at all. */
  parameter?: number;
}

export interface SignatureContext {
  state: EditorState;
  pos: number;
  /** Asked for rather than offered, which is a source's cue to answer where it would not. */
  explicit: boolean;
  /** A popup is already up, which is what makes this keystroke a retrigger. */
  active: boolean;
  /** Which of its signatures it is showing, where one is up — the source's own choice until
   * Alt-Up/Down moved it, which is the half of a retrigger only the popup knows. */
  selected?: number;
  signal: AbortSignal;
}

export type SignatureSource = (
  context: SignatureContext,
) => SignatureResult | null | Promise<SignatureResult | null>;

/**
 * Asked in order until one answers, where a completion merges every source: two lists are a
 * longer list and two signatures for one call are a disagreement nothing could show.
 */
export const signatureSources = Facet.define<SignatureSource>();

/** How long typing settles before the source is asked. */
const DEBOUNCE = 50;

interface Session {
  result: SignatureResult;
  /** Which signature is showing: the source's, until Alt-Up/Down moves it. */
  selected: number;
  /** Where the popup hangs — where the caret was when it opened, mapped through edits. */
  pos: number;
  tooltip: Tooltip;
}

const setResult = StateEffect.define<SignatureResult>();
const startQuery = StateEffect.define<null>();
const cycleSignature = StateEffect.define<number>();
const closeEffect = StateEffect.define<null>();

const clamp = (index: number, count: number) => Math.min(Math.max(index, 0), count - 1);

function session(result: SignatureResult, pos: number, previous?: Session): Session | null {
  if (result.signatures.length === 0) return null;
  return {
    result,
    selected: clamp(result.active, result.signatures.length),
    pos,
    // Kept for as long as one hangs in the same place: a new object is a popup rebuilt,
    // where the same one re-renders the line inside it.
    tooltip:
      previous?.pos === pos ? previous.tooltip : { pos, above: true, arrow: false, create: popup },
  };
}

const signatureState = StateField.define<Session | null>({
  create: () => null,

  update(current, tr) {
    for (const effect of tr.effects) {
      if (effect.is(closeEffect)) return null;
      if (effect.is(setResult)) {
        const head = tr.state.selection.main.head;
        const doc = tr.state.doc;
        // Where it opened, for as long as the caret is on that line: re-anchoring on every
        // answer would rebuild the popup on every keystroke, and an anchor left on another
        // line would hang it over a call it is not about.
        const stay = current && doc.lineAt(current.pos).number === doc.lineAt(head).number;
        return session(effect.value, stay ? current.pos : head, current ?? undefined);
      }
      if (effect.is(cycleSignature) && current) {
        const count = current.result.signatures.length;
        return {
          ...current,
          selected: (((current.selected + effect.value) % count) + count) % count,
        };
      }
    }
    // Held across an edit rather than dropped: the plugin is asking about the document as it
    // now is, and closing on the keystroke would flicker the popup shut and open again.
    if (!current) return null;
    if (!tr.docChanged) return current;
    const pos = tr.changes.mapPos(current.pos);
    return pos === current.pos
      ? current
      : { ...current, pos, tooltip: { ...current.tooltip, pos } };
  },

  provide: (field) => showTooltip.from(field, (current) => current?.tooltip ?? null),
});

/**
 * The signature with the parameter being written picked out, what that parameter's
 * documentation says, and which overload of how many this is.
 */
function popup(view: EditorView): TooltipView {
  const dom = document.createElement("div");
  dom.className = "cm-signature";
  // The row is the flex box and the label inside it is not: a signature is text nodes and
  // spans, and each run of text in a flex container would be an item of its own.
  const row = document.createElement("div");
  row.className = "cm-signatureRow";
  const line = document.createElement("div");
  line.className = "cm-signatureLabel";
  const count = document.createElement("span");
  count.className = "cm-signatureCount";
  const info = document.createElement("div");
  info.className = "cm-signatureInfo";
  row.append(line, count);
  dom.append(row, info);

  let shown: Session | undefined;

  const render = (current: Session) => {
    if (shown?.result === current.result && shown.selected === current.selected) return;
    shown = current;
    const signature = current.result.signatures[current.selected]!;
    const at = current.result.parameter;
    const parameter = at === undefined ? undefined : signature.parameters[at];

    line.replaceChildren();
    if (parameter) {
      const active = document.createElement("span");
      active.className = "cm-signatureActive";
      active.textContent = signature.label.slice(parameter.from, parameter.to);
      line.append(
        signature.label.slice(0, parameter.from),
        active,
        signature.label.slice(parameter.to),
      );
    } else line.append(signature.label);

    const overloads = current.result.signatures.length;
    count.textContent = overloads > 1 ? `${current.selected + 1}/${overloads}` : "";

    // The parameter first, as VSCode reads them: what is being written now, then the call.
    const parts = [parameter?.info?.(view), signature.info?.(view)];
    info.replaceChildren(...parts.filter((node) => node !== undefined));
  };

  return {
    dom,
    mount: () => {
      const current = view.state.field(signatureState);
      if (current) render(current);
    },
    update: (update: ViewUpdate) => {
      const current = update.state.field(signatureState);
      if (current) render(current);
    },
  };
}

/**
 * Asking the source, which is the half that cannot be a state field: it is asynchronous, and
 * the caret may have moved on by the time it answers — which is what the abort is for. There
 * is nothing to map through the edits made under a query, an answer being about a call rather
 * than about a place in the document.
 */
class Asking {
  #view: EditorView;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #request: AbortController | undefined;

  constructor(view: EditorView) {
    this.#view = view;
  }

  update(update: ViewUpdate): void {
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(startQuery)) return this.#schedule(true);
        if (effect.is(closeEffect)) return this.#cancel();
      }
    }
    if (!update.docChanged && !update.selectionSet) return;
    // A popup that is up follows every keystroke and every move of the caret, an argument
    // being left as easily as it is typed into. With none up, only typing can open one —
    // and the source decides that, a trigger character being the only thing that does.
    const open = update.state.field(signatureState) !== null;
    if (open || update.transactions.some((tr) => tr.isUserEvent("input.type"))) {
      this.#schedule(false);
    }
  }

  destroy(): void {
    this.#cancel();
  }

  #schedule(explicit: boolean): void {
    this.#cancel();
    this.#timer = setTimeout(() => void this.#ask(explicit), explicit ? 0 : DEBOUNCE);
  }

  #cancel(): void {
    clearTimeout(this.#timer);
    this.#request?.abort();
    this.#request = undefined;
  }

  async #ask(explicit: boolean): Promise<void> {
    this.#cancel();
    const view = this.#view;
    const request = new AbortController();
    this.#request = request;

    const state = view.state;
    const context: SignatureContext = {
      state,
      pos: state.selection.main.head,
      explicit,
      active: state.field(signatureState) !== null,
      selected: state.field(signatureState)?.selected,
      signal: request.signal,
    };

    let found: SignatureResult | null = null;
    for (const source of state.facet(signatureSources)) {
      try {
        found = await source(context);
      } catch {
        // One source failing is not the next one's answer to lose.
        found = null;
      }
      if (request.signal.aborted) return;
      if (found) break;
    }
    this.#request = undefined;

    if (found) view.dispatch({ effects: setResult.of(found) });
    else if (view.state.field(signatureState)) view.dispatch({ effects: closeEffect.of(null) });
  }
}

/** Offers the parameters of the call the caret is in, where nothing has been asked for yet. */
export const startSignatureHelp: Command = (view) => {
  view.dispatch({ effects: startQuery.of(null) });
  return true;
};

const command =
  (run: (view: EditorView, current: Session) => boolean): Command =>
  (view) => {
    const current = view.state.field(signatureState);
    return current ? run(view, current) : false;
  };

const cycle = (by: number): Command =>
  command((view, current) => {
    if (current.result.signatures.length < 2) return false;
    view.dispatch({ effects: cycleSignature.of(by) });
    return true;
  });

const signatureKeymap: Extension = [
  // Ahead of the default keymap, which moves a line by these two: an open popup owns them
  // for as long as it has overloads to move through, as VSCode's own hints do.
  Prec.high(
    keymap.of([
      { key: "Alt-ArrowUp", run: cycle(-1) },
      { key: "Alt-ArrowDown", run: cycle(1) },
    ]),
  ),
  // At its own precedence, so a completion popup still owns Escape while it is up: this is
  // appended after everything and falls through to the selection the default keymap simplifies.
  keymap.of([
    { key: "Mod-Shift-Space", run: startSignatureHelp },
    {
      key: "Escape",
      run: command((view) => (view.dispatch({ effects: closeEffect.of(null) }), true)),
    },
  ]),
];

/** Structure only, no palette: `setup.ts`'s `chrome` paints this, as it paints the popup. */
const signatureTheme: Extension = EditorView.theme({
  ".cm-signature": { padding: "4px 8px", maxWidth: "min(60ch, 90vw)" },
  ".cm-signatureRow": { display: "flex", alignItems: "baseline", gap: "1em" },
  ".cm-signatureLabel": {
    // `minWidth` against a flex item's `auto`, which would rather overflow than wrap.
    flex: "1",
    minWidth: "0",
    // The content's, not the page's: a tooltip sits outside `.cm-content` and inherits from
    // the editor's root, where the base theme puts the monospace on the content alone.
    fontFamily: "monospace",
    whiteSpace: "pre-wrap",
  },
  ".cm-signatureActive": { fontWeight: "bold" },
  ".cm-signatureCount": { flex: "none", fontSize: "90%" },
  // A call with one signature has no count, and an empty item would still take the gap.
  ".cm-signatureCount:empty": { display: "none" },
  ".cm-signatureInfo:not(:empty)": { marginTop: "4px" },
});

/**
 * What a call takes, while it is being written. Not part of `defaultSetup`: an editor on its
 * own has no source for this — the words in a document say nothing about parameters — so the
 * workbench appends it beside the language server's source and nobody else pays for it.
 */
export const signatureHelp: Extension = [
  signatureState,
  ViewPlugin.fromClass(Asking),
  signatureKeymap,
  signatureTheme,
  // A popup outliving the focus that opened it would hang over another editor's text.
  EditorView.domEventHandlers({
    blur: (_event, view) => {
      if (view.state.field(signatureState)) view.dispatch({ effects: closeEffect.of(null) });
      return false;
    },
  }),
];
