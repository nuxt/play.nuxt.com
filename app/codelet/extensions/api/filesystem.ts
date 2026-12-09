import type { Disposable, Event } from "./disposable.ts";
import type { Uri } from "./uri.ts";

/**
 * VSCode's numbering, and a bitmask with it: a symbolic link to a file is
 * `File | SymbolicLink`, so what a stat says is read with `&` rather than `===`. A const
 * object for the reason `DiagnosticSeverity` is one — an enum is nominal, and VSCode's own
 * would not be assignable to it in either direction.
 */
export const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 } as const;

export type FileType = (typeof FileType)[keyof typeof FileType];

/**
 * The one permission there is, and one codelet reads nowhere: a provider is registered
 * readonly and everything it serves is, which is what VSCode does with that flag too.
 */
export const FilePermission = { Readonly: 1 } as const;

export type FilePermission = (typeof FilePermission)[keyof typeof FilePermission];

/**
 * VSCode's numbering again — changed, created, deleted. Nothing here subscribes to
 * `onDidChangeFile`, a readonly document having nothing to report, but a provider still has
 * to build the events it declares: a const object in the shape {@link FileType} and
 * {@link FilePermission} use, so `FileChangeType.Changed` is a thing to write.
 */
export const FileChangeType = { Changed: 1, Created: 2, Deleted: 3 } as const;

export type FileChangeType = (typeof FileChangeType)[keyof typeof FileChangeType];

export interface FileChangeEvent {
  readonly type: FileChangeType;
  readonly uri: Uri;
}

export interface FileStat {
  type: FileType;
  ctime: number;
  mtime: number;
  size: number;
  permissions?: FilePermission;
}

/**
 * Where a document comes from when the workbench's own tree does not hold it — a `.d.ts` off
 * a CDN, a file on the far side of a language server.
 *
 * Declared entire and called in part: `stat` and `readFile` are the whole of what opening one
 * document asks for, and the other seven are here because a provider an extension builds
 * against this must be one VSCode would take as well. Narrowing the interface to the two
 * would be the one direction this API may not go; declaring nine and calling two is only
 * codelet asking less of a provider than VSCode does.
 */
export interface FileSystemProvider {
  readonly onDidChangeFile: Event<FileChangeEvent[]>;
  watch(
    uri: Uri,
    options: { readonly recursive: boolean; readonly excludes: readonly string[] },
  ): Disposable;
  stat(uri: Uri): FileStat | PromiseLike<FileStat>;
  readDirectory(uri: Uri): [string, FileType][] | PromiseLike<[string, FileType][]>;
  createDirectory(uri: Uri): void | PromiseLike<void>;
  readFile(uri: Uri): Uint8Array | PromiseLike<Uint8Array>;
  writeFile(
    uri: Uri,
    content: Uint8Array,
    options: { readonly create: boolean; readonly overwrite: boolean },
  ): void | PromiseLike<void>;
  delete(uri: Uri, options: { readonly recursive: boolean }): void | PromiseLike<void>;
  rename(
    oldUri: Uri,
    newUri: Uri,
    options: { readonly overwrite: boolean },
  ): void | PromiseLike<void>;
  /** VSCode's own optional member, and optional for the same reason: a provider without one is
   * copied by reading and writing it, which is what `workspace.fs.copy` does here. */
  copy?(
    source: Uri,
    destination: Uri,
    options: { readonly overwrite: boolean },
  ): void | PromiseLike<void>;
}

/**
 * What a filesystem call went wrong with, and the one error class an extension is expected to
 * throw rather than only catch: a `FileSystemProvider` written for VSCode answers a missing
 * file with `FileSystemError.FileNotFound(uri)`, and one without this to throw crashes on its
 * first miss. `code` is what a caller reads, the message being for the reader.
 *
 * The workbench's own tree throws its `FileError` still ({@link ../../workbench/fs/filesystem.ts}):
 * that one carries the path and the syscall as well, and rewriting it here would lose both.
 */
export class FileSystemError extends Error {
  static FileExists(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError(messageOrUri, "FileExists");
  }

  static FileNotFound(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError(messageOrUri, "FileNotFound");
  }

  static FileNotADirectory(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError(messageOrUri, "FileNotADirectory");
  }

  static FileIsADirectory(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError(messageOrUri, "FileIsADirectory");
  }

  static NoPermissions(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError(messageOrUri, "NoPermissions");
  }

  static Unavailable(messageOrUri?: string | Uri): FileSystemError {
    return new FileSystemError(messageOrUri, "Unavailable");
  }

  constructor(
    messageOrUri?: string | Uri,
    readonly code = "Unknown",
  ) {
    super(messageOrUri === undefined ? code : String(messageOrUri));
    this.name = "FileSystemError";
  }
}
