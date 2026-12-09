import { EditorSelection, type SelectionRange, StateEffect, StateField } from "@codemirror/state";

import {
  type Command,
  Decoration,
  EditorView,
  getPanel,
  keymap,
  type Panel,
  showPanel,
} from "@codemirror/view";

import { fontFamily, fontSize } from "../theme.ts";
import type { Extension } from "../types.ts";

interface Match {
  from: number;
  to: number;
}

/** What the widget is looking for and what it found. `null` is the widget being closed. */
interface Find {
  query: string;
  replace: string;
  /** The replace row is showing. */
  replacing: boolean;
  matchCase: boolean;
  wholeWord: boolean;
  regexp: boolean;
  /** Every match in the document, in order, to `MAX_MATCHES`. */
  matches: readonly Match[];
  /** The query is a pattern that does not compile, so there is nothing to look for. */
  invalid: boolean;
}

/** Enough to fill a viewport many times over; past it a query wants narrowing. */
const MAX_MATCHES = 1000;

/** A longer selection is a passage someone had selected, not a query they meant to open with. */
const MAX_SEED = 100;

const BLANK: Find = {
  query: "",
  replace: "",
  replacing: false,
  matchCase: false,
  wholeWord: false,
  regexp: false,
  matches: [],
  invalid: false,
};

const setFind = StateEffect.define<Partial<Find> | null>();

const ESCAPE = /[$()*+.?[\\\]^{|}]/g;
const WORD = /[\w$]/;

/** The query as a pattern: escaped where it is literal, folded unless the case toggle is on. */
const patternOf = (find: Find, flags: string): RegExp | null => {
  try {
    return new RegExp(
      find.regexp ? find.query : find.query.replace(ESCAPE, "\\$&"),
      find.matchCase ? flags : `${flags}i`,
    );
  } catch {
    // Half a pattern is what every regular expression looks like while it is being typed.
    return null;
  }
};

/** Whole-word by the characters around a match rather than `\b` in the pattern, which the
 * regexp toggle would let someone write around anyway. */
const bounded = (doc: string, from: number, to: number) =>
  !WORD.test(doc[from - 1] ?? "") && !WORD.test(doc[to] ?? "");

function matchesOf(doc: string, find: Find, max: number): Pick<Find, "matches" | "invalid"> {
  const matches: Match[] = [];
  if (!find.query) return { matches, invalid: false };
  const pattern = patternOf(find, "g");
  if (!pattern) return { matches, invalid: true };

  for (let found = pattern.exec(doc); found; found = pattern.exec(doc)) {
    const [text] = found;
    // A pattern that can match nothing would sit on the one position forever.
    if (!text) {
      pattern.lastIndex += 1;
      continue;
    }
    if (find.wholeWord && !bounded(doc, found.index, found.index + text.length)) continue;
    matches.push({ from: found.index, to: found.index + text.length });
    if (matches.length === max) break;
  }
  return { matches, invalid: false };
}

/**
 * The matches are the query's answer over the document, so a scan is what the state owes after
 * either moves — a pass over `toString()`, the same one rangi makes of every keystroke.
 */
const findState = StateField.define<Find | null>({
  create: () => null,

  update(find, tr) {
    let next = find;
    for (const effect of tr.effects) {
      if (effect.is(setFind)) next = effect.value && { ...(next ?? BLANK), ...effect.value };
    }
    if (!next) return null;
    return next !== find || tr.docChanged
      ? { ...next, ...matchesOf(tr.newDoc.toString(), next, MAX_MATCHES) }
      : next;
  },

  provide: (field) => [
    showPanel.from(field, (find) => (find ? findPanel : null)),
    // The current match is the one the selection is on, so it needs no place of its own: a
    // press moves the selection and a click in the document takes it off a match honestly.
    EditorView.decorations.compute([field, "selection"], (state) => {
      const find = state.field(field);
      if (!find) return Decoration.none;
      const { main } = state.selection;
      return Decoration.set(
        find.matches.map((match) =>
          (match.from === main.from && match.to === main.to ? CURRENT : MATCH).range(
            match.from,
            match.to,
          ),
        ),
      );
    }),
  ],
});

