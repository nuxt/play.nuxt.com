import { normalize } from "../../workbench/fs/path.ts";

interface UriParts {
  scheme?: string;
  authority?: string;
  path?: string;
  query?: string;
  fragment?: string;
}

/** The same five with the one that has to be there, which is what {@link Uri.from} takes. */
export interface UriComponents extends UriParts {
  scheme: string;
}

const PARTS = /^(?:([^:/?#]+?):)?(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#(.*))?/;

const decode = (value: string) => (value.includes("%") ? decodeURIComponent(value) : value);

/** Anything RFC 3986 does not let a path or a query carry as itself gets percent-encoded. */
const ESCAPE = /[^\w\-.~!$&'()*+,;=:@/]/g;

/**
 * A subset of VSCode's `Uri`: codelet only ever addresses the in-memory tree, which is
 * `file:` over the POSIX paths `workbench/fs/path.ts` produces. Windows drive letters and
 * UNC shares have nothing to say here, so `fsPath` is the path itself.
 */
export class Uri {
  /** `file:` paths are absolute, and `.`/`..` are resolved rather than carried. */
  static file(path: string): Uri {
    return new Uri("file", "", normalize(path), "", "");
  }

  static parse(value: string, strict?: boolean): Uri {
    const match = PARTS.exec(value);
    const scheme = match?.[1];
    if (!scheme && strict) throw new Error(`${value} is not a valid URI`);
    return new Uri(
      scheme ?? "file",
      decode(match?.[2] ?? ""),
      decode(match?.[3] ?? ""),
      decode(match?.[4] ?? ""),
      decode(match?.[5] ?? ""),
    );
  }

  static joinPath(base: Uri, ...pathSegments: string[]): Uri {
    return base.with({ path: normalize([base.path, ...pathSegments].join("/")) });
  }

  /**
   * One out of its parts, the constructor being private in VSCode: what a caller holding a
   * scheme and a path of its own has instead of `parse` and a string to build. Nothing is
   * resolved, as `parse` resolves nothing — {@link Uri.file} is the call that promises a
   * path the workbench could hold.
   */
  static from(components: UriComponents): Uri {
    return new Uri(
      components.scheme,
      components.authority ?? "",
      components.path ?? "",
      components.query ?? "",
      components.fragment ?? "",
    );
  }

  constructor(
    readonly scheme: string,
    readonly authority: string,
    readonly path: string,
    readonly query: string,
    readonly fragment: string,
  ) {}

  get fsPath(): string {
    return this.path;
  }

  with(change: UriParts): Uri {
    return new Uri(
      change.scheme ?? this.scheme,
      change.authority ?? this.authority,
      change.path ?? this.path,
      change.query ?? this.query,
      change.fragment ?? this.fragment,
    );
  }

  toString(skipEncoding?: boolean): string {
    const encode = (part: string) =>
      skipEncoding ? part : part.replace(ESCAPE, encodeURIComponent);
    let out = `${this.scheme}:`;
    if (this.authority || this.scheme === "file") out += `//${encode(this.authority)}`;
    out += encode(this.path);
    if (this.query) out += `?${encode(this.query)}`;
    if (this.fragment) out += `#${encode(this.fragment)}`;
    return out;
  }

  /** The string form, so a serialized `Uri` reads back through `Uri.parse`. */
  toJSON(): string {
    return this.toString();
  }
}

const SCHEME = /^[a-z][a-z\d+.-]*:/i;

/**
 * Whether that names a document a `FileSystemProvider` serves rather than a file in the
 * tree. Every path the workbench holds is `/`-rooted and carries no scheme, so the two can
 * never be read for one another.
 */
export const isVirtual = (path: string): boolean => SCHEME.test(path);

/**
 * What the workbench calls a document. A `file:` one is its path, so every call site that
 * ever passed one still passes the same string; anything else is the URI written out, which
 * is what carries a scheme from a `Location` through `open` to the tab that dispatches on it.
 */
export const pathOf = (uri: Uri): string => (uri.scheme === "file" ? uri.path : uri.toString());

/** The other way, and the only place a workbench path becomes a `Uri` again. */
export const uriOf = (path: string): Uri => (isVirtual(path) ? Uri.parse(path) : Uri.file(path));

/** What the namespace can carry: VSCode's `Uri` constructor is private, so only statics. */
export interface UriStatics {
  file(path: string): Uri;
  parse(value: string, strict?: boolean): Uri;
  joinPath(base: Uri, ...pathSegments: string[]): Uri;
  from(components: UriComponents): Uri;
}
