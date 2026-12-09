import type { Workspace } from "../../workbench/workspace.ts";
import type { Event } from "../api/disposable.ts";
import type { ProviderResult } from "../api/types.ts";

/** A namespace call answers a promise, so a synchronous throw has to reject rather than throw. */
export function promised<T>(value: () => T): Promise<T> {
  return new Promise((resolve) => resolve(value()));
}

/**
 * The members of an object a *producer* writes, turned into accessors so that writing one
 * repaints. VSCode's workbench watches the objects it handed over and this is the same promise
 * kept the same way — a provider assigns `group.resourceStates` and the pane redraws, with no
 * second call to remember.
 *
 * Equal is nothing, which is what keeps a provider polling a server from repainting a pane per
 * tick: the comparison is identity, so an array rebuilt with the same rows in it is still a
 * change and a `count` re-assigned to the number it held is not.
 *
 * Here rather than beside either registry that uses one ({@link ../host.ts}: the source controls
 * and the ports): both are a list one extension writes into and another draws, so the helper is
 * theirs jointly and neither registry reaches into the other's file for it.
 */
export function watched<T extends object>(
  target: T,
  keys: readonly (keyof T)[],
  changed: () => void,
): T {
  for (const key of keys) {
    let held = target[key];
    Object.defineProperty(target, key, {
      enumerable: true,
      get: () => held,
      set: (value: T[keyof T]) => {
        if (value === held) return;
        held = value;
        changed();
      },
    });
  }
  return target;
}

/** The page's own clipboard for `env.clipboard`, and the rejection where a browser gives the
 * page none — which is what the two calls over it have to say something about either way. */
export const clipboard = () =>
  promised(() => {
    const held = globalThis.navigator?.clipboard;
    if (!held) throw new Error("this browser gives the page no clipboard");
    return held;
  });

/**
 * Somebody else's event, subscribed to through rather than handed on. Both of the arguments
 * behind the listener go with it, and the call stays on the object that declared it — a
 * `Pseudoterminal` written as a class is one whose `onDidWrite` is a method.
 */
export function forwarded<T>(owner: object, event?: Event<T>): Event<T> | undefined {
  return (
    event &&
    ((listener, thisArgs, disposables) => event.call(owner, listener, thisArgs, disposables))
  );
}

/** A `ProviderResult` that has not been answered yet, which is the one kind to await. */
export function isThenable<T>(
  value: ProviderResult<T>,
): value is PromiseLike<T | undefined | null> {
  return typeof (value as PromiseLike<T> | undefined)?.then === "function";
}

/** Paths carry a leading slash and a name inside the tree is written without one. */
export const relative = (path: string) => (path.startsWith("/") ? path.slice(1) : path);

/**
 * Something that happened in one tree. Everything about a file is one of these once a workbench
 * can be holding more than one ({@link ../workbench/workspace.ts}): what an extension pinned
 * home hears must not include a visitor's keystrokes, and what one in the tree showing hears
 * must not include a push into the tree behind it.
 */
export interface Happened<T> {
  /** The workspace id, `""` being the reader's own. */
  workspace: string;
  value: T;
}

/** That event as an extension in one tree sees it: the others are not filtered, they are not
 * there. */
export const inWorkspace =
  <T>(event: Event<Happened<T>>, tree: () => Workspace): Event<T> =>
  (listener, thisArgs, disposables) =>
    event(
      ({ workspace, value }) => {
        if (workspace === tree().id) listener.call(thisArgs, value);
      },
      undefined,
      disposables,
    );

/** What a provider failed with, as it said it. Anything thrown is something, so none is empty. */
export const reasonOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)) || "could not be opened";
