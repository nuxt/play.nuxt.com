/**
 * Which of the two the workbench is painted in. Off the `Theme`'s own `dark` flag
 * (`src/theme.ts`), which the shell pushes and the host holds
 * ({@link ExtensionHost.setTheme}) — the palette itself is an object rather than a table of
 * ids, so a kind is the whole of what an extension can be told about it.
 *
 * All four of VSCode's, and only ever the first two answered: a `Theme` carries a `dark` flag
 * and nothing else, so nothing here is high contrast. The other two are declared for the
 * reason `TextDocumentSaveReason`'s unused pair is — an extension written for VSCode compares
 * against them, and a kind missing from the object is a branch that reads `undefined`.
 */
export const ColorThemeKind = { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 } as const;

export type ColorThemeKind = (typeof ColorThemeKind)[keyof typeof ColorThemeKind];

/** VSCode's own one-member interface, and one member is what it can honestly carry here. */
export interface ColorTheme {
  readonly kind: ColorThemeKind;
}
