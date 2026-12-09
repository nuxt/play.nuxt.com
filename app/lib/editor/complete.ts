import { highlightingFor } from "@codemirror/language";

import {
  type ChangeSet,
  type EditorState,
  Facet,
  StateEffect,
  StateField,
} from "@codemirror/state";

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
import { TOKEN_TAGS } from "./rangi.ts";

/**
 * The letter beside a label, keyed by rangi's own token types — so the kinds a completion
 * comes in are the kinds the document is painted in, and `highlightingFor` gives each letter
 * the colour that thing already wears on the page. A richer vocabulary (LSP has 26 kinds)
 * collapses onto these on the way in, which is the one place a colour could be invented.
 */
export type CompletionType = "class" | "func" | "kwd" | "num" | "str" | "type" | "var";

const KINDS: Record<CompletionType, string> = {
  class: "C",
  func: "ƒ",
  kwd: "K",
  num: "#",
  str: '"',
  type: "T",
  var: "V",
};

/** One thing that could be typed here. */
export interface Completion {
  label: string;
  /** What is inserted, where the label is not it. */
  insert?: string;
  /** What sort of thing it is: the letter beside the label, in that type's own colour. */
  type?: CompletionType;
  /** The dimmer half of the row — a signature, a type, where it came from. */
  detail?: string;
  /** Documentation, asked for only once the row is selected: a server resolves it lazily. */
  info?: (signal: AbortSignal, view: EditorView) => Node | undefined | Promise<Node | undefined>;
  /** Orders equally good matches, where the label would otherwise. */
  sort?: string;
  /** What the typing is matched against, where the label is not it — a `#` member, a path. */
  filter?: string;
  /** What the insert replaces, where that is not the word being completed. */
  range?: { from: number; to: number };
  /** Edits that belong with it — the import a server adds along with the name. */
  edits?: readonly { from: number; to: number; insert: string }[];
  /**
   * Chosen, where writing the text is not all of it: a source that has to ask a server what
   * else this one costs takes the gesture itself. The range is what the insert would replace.
   */
  apply?: (view: EditorView, range: { from: number; to: number }) => void;
}

export interface CompletionContext {
  state: EditorState;
  pos: number;
  /** Asked for rather than offered: a source may answer more, or answer where it would not. */
  explicit: boolean;
  /** Fires when the answer stops being wanted — the caret moved, or a later query replaced it. */
  signal: AbortSignal;
  /** What precedes the caret, matched at its end: `from` is where a result would start. */
  before(pattern: RegExp): { from: number; text: string } | null;
}

export interface CompletionResult {
  /** Where the completed text starts. What lies between here and the caret filters the list. */
  from: number;
  options: readonly Completion[];
  /**
   * Ask again on the next keystroke rather than filtering these — what a server says when it
   * answered the prefix it was given rather than everything that could follow it.
   */
  incomplete?: boolean;
  /** The document's own words ({@link documentCompletions}), shown only where no other source
   * answered: a language server's options are what the reader asked for. */
  words?: boolean;
}

export type CompletionSource = (
  context: CompletionContext,
) => CompletionResult | null | Promise<CompletionResult | null>;

/**
 * Every source the view holds, asked at once and merged. A facet rather than an option: the
 * workbench adds a language server's to the ones the editor already carries, and neither has
 * to know the other is there.
 */
export const completionSources = Facet.define<CompletionSource>();

/** How long typing settles before the sources are asked. */
const DEBOUNCE = 50;

/** Rows past this are a list nobody reads, for DOM that still has to be built. */
const MAX_ROWS = 50;

interface Match {
  option: Completion;
  /** Its result's, not the session's: two sources may complete from different places. */
  from: number;
  score: number;
  /** Which characters of the label the query matched, which the popup emboldens. */
  at: readonly number[];
}

interface Session {
  results: readonly CompletionResult[];
  matches: readonly Match[];
  selected: number;
  /** Where the popup hangs. Fixed for as long as one is open, the tooltip being anchored. */
  from: number;
  incomplete: boolean;
  /** Built once a session, so a keystroke re-renders the rows rather than the popup. */
  tooltip: Tooltip;
  id: string;
}

