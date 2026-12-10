import { basename, dirname, isInside, join, normalize, segments } from "./path.ts";

export type FileType = "file" | "directory";

/** One node of the tree. `children` is present on directories only. */
export interface FileEntry {
  name: string;
  path: string;
  type: FileType;
  children?: FileEntry[];
}

export interface FileChange {
  type: "created" | "changed" | "deleted";
  path: string;
  /**
   * What a `changed` file held a moment ago — the string being replaced rather than a copy of
   * it, so carrying it costs a reference. It lives as long as the batch does: nothing holds
   * one past its round and nothing serializes one, which is what makes it free to pass on.
   * `onDidChangeTextDocument`'s `contentChanges` is the whole reason it is here.
   */
  before?: string;
}

export type FileListener = (changes: readonly FileChange[]) => void;

export type FileErrorCode = "ENOENT" | "EEXIST" | "EISDIR" | "ENOTDIR" | "EPERM";

const REASONS: Record<FileErrorCode, string> = {
  ENOENT: "no such file or directory",
  EEXIST: "file already exists",
  EISDIR: "illegal operation on a directory",
  ENOTDIR: "not a directory",
  EPERM: "operation not permitted",
};

export class FileError extends Error {
  override readonly name = "FileError";

  constructor(
    readonly code: FileErrorCode,
    readonly syscall: string,
    readonly path: string,
  ) {
    super(`${code}: ${REASONS[code]}, ${syscall} '${path}'`);
  }
}

type Dir = { type: "directory"; children: Map<string, Node> };
type File = { type: "file"; content: string };
type Node = Dir | File;

/** Directories first, then by name — the order VSCode's explorer uses. */
function compare(a: FileEntry, b: FileEntry): number {
  if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
  return a.name.localeCompare(b.name);
}

/**
 * An in-memory tree loosely shaped on `vscode.FileSystemProvider`. Paths are normalized on
 * the way in, so `"src/x.ts"` and `"/src/x.ts"` name the same file.
 */
export class FileSystem {
  #root: Dir = { type: "directory", children: new Map() };
  #tree: FileEntry | undefined;
  #version = 0;
  #listeners = new Set<FileListener>();

  constructor(seed?: Record<string, string>) {
    for (const [path, content] of Object.entries(seed ?? {})) this.write(path, content);
    this.#version = 0;
  }

  /** Bumped on every mutation — a cheap dependency for a renderer to key off. */
  get version(): number {
    return this.#version;
  }

  /** Returns the unsubscribe. */
  onDidChange(listener: FileListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  stat(path: string): FileType | undefined {
    return this.#find(normalize(path))?.type;
  }

  exists(path: string): boolean {
    return this.stat(path) !== undefined;
  }

  read(path: string): string {
    const full = normalize(path);
    const node = this.#find(full);
    if (!node) throw new FileError("ENOENT", "read", full);
    if (node.type === "directory") throw new FileError("EISDIR", "read", full);
    return node.content;
  }

  /** Creates missing parent directories. A write of the same content is a no-op. */
  write(path: string, content: string): void {
    const full = normalize(path);
    const name = basename(full);
    if (!name) throw new FileError("EISDIR", "write", full);
    const parent = this.#mkdirp(dirname(full), "write");
    const existing = parent.children.get(name);
    if (existing?.type === "directory") throw new FileError("EISDIR", "write", full);
    if (existing && existing.content === content) return;
    parent.children.set(name, { type: "file", content });
    this.#emit([{ type: existing ? "changed" : "created", path: full, before: existing?.content }]);
  }

  createDirectory(path: string): void {
    const full = normalize(path);
    if (this.#find(full)) throw new FileError("EEXIST", "mkdir", full);
    this.#mkdirp(full, "mkdir");
    this.#emit([{ type: "created", path: full }]);
  }

  /** Recursive, like `vscode.FileSystem.delete({ recursive: true })`. */
  delete(path: string): void {
    const full = normalize(path);
    if (full === "/") throw new FileError("EPERM", "unlink", full);
    const parent = this.#find(dirname(full));
    if (parent?.type !== "directory" || !parent.children.has(basename(full))) {
      throw new FileError("ENOENT", "unlink", full);
    }
    parent.children.delete(basename(full));
    this.#emit([{ type: "deleted", path: full }]);
  }

  rename(from: string, to: string): void {
    const source = normalize(from);
    const target = normalize(to);
    if (source === target) return;
    if (isInside(source, target)) throw new FileError("EPERM", "rename", target);
    const node = this.#find(source);
    if (!node) throw new FileError("ENOENT", "rename", source);
    if (this.#find(target)) throw new FileError("EEXIST", "rename", target);
    const parent = this.#find(dirname(source)) as Dir;
    parent.children.delete(basename(source));
    this.#mkdirp(dirname(target), "rename").children.set(basename(target), node);
    this.#emit([
      { type: "deleted", path: source },
      { type: "created", path: target },
    ]);
  }

  /** One level, without materializing anything below it. */
  readDirectory(path: string): FileEntry[] {
    const full = normalize(path);
    const node = this.#find(full);
    if (!node) throw new FileError("ENOENT", "readdir", full);
    if (node.type !== "directory") throw new FileError("ENOTDIR", "readdir", full);
    return [...node.children]
      .map(([name, child]) => ({ name, path: join(full, name), type: child.type }))
      .sort(compare);
  }

  /** The whole tree, built once per mutation. The root entry is unnamed. */
  tree(): FileEntry {
    this.#tree ??= this.#entry(this.#root, "/", "");
    return this.#tree;
  }

  /** Every file path, in tree order. */
  files(): string[] {
    const out: string[] = [];
    const walk = (entry: FileEntry) => {
      for (const child of entry.children ?? []) {
        if (child.type === "file") out.push(child.path);
        else walk(child);
      }
    };
    walk(this.tree());
    return out;
  }

  #entry(node: Node, path: string, name: string): FileEntry {
    if (node.type === "file") return { name, path, type: "file" };
    const children = [...node.children]
      .map(([childName, child]) => this.#entry(child, join(path, childName), childName))
      .sort(compare);
    return { name, path, type: "directory", children };
  }

  #find(path: string): Node | undefined {
    let node: Node = this.#root;
    for (const segment of segments(path)) {
      if (node.type !== "directory") return undefined;
      const next = node.children.get(segment);
      if (!next) return undefined;
      node = next;
    }
    return node;
  }

  #mkdirp(path: string, syscall: string): Dir {
    let node: Dir = this.#root;
    for (const segment of segments(path)) {
      let next = node.children.get(segment);
      if (!next) {
        next = { type: "directory", children: new Map() };
        node.children.set(segment, next);
      }
      if (next.type !== "directory") throw new FileError("ENOTDIR", syscall, path);
      node = next;
    }
    return node;
  }

  #emit(changes: FileChange[]): void {
    this.#version += 1;
    this.#tree = undefined;
    // A copy, so subscribing from a listener neither misses this round nor joins it.
    for (const listener of Array.from(this.#listeners)) listener(changes);
  }
}
