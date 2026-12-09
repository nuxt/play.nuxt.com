import type { Uri } from "./uri.ts";

/**
 * A file inside a {@link DataTransferItem}, and the one thing here an extension cannot make:
 * it stands for something the page was handed — a file dropped from the desktop, an image on
 * the clipboard — so what makes one is the workbench ({@link fileItem}).
 *
 * `uri` is never written: a dropped file is the operating system's and has no path a page may
 * read, which is the case VSCode's own docs call "may be `undefined` on web".
 */
export interface DataTransferFile {
  readonly name: string;
  readonly uri?: Uri;
  data(): PromiseLike<Uint8Array>;
}

/**
 * One thing carried by a drag or a paste, under one mime type. An extension builds one from
 * whatever it wants to hand the other end — `value` survives as the object it was, this being
 * one page rather than two processes — and reads one with `asString` or `asFile`.
 */
export class DataTransferItem {
  constructor(readonly value: any) {}

  /** VSCode's own rule: a string is itself, and anything else is JSON. */
  asString(): PromiseLike<string> {
    return Promise.resolve(
      typeof this.value === "string" ? this.value : JSON.stringify(this.value),
    );
  }

  asFile(): DataTransferFile | undefined {
    return files.get(this);
  }
}

/**
 * The file an item stands for, beside the class rather than a field on it — the reason
 * `WorkspaceEdit` holds its operations that way ({@link ./edit.ts}): a `#` field is nominal,
 * so a class carrying one is a class nothing VSCode builds could ever be.
 */
const files = new WeakMap<DataTransferItem, DataTransferFile>();

/**
 * A file the page was handed, as an item. The workbench's own call: `value` is the name,
 * that being the one string a file has before anything has read it.
 */
export function fileItem(file: DataTransferFile): DataTransferItem {
  const item = new DataTransferItem(file.name);
  files.set(item, file);
  return item;
}

/**
 * What a drag or a paste carries: a mime type per thing in it. Case-insensitive, as VSCode's
 * is — the browser lowercases what it hands over and an extension writing `Text/Plain` means
 * the same type.
 */
export class DataTransfer implements Iterable<[mimeType: string, item: DataTransferItem]> {
  get(mimeType: string): DataTransferItem | undefined {
    return held(this).get(mimeType.toLowerCase());
  }

  set(mimeType: string, value: DataTransferItem): void {
    held(this).set(mimeType.toLowerCase(), value);
  }

  forEach(
    callbackfn: (item: DataTransferItem, mimeType: string, dataTransfer: DataTransfer) => void,
    thisArg?: any,
  ): void {
    for (const [mimeType, item] of held(this)) callbackfn.call(thisArg, item, mimeType, this);
  }

  [Symbol.iterator](): IterableIterator<[mimeType: string, item: DataTransferItem]> {
    return held(this).entries();
  }
}

const items = new WeakMap<DataTransfer, Map<string, DataTransferItem>>();

const held = (transfer: DataTransfer): Map<string, DataTransferItem> => {
  let found = items.get(transfer);
  if (!found) items.set(transfer, (found = new Map()));
  return found;
};

/**
 * Every type in it, with `files` for anything that is one — VSCode's own name for "whatever
 * was dropped from outside, whatever it turns out to be". What a provider's declared mime
 * types are matched against ({@link wanted}).
 */
export function mimesOf(transfer: DataTransfer): string[] {
  const mimes: string[] = [];
  for (const [mime, item] of transfer) {
    mimes.push(mime);
    if (item.asFile()) mimes.push("files");
  }
  return mimes;
}

/**
 * Whether a provider that named these mime types is worth asking about a transfer carrying
 * those. An exact type, a `image/*` wildcard, or `files` for anything the page was handed as
 * one — the three forms VSCode's own metadata is written in.
 */
export function wanted(declared: readonly string[], carried: readonly string[]): boolean {
  return declared.some((mime) => {
    const want = mime.toLowerCase();
    if (want.endsWith("/*")) {
      const head = want.slice(0, -1);
      return carried.some((one) => one.toLowerCase().startsWith(head));
    }
    return carried.some((one) => one.toLowerCase() === want);
  });
}
