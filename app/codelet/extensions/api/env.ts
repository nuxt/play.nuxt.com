/**
 * The clipboard as `env.clipboard` hands it over — `navigator.clipboard`, and the two calls of
 * it VSCode has. A browser that gives the page none, and a read the reader has not allowed, are
 * both a rejected promise: there is nothing to answer a `readText` with, and a write that
 * silently went nowhere is worse than one a caller can say something about.
 */
export interface Clipboard {
  readText(): PromiseLike<string>;
  writeText(value: string): PromiseLike<void>;
}

/**
 * Where an extension is running, in the shape {@link FileType} and the severities use.
 * `Desktop` is declared and never answered — it is what `env.uiKind` is read against, and a
 * union of one would leave an extension's own comparison as a type error.
 */
export const UIKind = { Desktop: 1, Web: 2 } as const;

export type UIKind = (typeof UIKind)[keyof typeof UIKind];
