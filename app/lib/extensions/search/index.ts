import { basename, dirname } from "../../workbench/fs/path.ts";
import type { Location } from "../api/languages.ts";
import type { Range } from "../api/position.ts";
import type { TreeItem } from "../api/tree.ts";
import type { TreeDataProvider } from "../api/types.ts";
import type { Uri } from "../api/uri.ts";
import { cdnIcon, defineExtension, docs } from "../define.ts";
import { type Match, MAX_MATCHES, type Result, type Scan, scan } from "./scan.ts";

const CONTAINER = "search";
const VIEW = "search.results";
/** Internal, by the `_` VSCode's own `getCommands` filters on: it is nothing without a place
 * to open, so it is registered and never contributed — a palette has no arguments to give it. */
const OPEN = "_search.open";
/** The row menu's three. Declared rather than hidden behind a `_`, a menu item needing a
 * `title` to draw and a declaration being the only place one is written — and kept out of the
 * palette by the `commandPalette` items beside them, which is what that place is for: these
 * are a row's commands and a palette has no row to give them. */
const OPEN_FILE = "search.openFile";
const COPY = "search.copy";
const DISMISS = "search.dismiss";
/** Whether this page has a clipboard to copy to, as a key the menu is written against: it is
 * a secure context's alone, so an http one draws no Copy rather than one that does nothing. */
const CAN_COPY = "search.canCopy";
/** VSCode's own id, which the workbench runs on Mod+Shift+F (workbench/Workbench.vue). */
const FIND_IN_FILES = "workbench.action.findInFiles";

/** A file row, or one of the matches under it. */
type Node = { result: Result } | { path: string; match: Match };

const pathOf = (node: Node) => ("result" in node ? node.result.path : node.path);

/** What a dismissed row is remembered as: a file is its path, a match the row's own id. */
const keyOf = (node: Node) =>
  "result" in node ? node.result.path : `${node.path}:${node.match.line}:${node.match.character}`;

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** Empty until something is typed. The cap says so: a silent one would read as exhaustive. */
function summary({ results, total, truncated }: Scan, needle: string): string {
  if (!needle) return "";
  const counted =
    results.length === 0
      ? "No results"
      : `${total > 0 ? `${plural(total, "result")} in ` : ""}${plural(results.length, "file")}`;
  return counted + (truncated ? `, stopped at the first ${MAX_MATCHES}` : "");
}

/**
 * Substring search over every file, listed as a tree of files and the lines under them. A
 * match row opens its file with the needle already selected; a file listed only because its
 * path matched opens instead of expanding. A right-click on either is `view/item/context`:
 * the file opened rather than unfolded, the path or the line copied, and the row taken off
 * the list until the next question.
 */
