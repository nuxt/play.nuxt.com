import type { FileChange } from "../../workbench/fs/filesystem.ts";
import { glob } from "../../workbench/fs/path.ts";
import type { Workspace } from "../../workbench/workspace.ts";
import { EventEmitter } from "../api/disposable.ts";
import { Position, Range } from "../api/position.ts";
import {
  EndOfLine,
  type FileSystemWatcher,
  type TextDocument,
  type TextDocumentContentChangeEvent,
  type TextLine,
} from "../api/types.ts";
import { Uri } from "../api/uri.ts";
import { relative } from "./util.ts";

/**
 * VSCode's own default word pattern, which is every hover and definition provider's idea of
 * what is under the caret: a number with a decimal point in it, or a run of anything that is
 * not whitespace and not one of the usual separators.
 */
const WORD = /(-?\d*\.\d\w*)|([^`~!@#$%^&*()\-=+[{\]}\\|;:'",.<>/?\s]+)/g;

/** What only the shell and the tree can say about a document, which is the rest of one. */
interface DocumentState {
  isDirty: boolean;
  isClosed: boolean;
  save(): PromiseLike<boolean>;
}

/** Positions are clamped rather than rejected — every caller here holds a real place already. */
export function textDocument(
  uri: Uri,
  text: string,
  version: number,
  languageId: string,
  state: DocumentState,
): TextDocument {
  const lines = text.split("\n");
  const starts: number[] = [];
  let at = 0;
  for (const line of lines) {
    starts.push(at);
    at += line.length + 1;
  }
  const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));
  const offsetAt = (position: Position) => {
    const line = clamp(position.line, lines.length - 1);
    return starts[line]! + clamp(position.character, lines[line]!.length);
  };
  const validatePosition = (position: Position) => {
    const line = clamp(position.line, lines.length - 1);
    return new Position(line, clamp(position.character, lines[line]!.length));
  };
  // The first break decides, as VSCode's own read of a file does; a file with none is LF.
  const broken = text.indexOf("\n");
  return {
    uri,
    fileName: uri.fsPath,
    languageId,
    version,
    lineCount: lines.length,
    isDirty: state.isDirty,
    // Nothing here opens a document that is not a path or a served uri.
    isUntitled: false,
    isClosed: state.isClosed,
    eol: broken > 0 && text[broken - 1] === "\r" ? EndOfLine.CRLF : EndOfLine.LF,
    save: () => state.save(),
    getText: (range) => (range ? text.slice(offsetAt(range.start), offsetAt(range.end)) : text),
    lineAt: (lineOrPosition: number | Position): TextLine => {
      const line = clamp(
        typeof lineOrPosition === "number" ? lineOrPosition : lineOrPosition.line,
        lines.length - 1,
      );
      const value = lines[line]!;
      const range = new Range(line, 0, line, value.length);
      // Where the indent ends, which is the whole line where there is nothing else on it.
      const first = /\S/.exec(value)?.index ?? value.length;
      return {
        lineNumber: line,
        text: value,
        range,
        // The break belongs to the line it ends; the last line has none, so the two are one.
        rangeIncludingLineBreak:
          line === lines.length - 1 ? range : new Range(line, 0, line + 1, 0),
        firstNonWhitespaceCharacterIndex: first,
        isEmptyOrWhitespace: first === value.length,
      };
    },
    positionAt: (offset) => {
      const target = clamp(offset, text.length);
      let low = 0;
      let high = lines.length - 1;
      while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (starts[mid]! <= target) low = mid;
        else high = mid - 1;
      }
      return new Position(low, target - starts[low]!);
    },
    offsetAt,
    getWordRangeAtPosition: (position, regex = WORD) => {
      const place = validatePosition(position);
      const line = lines[place.line]!;
      // A fresh one per call: `lastIndex` is the pattern's own and would carry between two
      // of them, so a provider holding one regex would find the second word and not the first.
      const pattern = new RegExp(regex.source, regex.flags.replace("g", "") + "g");
      for (const match of line.matchAll(pattern)) {
        const from = match.index;
        const to = from + match[0].length;
        // Matches arrive in order, so one starting past the caret is the end of the question.
        if (from > place.character) break;
        if (to >= place.character && to > from) {
          return new Range(place.line, from, place.line, to);
        }
      }
      return undefined;
    },
    validateRange: (range) => new Range(validatePosition(range.start), validatePosition(range.end)),
    validatePosition,
  };
}

/** Where that offset is in this text, which is a question about the string being replaced
 * rather than about the document the change event carries. */
function placeIn(text: string, offset: number): Position {
  let line = 0;
  let start = 0;
  for (let at = text.indexOf("\n"); at !== -1 && at < offset; at = text.indexOf("\n", at + 1)) {
    line += 1;
    start = at + 1;
  }
  return new Position(line, offset - start);
}

/**
 * What changed between two whole files, as the one span that covers it: everything the two
 * have in common at the front and at the back is dropped and what is left is the replacement
 * ({@link TextDocumentContentChangeEvent}). A write of the same text is no change at all.
 */
export function contentChanges(before: string, after: string): TextDocumentContentChangeEvent[] {
  if (before === after) return [];
  const shortest = Math.min(before.length, after.length);
  let head = 0;
  while (head < shortest && before[head] === after[head]) head += 1;
  let tail = 0;
  while (
    tail < shortest - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }
  const rangeLength = before.length - head - tail;
  return [
    {
      range: new Range(placeIn(before, head), placeIn(before, head + rangeLength)),
      rangeOffset: head,
      rangeLength,
      text: after.slice(head, after.length - tail),
    },
  ];
}

/**
 * The watcher an extension holds, plus the dispatch only the host gets. `fs` reports a
 * recursive delete as the one directory path it was handed, so a pattern naming files
 * (`**\/*.ts`) hears nothing for what was under it — only one matching the directory does.
 * The tree has already dropped those paths, so there is nothing left to expand them from.
 */
export function fileWatcher(
  /** Which tree this one is watching — the extension's, read live, since an extension that is
   * not pinned home watches whatever the reader is looking at. */
  tree: () => Workspace,
  pattern: string,
  ignoreCreateEvents: boolean,
  ignoreChangeEvents: boolean,
  ignoreDeleteEvents: boolean,
  remove: () => void,
) {
  const match = glob(pattern);
  const emitters = {
    created: new EventEmitter<Uri>(),
    changed: new EventEmitter<Uri>(),
    deleted: new EventEmitter<Uri>(),
  };
  const ignored = {
    created: ignoreCreateEvents,
    changed: ignoreChangeEvents,
    deleted: ignoreDeleteEvents,
  };
  const dispose = () => {
    for (const emitter of Object.values(emitters)) emitter.dispose();
  };
  return {
    watcher: {
      ignoreCreateEvents,
      ignoreChangeEvents,
      ignoreDeleteEvents,
      onDidCreate: emitters.created.event,
      onDidChange: emitters.changed.event,
      onDidDelete: emitters.deleted.event,
      dispose: () => {
        remove();
        dispose();
      },
    } satisfies FileSystemWatcher,
    notify(workspace: string, change: FileChange) {
      if (workspace !== tree().id) return;
      if (ignored[change.type] || !match.test(relative(change.path))) return;
      emitters[change.type].fire(Uri.file(change.path));
    },
    dispose,
  };
}
