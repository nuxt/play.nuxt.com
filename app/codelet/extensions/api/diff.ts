import { basename } from "../../workbench/fs/path.ts";
import { Uri } from "./uri.ts";

/**
 * The scheme a diff tab is addressed under. Its own rather than something borrowed, so nothing
 * else in the workbench can be asked for one of these — and the workbench's own rather than an
 * extension's, `vscode.diff` being a built-in command here as it is there
 * ({@link ../host.ts}).
 */
const SCHEME = "diff";

/** What a `diff:` address carries: the two documents and what the caller called the pair. */
export interface DiffTab {
  left: Uri;
  right: Uri;
  title?: string;
}

/**
 * Where a diff tab lives, and the whole of what it is made of: no map, no state and nothing to
 * lose across a reload — the two sides and the title are in the address itself, so the same two
 * documents asked for twice is the same tab.
 *
 * Each of the three parts is percent-encoded, so no side's own `/` can be read as a separator
 * and no `?` of one as the start of a query. The last segment is what the tab reads — a tab
 * over a document nobody's filesystem holds draws `basename` of its path — which is why the
 * file's own name is there and why it ends `.diff`: the strip has to tell a comparison from the
 * file it is about.
 */
export function diffUri(left: Uri, right: Uri, title?: string): Uri {
  // Whichever side has a name: a file added has no left of its own and one deleted no right.
  const name = basename(right.path) || basename(left.path) || "changes";
  return Uri.from({
    scheme: SCHEME,
    path:
      `/${encodeURIComponent(left.toString())}` +
      `/${encodeURIComponent(right.toString())}` +
      `/${encodeURIComponent(title ?? "")}` +
      `/${name}.diff`,
  });
}

/**
 * The other way, and the one question anything asks of such a path: whether this tab is a
 * comparison, and of what. `undefined` for every other path in the workbench, which is what
 * leaves the whole of the dispatch to one call.
 */
export function diffOf(path: string): DiffTab | undefined {
  if (!path.startsWith(`${SCHEME}:/`)) return undefined;
  // `Uri.parse` has already undone one round of encoding by the time the segments are read,
  // which is what leaves the three below as they were written.
  const [, left, right, title] = Uri.parse(path).path.split("/");
  if (!left || !right) return undefined;
  return {
    left: Uri.parse(decodeURIComponent(left)),
    right: Uri.parse(decodeURIComponent(right)),
    title: decodeURIComponent(title ?? "") || undefined,
  };
}
