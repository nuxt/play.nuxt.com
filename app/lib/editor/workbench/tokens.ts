// Nuxt UI's semantic color tokens painted from an editor theme, so its components (and
// anything else that reads them) wear the theme's background, text and borders. The
// primary color is left alone: it stays Nuxt green whatever the theme. A page theme
// (`theme.page`) keeps the page's own tokens, so it sets none.
import type { Theme } from "../theme.ts";

export function themeTokens(theme: Theme): Record<string, string> {
  if (theme.page) return {};
  const mix = (color: string, percent: number, over: string) =>
    `color-mix(in srgb, ${color} ${percent}%, ${over})`;
  return {
    "color-scheme": theme.dark ? "dark" : "light",
    "--ui-bg": theme.bg,
    "--ui-bg-muted": theme.panel,
    "--ui-bg-elevated": mix(theme.fg, 6, theme.panel),
    "--ui-bg-accented": mix(theme.fg, 12, theme.panel),
    "--ui-bg-inverted": theme.fg,
    "--ui-border": theme.line,
    "--ui-border-muted": theme.line,
    "--ui-border-accented": mix(theme.fg, 20, theme.line),
    "--ui-border-inverted": theme.fg,
    "--ui-text": theme.fg,
    "--ui-text-toned": theme.fg,
    "--ui-text-highlighted": mix(theme.dark ? "#fff" : "#000", 25, theme.fg),
    "--ui-text-muted": theme.muted,
    "--ui-text-dimmed": mix(theme.muted, 75, theme.bg),
    "--ui-text-inverted": theme.bg,
  };
}