const setResults = StateEffect.define<readonly CompletionResult[]>();
const startQuery = StateEffect.define<boolean>();
const moveSelection = StateEffect.define<number>();
const closeEffect = StateEffect.define<null>();

/** `aria-activedescendant` names an id, so two views on a page cannot share one. */
let counter = 0;

/**
 * A subsequence match and where it landed, or nothing. A prefix scores over a match further
 * in, a word boundary over the middle of a word, and the same case over a different one —
 * which is what puts `openFile` ahead of `overflow` for `oF`, and a short label ahead of a
 * long one that scored the same.
 */
function score(label: string, query: string): { score: number; at: number[] } | null {
  const at: number[] = [];
  const lower = label.toLowerCase();
  let total = 0;
  let next = 0;

  for (const character of query.toLowerCase()) {
    const found = lower.indexOf(character, next);
    if (found < 0) return null;
    const previous = label[found - 1];
    if (found === next) total += 2;
    if (found === 0 || !previous || !/[\w$]/.test(previous)) total += 3;
    else if (label[found] !== lower[found] && previous === previous.toLowerCase()) total += 2;
    if (label[found] === query[at.length]) total += 1;
    at.push(found);
    next = found + 1;
  }

  // An empty query matches everything equally, so the sources' own order (`sort`, a
  // server's `sortText`) decides rather than label length, as in VS Code.
  return { score: query ? total - label.length / 100 : 0, at };
}

const order = (option: Completion) => option.sort ?? option.label;

/**
 * Every option that still matches what has been typed, best first and one to a label: the
 * word source knows the least about anything it offers, so where two sources say the same
 * name the later one — the one with a kind and a signature — is what shows.
 */
function filter(state: EditorState, results: readonly CompletionResult[]): Match[] {
  const head = state.selection.main.head;
  const found = new Map<string, Match>();

  for (const result of results) {
    if (result.from > head) continue;
    const query = state.sliceDoc(result.from, head);
    for (const option of result.options) {
      const against = option.filter ?? option.label;
      const scored = score(against, query);
      // Not what is already written: completing a word to itself does nothing.
      if (!scored || (option.insert ?? option.label) === query) continue;
      const seen = found.get(option.label);
      if (!seen || scored.score >= seen.score) {
        // Where the match was against something else, nothing in the label is what matched.
        const at = against === option.label ? scored.at : [];
        found.set(option.label, { option, from: result.from, score: scored.score, at });
      }
    }
  }

  return [...found.values()]
    .sort((a, b) => b.score - a.score || (order(a.option) < order(b.option) ? -1 : 1))
    .slice(0, MAX_ROWS);
}

/**
 * A session over what the sources answered, or nothing where none of it matches — which is
 * how a popup closes as the query narrows past the last option. `previous` is the session
 * being re-filtered, whose popup and anchor outlive the rows in it.
 */
function session(
  state: EditorState,
  results: readonly CompletionResult[],
  previous?: Session,
): Session | null {
  const matches = filter(state, results);
  if (matches.length === 0) return null;

  const from = previous?.from ?? Math.min(...matches.map((match) => match.from));
  const head = state.selection.main.head;
  // The caret has left the word the popup belongs to, which is where a session ends.
  if (head < from || /\s/.test(state.sliceDoc(from, head))) return null;

  return {
    results,
    matches,
    selected: 0,
    from,
    incomplete: results.some((result) => result.incomplete),
    tooltip: previous?.tooltip ?? {
      pos: from,
      above: false,
      create: popup,
    },
    id: previous?.id ?? `cm-completion-${counter++}`,
  };
}

