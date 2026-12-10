import type { ShjTheme } from "rangi";
import * as bundled from "rangi/themes";
import type { Theme } from "../theme.ts";

/**
 * rangi's own themes as `Theme`s. Its highlighter and ours read the same fifteen token names,
 * so the colours cross over exactly; everything a shell paints that a code block has no word
 * for — the panel, the borders, a selection, an accent — is derived below, so a theme is
 * self-contained however unlike the two built-ins its background is.
 *
 * Whatever that version of rangi exports rather than a list written out here, so a theme it
 * gains is one this has: the module is read, the pairs it also exports are passed over — a
 * `ShjThemePair` is two of the singles under one name and has no `tokens` of its own — and
 * what is left is sorted by the name a picker shows.
 *
 * Its own entry, so nobody pays for the table who does not ask for it, and each object is
 * built once at module load: `themeFor` caches on identity, and these are the identities.
 *
 * `css-variables` falls out of the same filter rather than being named: its colours are
 * custom properties, which only a page that defines them can resolve — a `Theme` is plain
 * values by contract, and half of one that the chrome could not read at all.
 */
export const rangiThemes: readonly Theme[] = Object.values<unknown>(bundled)
  .filter((theme): theme is ShjTheme => convertible(theme))
  .map((theme) => fromRangi(theme))
  .sort((a, b) => a.name.localeCompare(b.name));

/** A theme rather than a pair, and one whose colours are colours rather than `var()`. */
function convertible(value: unknown): value is ShjTheme {
  const theme = value as ShjTheme | undefined;
  return !!theme && typeof theme === "object" && !!theme.tokens && theme.bg?.startsWith("#");
}

/**
 * One rangi theme as one of ours, `name` being what a picker lists it as — hence `title`
 * rather than rangi's own, which is a slug, and two of whose themes are called `dark` and
 * `default`.
 *
 * What it has: a background, a foreground and a colour per token. What a shell needs beyond
 * that is mixed out of the first two, which is what keeps a panel a
 * shade of the editor it sits beside rather than a grey borrowed from another palette. The
 * accent is the theme's own function colour, the one every palette spends on what it wants
 * looked at. `hover` is the one translucency, since it is painted over whatever it lands on.
 */
export function fromRangi(theme: ShjTheme, name = title(theme.name)): Theme {
  const dark = theme.scheme === "dark";
  const bg = theme.bg;
  const fg = theme.fg;
  const mix = (weight: number) => blend(bg, fg, weight);

  return {
    name,
    dark,
    bg,
    fg,
    panel: mix(0.04),
    line: mix(0.14),
    // Mixed rather than taken from `numbers`, which rangi lets default to the comment colour:
    // that is a colour for line numbers, and this is every muted label the shell has —
    // visual-studio-dark would put its comment green through the whole chrome.
    muted: mix(0.55),
    accent: theme.tokens.func ?? theme.tokens.kwd ?? fg,
    hover: dark ? "#ffffff14" : "#0000000d",
    // Opaque, as `Theme` asks: a translucent one blends into the active line in the live view
    // and not in the stand-in.
    selection: mix(0.22),
    tokens: Object.fromEntries(
      Object.entries(theme.tokens).map(([type, color]) => [type, { color }]),
    ),
  };
}

/**
 * A rangi slug as a name to list. Capitalising each word is the whole rule; the two maps are
 * where it does not hold — a word nobody writes that way, and rangi's own `default` and `dark`,
 * which say nothing beside the built-in `Light` and `Dark` they would sit next to.
 */
function title(slug: string): string {
  const whole: Record<string, string> = { default: "Rangi Light", dark: "Rangi Dark" };
  const words: Record<string, string> = { github: "GitHub", vscode: "VS Code" };
  return (
    whole[slug] ??
    slug
      .split("-")
      .map((word) => words[word] ?? word[0]!.toUpperCase() + word.slice(1))
      .join(" ")
  );
}

/** `weight` of `over` on top of `under`, both hex. Enough colour arithmetic for the four
 * shades above and no more — every input here is one of rangi's own `#rgb` or `#rrggbb`. */
function blend(under: string, over: string, weight: number): string {
  const a = channels(under);
  const b = channels(over);
  const hex = a.map((value, index) =>
    Math.round(value + (b[index]! - value) * weight)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${hex.join("")}`;
}

function channels(color: string): number[] {
  const hex = color.slice(1);
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
  return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16));
}
