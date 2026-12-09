import type { Cursor } from "../../editor/select.ts";
import type { Buffers } from "../../workbench/buffers.ts";
import type { SettingsStore } from "../../workbench/settings.ts";
import type { Workspaces } from "../../workbench/workspace.ts";
import type { FormattingOptions } from "../api/languages.ts";
import type { InputSession, QuickInputHandle, QuickPickSession } from "../api/quickpick.ts";
import type { Uri } from "../api/uri.ts";
import type { FloatSpot } from "../define.ts";

/** A resolved edit: a span of the document by offset, and what goes in its place. */
export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/**
 * Everything the host needs from the workbench around it. What it names of one — `FileSystem`,
 * `Cursor` — it imports type-only, so `src/extensions/` never reaches the renderer and no
 * cycle forms.
 */
export interface WorkbenchBridge {
  /**
   * Every tree the workbench is holding: the reader's own, and whatever an extension has opened
   * over it ({@link ../workbench/workspace.ts}). The workbench's rather than the host's, the
   * shell being what renders one — and the host names `FileSystem` type-only, so nothing under
   * `src/extensions/` reaches the renderer.
   */
  readonly workspaces: Workspaces;
  /**
   * What the reader has typed into each of those trees and not yet saved
   * ({@link ../../workbench/buffers.ts}). The editor writes here rather than into the tree, so
   * this is the difference between the two reads the host answers: a `TextDocument` is the
   * buffer over the file, and `workspace.fs` is the file. VSCode's own split, and the reason a
   * language server sees a keystroke while a shell reading `workspace.fs.readFile` sees what
   * the last save wrote.
   */
  readonly buffers: Buffers;
  /**
   * Whether the reader's own tree is still being filled — a host said the files are coming
   * ({@link ../workbench/workbench.tsx | WorkbenchOptions.loading}) and none has landed yet.
   * Read rather than held, being a prop the shell is given and re-given.
   *
   * Here because it is half of what `workbenchState` answers ({@link
   * ExtensionHost.workspaceEmpty}): a tree with a tarball on its way is a folder, and a bar
   * that grew an icon the moment one landed is the shift the flag exists to spare the reader.
   */
  filling?(): boolean;
  /**
   * What `setContext` would say, said before anything has run
   * ({@link ../workbench/workbench.tsx | WorkbenchOptions.context}): a host that already knows
   * what an extension is about to register, so the chrome a `when` gates is in the server's
   * markup rather than growing into it after an activation.
   *
   * Read once, in the constructor, and written over by the first extension that says otherwise:
   * these are a claim about what is coming and not a layer under `setContext`.
   */
  readonly context?: Record<string, string | boolean>;
  /**
   * Where the reader's settings are kept, under every manifest's declared defaults
   * ({@link ../workbench/settings.ts}) — the workbench's rather than the host's for the reason
   * the trees are: what a reader has written outlives every extension that reads it, and a host
   * that keeps settings of its own is the far end of this. Nothing where a workbench was passed
   * no store, which is `getConfiguration` over the manifests alone.
   */
  readonly settings?: SettingsStore;
  /**
   * Where an extension's `globalState` and `workspaceState` are kept — the same seam again and
   * a second document, since a memento's keys are the extension's own and a setting's are the
   * reader's. Nothing where a workbench was passed no store, which is state that lives as long
   * as the page.
   */
  readonly state?: SettingsStore;
  /**
   * Reveal a file, at a place in it when the caller has one. A path is a file in the tree;
   * anything carrying a scheme is a document a provider serves, which the workbench reads
   * back through {@link ExtensionHost.openDocument} — {@link pathOf} is what writes either.
   *
   * `group` is one pane's, as {@link close} takes one, and names where the tab belongs rather
   * than where the reader is: a custom editor is that editor's, so `panel.reveal()` from a
   * window in the background focuses the frame it already has instead of building a second one
   * in whichever pane was clicked in last. Nothing named is the pane the reader is in, which is
   * what `ViewColumn.Active` means in VSCode.
   */
  open(path: string, cursor?: Cursor, preview?: boolean, group?: string): void;
  /**
   * Close that tab, whatever it was showing, and without the question a dirty file would be
   * asked: what reaches this is `WebviewPanel.dispose()`, and a frame has nothing to save.
   *
   * `group` is one pane's — a custom editor is one editor's, so disposing its panel closes the
   * tab it was drawn in and leaves another pane onto the same file alone. Nothing named is
   * every group, which is what a panel an extension opened for itself disposes: one frame,
   * wherever it is showing.
   */
  close(path: string, group?: string): void;
  /**
   * And the same tabs closed the way the reader's own close closes them: one question about
   * everything unsaved among them, and the answer is whether they went. `window.tabGroups.close`
   * is what asks, and it is the one caller that has to be told.
   */
  closeTabs(paths: readonly string[], group: string): Promise<boolean>;
  /**
   * These changes into the editor showing that file, as one transaction. Offsets into the
   * document as the tree holds it, ascending and never overlapping, so the lot is one
   * `ChangeSet` and nothing in it has been adjusted for anything else in it.
   *
   * One transaction is the whole point: CodeMirror maps every position through one, so a
   * caret, a peer's caret, a decoration and a squiggle land where the text they were on has
   * gone, and `Mod-Z` undoes the edit rather than one piece of it. Answers whether a view took
   * them — a file with no tab, one behind a frame, and one nothing may write are the host's own
   * to compose, into that file's buffer or into the tree depending on whether anything could
   * ever save it ({@link ExtensionHost}).
   */
  edit(workspace: string, path: string, changes: readonly TextChange[]): boolean;
  /**
   * Put that list to the reader. A live session rather than a promise: the host owns the
   * object, writes its fields as whoever is asking writes theirs, and says so with
   * {@link QuickInputHandle.refresh} — which is what a `createQuickPick` held open across a
   * whole conversation needs and a one-shot answer could never be. `showQuickPick` is one
   * caller of that, and hides on the first accept.
   *
   * The shell decides nothing: it draws the session and reports the gestures, and what an
   * answer is worth — whether Enter closes the field, whether a validator refused it — is the
   * host's on the other side of this.
   */
  pick(session: QuickPickSession): QuickInputHandle;
  /** The same field with nothing under it to choose from, and the same seam over it. */
  ask(session: InputSession): QuickInputHandle;
  /**
   * The address to hand out for a link that has to come back into this workbench, which is
   * what `env.asExternalUri` answers. The host's, and only ever the host's: a page has no
   * scheme of its own to be routed back to, and the URL an extension builds out of
   * `env.uriScheme` names a domain its author does not own. What comes back arrives at
   * {@link handleUri}, which is a call the host makes — nothing here can read an address bar.
   *
   * A workbench given none rejects the call rather than answering with a live wrong URL.
   */
  externalUri?(uri: Uri): string | PromiseLike<string>;
  /**
   * How the editor showing indents, which is the whole of what a formatter is told. The
   * workbench's rather than the host's: it is the view's own setting, and a second answer here
   * would be a formatter told something other than what Tab does.
   */
  indent(): FormattingOptions;
  /**
   * That file is not where it should be, so the tab wears the unsaved mark — or, `saved` being
   * true, drops it again. The shell's own, handed over because an extension whose write did not
   * reach wherever it was going is the only thing that knows.
   *
   * **Only ever its own half of the dot.** A file the reader is typing in is unsaved because
   * there is a buffer over it, and no extension may declare that saved or throw it away: what
   * this moves is the mark an extension raised, and a call about a file with unsaved text in it
   * leaves the dot where it is ({@link ../../workbench/components/shell/state.ts}).
   *
   * An extension filling the tree needs none of this any more. A write through `workspace.fs`
   * raises no dot at all now — the tree is where a saved file lives — so the `markSaved` after
   * one is a call with nothing left to clear, kept because it costs nothing and an extension
   * outside this package may still be making it.
   */
  markSaved(workspace: string, path: string, saved?: boolean): void;
  /**
   * Save that file, which is the whole of the reader's own `Mod-S` rather than the mark alone:
   * {@link ExtensionHost.saveDocument} for the two events, the mark, and the text behind "Don't
   * Save" dropped with it. `workspace.save` is what asks — an extension that wrote through
   * `workspace.fs` and wants the dot gone should not have to reach past the namespace to say
   * so. Answers whether it saved.
   */
  save(workspace: string, path: string): Promise<boolean>;
  /**
   * Nothing may write that file where it really lives, so the editor takes no more edits to
   * it and the chrome says why. The shell's own state, and an input concern alone — the tree
   * is untouched by it, and whoever said this goes on writing the file through
   * `workspace.fs`, that being how a readonly file has any text to show at all.
   */
  setReadonly(workspace: string, path: string, readonly: boolean): void;
  /**
   * Open the sidebar onto this container, `viewsContainers.activitybar`'s own id. What
   * `workbench.view.extension.<id>` runs, one registered for every container so a status bar
   * item or a menu can point at its own view the way VSCode's own do.
   */
  reveal(container: string): void;
  /**
   * Open the sidebar onto the tree and put it on this path: everything holding it unfolds, the
   * directory itself as well when that is what this is, and the row takes the focus. What
   * `revealInExplorer` runs, VSCode's own id for exactly this, and the same call a breadcrumb
   * over the editor already makes.
   */
  explore(path: string): void;
  /**
   * The same for the foot of the editor: open the panel onto this container,
   * `viewsContainers.panel`'s own id — or, given nothing, hide the panel if it is showing and
   * bring it back if it is not. `workbench.view.extension.<id>` and
   * `workbench.action.togglePanel`, which are VSCode's own two and mean this there as well.
   */
  panel(container?: string): void;
  /**
   * And the same for the other edge: show the secondary side bar on this container,
   * `viewsContainers.secondary`'s own id — or, given nothing, close it if it is open and bring
   * back whatever it last showed if it is not. `workbench.view.extension.<id>` again, and
   * `workbench.action.toggleAuxiliaryBar`, which is what VSCode calls that bar's own toggle.
   */
  secondary(container?: string): void;
  /**
   * Take the editor showing out into a window floating over the shell — or, given `copy`, open
   * a second pane onto it and leave the tab where it is. VSCode's
   * `workbench.action.moveEditorToNewWindow` and its sibling, meaning here what they mean
   * there: the active editor of the group the reader is in
   * ({@link ../workbench/components/FloatingWindow.tsx}).
   *
   * `spot` is a corner asked for rather than the cascade the two commands open at, which is
   * what `codelet.window.floatEditor` is for ({@link ./define.ts | FloatSpot}).
   */
  float(copy?: boolean, spot?: FloatSpot): void;
  /**
   * What this text looks like, for a file whose name does not say. Handed over rather than
   * reached for: guessing is the highlighter's, and `codelet/extensions` carries no grammar.
   */
  detect?(text: string): string | undefined;
}