const completionState = StateField.define<Session | null>({
  create: () => null,

  update(current, tr) {
    for (const effect of tr.effects) {
      if (effect.is(closeEffect)) return null;
      if (effect.is(setResults)) return session(tr.state, effect.value);
      if (effect.is(moveSelection) && current) {
        const count = current.matches.length;
        return {
          ...current,
          selected: (((current.selected + effect.value) % count) + count) % count,
        };
      }
    }
    if (!current) return null;

    // Typing and deleting narrow the list; anything else that writes — accepting one of these,
    // an undo, an edit from somewhere else — is not this session's document any more.
    if (tr.docChanged) {
      if (!tr.isUserEvent("input.type") && !tr.isUserEvent("delete")) return null;
      const moved = current.results.map((result) => ({
        ...result,
        from: tr.changes.mapPos(result.from),
      }));
      return session(tr.state, moved, { ...current, from: tr.changes.mapPos(current.from) });
    }
    // A caret put somewhere by hand rather than by typing, which VSCode closes on too.
    return tr.selection ? null : current;
  },

  provide: (field) => [
    showTooltip.from(field, (current) => current?.tooltip ?? null),
    EditorView.contentAttributes.from(field, (current): Record<string, string> =>
      current
        ? {
            "aria-expanded": "true",
            "aria-activedescendant": `${current.id}-${current.selected}`,
          }
        : {},
    ),
  ],
});

/** The row: a letter in its type's colour, the label with what matched picked out, the detail. */
function row(view: EditorView, match: Match, index: number, id: string): HTMLElement {
  const { option } = match;
  const element = document.createElement("li");
  element.id = `${id}-${index}`;
  element.setAttribute("role", "option");

  const kind = document.createElement("span");
  kind.className = "cm-completionKind";
  const tag = option.type ? TOKEN_TAGS[option.type] : undefined;
  const painted = tag ? highlightingFor(view.state, [tag]) : null;
  if (painted) kind.classList.add(...painted.split(" "));
  kind.textContent = option.type ? KINDS[option.type] : "";

  const label = document.createElement("span");
  label.className = "cm-completionLabel";
  let last = 0;
  for (const found of match.at) {
    label.append(option.label.slice(last, found));
    const matched = document.createElement("span");
    matched.className = "cm-completionMatch";
    matched.textContent = option.label[found]!;
    label.append(matched);
    last = found + 1;
  }
  label.append(option.label.slice(last));

  element.append(kind, label);
  if (option.detail) {
    const detail = document.createElement("span");
    detail.className = "cm-completionDetail";
    detail.textContent = option.detail;
    element.append(detail);
  }
  return element;
}

/**
 * The popup, which outlives every list it shows: `update` re-renders the rows a keystroke
 * left, and the selected row's documentation is fetched only when the selection lands on it.
 */
function popup(view: EditorView): TooltipView {
  const dom = document.createElement("div");
  dom.className = "cm-completions";
  const list = document.createElement("ul");
  list.setAttribute("role", "listbox");
  const info = document.createElement("div");
  info.className = "cm-completionInfo";
  dom.append(list, info);

  let shown: Session | undefined;
  let rows: HTMLElement[] = [];
  let asking: AbortController | undefined;

  const documentation = (match: Match) => {
    asking?.abort();
    info.replaceChildren();
    if (!match.option.info) return;
    const request = new AbortController();
    asking = request;
    void Promise.resolve(match.option.info(request.signal, view)).then((node) => {
      if (node && !request.signal.aborted) info.replaceChildren(node);
    });
  };

  const render = (current: Session) => {
    if (current.matches !== shown?.matches) {
      rows = current.matches.map((match, index) => row(view, match, index, current.id));
      list.replaceChildren(...rows);
    }
    if (current.matches !== shown?.matches || current.selected !== shown.selected) {
      for (const [index, element] of rows.entries()) {
        element.toggleAttribute("aria-selected", index === current.selected);
      }
      rows[current.selected]?.scrollIntoView({ block: "nearest" });
      documentation(current.matches[current.selected]!);
    }
    shown = current;
  };

  // The editor keeps the focus: a popup that took it would close itself opening.
  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("click", (event) => {
    const index = rows.indexOf((event.target as HTMLElement).closest("li")!);
    const match = index < 0 ? undefined : view.state.field(completionState)?.matches[index];
    if (match) apply(view, match);
  });

  return {
    dom,
    mount: () => {
      const current = view.state.field(completionState);
      if (current) render(current);
    },
    update: (update: ViewUpdate) => {
      const current = update.state.field(completionState);
      if (current) render(current);
    },
    destroy: () => asking?.abort(),
  };
}

