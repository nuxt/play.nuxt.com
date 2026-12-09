import type { StatusBarAlignment, StatusBarItem } from "../api/status.ts";

/**
 * Everything an extension writes on a status bar item. Defined in a loop rather than as six
 * pairs of accessors: each is the same property — held, compared, and a repaint only while
 * the item is showing.
 */
const STATUS_WRITTEN = ["text", "name", "tooltip", "color", "backgroundColor", "command"] as const;

/** The same for a language status item, whose `id` alone is fixed once it is made. */
export const LANGUAGE_STATUS_WRITTEN = [
  "name",
  "selector",
  "severity",
  "text",
  "detail",
  "busy",
  "command",
] as const;

/**
 * The item an extension holds, plus the visibility only the host reads. Hidden until
 * `show()`, as VSCode's is, so an extension setting text over several statements paints once.
 */
export function statusBarItem(
  id: string,
  alignment: StatusBarAlignment,
  priority: number | undefined,
  changed: () => void,
  remove: () => void,
) {
  let visible = false;
  const held: Partial<Pick<StatusBarItem, (typeof STATUS_WRITTEN)[number]>> = { text: "" };
  const item = {
    id,
    alignment,
    priority,
    show: () => {
      if (visible) return;
      visible = true;
      changed();
    },
    hide: () => {
      if (!visible) return;
      visible = false;
      changed();
    },
    dispose: () => {
      remove();
      if (!visible) return;
      visible = false;
      changed();
    },
  } satisfies Omit<StatusBarItem, (typeof STATUS_WRITTEN)[number]>;
  for (const key of STATUS_WRITTEN) {
    Object.defineProperty(item, key, {
      enumerable: true,
      get: () => held[key],
      set: (next: never) => {
        if (next === held[key]) return;
        held[key] = next;
        if (visible) changed();
      },
    });
  }
  return {
    get visible() {
      return visible;
    },
    // Defined rather than declared, which is the one thing an object literal cannot be
    // checked for: what the six are is `STATUS_WRITTEN`'s own `Pick` above.
    item: item as StatusBarItem,
  };
}
