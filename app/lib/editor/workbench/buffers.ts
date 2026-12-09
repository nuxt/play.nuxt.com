/** What a path held a moment ago, the way {@link ./fs/filesystem.ts | FileChange} carries one. */
export interface BufferChange {
  workspace: string;
  path: string;
  /**
   * The document's own text before this write — the buffer it replaced, or, on the first edit
   * to a file, what the tree still holds. What it is *now* is {@link Buffers.get} against the
   * tree behind it, which is the read every caller here already has.
   */
  before: string;
}

export type BufferListener = (change: BufferChange) => void;

const none: ReadonlySet<string> = new Set();

/**
 * What the reader has typed and not yet saved, per tree and per path.
 *
 * The editor writes here rather than into the tree, so `workspace.fs` holds what the last save
 * wrote and a `TextDocument` holds what is on screen. That is VSCode's own split, and it is the
 * whole reason for this file: an extension reading `workspace.fs.readFile` — the shell in
 * `codelet/extensions/bash`, an agent's file tool, the exporter — sees a file rather than a
 * keystroke, while a language server reading `TextDocument` sees the keystroke, which is what
 * it is for.
 *
 * Keyed by tree first, as everything the shell holds per path is: a workspace an extension
 * opened over the reader's own must not take the reader's unsaved text with it when it closes
 * ({@link ./workspace.ts}).
 */
export class Buffers {
  #held = new Map<string, Map<string, string>>();
  /** That tree's dirty paths, remade only when the membership changes: the renderer reads this
   * by identity, and a keystroke in a file already dirty must not redraw every tab. */
  #paths = new Map<string, ReadonlySet<string>>();
  #listeners = new Set<BufferListener>();
  #version = 0;

  /** Bumped on every write — a cheap dependency for a renderer to key off, as `FileSystem`'s
   * own is, and what makes a `TextDocument`'s version move while a file is only being typed in. */
  get version(): number {
    return this.#version;
  }

  /** Returns the unsubscribe. */
  onDidChange(listener: BufferListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  get(workspace: string, path: string): string | undefined {
    return this.#held.get(workspace)?.get(path);
  }

  has(workspace: string, path: string): boolean {
    return this.#held.get(workspace)?.has(path) ?? false;
  }

  /** Every unsaved path of that tree's. */
  paths(workspace: string): ReadonlySet<string> {
    return this.#paths.get(workspace) ?? none;
  }

  /**
   * That file now holds this. `fallback` is what the tree holds, and stands in as the `before`
   * of a file's first edit — the one write where there is no buffer to have replaced.
   */
  set(workspace: string, path: string, text: string, fallback: string): void {
    const held = this.#per(workspace);
    const before = held.get(path);
    if (before === text) return;
    const fresh = before === undefined;
    held.set(path, text);
    if (fresh) this.#remember(workspace, held);
    this.#fire({ workspace, path, before: before ?? fallback });
  }

  /**
   * Discarded: the document is the tree's again, and says so. The write back the shell used to
   * make is this, there being nothing in the tree to write over.
   */
  drop(workspace: string, path: string): void {
    const held = this.#held.get(workspace);
    const before = held?.get(path);
    if (!held || before === undefined) return;
    held.delete(path);
    this.#remember(workspace, held);
    this.#fire({ workspace, path, before });
  }

  /**
   * Forget it, **silently** — the file has been saved, or the tab showing it has gone.
   *
   * Nothing is fired because nothing changed for anybody: a save writes {@link get}'s own text
   * into the tree first, and that write is the event. Firing here as well would report the same
   * text twice, once as an edit and once as a save. The order is the caller's to keep, and the
   * tree's change is skipped while a buffer is still over it ({@link ../extensions/host.ts}).
   */
  commit(workspace: string, path: string): void {
    const held = this.#held.get(workspace);
    if (!held?.delete(path)) return;
    this.#remember(workspace, held);
    this.#version += 1;
  }

  /** A renamed file carries its unsaved text onto the new name, as its caret and its tab do. */
  move(workspace: string, from: string, to: string): void {
    const held = this.#held.get(workspace);
    if (!held) return;
    // A copy: the entries under a renamed directory are moved while they are being read.
    for (const [path, text] of Array.from(held)) {
      const moved = at(from, to, path);
      if (moved === undefined) continue;
      held.delete(path);
      held.set(moved, text);
    }
    this.#remember(workspace, held);
    this.#version += 1;
  }

  /** A file that has gone has nothing left to save, and a directory takes everything under it. */
  forget(workspace: string, path: string): void {
    const held = this.#held.get(workspace);
    if (!held) return;
    let went = false;
    for (const one of Array.from(held.keys())) {
      if (one !== path && !one.startsWith(`${path}/`)) continue;
      held.delete(one);
      went = true;
    }
    if (!went) return;
    this.#remember(workspace, held);
    this.#version += 1;
  }

  /** Every tree but these, which is a workspace closing: nothing is left to open a tab in. */
  keep(open: ReadonlySet<string>): void {
    for (const id of Array.from(this.#held.keys())) {
      if (open.has(id)) continue;
      this.#held.delete(id);
      this.#paths.delete(id);
    }
  }

  #per(workspace: string): Map<string, string> {
    let held = this.#held.get(workspace);
    if (!held) this.#held.set(workspace, (held = new Map()));
    return held;
  }

  #remember(workspace: string, held: Map<string, string>): void {
    this.#paths.set(workspace, new Set(held.keys()));
  }

  #fire(change: BufferChange): void {
    this.#version += 1;
    // A copy, so subscribing from a listener neither misses this round nor joins it.
    for (const listener of Array.from(this.#listeners)) listener(change);
  }
}

/** Where `path` lands when `from` is renamed to `to`, or nothing where it is not under it. */
function at(from: string, to: string, path: string): string | undefined {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : undefined;
}
