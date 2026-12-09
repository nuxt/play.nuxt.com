/**
 * What each of rangi's fifteen token types is painted — the one table behind both the live
 * view's highlight styles (`editor/setup.ts`, through the tags `editor/rangi.ts` maps these
 * names to) and the server stand-in's own rules (`editor/ssr.ts`). The colours started as One
 * Dark's and CodeMirror's default light style, which the stand-in used to copy; they are ours
 * now, so the two sides cannot drift.
 *
 * Style objects rather than CSS text, since that is what `HighlightStyle` takes and a
 * declaration is one join away. Nothing is imported in this file on purpose: the stand-in
 * reads the same table from a server that only builds a string, and `@codemirror/language`
 * would reach `@codemirror/view` — the whole editor — from a bundle that never builds a view.
 */
export interface TokenStyle {
  color?: string;
  fontWeight?: string;
  textDecoration?: string;
}

/**
 * A whole theme, and what every boundary takes. Plain values, not CSS vars: components spell
 * them into `style`, EditorView.theme reads them directly. Pass a stable object — `themeFor`
 * caches the styles it builds on this identity, and a new one per render grows the document a
 * style module at a time.
 */
export interface Theme {
  /** What a picker lists and what a host persists — a theme is chosen by name. */
  name: string;
  /** `EditorView.theme`'s `{dark}` flag, the `&light`/`&dark` classes a base theme resolves
   * against, and what a page sets `color-scheme` from. */
  dark: boolean;
  bg: string;
  panel: string;
  line: string;
  fg: string;
  muted: string;
  accent: string;
  hover: string;
  /** Opaque, not translucent: a translucent fill would blend into the active line's own
   * background in the live view but not in the SSR stand-in. */
  selection: string;
  tokens: Record<string, TokenStyle>;
  /** The page's own theme: the workbench's chrome keeps the page's Nuxt UI tokens rather
   * than painting them from these colors (the playground's Playground Dark and Light). */
  page?: boolean;
}

/** Function, operator and plain variable are left at the foreground: a light page carries
 * less colour before it reads as noise. */
const lightTokens: Record<string, TokenStyle> = {
  bool: { color: "#219" },
  class: { color: "#167" },
  cmnt: { color: "#940" },
  deleted: { color: "#a11" },
  err: { color: "#f00" },
  esc: { color: "#e40" },
  insert: { color: "#164" },
  kwd: { color: "#708" },
  num: { color: "#164" },
  section: { fontWeight: "bold", textDecoration: "underline" },
  str: { color: "#a11" },
  type: { color: "#085" },
};

const darkTokens: Record<string, TokenStyle> = {
  bool: { color: "#d19a66" },
  class: { color: "#e5c07b" },
  cmnt: { color: "#7d8799" },
  deleted: { color: "#e06c75" },
  err: { color: "#ffffff" },
  esc: { color: "#56b6c2" },
  func: { color: "#61afef" },
  insert: { color: "#98c379" },
  kwd: { color: "#c678dd" },
  num: { color: "#e5c07b" },
  oper: { color: "#56b6c2" },
  section: { color: "#e06c75", fontWeight: "bold" },
  str: { color: "#98c379" },
  type: { color: "#e5c07b" },
  var: { color: "#e06c75" },
};

/** The two built-ins, and no more than that: a theme is an object, not one of these. */
export const lightTheme: Theme = {
  name: "Light",
  dark: false,
  bg: "#ffffff",
  panel: "#f8f8f8",
  line: "#e5e5e5",
  fg: "#3b3b3b",
  muted: "#6b6b6b",
  accent: "#005fb8",
  hover: "#0000000d",
  selection: "#d7dae0",
  tokens: lightTokens,
};

export const darkTheme: Theme = {
  name: "Dark",
  dark: true,
  bg: "#1f1f1f",
  panel: "#181818",
  line: "#2b2b2b",
  fg: "#cccccc",
  muted: "#9d9d9d",
  accent: "#0078d4",
  hover: "#ffffff14",
  selection: "#3e4451",
  tokens: darkTokens,
};

/** The shell's own typography, exported so a host can match the chrome around it. It follows
 * the viewport and the host's chrome rather than the palette, so it is no part of a `Theme`. */
export const fontFamily = "ui-sans-serif, system-ui, sans-serif";
export const fontSize = 13;

/** Chrome keeps its size for thumb targets; only code text shrinks, buying more of a line on a narrow screen. */
export const mobileFontSize = 12;
