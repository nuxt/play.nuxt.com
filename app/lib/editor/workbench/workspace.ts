import { FileSystem } from "./fs/filesystem.ts";

/**
 * One tree the workbench can be looking at. The reader's own is the first and is never closed;
 * anything else is an extension's, opened while it has something to show that is not the
 * reader's files — `codelet/extensions/live` mirroring somebody else's workspace is the case
 * this was built for.
 *
 * **They are a stack and never a choice.** The one showing is the last one opened, and the way
 * back is closing it: a picker between two trees would make a path ambiguous — `/src/a.ts` in
 * which of them? — and every map in the workbench, the host and every extension is keyed by
 * path alone. So the whole of what an extension may do is open one, which shows it, and close
 * it, which puts the reader back; nothing anywhere has to name a tree it is not in.
 *
 * What that buys is the reader's own workspace being untouched rather than merely tidied up
 * after: its tabs, its carets, its unsaved text and its dirty marks are still there when the
 * one above it closes, because nothing was ever written into it.
 */
export interface Workspace {
  /** `""` is the reader's own — the tree a `Workbench` was built with. */
  readonly id: string;
  /**
   * What the host called it, and `""` where nobody did — the tree is rooted at `/` and there
   * is nothing else to read a name off. `vscode.workspace.name` is what asks
   * ({@link ../extensions/api/types.ts}), and a workspace an extension opened is never named:
   * only a host has anything to call one.
   */
  readonly name: string;
  readonly fs: FileSystem;
}

/**
 * The stack itself, made once per workbench and read by both halves: the shell renders
 * {@link showing} and the extension host answers every extension out of it. It is the one place
 * a tree is made, which is also why it is here rather than in `src/extensions/` — the host names
 * `FileSystem` type-only, so nothing under there reaches the renderer.
 */
export class Workspaces {
  #list: Workspace[];
  #made = 0;
  #listeners = new Set<() => void>();

  constructor(fs: FileSystem, name = "") {
    this.#list = [{ id: "", name, fs }];
  }

  /** The one the reader is looking at: the last opened, and the reader's own until one is. */
  get showing(): Workspace {
    return this.#list.at(-1)!;
  }

  /** The reader's own, whatever is open over it. */
  get home(): Workspace {
    return this.#list[0]!;
  }

  get all(): readonly Workspace[] {
    return this.#list;
  }

  /** Returns the unsubscribe, as `FileSystem.onDidChange` does. */
  onDidChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** An empty tree, showing from here until it is closed. */
  open(): Workspace {
    const workspace: Workspace = { id: `w${++this.#made}`, name: "", fs: new FileSystem() };
    this.#list.push(workspace);
    this.#emit();
    return workspace;
  }

  /** Whether that was one to close: the reader's own never is, and a second call is not one. */
  close(id: string): boolean {
    const at = this.#list.findIndex((one) => one.id === id);
    if (at < 1) return false;
    this.#list.splice(at, 1);
    this.#emit();
    return true;
  }

  #emit(): void {
    for (const listener of Array.from(this.#listeners)) listener();
  }
}