const MATCH = Decoration.mark({ class: "cm-findMatch" });
const CURRENT = Decoration.mark({ class: "cm-findMatch cm-findMatch-current" });

/** Which match the selection is sitting on, or -1. */
const indexOn = (find: Find, selection: SelectionRange) =>
  find.matches.findIndex((match) => match.from === selection.from && match.to === selection.to);

/** The first match at or after `pos`, wrapping to the first; -1 when there are none. */
function nearest(matches: readonly Match[], pos: number): number {
  if (matches.length === 0) return -1;
  const at = matches.findIndex((match) => match.from >= pos);
  return at < 0 ? 0 : at;
}

const reveal = (view: EditorView, match: Match) =>
  view.dispatch({
    selection: EditorSelection.single(match.from, match.to),
    scrollIntoView: true,
    userEvent: "select.find",
  });

/** A change to the widget, and where `follow`, the nearest match to look at while typing. */
function patch(view: EditorView, next: Partial<Find>, follow?: boolean): void {
  view.dispatch({ effects: setFind.of(next) });
  const find = view.state.field(findState);
  if (!find || !follow) return;
  const match = find.matches[nearest(find.matches, view.state.selection.main.from)];
  if (match) reveal(view, match);
}

/** The match after the one being looked at, or the next one after the caret when at none. */
const step =
  (by: 1 | -1): Command =>
  (view) => {
    const find = view.state.field(findState);
    if (!find || find.matches.length === 0) return false;
    const count = find.matches.length;
    const on = indexOn(find, view.state.selection.main);
    const from =
      on < 0 ? nearest(find.matches, view.state.selection.main.from) + (by > 0 ? 0 : -1) : on + by;
    reveal(view, find.matches[((from % count) + count) % count]!);
    return true;
  };

/** `Mod-f`: on the selection where there is one, else on whatever the box still holds. */
const open =
  (replacing: boolean): Command =>
  (view) => {
    const find = view.state.field(findState);
    const { main } = view.state.selection;
    const seed =
      main.empty || main.to - main.from > MAX_SEED ? "" : view.state.sliceDoc(main.from, main.to);
    view.dispatch({
      effects: setFind.of({
        // A selection across lines is a place someone is holding, not a query.
        query: seed && !seed.includes("\n") ? seed : (find?.query ?? ""),
        replacing: replacing || (find?.replacing ?? false),
      }),
    });
    // The panel is in the DOM by now: a view applies its update before `dispatch` returns.
    focusQuery(view);
    return true;
  };

/**
 * The same, from something that is not a key: a phone has no `Mod-f` to press, so the workbench
 * puts a button in the crumbs over the pane ({@link ../workbench/components/EditorGroup.tsx}).
 * The focus lands in the field either way, which on a phone is what raises the keyboard.
 */
export const openFind: Command = open(false);

const close: Command = (view) => {
  if (!view.state.field(findState)) return false;
  view.dispatch({ effects: setFind.of(null) });
  view.focus();
  return true;
};

function focusQuery(view: EditorView): void {
  const input = getPanel(view, findPanel)?.dom.querySelector("input");
  input?.focus();
  input?.select();
}

/** `$1` and the rest where the query is a pattern, since the replacement is `String.replace`'s. */
function replacementFor(doc: string, find: Find, match: Match): string {
  const pattern = find.regexp ? patternOf(find, "") : null;
  return pattern ? doc.slice(match.from, match.to).replace(pattern, find.replace) : find.replace;
}

const replaceOne: Command = (view) => {
  const find = view.state.field(findState);
  if (!find || view.state.readOnly) return false;
  const match = find.matches[indexOn(find, view.state.selection.main)];
  // Nothing is under the selection yet, so this press is the one that finds it.
  if (!match) return step(1)(view);

  const insert = replacementFor(view.state.doc.toString(), find, match);
  view.dispatch({
    changes: { from: match.from, to: match.to, insert },
    selection: EditorSelection.cursor(match.from + insert.length),
    scrollIntoView: true,
    userEvent: "input.replace",
  });
  // The caret sits after what was written, so this is the next one rather than that one again.
  step(1)(view);
  return true;
};

