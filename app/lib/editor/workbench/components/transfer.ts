/**
 * What a drop from outside the page carries, turned into files the tree can hold. Nothing
 * here touches the filesystem: reading a `DataTransfer` is the browser's own shape and the
 * shell is what decides where any of it lands.
 */
import {
  DataTransfer as Carried,
  DataTransferItem as Item,
  fileItem,
} from "../../extensions/api/transfer.ts";

/** One thing dropped, under the path it brought: relative, a folder carrying its own. */
export interface Dropped {
  path: string;
  /** Nothing for a directory, which is only ever one a drop found empty. */
  file?: File;
}

/**
 * A drag carrying files from outside the page rather than something of the workbench's own —
 * a row of the tree, a tab of the strip — which carry `text/plain` and never this.
 */
export const carriesFiles = (transfer: DataTransfer | null) =>
  transfer?.types.includes("Files") ?? false;

/**
 * Every mime type a drag or a paste carries, as a provider's metadata names them: the
 * browser's own list, with `Files` read as VSCode's `files` and each file's own type beside
 * it, so an `image/*` provider is found by the same match a `text/uri-list` one is.
 *
 * Readable during a `dragover`, where the items themselves are not — which is the whole
 * reason this is apart from {@link transferOf}: whether to take the drop over has to be
 * answered while the pointer is still moving.
 */
export function mimesCarried(data: DataTransfer): string[] {
  const mimes = [...data.types].map((type) => (type === "Files" ? "files" : type));
  for (const file of data.files) if (file.type) mimes.push(file.type);
  return mimes;
}

/**
 * The browser's transfer as an extension reads one. Read here and now, as {@link filesFrom}
 * is and for the same reason: the strings are gone the moment the handler returns. A `File`
 * outlives that, so what a file item hands over is a promise of the bytes.
 */
export function transferOf(data: DataTransfer): Carried {
  const transfer = new Carried();
  for (const type of data.types) {
    if (type === "Files") continue;
    transfer.set(type, new Item(data.getData(type)));
  }
  for (const file of data.files) {
    transfer.set(
      file.type || "application/octet-stream",
      // No `uri`: a file the desktop handed the page has no path a page may read, which is
      // the case VSCode's own docs call "may be `undefined` on web".
      fileItem({
        name: file.name,
        data: () => file.arrayBuffer().then((bytes) => new Uint8Array(bytes)),
      }),
    );
  }
  return transfer;
}

/**
 * Everything a drop holds, directories walked. The items are read here and now — the list is
 * emptied the moment the handler that got the event returns — and everything after that is a
 * promise, so a caller must call this before its own first `await`.
 */
export function filesFrom(transfer: DataTransfer): Promise<Dropped[]> {
  // Both lists, and both now: a walk has nothing to fall back on later, the transfer being
  // emptied the moment the handler returns.
  const flat = [...transfer.files].map((file) => ({ path: file.name, file }));
  const entries = [...transfer.items]
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry());
  // A transfer that names no entries is one nothing can be walked from: its files are what
  // it has, flat and under their own names.
  if (entries.length === 0 || entries.some((entry) => !entry)) return Promise.resolve(flat);
  return (
    Promise.all(entries.map((entry) => walk(entry!, "")))
      .then((all) => all.flat())
      // A drop's entries outlive the event that brought them and a clipboard's are the
      // browser's to invalidate once the paste is over — so a walk that could not finish is
      // answered with what was taken above rather than with a rejection nobody sees. A folder
      // is not in that list and cannot be, which is a paste bringing the files it named and
      // no directory of its own.
      .catch(() => flat)
  );
}

async function walk(entry: FileSystemEntry, dir: string): Promise<Dropped[]> {
  const path = dir ? `${dir}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    return [{ path, file }];
  }
  const children = await readAll((entry as FileSystemDirectoryEntry).createReader());
  // A folder with nothing in it is still a folder the reader dropped, so it goes in as one.
  if (children.length === 0) return [{ path }];
  return (await Promise.all(children.map((child) => walk(child, path)))).flat();
}

/** `readEntries` answers a batch at a time, and says it is done by answering with none. */
async function readAll(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const out: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) return out;
    out.push(...batch);
  }
}

/**
 * What a file may weigh and still be taken. A workbench holds every file as a string and
 * holds it for the life of the page, and a binary one is held as base64 — half again as long
 * as the bytes. There is no streaming anywhere below this and could not be: the tree is
 * strings. So the limit is what a page can carry rather than what a disk can, and a file over
 * it is refused with that said rather than taken until the tab dies. The server's own
 * `maxFileSize` is the same idea about a wire, and is four times smaller.
 */
export const maxFileSize = 16 * 1024 * 1024;

/** Bytes as a reader reads them. Powers of two, which is what a file manager says as well. */
export function sizeOf(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  // A whole number of bytes, and one decimal for everything a division left a fraction of.
  return `${unit === 0 ? size : size.toFixed(1)} ${units[unit]}`;
}

/**
 * What a workbench can hold of a file. Text is itself; anything else is a `data:` URI, which
 * is an address form `codelet/extensions/media` already reads a `.png` as — and the one form
 * rather than one of several, since it is also what tells a file holding an address from a
 * file of text later on, when `codelet/extensions/remote` has to send one to a real disk.
 * `FileReader` names the type `application/octet-stream` where the browser could name none,
 * which is a file no custom editor claims anyway.
 *
 * The head of the file is what says which of the two it is, so a large one is never held as
 * bytes and as a string at once: UTF-8 that decodes and carries no NUL is text, which is
 * git's own test and needs no table to be right about a file nobody listed. `stream` is what
 * keeps a character lying across the end of that prefix from reading as the invalid byte it
 * is half of, and the NUL of the whole is the backstop for a file whose head alone said
 * nothing — `text()` replaces what it cannot decode rather than refusing it.
 */
export async function textOf(file: File): Promise<string> {
  if (readable(new Uint8Array(await file.slice(0, 0x10000).arrayBuffer()))) {
    const text = await file.text();
    if (!text.includes("\0")) return text;
  }
  // The browser's own base64, on the browser's own thread: a `btoa` here would be a string as
  // long as the file, built a chunk at a time on the one thread that has drawing to do.
  return dataUrl(file);
}

/**
 * The read above done backwards and only as far as its header: a file whose whole text is a
 * `data:` URI holds the bytes of one rather than a document, and this says so, what the
 * browser called it and what it weighs. Nothing is decoded — the whole point is to answer
 * before a megabyte of base64 is turned into anything.
 */
export function binaryOf(text: string): { type: string; size: number } | undefined {
  const at = text.indexOf(";base64,");
  if (!text.startsWith("data:") || at < 0) return undefined;
  const data = text.slice(at + ";base64,".length);
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return {
    // `readAsDataURL` names one for every file; a URI written by hand is allowed none.
    type: text.slice("data:".length, at) || "application/octet-stream",
    // Four characters to three bytes, less whatever the padding stands in for.
    size: Math.max(0, Math.floor(data.length / 4) * 3 - padding),
  };
}

/**
 * Whether that is text: UTF-8 that decodes and carries no NUL, which is git's own test and the
 * one rule the workbench has for it. Exported for the other place a file arrives as bytes and
 * has to be told apart from a document — a `.vsix` entry the marketplace is asked to open
 * ({@link ../../extensions/vsix/index.ts}), where nothing was dropped and there is no `File`.
 */
export function readable(head: Uint8Array): boolean {
  if (head.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}

const dataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error(`${file.name} could not be read`));
    reader.readAsDataURL(file);
  });