/**
 * One open tab as the shell holds it, which is what {@link ExtensionHost.setTabs} takes:
 * everything about a tab that only the renderer knows. What it is *showing* is no part of it —
 * a manifest's claim and a frame an extension opened are the host's own registries, read where
 * a `Tab.input` is asked for.
 */
export interface OpenTab {
  /** A file in the tree, a document a provider serves, or the id a panel tab was given. */
  path: string;
  active?: boolean;
  /** VSCode's preview slot, one per group. */
  preview?: boolean;
  dirty?: boolean;
  /** The reader asked for the text where an extension would be showing the file itself. */
  asText?: boolean;
}

/**
 * One editor group as the shell holds it: its strip, in the order it is drawn. The list of
 * these {@link ExtensionHost.setTabs} takes is what `window.tabGroups` is — one to begin with,
 * and one per pane once something has split them.
 */
export interface OpenGroup {
  /** The shell's own id for it; `""` is the group every tree starts with. */
  id: string;
  /** The one the reader is in, of which there is exactly one. */
  active?: boolean;
  tabs: readonly OpenTab[];
}

/** Whether nothing about that tab moved — everything the shell says about one, since all of
 * it is what a `Tab` reads back. */
export const sameTab = (a: OpenTab, b: OpenTab) =>
  !!a.active === !!b.active &&
  !!a.preview === !!b.preview &&
  !!a.dirty === !!b.dirty &&
  !!a.asText === !!b.asText;
