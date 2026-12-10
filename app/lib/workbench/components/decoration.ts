import { computed } from "vue";
import { useHostEvent, useWorkbench } from "../shell.ts";
import { SEVERITY } from "./severity.ts";

export interface RowDecoration {
  /** Two characters at most, as VSCode's own is: a row has room for a letter, not a word. */
  badge?: string;
  tooltip?: string;
  color?: string;
}

/**
 * The three bars the quick diff gutter paints, VSCode's own values for a light theme and a
 * dark one — its `editorGutter.*` defaults, the deleted one being what VSCode resolves to the
 * error foreground. Exported as a table as well as named in {@link COLORS} below: the gutter is
 * a chunk no workbench fetches until a provider answers for a file
 * ({@link ./quickDiff.ts}), and it needs both halves of each pair at once — a base theme
 * writes `&light` and `&dark` in one rule rather than reading whichever is showing.
 */
export const GUTTER = {
  added: { light: "#48985d", dark: "#487e02" },
  modified: { light: "#2090d3", dark: "#1b81a8" },
  deleted: { light: "#e51400", dark: "#f14c4c" },
} as const satisfies Record<string, { light: string; dark: string }>;

/**
 * The `ThemeColor` ids a decoration is worth naming here, against VSCode's own values for a
 * light theme and a dark one. Written out rather than taken from a `Theme` for the reason
 * `severity.ts` writes its three out: what a modified file looks like is not chrome, and a
 * host matching its own palette does not want these to move. An id that is not in here
 * paints nothing, which is what VSCode does with an id no theme registered.
 */
const COLORS: Record<string, { light: string; dark: string }> = {
  // Nuxt UI's info color, for the playground's unsaved marker (app/workbench.ts).
  "editorInfo.foreground": { light: "var(--ui-info)", dark: "var(--ui-info)" },
  // The gutter's own three, beside the row's: what a changed line is painted in, so an
  // extension naming one of these — in a row's `ThemeIcon`, say — gets the bar's own colour.
  "editorGutter.addedBackground": GUTTER.added,
  "editorGutter.deletedBackground": GUTTER.deleted,
  "editorGutter.modifiedBackground": GUTTER.modified,
  "gitDecoration.addedResourceForeground": { light: "#587c0c", dark: "#81b88b" },
  "gitDecoration.conflictingResourceForeground": { light: "#ad0707", dark: "#e4676b" },
  "gitDecoration.deletedResourceForeground": { light: "#ad0707", dark: "#c74e39" },
  "gitDecoration.ignoredResourceForeground": { light: "#8c8c8c", dark: "#8c8c8c" },
  "gitDecoration.modifiedResourceForeground": { light: "#895503", dark: "#e2c08d" },
  "gitDecoration.renamedResourceForeground": { light: "#007100", dark: "#73c991" },
  "gitDecoration.stageDeletedResourceForeground": { light: "#ad0707", dark: "#c74e39" },
  "gitDecoration.stageModifiedResourceForeground": { light: "#895503", dark: "#e2c08d" },
  "gitDecoration.submoduleResourceForeground": { light: "#1258a7", dark: "#8db9e2" },
  "gitDecoration.untrackedResourceForeground": { light: "#007100", dark: "#73c991" },
  "list.deemphasizedForeground": { light: "#8e8e90", dark: "#8c8c8c" },
  "list.errorForeground": { light: "#b01011", dark: "#f88070" },
  "list.warningForeground": { light: "#855f00", dark: "#cca700" },
  // The two a status bar item may be painted behind, which VSCode narrows `backgroundColor`
  // to. Its own Modern themes' values, the same either way round: what a bar is saying in red
  // is as loud a thing to say on a light page as on a dark one.
  "statusBarItem.errorBackground": { light: "#c42b1c", dark: "#c42b1c" },
  "statusBarItem.warningBackground": { light: "#725102", dark: "#7a6400" },
  // The three a severity glyph is drawn in, which is `severity.ts`'s table under the ids
  // VSCode names it by: an extension colouring a row of its own the way the Problems panel
  // colours one — `codelet/extensions/logs` is the first — gets the same red and not another.
  "problemsErrorIcon.foreground": SEVERITY[0],
  "problemsWarningIcon.foreground": SEVERITY[1],
  "problemsInfoIcon.foreground": SEVERITY[2],
};

/**
 * A `ThemeColor` id against the theme showing. What a decoration is painted in, and what a
 * `ThemeIcon` carrying one is: an id the table has no entry for paints nothing.
 */
export const colorOf = (id: string, dark: boolean): string | undefined =>
  COLORS[id]?.[dark ? "dark" : "light"];

/**
 * What decorates each path, for whatever tree is asking. Nothing until it is mounted — an
 * extension registers its provider at activation, so the server decorated no row and the
 * first client render has to agree with the markup it hydrates.
 */
/** A file's decoration (badge, tooltip, color) as the tree and the tabs draw it. */
export function useDecorations() {
  const { host, theme } = useWorkbench();
  const version = useHostEvent(
    (listener) => host.onDidChangeFileDecorations(listener),
    () => Symbol(),
  );
  return computed(() => {
    void version.value;
    const dark = theme.value.dark;
    return (path: string): RowDecoration | undefined => {
      const found = host.decorationOf(path);
      if (!found) return undefined;
      return {
        badge: found.badge?.slice(0, 2),
        tooltip: found.tooltip,
        color: found.color && colorOf(found.color.id, dark),
      };
    };
  });
}
