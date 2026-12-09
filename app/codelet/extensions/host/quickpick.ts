import {
  type InputBoxValidationMessage,
  InputBoxValidationSeverity,
  type QuickPickItem,
  QuickPickItemKind,
} from "../api/quickpick.ts";

/**
 * Every writable member of a quick input is the same pair: the value is the session's own
 * field, and writing one is writing it and drawing again. Twenty-odd members between the two
 * objects are exactly that, so they are defined rather than written out one at a time.
 */
export function mirror<B extends object, S extends object, K extends keyof S>(
  base: B,
  session: S,
  keys: readonly K[],
  refresh: () => void,
): B & Pick<S, K> {
  for (const key of keys) {
    Object.defineProperty(base, key, {
      enumerable: true,
      get: () => session[key],
      set: (value: S[K]) => {
        session[key] = value;
        refresh();
      },
    });
  }
  return base as B & Pick<S, K>;
}

/** The row a list opens in hand: the first that is a row rather than a heading. */
export const firstRow = (items: readonly QuickPickItem[]): number[] => {
  const at = items.findIndex((item) => item.kind !== QuickPickItemKind.Separator);
  return at < 0 ? [] : [at];
};

/** A validator's four ways of saying nothing is wrong — `undefined`, `null` and `""` among
 * them — read as the one. */
export const validation = (
  said: string | InputBoxValidationMessage | undefined | null,
): string | InputBoxValidationMessage | undefined => (said ? said : undefined);

/** Whether that message refuses Enter, which only an error does: VSCode draws the other two
 * severities under the field and takes the value anyway. */
export const refuses = (said: string | InputBoxValidationMessage | undefined): boolean =>
  said !== undefined &&
  (typeof said === "string" || said.severity === InputBoxValidationSeverity.Error);
