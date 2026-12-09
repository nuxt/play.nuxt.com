import { isInside } from "../../workbench/fs/path.ts";
import type { Rpc } from "./rpc.ts";

/** LSP's `TextDocumentSyncKind`. */
export const SyncKind = { None: 0, Full: 1, Incremental: 2 } as const;
export type SyncKind = (typeof SyncKind)[keyof typeof SyncKind];

/** The end of a document, which is where a full replacement written as a range stops. */
function endOf(text: string): { line: number; character: number } {
  let line = 0;
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) line++;
  return { line, character: text.length - (text.lastIndexOf("\n") + 1) };
}

export interface Sync {
  /**
   * `didOpen` the first time the server hears of a file, a debounced `didChange` after —
   * and, for a file that changed language, a `didClose` and a `didOpen` under the new one.
   */
  write(path: string, text: string, languageId: string): void;
  /**
   * Sends what one file is holding, now. A request is about the document as the client has
   * it, so whatever is waiting out the debounce has to go first — else the server answers
   * about a position in text it has not been given.
   */
  flush(path: string): void;
  /** Closes the path and, since a deleted directory arrives as itself, everything under it. */
  close(path: string): readonly string[];
  dispose(): void;
}

/**
 * Whole documents, never ranges: it drops most of what a sync layer is for a cost that is
 * nothing until documents get large. A server asking for incremental changes is sent the one
 * change that says the same thing — the range of everything it currently holds, replaced.
 */
export function documentSync(rpc: Rpc, kind: SyncKind, debounce: number): Sync {
  const open = new Map<string, { version: number; sent: string; languageId: string }>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const queued = new Map<string, string>();

  /** A document dropped and the server told: what closing one and reopening it are both made of. */
  const forget = (path: string) => {
    if (!open.delete(path)) return;
    clearTimeout(timers.get(path));
    timers.delete(path);
    queued.delete(path);
    rpc.notify("textDocument/didClose", { textDocument: { uri: uriOf(path) } });
  };

  const flush = (path: string) => {
    // Also called before a request, ahead of its own timer: what is queued goes once.
    clearTimeout(timers.get(path));
    timers.delete(path);
    const text = queued.get(path);
    const document = open.get(path);
    queued.delete(path);
    if (text === undefined || !document || text === document.sent) return;
    rpc.notify("textDocument/didChange", {
      textDocument: { uri: uriOf(path), version: ++document.version },
      contentChanges:
        kind === SyncKind.Incremental
          ? [{ range: { start: { line: 0, character: 0 }, end: endOf(document.sent) }, text }]
          : [{ text }],
    });
    document.sent = text;
  };

  return {
    write(path, text, languageId) {
      if (kind === SyncKind.None) return;
      // A file that changed language is another document to a server: what it holds was
      // parsed as the language it was told, so it is closed and opened again rather than
      // edited into the new one.
      if (open.get(path)?.languageId !== languageId) forget(path);
      if (!open.has(path)) {
        open.set(path, { version: 1, sent: text, languageId });
        rpc.notify("textDocument/didOpen", {
          textDocument: { uri: uriOf(path), languageId, version: 1, text },
        });
        return;
      }
      queued.set(path, text);
      // Restarted rather than left to run: what is worth sending is the last of a burst.
      clearTimeout(timers.get(path));
      timers.set(
        path,
        setTimeout(() => flush(path), debounce),
      );
    },
    flush,
    close(path) {
      const closing = [...open.keys()].filter((candidate) => isInside(path, candidate));
      for (const closed of closing) forget(closed);
      return closing;
    },
    dispose() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      queued.clear();
      // No `didClose` each: the server is being told to exit, which closes the lot.
      open.clear();
    },
  };
}

/** The tree is one rootless `file:` volume, so a path is a URI with a scheme in front. */
export const uriOf = (path: string) => `file://${path}`;

export const pathOf = (uri: string) =>
  uri.startsWith("file://") ? uri.slice("file://".length) : uri;