const replaceAll: Command = (view) => {
  const find = view.state.field(findState);
  if (!find || view.state.readOnly) return false;
  const doc = view.state.doc.toString();
  // Uncapped where the field is not: "all" with a limit in it would be a lie.
  const { matches } = matchesOf(doc, find, Infinity);
  if (matches.length === 0) return false;

  view.dispatch({
    changes: matches.map((match) => ({
      from: match.from,
      to: match.to,
      insert: replacementFor(doc, find, match),
    })),
    userEvent: "input.replace.all",
  });
  return true;
};

const OPTIONS = [
  ["matchCase", "Aa", "Match Case"],
  ["wholeWord", "\\b", "Match Whole Word"],
  ["regexp", ".*", "Use Regular Expression"],
] as const;

function button(label: string, title: string, run: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.className = "cm-find-button";
  element.textContent = label;
  element.title = title;
  element.setAttribute("aria-label", title);
  element.addEventListener("click", run);
  return element;
}

function input(placeholder: string): HTMLInputElement {
  const element = document.createElement("input");
  element.className = "cm-find-input";
  element.placeholder = placeholder;
  element.setAttribute("aria-label", placeholder);
  return element;
}

/** The field and what sits inside it: the border is this, so the input itself carries none. */
function box(...children: HTMLElement[]): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "cm-find-box";
  element.append(...children);
  return element;
}

/** What the count says, which is the only place the widget reports the cap. */
function counted(find: Find, selection: SelectionRange): string {
  if (find.invalid) return "Invalid pattern";
  if (!find.query) return "";
  const total = find.matches.length;
  if (total === 0) return "No results";
  const capped = total === MAX_MATCHES ? "+" : "";
  const on = indexOn(find, selection);
  return on < 0 ? `${total}${capped} matches` : `${on + 1} of ${total}${capped}`;
}

/**
 * Built once and synced from the field, which holds everything it shows. The inputs are outside
 * the content, where CodeMirror's keymap never sees a key — Enter, Escape and `Mod-f` are the
 * widget's own to bind.
 */
function findPanel(view: EditorView): Panel {
  const state = () => view.state.field(findState) ?? BLANK;

  const dom = document.createElement("div");
  dom.className = "cm-find";
  dom.setAttribute("role", "search");

  const expand = button("›", "Toggle Replace", () =>
    patch(view, { replacing: !state().replacing }),
  );
  const query = input("Find");
  const replace = input("Replace");
  const count = document.createElement("span");
  count.className = "cm-find-count";

  const toggles = OPTIONS.map(([key, label, title]) => {
    const element = button(label, title, () =>
      patch(view, { [key]: !state()[key] } as Partial<Find>, true),
    );
    return [key, element] as const;
  });

  const rows = document.createElement("div");
  rows.className = "cm-find-rows";
  const finding = document.createElement("div");
  finding.className = "cm-find-row";
  const replacing = document.createElement("div");
  replacing.className = "cm-find-row";

  // The toggles sit inside the field, where VSCode's are: they say how what is typed there
  // is read, which is nothing to do with the buttons that act on what it found.
  finding.append(
    box(query, ...toggles.map(([, element]) => element)),
    count,
    button("↑", "Previous Match", () => void step(-1)(view)),
    button("↓", "Next Match", () => void step(1)(view)),
    button("✕", "Close", () => void close(view)),
  );
  replacing.append(
    box(replace),
    button("Replace", "Replace", () => void replaceOne(view)),
    button("All", "Replace All", () => void replaceAll(view)),
  );
  rows.append(finding, replacing);
  dom.append(expand, rows);

  query.addEventListener("input", () => patch(view, { query: query.value }, true));
  replace.addEventListener("input", () => patch(view, { replace: replace.value }));

  // A button that took the focus would leave the field it acts for, and Enter would then be
  // the button's again rather than "next match".
  dom.addEventListener("mousedown", (event) => {
    if ((event.target as HTMLElement).closest("button")) event.preventDefault();
  });

  dom.addEventListener("keydown", (event) => {
    const mod = event.metaKey || event.ctrlKey;
    if (event.key === "Escape") close(view);
    else if (event.key === "Enter" && mod && event.altKey) replaceAll(view);
    else if (event.key === "Enter") {
      if (event.target === replace) replaceOne(view);
      else step(event.shiftKey ? -1 : 1)(view);
    } else if (mod && !event.altKey && event.key === "f") focusQuery(view);
    else return;
    event.preventDefault();
  });

  const sync = () => {
    const find = state();
    // Only where it differs: writing an input's own value back puts the caret at its end.
    if (query.value !== find.query) query.value = find.query;
    if (replace.value !== find.replace) replace.value = find.replace;
    expand.textContent = find.replacing ? "⌄" : "›";
    // A read-only document is one to find things in, and the chevron offers nothing there.
    expand.style.display = view.state.readOnly ? "none" : "";
    replacing.style.display = find.replacing && !view.state.readOnly ? "" : "none";
    for (const [key, element] of toggles) element.classList.toggle("cm-find-on", find[key]);
    count.textContent = counted(find, view.state.selection.main);
  };

  return { dom, top: true, mount: sync, update: sync };
}

