import type { Event } from "./disposable.ts";
import type { CancellationToken } from "./languages.ts";
import type { ProviderResult } from "./types.ts";
import type { Uri } from "./uri.ts";

/**
 * A colour named rather than given, as `ThemeIcon` names an icon: codelet resolves the id
 * against its own table (`workbench/components/decoration.ts`), and one it has no colour for
 * paints nothing — which is what VSCode does with an id no theme registered.
 */
export class ThemeColor {
  constructor(readonly id: string) {}
}

/**
 * What a file wears in the explorer beside its name: a letter or two, a colour, and the
 * tooltip both are explained by. `propagate` sends the colour up to the directories holding
 * it, which is how a folder shows that something inside it changed.
 */
export class FileDecoration {
  badge?: string;
  tooltip?: string;
  color?: ThemeColor;
  propagate?: boolean;

  constructor(badge?: string, tooltip?: string, color?: ThemeColor) {
    this.badge = badge;
    this.tooltip = tooltip;
    this.color = color;
  }
}

/**
 * Asked for a file as its row is rendered. A decoration that arrives later — from a server,
 * from a git status — is `onDidChangeFileDecorations` naming the files it landed for, which
 * is also the only way a directory hears about a child nobody has unfolded onto.
 */
export interface FileDecorationProvider {
  onDidChangeFileDecorations?: Event<undefined | Uri | Uri[]>;
  provideFileDecoration(uri: Uri, token: CancellationToken): ProviderResult<FileDecoration>;
}

/**
 * The other kind of decoration, and the other half of this file's subject: what an extension
 * draws _in_ a document rather than beside a file's name.
 *
 * The label before or after the range. Everything here is a CSS declaration on the element
 * the label is drawn as, so a member is a line in `editorDecorations.ts`'s join and nothing
 * more. VSCode's `contentIconPath` and `borderColor` are the two left out: an icon is a URL
 * to fetch rather than a declaration to write, and a colour on a rule is `border` itself,
 * which is taken whole.
 */
export interface ThemableDecorationAttachmentRenderOptions {
  contentText?: string;
  color?: string;
  backgroundColor?: string;
  border?: string;
  fontStyle?: string;
  fontWeight?: string;
  textDecoration?: string;
  width?: string;
  height?: string;
  margin?: string;
}

/**
 * How a range is painted, and the half of the options a light and a dark theme each have
 * their own of. Every member is a CSS declaration on the mark, so the whole interface is one
 * table in `editorDecorations.ts` — which is why the list is long and costs almost nothing.
 *
 * The colours are plain CSS strings where VSCode also takes a {@link ThemeColor}. A
 * `ThemeColor` names a colour rather than giving one, and codelet resolves that name against
 * a fixed table of VSCode's own ids (`workbench/components/decoration.ts`) — which cannot
 * express one colour per peer, the one thing this option set exists for. So the narrowing is
 * the honest direction: what is taken here is a colour, not the name of one.
 *
 * **Left out**, each for something the workbench does not have: `gutterIconPath` and
 * `gutterIconSize`, an extension having no gutter slot — the quick diff bars are the
 * workbench's own column, drawn from a `QuickDiffProvider` rather than painted by anybody
 * ({@link ../../../.agents/extensions/scm.md}) — and `overviewRulerColor`, there being no
 * overview ruler.
 */
export interface ThemableDecorationRenderOptions {
  backgroundColor?: string;
  color?: string;
  opacity?: string;
  letterSpacing?: string;
  fontStyle?: string;
  fontWeight?: string;
  textDecoration?: string;
  cursor?: string;
  border?: string;
  borderColor?: string;
  borderRadius?: string;
  borderSpacing?: string;
  borderStyle?: string;
  borderWidth?: string;
  outline?: string;
  outlineColor?: string;
  outlineStyle?: string;
  outlineWidth?: string;
  before?: ThemableDecorationAttachmentRenderOptions;
  after?: ThemableDecorationAttachmentRenderOptions;
}

/**
 * A decoration type's whole appearance: the paint above, and the two things that are not a
 * CSS declaration.
 *
 * `isWholeLine` is a line decoration rather than a mark — what a blame, a coverage or a diff
 * extension needs before it needs anything else — and `light`/`dark` are read once where the
 * options become a CodeMirror decoration, the workbench being what holds the `Theme` and its
 * `dark` flag rather than every caller in turn.
 *
 * VSCode's `rangeBehavior` is left out: CodeMirror maps a range through the transactions that
 * move it, its own way (`workbench/components/editorDecorations.ts`), so what one would mean
 * here is for the first caller that cares to say. `overviewRulerLane` goes with the ruler
 * there is none of.
 */
export interface DecorationRenderOptions extends ThemableDecorationRenderOptions {
  isWholeLine?: boolean;
  light?: ThemableDecorationRenderOptions;
  dark?: ThemableDecorationRenderOptions;
}

/**
 * A created decoration type, and the handle `TextEditor.setDecorations` is keyed by. Disposing
 * it takes its ranges out of every file that held them, as VSCode's does.
 */
export interface TextEditorDecorationType {
  readonly key: string;
  dispose(): void;
}
