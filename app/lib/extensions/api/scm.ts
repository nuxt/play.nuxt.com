import type { CancellationToken } from "./languages.ts";
import type { Command, ThemeIcon } from "./tree.ts";
import type { ProviderResult } from "./types.ts";
import type { Uri } from "./uri.ts";

/**
 * Where a file's original text is, which is the whole of what the quick diff gutter is drawn
 * from: the workbench asks this about the file showing, reads whatever `Uri` comes back the
 * way it reads any other served document, and paints the difference in the gutter
 * ({@link ../../workbench/components/quickDiff.ts}).
 *
 * **VSCode's stable shape is this one member and no other.** The `label`, `rootUri` and
 * `selector` a provider registered through `window.registerQuickDiffProvider` carries are that
 * proposal's, not `@types/vscode`'s — there is no second quick diff to label here, a source
 * control already carries the `rootUri`, and a `selector` is a filter over a call this only
 * ever makes about one file at a time.
 */
export interface QuickDiffProvider {
  provideOriginalResource?(uri: Uri, token: CancellationToken): ProviderResult<Uri>;
}

/**
 * The commit box over the rows, VSCode's own four members and all of them. Written by whoever
 * created the source control and by the reader typing in it, which is the whole reason `value`
 * is not readonly.
 *
 * Writing one repaints whatever is drawing it, as writing a group's rows does — the host turns
 * these into accessors ({@link ../host.ts}), which is how VSCode's own workbench watches the
 * object it handed over.
 */
export interface SourceControlInputBox {
  value: string;
  placeholder: string;
  enabled: boolean;
  visible: boolean;
}

/** What a row looks like in one theme. VSCode's `iconPath` is `string | Uri | ThemeIcon`; a
 * `ThemeIcon` is the one of the three a pane here can draw, an image having nowhere to come
 * from in a tree of strings and no size to be drawn at. */
export interface SourceControlResourceThemableDecorations {
  readonly iconPath?: ThemeIcon;
}

/**
 * What a row looks like, VSCode's own shape. **The two flags genuinely work here**, which is not
 * a given: the pane that draws these is a component rather than a tree
 * ({@link ../../../.agents/extensions/scm.md}), so it draws its own rows and a deleted file
 * really is struck through and an ignored one really is faded — where a contributed `TreeItem`
 * has neither to offer.
 *
 * `light` and `dark` are read against the theme showing, as a `DecorationRenderOptions`' pair is
 * ({@link ../../../.agents/extensions/views.md}), and each overrides the base for that theme
 * alone.
 */
export interface SourceControlResourceDecorations extends SourceControlResourceThemableDecorations {
  readonly strikeThrough?: boolean;
  readonly faded?: boolean;
  readonly tooltip?: string;
  readonly light?: SourceControlResourceThemableDecorations;
  readonly dark?: SourceControlResourceThemableDecorations;
}

/**
 * One file in a group, VSCode's own shape and readonly the way VSCode declares it: a row is
 * replaced rather than edited, which is what makes writing
 * {@link SourceControlResourceGroup.resourceStates} the one thing that has to repaint.
 *
 * `command` is what a click runs, and is where `vscode.diff` belongs — the command
 * `codelet/extensions/scm` registers, so a provider writing VSCode's own call gets VSCode's own
 * gesture.
 */
export interface SourceControlResourceState {
  readonly resourceUri: Uri;
  readonly command?: Command;
  readonly decorations?: SourceControlResourceDecorations;
  /** What `scmResourceState` reads in a `scm/resourceState/context` menu's `when`, which is
   * VSCode's own key for it and the whole of what a row is to an expression. */
  readonly contextValue?: string;
}

/**
 * One section of the pane — `Staged Changes`, `Changes` — VSCode's own shape, every member.
 *
 * `resourceStates` is written whole rather than pushed to, as VSCode's is: an array replaced is
 * what says the rows moved, and one mutated in place is a repaint nothing asked for.
 */
export interface SourceControlResourceGroup {
  readonly id: string;
  label: string;
  /** A group with nothing in it is not drawn at all. VSCode's own default is `false`, which is a
   * heading over no rows — the way a git extension says "nothing is staged". */
  hideWhenEmpty?: boolean;
  /** What `scmResourceGroupState` reads in a `scm/resourceGroup/context` menu's `when`, where
   * `scmResourceGroup` is this group's `id`. VSCode's own pair of keys and its own split
   * between them. */
  contextValue?: string;
  resourceStates: SourceControlResourceState[];
  dispose(): void;
}

/**
 * One provider of source control, as `vscode.scm.createSourceControl` answers one — member for
 * member, which is what makes a git extension written for VSCode something that compiles
 * against this. Nothing is left out of it any more: `quickDiffProvider` was the one member
 * missing and it landed with the gutter that reads it
 * ({@link ../../../.agents/extensions/scm.md}).
 *
 * Writing any of the five optional members repaints whoever is drawing it, as writing a group's
 * rows does: the host watches its own object, which is what VSCode's workbench does with the
 * one it handed over. `quickDiffProvider` is watched with the rest, so a provider that swaps
 * its base moves the bars in the gutter with no second call to remember.
 */
export interface SourceControl {
  readonly id: string;
  readonly label: string;
  readonly rootUri: Uri | undefined;
  readonly inputBox: SourceControlInputBox;
  /** The badge on the container's icon. Unwritten is every group's rows added up, which is
   * VSCode's own reading of it. */
  count?: number;
  /** Where the file showing came from, which is the gutter's whole input. The first source
   * control that answers a `Uri` for a file is the one it is drawn against. */
  quickDiffProvider?: QuickDiffProvider;
  /** What the box opens on for the next commit. Written into the box when it is empty, as
   * VSCode's workbench does with it. */
  commitTemplate?: string;
  /** The button under the box, drawn from its own `title`. */
  acceptInputCommand?: Command;
  /** The footer, and the one thing that makes a provider visible with the pane folded away: a
   * branch name in the status bar is what a reader looks at without looking for it. */
  statusBarCommands?: Command[];
  createResourceGroup(id: string, label: string): SourceControlResourceGroup;
  dispose(): void;
}
