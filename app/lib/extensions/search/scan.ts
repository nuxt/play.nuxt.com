/** Enough to fill the pane many times over: past this a query wants narrowing, not scrolling. */
export const MAX_MATCHES = 500;
/** A line long enough to be a minified bundle is not worth painting whole. */
const MAX_LINE = 200;
/** How much of a long line is kept ahead of the match, so the row opens on context. */
const MAX_LEAD = 24;

export interface Match {
  /** 0-based, into the raw line: a `Position`, so a `Range` is built straight out of it. */
  line: number;
  character: number;
  /** The line without the indentation, and where the match sits inside that. */
  text: string;
  at: number;
  /** How much of it is the match. The needle's own length for a scan; a range's for a place
   * somebody else found, where every row can be a different width. */
  length: number;
}

export interface Result {
  path: string;
  matches: Match[];
}

export interface Scan {
  results: Result[];
  total: number;
  truncated: boolean;
}

/**
 * Every file read on every keystroke: the whole tree is already in memory, and a pass over
 * it costs less than the index that would spare it one.
 */
export function scan(files: readonly { path: string; text: string }[], needle: string): Scan {
  const results: Result[] = [];
  let total = 0;
  let truncated = false;
  if (!needle) return { results, total, truncated };

  for (const file of files) {
    const matches: Match[] = [];
    for (const [index, raw] of file.text.split("\n").entries()) {
      const line = raw.toLowerCase();
      for (let at = line.indexOf(needle); at >= 0; at = line.indexOf(needle, at + needle.length)) {
        if (total === MAX_MATCHES) {
          truncated = true;
          break;
        }
        total += 1;
        // Clips to indentation, or nearer when the match is far along the line. The character
        // itself stays measured on the raw (unclipped) line — that's the document's position.
        const indent = raw.length - raw.trimStart().length;
        const start = Math.min(Math.max(indent, at - MAX_LEAD), at);
        const clipped = start > indent;
        matches.push({
          line: index,
          character: at,
          text: (clipped ? "…" : "") + raw.slice(start, start + MAX_LINE),
          at: at - start + (clipped ? 1 : 0),
          length: needle.length,
        });
      }
      if (truncated) break;
    }
    if (matches.length > 0 || file.path.toLowerCase().includes(needle)) {
      results.push({ path: file.path, matches });
    }
    if (truncated) break;
  }

  return { results, total, truncated };
}
