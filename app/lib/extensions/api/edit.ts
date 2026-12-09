import { Position, Range } from "./position.ts";
import { pathOf, type Uri } from "./uri.ts";

/**
 * A replacement somewhere in a document. A class where this was an interface: nothing was ever
 * handed one to build until `WorkspaceEdit` and `TextEditor.edit` were. A class carrying only
 * data members is structurally what the interface already was, so every object literal a
 * language client passes as `additionalTextEdits` goes on typechecking.
 *
 * `newEol` and `TextEdit.setEndOfLine` stay out, and `EndOfLine` existing now is what makes
 * the reason worth writing down: `TextDocument.eol` reads what a file is written with, which
 * the tree can hold either of, but nothing can make a change to it stick. Every edit that
 * reaches an open file goes through the view, and CodeMirror splits on any of the three
 * breaks and writes back `\n` — so a `setEndOfLine(CRLF)` would be undone by the next
 * keystroke in the file. A conversion that does not survive being typed in is not one.
 */
export class TextEdit {
  static replace(range: Range, newText: string): TextEdit {
    return new TextEdit(range, newText);
  }

  static insert(position: Position, newText: string): TextEdit {
    return new TextEdit(new Range(position, position), newText);
  }

  static delete(range: Range): TextEdit {
    return new TextEdit(range, "");
  }

  constructor(
    public range: Range,
    public newText: string,
  ) {}
}

/**
 * The options a file operation carries, narrowed the way {@link ./types.ts}'s `FileSystem` was:
 * what the tree can honour is taken, and what would be read and dropped is left off. So
 * `deleteFile` has no `recursive` — a delete here is one — and `renameFile` no `overwrite`,
 * a rename here never being one.
 */
export interface CreateFileOptions {
  /** A file already there is emptied rather than left as it is. */
  overwrite?: boolean;
  /** Or left as it is, where the edit would otherwise not apply at all. */
  ignoreIfExists?: boolean;
}

export interface DeleteFileOptions {
  ignoreIfNotExists?: boolean;
}

export interface RenameFileOptions {
  /** A target already there leaves the file where it is rather than failing the edit. */
  ignoreIfExists?: boolean;
}

/**
 * One thing a {@link WorkspaceEdit} is holding, in the order it was made — which is how
 * `workspace.applyEdit` reads one. `entries()` is the text edits alone, and a workspace edit is
 * as much the create, the delete and the rename a refactor across files is made of.
 *
 * A resource has at most one `text` entry: every edit made against it lands there, so its
 * ranges are resolved together and against the one document.
 */
export type WorkspaceEditOperation =
  | { kind: "text"; uri: Uri; edits: TextEdit[] }
  | { kind: "create"; uri: Uri; options?: CreateFileOptions }
  | { kind: "delete"; uri: Uri; options?: DeleteFileOptions }
  | { kind: "rename"; uri: Uri; target: Uri; options?: RenameFileOptions };

/**
 * What each edit holds, beside the class rather than a field on it: a `#` one would be out of
 * the host's reach, and a public one is a member VSCode's `WorkspaceEdit` has not.
 */
const held = new WeakMap<WorkspaceEdit, WorkspaceEditOperation[]>();

const operations = (edit: WorkspaceEdit): WorkspaceEditOperation[] => {
  let found = held.get(edit);
  if (!found) held.set(edit, (found = []));
  return found;
};

/** Everything in it, in the order it was made. The host's read, and nobody else's. */
export const operationsOf = (edit: WorkspaceEdit): readonly WorkspaceEditOperation[] =>
  operations(edit);

/** A resource's one text entry, whichever call named it first. */
const entryOf = (edit: WorkspaceEdit, uri: Uri) => {
  const path = pathOf(uri);
  return operations(edit).find(
    (operation): operation is WorkspaceEditOperation & { kind: "text" } =>
      operation.kind === "text" && pathOf(operation.uri) === path,
  );
};

/**
 * The same, made where there is none — so an edit written after a rename still lands with the
 * rest of that file's rather than after the file has moved.
 */
