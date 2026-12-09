/**
 * Where the reader's settings are kept between reloads: the layer under every manifest's
 * defaults, and the only one there is — codelet has no settings file and no folder to scope
 * one to, so `workspace.getConfiguration` reads two layers and writes to this.
 *
 * Dotted keys to values, whole rather than by key: what an extension asks for is one key, but
 * what a store holds is one document, and reading it once is what lets a `get` be synchronous
 * — every caller of it is (`.agents/extensions/configuration.md`).
 *
 * A host with settings of its own — a preferences dialog, a profile on a server — implements
 * this and keeps them wherever they already are; {@link localSettings} is what a workbench
 * that was passed nothing uses, and the reason a reader's `update` outlives the page.
 */
export interface SettingsStore {
  /** Everything written, or nothing at all where this reader has never written one. */
  read(): Record<string, unknown> | undefined;
  /** All of it again, whenever one key changes: a document rather than a diff. */
  write(settings: Record<string, unknown>): void;
  /**
   * Told when what {@link read} would answer has changed somewhere else — another tab, a
   * host's own dialog — and answers the way to stop being told. The workbench re-reads and
   * fires `onDidChangeConfiguration` for whatever actually moved, so a store that calls this
   * over a write of its own costs a comparison and nothing else.
   */
  watch?(changed: () => void): () => void;
}

/** The key a workbench keeps them under unless a host names another. */
const SETTINGS = "codelet.settings";

/**
 * And the key the other document goes under: what an extension has written down for itself
 * ({@link ../extensions/api/memento.ts}). The same interface over a second key rather than one
 * of its own — a memento's keys are the extension's and a setting's are the reader's, so a host
 * that keeps one somewhere is being asked the same question twice, not a different one.
 */
export const EXTENSION_STATE = "codelet.state";

/**
 * `localStorage`, under one key, as JSON — settings that survive a reload and belong to the
 * page's own origin, which is as far as a workbench with no server can keep anything.
 *
 * Storage is a thing a page can be denied — a reader who turned it off, a frame with an opaque
 * origin, a quota that is full — so every reach for it is guarded: what that costs is a
 * workbench whose settings are the session's, rather than one that fails to open.
 *
 * The `storage` event fires in every *other* tab of the origin, which is what makes two tabs of
 * one workbench agree without either of them polling.
 */
export function localSettings(key: string = SETTINGS): SettingsStore {
  return {
    read() {
      try {
        const held: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
        return held && typeof held === "object" && !Array.isArray(held)
          ? (held as Record<string, unknown>)
          : undefined;
      } catch {
        return undefined;
      }
    },
    write(settings) {
      try {
        localStorage.setItem(key, JSON.stringify(settings));
      } catch {
        // A full quota is the other way this goes, and a setting the reader changed is not
        // something to raise an error out of.
      }
    },
    watch(changed) {
      const listener = (event: StorageEvent) => {
        // `null` is the whole of storage cleared, which is this key among the rest.
        if (event.key === null || event.key === key) changed();
      };
      globalThis.addEventListener?.("storage", listener);
      return () => globalThis.removeEventListener?.("storage", listener);
    },
  };
}
