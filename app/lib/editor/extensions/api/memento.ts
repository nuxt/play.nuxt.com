import type { SettingsStore } from "../../workbench/settings.ts";
import type { Workspace } from "../../workbench/workspace.ts";
import { type Event, EventEmitter } from "./disposable.ts";

/**
 * How an extension was started. codelet has one way — handed to a workbench, or installed into
 * one that is running — so `Production` is what every extension here reads, which is what
 * VSCode for the Web answers too: the other two are a `--extensionDevelopmentPath` and a test
 * host, and a page is launched with neither.
 *
 * An object rather than a TypeScript `enum`, as {@link ./configuration.ts | ConfigurationTarget}
 * is: an enum is nominal, so VSCode's own would satisfy neither side.
 */
export const ExtensionMode = { Production: 1, Development: 2, Test: 3 } as const;

export type ExtensionMode = (typeof ExtensionMode)[keyof typeof ExtensionMode];

/**
 * A bag of keys an extension keeps between reloads — VSCode's own, and the first thing a great
 * many extensions do with their context. Values are JSON, that being what a store holds.
 */
export interface Memento {
  keys(): readonly string[];
  get<T>(key: string): T | undefined;
  get<T>(key: string, defaultValue: T): T;
  /** `undefined` takes the key out, as VSCode's does. */
  update(key: string, value: unknown): PromiseLike<void>;
}

/** Which secret was stored or deleted. */
export interface SecretStorageChangeEvent {
  readonly key: string;
}

/**
 * Somewhere to put what a reader would not want written down in the clear — a token they typed,
 * a key an extension was handed. VSCode's own interface, kept for as long as the page lives
 * ({@link ExtensionState.secrets}).
 */
export interface SecretStorage {
  keys(): PromiseLike<string[]>;
  get(key: string): PromiseLike<string | undefined>;
  store(key: string, value: string): PromiseLike<void>;
  delete(key: string): PromiseLike<void>;
  readonly onDidChange: Event<SecretStorageChangeEvent>;
}

/** The reader's own tree, which is the one workspace with an identity a reload can match. */
const HOME = "";

/** One extension's keys under one scope, as a store holds them. */
type Bag = Record<string, unknown>;

/**
 * Every extension's `globalState`, `workspaceState` and `secrets`, one per host — the same
 * shape as {@link ./configuration.ts | Settings} and over the same seam: a
 * {@link SettingsStore} the workbench holds, `localStorage` unless a host keeps things
 * somewhere of its own.
 *
 * The document is one bag per scope, `global:<extension>` and `workspace:<tree>:<extension>`,
 * and it is read on the first question rather than at construction — the host is built during
 * a server render too, and nothing there asks one.
 *
 * It outlives an activation: an extension stopped from the Extensions view and started again
 * reads what it wrote, a `globalState` a click emptied being one nothing could be written
 * against.
 */
export class ExtensionState {
  #store: SettingsStore | undefined;
  #held: Record<string, Bag> | undefined;
  /** Scopes with no identity across reloads, kept for as long as the page lives. */
  #page: Record<string, Bag> = {};
  #secrets = new Map<
    string,
    { held: Map<string, string>; change: EventEmitter<SecretStorageChangeEvent> }
  >();
  constructor(store?: SettingsStore) {
    this.#store = store;
  }

  globalState(extension: string): Memento {
    return this.#memento(() => ({ at: `global:${extension}`, durable: true }));
  }

  /**
   * The same, per tree and read per call — which tree an extension is in changes under it when
   * a workspace opens over the reader's own ({@link ../../workbench/workspace.ts}).
   *
   * Only the reader's own is written down. A tree an extension opened is `w1` in this page and
   * somebody else's `w1` in the next, so handing a reload what the last one wrote there would
   * be handing it a stranger's state; that one lives as long as the page does.
   */
  workspaceState(extension: string, tree: () => Workspace): Memento {
    return this.#memento(() => {
      const { id } = tree();
      return { at: `workspace:${id}:${extension}`, durable: id === HOME };
    });
  }


  /**
   * `context.secrets`, per extension, for as long as the page lives: a page cannot encrypt a
   * secret at rest on its own, and `localStorage` would leave it in the clear. (codelet's sealed
   * store, under a browser key or a passkey, is not copied: no playground extension keeps one.)
   */
  secrets(extension: string): SecretStorage {
    const { held, change } = this.#bagOf(extension);
    return {
      keys: async () => [...held.keys()],
      get: async (key) => held.get(key),
      store: async (key, value) => {
        held.set(key, value);
        change.fire({ key });
      },
      delete: async (key) => {
        held.delete(key);
        change.fire({ key });
      },
      onDidChange: change.event,
    };
  }

  dispose(): void {
    for (const { change } of this.#secrets.values()) change.dispose();
    this.#secrets.clear();
  }

  #bagOf(extension: string) {
    let bag = this.#secrets.get(extension);
    if (!bag) this.#secrets.set(extension, (bag = { held: new Map(), change: new EventEmitter() }));
    return bag;
  }

  #memento(scope: () => { at: string; durable: boolean }): Memento {
    const get = <T>(key: string, fallback?: T): T | undefined => {
      const held = this.#bag(scope())[key];
      return (held === undefined ? fallback : held) as T | undefined;
    };
    return {
      // One implementation behind both of VSCode's overloads, as `WorkspaceConfiguration`'s is.
      get: get as Memento["get"],
      keys: () => Object.keys(this.#bag(scope())),
      update: async (key, value) => {
        const at = scope();
        const bag = this.#bag(at);
        if (value === undefined) delete bag[key];
        else bag[key] = value;
        if (at.durable) this.#save(at.at);
      },
    };
  }

  #bag({ at, durable }: { at: string; durable: boolean }): Bag {
    const held = durable ? this.#read() : this.#page;
    return (held[at] ??= {});
  }

  #read(): Record<string, Bag> {
    this.#held ??= { ...(this.#store?.read() as Record<string, Bag> | undefined) };
    return this.#held;
  }

  /** The document again with this scope's bag in it, over whatever the store holds now: two
   * tabs of one origin write one document, and neither has anything to say about the other's
   * scopes. */
  #save(at: string): void {
    if (!this.#store) return;
    const document = { ...(this.#store.read() as Record<string, Bag> | undefined) };
    document[at] = this.#read()[at]!;
    this.#held = document;
    this.#store.write(document);
  }
}