export const search = defineExtension({
  manifest: {
    name: "search",
    displayName: "Search",
    description: "Substring search over every file, and the view a reference search lands in.",
    icon: cdnIcon("codicon/search"),
    homepage: docs("search"),
    contributes: {
      viewsContainers: {
        activitybar: [{ id: CONTAINER, title: "Search", icon: "search", order: 10 }],
      },
      views: {
        [CONTAINER]: [
          {
            id: VIEW,
            name: "Search",
            filter: { placeholder: "Search", focus: true },
            // And with it the icon, a container being its views: there is nothing to search a
            // workspace with no files in it for, and a workbench that has not been given one
            // yet is a bar the reader is reading for what they can do rather than what they
            // cannot. It comes back with the first file, wherever that arrives from.
            when: "workbenchState == folder",
          },
        ],
      },
      commands: [
        { command: FIND_IN_FILES, title: "Find in Files", category: "Search" },
        { command: OPEN_FILE, title: "Open File", category: "Search" },
        { command: COPY, title: "Copy", category: "Search" },
        { command: DISMISS, title: "Dismiss", category: "Search" },
      ],
      menus: {
        // `viewItem` is what a row said it was, so a file gets the way into it and a match the
        // line it stands for. Two groups rather than one: what a row is opened or copied with
        // is not what takes it off the list, and the rule between them says so.
        "view/item/context": [
          { command: OPEN_FILE, when: `view == ${VIEW} && viewItem == file`, group: "1_open" },
          // `canCopy` is the page's own answer, set at activation: a clipboard is a secure
          // context's, and a row that could do nothing is worse than no row at all.
          { command: COPY, when: `view == ${VIEW} && ${CAN_COPY}`, group: "1_open@2" },
          { command: DISMISS, when: `view == ${VIEW}`, group: "2_dismiss" },
        ],
        // None of the three is anything without the row it was run on.
        commandPalette: [
          { command: OPEN_FILE, when: "false" },
          { command: COPY, when: "false" },
          { command: DISMISS, when: "false" },
        ],
      },
    },
  },

  activate(context, vscode, codelet) {
    const { commands, window, workspace } = vscode;
    const filter = codelet.views.filter(VIEW);
    const changed = new vscode.EventEmitter<void>();
    let needle = "";
    let found = scan([], needle);
    /**
     * What somebody else found, where the view is showing that instead of a scan of its own:
     * the references of a name, handed over by the workbench. Cleared by the next keystroke in
     * the filter box, that being the reader asking for their own search back.
     */
    let showing: { title: string; results: Result[] } | undefined;
    /** Which `Uri` each path was, for the rows that came from somewhere else: a place can be
     * under a scheme rather than in the tree, and `Uri.file` would open the wrong thing. */
    const uris = new Map<string, Uri>();
    const uriOf = (path: string) => uris.get(path) ?? vscode.Uri.file(path);
    // Read here rather than at the top of the file: a manifest is read on a server too, and
    // what a page can do is the page's own answer. The copy itself goes through the namespace
    // (`env.clipboard`); this is the question that one cannot ask — whether there is a
    // clipboard at all, which is what decides whether the row is drawn.
    void commands.executeCommand("setContext", CAN_COPY, !!globalThis.navigator?.clipboard);

    /**
     * Rows the reader has taken off this list, by {@link keyOf}. Held until the next scan and
     * no longer: an edit or a new query is a question asked again, and the answer to it is
     * every row it has — which is also why nothing here is written down anywhere.
     */
    const dismissed = new Set<string>();

    /** The matches of one file that are still on the list, which is what its row is drawn from
     * as well as what unfolds under it: a count saying three over two rows is a count lying. */
    const matchesOf = (result: Result) =>
      result.matches
        .map((match) => ({ path: result.path, match }))
        .filter((node) => !dismissed.has(keyOf(node)));

    const fileItem = (result: Result): TreeItem => {
      const { path } = result;
      const shown = matchesOf(result);
      const item = new vscode.TreeItem(
        basename(path),
        shown.length > 0
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.None,
      );
      item.resourceUri = uriOf(path);
      item.contextValue = "file";
      const dir = dirname(path);
      // A row has one muted slot, where the old view had a path suffix and a count badge.
      item.description =
        [dir === "/" ? "" : dir, shown.length || ""].filter(Boolean).join(" · ") || undefined;
      // A file listed only because its path matched has nothing to expand, so it opens.
      if (result.matches.length === 0) {
        item.command = { command: OPEN, title: "Open", arguments: [item.resourceUri] };
      }
      return item;
    };

    const matchItem = ({ path, match }: { path: string; match: Match }): TreeItem => {
      const item = new vscode.TreeItem({
        label: match.text,
        highlights: [[match.at, match.at + match.length]],
      });
      item.id = `${path}:${match.line}:${match.character}`;
      // No `resourceUri` on a match row: it stands for a line rather than a file, and one here
      // would put a file's icon and the open file's tint on every line under a row that has
      // both already. `view/item/context` reads this instead, which is what it is for.
      item.contextValue = "match";
      item.command = {
        command: OPEN,
        title: "Open",
        arguments: [
          uriOf(path),
          new vscode.Range(match.line, match.character, match.line, match.character + match.length),
        ],
      };
      return item;
    };

    const provider: TreeDataProvider<Node> = {
      onDidChangeTreeData: changed.event,
      getChildren: (element) => {
        if (element) return "result" in element ? matchesOf(element.result) : [];
        return (
          (showing?.results ?? found.results)
            .filter((result) => !dismissed.has(result.path))
            // A file whose every match has gone goes with them: a row that unfolds onto nothing
            // is no result. One listed for its path alone never had any to lose.
            .filter((result) => result.matches.length === 0 || matchesOf(result).length > 0)
            .map((result) => ({ result }))
        );
      },
      getTreeItem: (element) =>
        "result" in element ? fileItem(element.result) : matchItem(element),
    };

    const view = window.createTreeView(VIEW, { treeDataProvider: provider });

    /**
     * The same rows a scan makes, out of places somebody else found. The line each sits on is
     * read from the document rather than sent — a `Location` is a range and nothing more — and
     * a place in something this cannot read still says which file and which line it was.
     */
    const resultsOf = async (locations: readonly Location[]): Promise<Result[]> => {
      const byPath = new Map<string, Location[]>();
      for (const location of locations) {
        const path = location.uri.path;
        uris.set(path, location.uri);
        byPath.set(path, [...(byPath.get(path) ?? []), location]);
      }
      const results: Result[] = [];
      for (const [path, places] of byPath) {
        let lines: string[] = [];
        try {
          lines = (await workspace.openTextDocument(places[0]!.uri)).getText().split("\n");
        } catch {
          lines = [];
        }
        results.push({
          path,
          matches: places.map(({ range }) => {
            const raw = lines[range.start.line] ?? "";
            const indent = raw.length - raw.trimStart().length;
            // A range that runs past its own line is clipped to it: a row is one line deep.
            const end = range.end.line === range.start.line ? range.end.character : raw.length;
            return {
              line: range.start.line,
              character: range.start.character,
              text: raw.slice(indent),
              at: Math.max(range.start.character - indent, 0),
              length: Math.max(end - range.start.character, 0),
            };
          }),
        });
      }
      return results;
    };

    let run = 0;
    const refresh = async () => {
      const token = ++run;
      const query = (filter?.value ?? "").trim().toLowerCase();
      // Nothing is listed until something is typed, so an empty query reads no file at all.
      const matched = query ? await workspace.findFiles("**/*") : [];
      const files = await Promise.all(
        matched.map(async (uri) => ({
          path: uri.fsPath,
          text: (await workspace.openTextDocument(uri)).getText(),
        })),
      );
      // A newer query started while this one was reading: its answer is the one that counts.
      if (token !== run) return;
      // A question asked again is answered with everything, whatever was taken off the last one.
      dismissed.clear();
      // Written as a pair — a match row's highlight and range are `needle`'s length into `found`.
      needle = query;
      found = scan(files, query);
      // The rows and the line above them are the list's for as long as one is showing: a
      // keystroke in the file being read is not the reader asking for their search back.
      if (!showing) view.message = summary(found, query);
      changed.fire();
    };

    context.subscriptions.push(
      view,
      changed,
      // The row carries the place, so the handler is the same one a keybinding could call.
      commands.registerCommand(OPEN, (uri: Uri, selection?: Range) =>
        window.showTextDocument(uri, { selection }),
      ),
      // As VSCode's: the view opened and its box focused, seeded with what is selected in the
      // editor when that is one line (a search runs per line, so more could never match).
      commands.registerCommand(FIND_IN_FILES, async () => {
        const editor = window.activeTextEditor;
        const selected =
          editor && !editor.selection.isEmpty ? editor.document.getText(editor.selection) : "";
        await commands.executeCommand(`workbench.view.extension.${CONTAINER}`);
        filter?.focus(selected && !selected.includes("\n") ? selected : undefined);
      }),
      // The three the row menu runs, each handed the very element the provider made the row
      // out of — what a `view/item/context` command is given, here as in VSCode. A file row
      // opens the file because its click expands it instead, there being matches under it.
      commands.registerCommand(OPEN_FILE, (node: Node) =>
        window.showTextDocument(uriOf(pathOf(node))),
      ),
      // A file is worth its path and a match the line it found, which is the one thing on
      // either row that is of any use outside the page.
      commands.registerCommand(COPY, (node: Node) => {
        const text = "result" in node ? node.result.path : node.match.text;
        void vscode.env.clipboard.writeText(text);
      }),
      commands.registerCommand(DISMISS, (node: Node) => {
        dismissed.add(keyOf(node));
        changed.fire();
      }),
      // Where a list of places lands, references being the gesture that makes one: this view
      // is already the shape of that answer, down to the rows and the command under them. The
      // sidebar is opened onto it, a result set the reader cannot see being no answer at all.
      codelet.window.registerLocationsView((title, locations) => {
        void (async () => {
          const results = await resultsOf(locations);
          const total = results.reduce((count, { matches }) => count + matches.length, 0);
          dismissed.clear();
          showing = { title, results };
          view.message = `${title} — ${plural(total, "result")}`;
          changed.fire();
          void commands.executeCommand(`workbench.view.extension.${CONTAINER}`);
        })();
      }),
      workspace.onDidChangeTextDocument(() => void refresh()),
    );
    // Results outlive the files they came from otherwise: a delete leaves no document behind
    // for the event above to carry. `**/*` rather than a narrower pattern because a recursive
    // delete is reported as the directory, which a pattern naming files would not match.
    const watcher = workspace.createFileSystemWatcher("**/*", true, true);
    context.subscriptions.push(
      watcher,
      watcher.onDidDelete(() => void refresh()),
    );
    // The one gesture that takes the view back from a list handed over: what the reader typed
    // is what they want listed, and a list is one answer to one question they have moved on from.
    if (filter) {
      context.subscriptions.push(
        filter.onDidChange(() => {
          showing = undefined;
          uris.clear();
          void refresh();
        }),
      );
    }
  },
});