const editsOf = (edit: WorkspaceEdit, uri: Uri): TextEdit[] => {
  const entry = entryOf(edit, uri);
  if (entry) return entry.edits;
  const made: WorkspaceEditOperation & { kind: "text" } = { kind: "text", uri, edits: [] };
  operations(edit).push(made);
  return made.edits;
};

/**
 * A change to make, over as many files as it takes: the text edits per `Uri`, and the file
 * operations — `createFile`, `deleteFile`, `renameFile` — that are the other half of what a
 * rename refactor is. `workspace.applyEdit` is what applies one.
 *
 * VSCode's `WorkspaceEditEntryMetadata` is its refactor-preview chrome and is not taken:
 * there is no preview here for a label and a needs-confirmation flag to be read by.
 *
 * What it holds is beside it rather than in a `#` field, and that is the reason: a private
 * member is a nominal one, so a class carrying one is a class nothing VSCode builds could ever
 * be — and `WorkspaceEdit: typeof WorkspaceEdit` on the namespace is exactly that comparison.
 */
export class WorkspaceEdit {
  /** How many resources it touches, counted once each however many edits name one. */
  get size(): number {
    return new Set(operations(this).map((operation) => pathOf(operation.uri))).size;
  }

  replace(uri: Uri, range: Range, newText: string): void {
    editsOf(this, uri).push(TextEdit.replace(range, newText));
  }

  insert(uri: Uri, position: Position, newText: string): void {
    editsOf(this, uri).push(TextEdit.insert(position, newText));
  }

  delete(uri: Uri, range: Range): void {
    editsOf(this, uri).push(TextEdit.delete(range));
  }

  has(uri: Uri): boolean {
    return entryOf(this, uri) !== undefined;
  }

  /** Replaces whatever that resource held; an empty list is the resource dropped. */
  set(uri: Uri, edits: readonly TextEdit[]): void {
    const all = operations(this);
    const entry = entryOf(this, uri);
    if (edits.length === 0) {
      if (entry) all.splice(all.indexOf(entry), 1);
      return;
    }
    if (entry) entry.edits = [...edits];
    else all.push({ kind: "text", uri, edits: [...edits] });
  }

  get(uri: Uri): TextEdit[] {
    return [...(entryOf(this, uri)?.edits ?? [])];
  }

  entries(): [Uri, TextEdit[]][] {
    return operations(this).flatMap((operation) =>
      operation.kind === "text" ? [[operation.uri, [...operation.edits]] as [Uri, TextEdit[]]] : [],
    );
  }

  createFile(uri: Uri, options?: CreateFileOptions): void {
    operations(this).push({ kind: "create", uri, options });
  }

  deleteFile(uri: Uri, options?: DeleteFileOptions): void {
    operations(this).push({ kind: "delete", uri, options });
  }

  renameFile(oldUri: Uri, newUri: Uri, options?: RenameFileOptions): void {
    operations(this).push({ kind: "rename", uri: oldUri, target: newUri, options });
  }
}

/**
 * What `TextEditor.edit` hands its callback: the same three gestures over the one document.
 * VSCode's `setEndOfLine` is left out with {@link TextEdit}'s, and for its reason.
 */
export interface TextEditorEdit {
  /** A `Position` is the empty range at it, which is what an insert there is. */
  replace(location: Range | Position, value: string): void;
  insert(location: Position, value: string): void;
  delete(location: Range): void;
}

/**
 * Whether two of them touch the same span, which is an error in one call — there is no honest
 * way to apply two things to the same text. Read off the ranges rather than off offsets, so a
 * call is refused before any of it has been written.
 */
export function overlapping(edits: readonly TextEdit[]): boolean {
  let end: Position | undefined;
  for (const edit of [...edits].sort((a, b) => a.range.start.compareTo(b.range.start))) {
    if (end?.isAfter(edit.range.start)) return true;
    if (!end || end.isBefore(edit.range.end)) end = edit.range.end;
  }
  return false;
}
