import type { Cursor, Place } from "../../editor/select.ts";

export class Position {
  constructor(
    readonly line: number,
    readonly character: number,
  ) {}

  isBefore(other: Position): boolean {
    return this.compareTo(other) < 0;
  }

  isBeforeOrEqual(other: Position): boolean {
    return this.compareTo(other) <= 0;
  }

  isAfter(other: Position): boolean {
    return this.compareTo(other) > 0;
  }

  isAfterOrEqual(other: Position): boolean {
    return this.compareTo(other) >= 0;
  }

  isEqual(other: Position): boolean {
    return this.line === other.line && this.character === other.character;
  }

  compareTo(other: Position): number {
    return this.line - other.line || this.character - other.character;
  }

  /** One union parameter where VSCode declares two overloads — it accepts both calls. */
  translate(
    lineDelta?: number | { lineDelta?: number; characterDelta?: number },
    characterDelta?: number,
  ): Position {
    const delta = typeof lineDelta === "object" ? lineDelta : { lineDelta, characterDelta };
    return this.with(
      this.line + (delta.lineDelta ?? 0),
      this.character + (delta.characterDelta ?? 0),
    );
  }

  with(line?: number | { line?: number; character?: number }, character?: number): Position {
    const change = typeof line === "object" ? line : { line, character };
    return new Position(change.line ?? this.line, change.character ?? this.character);
  }
}

export class Range {
  readonly start: Position;
  readonly end: Position;

  constructor(start: Position, end: Position);
  constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
  constructor(a: Position | number, b: Position | number, c = 0, d = 0) {
    const from = typeof a === "number" ? new Position(a, b as number) : a;
    const to = typeof a === "number" ? new Position(c, d) : (b as Position);
    // VSCode's constructor orders its arguments; only `Selection` remembers which was which.
    const reversed = to.isBefore(from);
    this.start = reversed ? to : from;
    this.end = reversed ? from : to;
  }

  get isEmpty(): boolean {
    return this.start.isEqual(this.end);
  }

  get isSingleLine(): boolean {
    return this.start.line === this.end.line;
  }

  contains(positionOrRange: Position | Range): boolean {
    const other =
      positionOrRange instanceof Position
        ? new Range(positionOrRange, positionOrRange)
        : positionOrRange;
    return !other.start.isBefore(this.start) && !other.end.isAfter(this.end);
  }

  isEqual(other: Range): boolean {
    return this.start.isEqual(other.start) && this.end.isEqual(other.end);
  }

  intersection(range: Range): Range | undefined {
    const start = this.start.isAfter(range.start) ? this.start : range.start;
    const end = this.end.isBefore(range.end) ? this.end : range.end;
    return start.isAfter(end) ? undefined : new Range(start, end);
  }

  union(other: Range): Range {
    return new Range(
      this.start.isBefore(other.start) ? this.start : other.start,
      this.end.isAfter(other.end) ? this.end : other.end,
    );
  }

  with(start?: Position | { start?: Position; end?: Position }, end?: Position): Range {
    const change =
      start instanceof Position ? { start, end } : { start: start?.start, end: start?.end ?? end };
    return new Range(change.start ?? this.start, change.end ?? this.end);
  }
}

export class Selection extends Range {
  readonly anchor: Position;
  readonly active: Position;

  constructor(anchor: Position, active: Position);
  constructor(
    anchorLine: number,
    anchorCharacter: number,
    activeLine: number,
    activeCharacter: number,
  );
  constructor(a: Position | number, b: Position | number, c = 0, d = 0) {
    const anchor = typeof a === "number" ? new Position(a, b as number) : a;
    const active = typeof a === "number" ? new Position(c, d) : (b as Position);
    super(anchor, active);
    this.anchor = anchor;
    this.active = active;
  }

  get isReversed(): boolean {
    return this.active.isBefore(this.anchor);
  }
}

/**
 * The boundary between the two coordinate systems. A `Place` (`editor/select.ts`) is
 * 1-based in both numbers; a `Position` is 0-based in both. The first character of a
 * document is `Place [1, 1]` and `Position(0, 0)`, so every conversion is ±1 on each.
 */
export const positionOf = ([line, column]: Place): Position =>
  new Position(line - 1, (column ?? 1) - 1);

export const placeOf = (position: Position): Place => [position.line + 1, position.character + 1];

/**
 * A `Place` without a column means the line's edge, and the far one takes a document to
 * find — so a `Cursor` written without columns reads back as the line's start at both
 * ends. Nothing codelet produces omits them; a hand-written one is what to watch.
 */
export const rangeOf = (cursor: Cursor): Range =>
  new Range(positionOf(cursor.from), positionOf(cursor.to ?? cursor.from));

export const cursorOf = (range: Range): Cursor =>
  range.isEmpty
    ? { from: placeOf(range.start) }
    : { from: placeOf(range.start), to: placeOf(range.end) };
