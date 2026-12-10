/**
 * Which editor group a document opens in. Where one opens is the group the reader is in, so what
 * a caller names here is taken and never read — an extension written against VSCode says
 * `ViewColumn.Beside` and lands there instead. An object rather than a TypeScript `enum`, as
 * `StatusBarAlignment` is: an enum is nominal, so VSCode's own would satisfy neither side.
 */
export const ViewColumn = {
  Active: -1,
  Beside: -2,
  One: 1,
  Two: 2,
  Three: 3,
  Four: 4,
  Five: 5,
  Six: 6,
  Seven: 7,
  Eight: 8,
  Nine: 9,
} as const;

export type ViewColumn = (typeof ViewColumn)[keyof typeof ViewColumn];
