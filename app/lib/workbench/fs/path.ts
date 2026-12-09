/** Every path inside the filesystem is `/`-rooted with no trailing slash except the root. */
export function normalize(path: string): string {
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") out.pop();
    else out.push(segment);
  }
  return `/${out.join("/")}`;
}

export function segments(path: string): string[] {
  return path.split("/").filter(Boolean);
}

/** The directory holding `path`. The root holds itself. */
export function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at <= 0 ? "/" : path.slice(0, at);
}

/** The last segment, or `""` for the root. */
export function basename(path: string): string {
  return path === "/" ? "" : path.slice(path.lastIndexOf("/") + 1);
}

/** The extension of the last segment, lowercased and without its dot. Empty when it has none. */
export function extname(path: string): string {
  const name = basename(path);
  const at = name.lastIndexOf(".");
  return at > 0 ? name.slice(at + 1).toLowerCase() : "";
}

export function join(parent: string, name: string): string {
  return parent === "/" ? `/${name}` : `${parent}/${name}`;
}

/** Whether `child` is `parent` or lives under it. The trailing slash matters: `/srcs` is not in `/src`. */
export function isInside(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent === "/" ? "/" : `${parent}/`);
}

/**
 * The four things a glob says here — `**`, `*`, `?`, `{a,b}` — and nothing else; anything left
 * is a literal. A `**` before a slash also matches no directory at all, so a pattern opening
 * with one still finds a file sitting at the root.
 *
 * Both sides shed the leading slash: a path here is `/`-rooted and a pattern is written against
 * the root without one, so the two are the same coordinates either way round. It lives beside
 * the paths rather than in the host because it is the one glob dialect this package has, and
 * `codelet/extensions/lsp` compiles a server's own filters with it.
 */
export function glob(pattern: string): RegExp {
  let out = "";
  let depth = 0;
  const source = pattern.startsWith("/") ? pattern.slice(1) : pattern;
  for (let index = 0; index < source.length; index++) {
    const char = source[index]!;
    if (char === "*" && source[index + 1] === "*") {
      const slash = source[index + 2] === "/";
      index += slash ? 2 : 1;
      out += slash ? "(?:.*/)?" : ".*";
    } else if (char === "*") out += "[^/]*";
    else if (char === "?") out += "[^/]";
    else if (char === "{") {
      depth++;
      out += "(?:";
    } else if (char === "}" && depth) {
      depth--;
      out += ")";
    } else if (char === "," && depth) out += "|";
    else out += char.replace(/[$()*+.?[\\\]^{|}]/g, "\\$&");
  }
  return new RegExp(`^/?${out}$`);
}