/**
 * Asking the sources, which is the half that cannot be a state field: it is asynchronous, and
 * what it asked about may have been typed over by the time it answers. A query in flight
 * accumulates the changes made under it, so a result still points at the word it was for.
 */
class Completing {
  #view: EditorView;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #request: AbortController | undefined;
  #mapping: ChangeSet | undefined;

  constructor(view: EditorView) {
    this.#view = view;
  }

  update(update: ViewUpdate): void {
    if (this.#request && update.docChanged) {
      this.#mapping = this.#mapping ? this.#mapping.compose(update.changes) : update.changes;
    }
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(startQuery)) return this.#schedule(true);
        if (effect.is(closeEffect)) return this.#cancel();
      }
    }
    // A session that is answering for the word being typed filters itself. One that said it
    // was incomplete is the exception: only the server knows what the next letter admits.
    if (update.transactions.some((tr) => tr.isUserEvent("input.type"))) {
      const current = update.state.field(completionState);
      if (!current || current.incomplete) this.#schedule(false);
    } else if (update.docChanged || update.selectionSet) {
      this.#cancel();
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
    this.#mapping = undefined;
  }

  async #ask(explicit: boolean): Promise<void> {
    this.#cancel();
    const view = this.#view;
    const request = new AbortController();
    this.#request = request;

    const state = view.state;
    const pos = state.selection.main.head;
    const context: CompletionContext = {
      state,
      pos,
      explicit,
      signal: request.signal,
      before(pattern) {
        const line = state.doc.lineAt(pos);
        const text = line.text.slice(0, pos - line.from);
        const found = new RegExp(`(?:${pattern.source})$`).exec(text);
        return found ? { from: pos - found[0].length, text: found[0] } : null;
      },
    };

    const answered = await Promise.all(
      state.facet(completionSources).map(async (source) => {
        try {
          return await source(context);
        } catch {
          // One source failing is not the others' answer to lose.
          return null;
        }
      }),
    );
    if (request.signal.aborted) return;
    this.#request = undefined;

    // Where the document moved under the query, its answers move with it.
    const mapping = this.#mapping;
    this.#mapping = undefined;
    let results = answered
      .filter((result) => result !== null)
      .map((result) => (mapping ? { ...result, from: mapping.mapPos(result.from) } : result));
    if (results.some((result) => !result.words && result.options.length > 0)) {
      results = results.filter((result) => !result.words);
    }

    if (results.length > 0) view.dispatch({ effects: setResults.of(results) });
    else if (view.state.field(completionState)) view.dispatch({ effects: closeEffect.of(null) });
  }
}

const completionPlugin = ViewPlugin.fromClass(Completing);

/**
 * One transaction: what was chosen, whatever edits came with it, and the caret after the lot
 * — mapped rather than counted, since an import inserted above moves everything below it.
 * Exported for a source whose `apply` has to write the same thing once a server has answered.
 */
export function applyCompletion(
  view: EditorView,
  range: { from: number; to: number },
  insert: string,
  edits: readonly { from: number; to: number; insert: string }[] = [],
): void {
  const changes = view.state.changes(
    [{ ...range, insert }, ...edits].sort((a, b) => a.from - b.from),
  );
  view.dispatch({
    changes,
    selection: { anchor: changes.mapPos(range.to, 1) },
    scrollIntoView: true,
    userEvent: "input.complete",
  });
}

function apply(view: EditorView, match: Match): boolean {
  const { option } = match;
  const range = option.range ?? { from: match.from, to: view.state.selection.main.head };
  if (option.apply) {
    // Closed first: what it does next may be a request away, and the popup is answered.
    view.dispatch({ effects: closeEffect.of(null) });
    option.apply(view, range);
  } else {
    applyCompletion(view, range, option.insert ?? option.label, option.edits);
  }
  return true;
}

/** Offers what could be typed here, where nothing has been asked for yet. */
export const startCompletion: Command = (view) => {
  view.dispatch({ effects: startQuery.of(true) });
  return true;
};

const move =
  (by: number): Command =>
  (view) => {
    if (!view.state.field(completionState)) return false;
    view.dispatch({ effects: moveSelection.of(by) });
    return true;
  };