/**
 * Structure only, no palette — `chrome` paints what the widget wears, for the same reason
 * `complete.ts` leaves its popup's colours there: a colour written here would not follow the
 * dark toggle. The chrome font rather than the editor's: these are labels, not code.
 */
const findTheme: Extension = EditorView.theme({
  // Over the top-right corner rather than pushing the content down, which is where VSCode's
  // sits. The panel machinery is CodeMirror's; only the placement is ours.
  ".cm-panels.cm-panels-top": {
    position: "absolute",
    top: "0",
    left: "auto",
    right: "0",
    maxWidth: "100%",
    background: "transparent",
    border: "0",
  },
  ".cm-find": {
    display: "flex",
    alignItems: "flex-start",
    gap: "2px",
    margin: "4px",
    padding: "6px",
    borderRadius: "4px",
    font: `${fontSize}px ${fontFamily}`,
  },
  ".cm-find-rows": { display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" },
  // No gap: a button's own padding is the space around its glyph, and a second one between
  // two of them reads as a group of ones rather than a row.
  ".cm-find-row": { display: "flex", alignItems: "center" },
  ".cm-find-box": {
    display: "flex",
    alignItems: "center",
    borderRadius: "2px",
    padding: "1px",
    // The one gap the row has left, so a field never sits flush against what follows it.
    marginRight: "4px",
    width: "15em",
    maxWidth: "40vw",
  },
  ".cm-find-input": {
    // 16px on a phone is what it would take not to zoom on focus, which is a third larger
    // than the chrome around it — the page's `maximum-scale` is the fix, as it is for the
    // shell's own fields. See `.agents/editor.md`.
    font: "inherit",
    flex: "1",
    minWidth: "0",
    padding: "1px 4px",
    border: "0",
    background: "transparent",
    color: "inherit",
    outline: "none",
  },
  // Inside the field, so a shade smaller than the ones standing beside it.
  ".cm-find-box .cm-find-button": { minWidth: "18px", height: "18px", padding: "0 3px" },
  ".cm-find-count": { padding: "0 4px", whiteSpace: "nowrap" },
  ".cm-find-button": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "none",
    minWidth: "20px",
    height: "20px",
    padding: "0 4px",
    border: "0",
    borderRadius: "3px",
    background: "transparent",
    color: "inherit",
    font: "inherit",
    cursor: "pointer",
  },
});

/**
 * `Mod-f` in the editor and in the widget both, since the second is where the focus is once it
 * is open. Escape closes it — after `complete.ts`, which owns the key while a popup is up.
 */
const findKeymap: Extension = keymap.of([
  { key: "Mod-f", run: open(false), preventDefault: true },
  { key: "Mod-h", mac: "Mod-Alt-f", run: open(true), preventDefault: true },
  { key: "Escape", run: close },
]);

/**
 * Find and replace in the open file, which is what `@codemirror/search`'s panel was for
 * before `matches.ts` dropped the package: a state field holding the query and everything it
 * matches, a floating widget over it, and the palette in `setup.ts`.
 */
export const find: Extension = [findState, findKeymap, findTheme];
