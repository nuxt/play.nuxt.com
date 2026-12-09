// Contributed menu items (a manifest's `menus`) as Nuxt UI menu groups: a new group wherever
// the manifest's `group` changes, and a submenu for an item that holds items.
import type { ContextMenuItem } from "@nuxt/ui";
import type { TitleAction } from "../../extensions/host/menus.ts";

export function menuGroups(
  actions: readonly TitleAction[],
  run: (command: string) => void,
): ContextMenuItem[][] {
  const groups: ContextMenuItem[][] = [];
  let group: string | undefined;
  for (const [at, action] of actions.entries()) {
    if (at === 0 || action.group !== group) groups.push([]);
    group = action.group;
    groups.at(-1)!.push(menuItem(action, run));
  }
  return groups;
}

function menuItem(action: TitleAction, run: (command: string) => void): ContextMenuItem {
  if (action.items) return { label: action.title, children: menuGroups(action.items, run) };
  return {
    label: action.title,
    type: action.toggled === undefined ? undefined : "checkbox",
    checked: action.toggled,
    onSelect: () => (action.run ? action.run() : run(action.command!)),
  };
}