const command =
  (run: (view: EditorView, current: Session) => boolean): Command =>
  (view) => {
    const current = view.state.field(completionState);
    return current ? run(view, current) : false;
  };

/**
 * Ahead of everything else the editor binds: Tab is `indent.ts`'s, Enter and Escape are the
 * default keymap's, and an open popup owns all three. Each falls through when there is none.
 */
const completionKeymap: Extension = keymap.of([
  { key: "Ctrl-Space", run: startCompletion },
  {
    key: "Escape",
    run: command((view) => (view.dispatch({ effects: closeEffect.of(null) }), true)),
  },
  { key: "ArrowDown", run: move(1) },
  { key: "ArrowUp", run: move(-1) },
  { key: "PageDown", run: move(10) },
  { key: "PageUp", run: move(-10) },
  {
    key: "Enter",
    run: command((view, current) => apply(view, current.matches[current.selected]!)),
  },
  { key: "Tab", run: command((view, current) => apply(view, current.matches[current.selected]!)) },
]);

/**
 * Structure only, no palette: `.cm-tooltip` and what a row wears are painted by whichever
 * theme the editor's compartment holds, and a colour written here would not follow a toggle.
 */
const completionTheme: Extension = EditorView.theme({
  ".cm-completions": { display: "flex", alignItems: "flex-start" },
  ".cm-completions ul": {
    margin: "0",
    padding: "2px",
    listStyle: "none",
    // The content's, not the page's: a tooltip sits outside `.cm-content` and inherits from
    // the editor's root, where the base theme puts the monospace on the content alone.
    fontFamily: "monospace",
    maxHeight: "15em",
    minWidth: "14em",
    maxWidth: "26em",
    overflowY: "auto",
  },
  ".cm-completions li": {
    display: "flex",
    gap: "6px",
    alignItems: "center",
    padding: "1px 4px",
    borderRadius: "3px",
    cursor: "default",
    whiteSpace: "nowrap",
    overflow: "hidden",
  },
  ".cm-completionKind": { flex: "none", width: "1em", textAlign: "center" },
  ".cm-completionLabel": { overflow: "hidden", textOverflow: "ellipsis" },
  ".cm-completionDetail": {
    marginLeft: "auto",
    paddingLeft: "1em",
    fontSize: "90%",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  // As wide as the hover tooltip, a doc comment being the same paragraphs either way; the
  // viewport is the other limit, the list sitting beside this rather than above it.
  ".cm-completionInfo": { maxWidth: "min(60ch, 50vw)", maxHeight: "15em", overflowY: "auto" },
  ".cm-completionInfo:empty": { display: "none" },
});

/**
 * Completion without `@codemirror/autocomplete` — 26kB of engine for a popup, which is the
 * trade `brackets.ts` and `matches.ts` already refused to their own packages. Filtering is
 * the state field's, so a keystroke narrows the list inside the transaction that typed it;
 * asking the sources is the plugin's, debounced and abortable.
 */
export const completion: Extension = [
  completionState,
  completionPlugin,
  completionKeymap,
  completionTheme,
  // A popup outliving the focus that opened it would sit over another editor's text. Clicking
  // a row is not a blur — the list takes the mousedown back before the focus moves.
  EditorView.domEventHandlers({
    blur: (_event, view) => {
      if (view.state.field(completionState)) view.dispatch({ effects: closeEffect.of(null) });
      return false;
    },
  }),
];

/**
 * The words already in the document, which is what an editor with no language server can
 * know. One pass over the text per query rather than an index: rangi already parses the whole
 * document on every keystroke, and this is asked only after typing settles.
 */
export const documentCompletions: CompletionSource = (context) => {
  const word = context.before(/[\w$]+/);
  if (!word && !context.explicit) return null;

  const found = new Set<string>();
  for (const [text] of context.state.doc.toString().matchAll(/[A-Za-z_$][\w$]{1,}/g)) {
    found.add(text);
  }
  if (found.size === 0) return null;

  return {
    from: word?.from ?? context.pos,
    words: true,
    options: [...found].map((label) => ({ label, type: "var" as const })),
  };
};
