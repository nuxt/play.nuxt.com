import type { SettingsStore } from "../../workbench/settings.ts";
import { type Event, EventEmitter } from "./disposable.ts";

/**
 * Which layer a write lands in. One tree and one reader, so `Global` is the whole of it and the
 * other two are taken and never read — an extension written against VSCode says
 * `ConfigurationTarget.Workspace` and lands in the one layer there is, the way it names a
 * `ViewColumn` and lands in the group the reader is in. An object rather than a TypeScript `enum`,
 * as `ViewColumn` is: an enum is nominal, so VSCode's own would satisfy neither side.
 */
export const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 } as const;

export type ConfigurationTarget = (typeof ConfigurationTarget)[keyof typeof ConfigurationTarget];

/**
 * `contributes.configuration`, in VSCode's own shape: what an extension's settings are called,
 * what they mean and what they are when nobody has said. A manifest may carry one block or an
 * array of them, as VSCode's may.
 *
 * `properties` is keyed by the full dotted name — `markdown.preview.theme` rather than
 * `preview.theme` under a `markdown` title — and `default` is the only member codelet reads:
 * the rest is what a settings editor would draw, and there is none here.
 */
export interface ConfigurationContribution {
  title?: string;
  properties?: Record<
    string,
    { type?: string | string[]; default?: unknown; description?: string }
  >;
}

/** VSCode's own, over the two layers there are: what a manifest declared and what was written. */
export interface WorkspaceConfiguration {
  get<T>(section: string): T | undefined;
  get<T>(section: string, defaultValue: T): T;
  has(section: string): boolean;
  inspect<T>(section: string): { key: string; defaultValue?: T; globalValue?: T } | undefined;
  /**
   * Write it, or — `undefined` — give it back to whatever the manifests say it is. Reaches the
   * host's own {@link SettingsStore} and fires {@link ConfigurationChangeEvent} for the key.
   */
  update(
    section: string,
    value: unknown,
    configurationTarget?: ConfigurationTarget | boolean,
  ): PromiseLike<void>;
}

export interface ConfigurationChangeEvent {
  /** Whether that key, or anything under it, is part of what just changed. */
  affectsConfiguration(section: string): boolean;
}

/**
 * The two layers `workspace.getConfiguration` reads, and the one it writes: every manifest's
 * declared defaults underneath, and whatever the reader's {@link SettingsStore} holds over
 * them. One per host, the settings being the window's rather than a tree's.
 *
 * Keys are flat and dotted throughout — a section is a prefix and nothing more, so
 * `getConfiguration("markdown").get("preview.theme")` and
 * `getConfiguration().get("markdown.preview.theme")` are one key, which is what lets a store be
 * a plain record a host can read at a glance.
 *
 * The store is read on the first question rather than at construction: this is built with the
 * host, which a server renders through, and nothing there asks a settings question.
 */
export class Settings {
  #store: SettingsStore | undefined;
  #defaults = new Map<string, unknown>();
  #values: Record<string, unknown> | undefined;
  #unwatch: (() => void) | undefined;
  #change = new EventEmitter<ConfigurationChangeEvent>();

  /** Fires with what moved, whether an extension wrote it or the store said somebody else did. */
  readonly onDidChange: Event<ConfigurationChangeEvent> = this.#change.event;

  constructor(store?: SettingsStore) {
    this.#store = store;
  }

  /**
   * One manifest's defaults, and the way to take them away again when its extension is
   * uninstalled. First declaration wins, as it does for a command: a key two manifests declare
   * means what the first of them said, and the second takes nothing away with it.
   */
  declare(configuration: ConfigurationContribution | ConfigurationContribution[]): () => void {
    const mine: string[] = [];
    for (const block of Array.isArray(configuration) ? configuration : [configuration]) {
      for (const [key, schema] of Object.entries(block.properties ?? {})) {
        if (this.#defaults.has(key)) continue;
        this.#defaults.set(key, schema.default);
        mine.push(key);
      }
    }
    return () => {
      for (const key of mine) this.#defaults.delete(key);
    };
  }

  configuration(section?: string): WorkspaceConfiguration {
    const full = (key: string) => (section ? `${section}.${key}` : key);
    const get = <T>(key: string, fallback?: T): T | undefined => {
      const at = full(key);
      const values = this.#read();
      if (at in values) return values[at] as T;
      // A declared default of `undefined` is a key that is known and unset, so the caller's
      // own fallback is still the answer — which is what VSCode does with one too.
      return (this.#defaults.get(at) as T | undefined) ?? fallback;
    };
    return {
      // One implementation behind both of VSCode's overloads: what a caller passed a default
      // to answers one, and the declaration is what says so.
      get: get as WorkspaceConfiguration["get"],
      has: (key) => full(key) in this.#read() || this.#defaults.has(full(key)),
      inspect: <T>(key: string) => {
        const at = full(key);
        const values = this.#read();
        return {
          key: at,
          defaultValue: this.#defaults.get(at) as T | undefined,
          globalValue: (at in values ? values[at] : undefined) as T | undefined,
        };
      },
      update: async (key, value) => {
        const at = full(key);
        const values = this.#read();
        if (value === undefined) delete values[at];
        else values[at] = value;
        this.#store?.write({ ...values });
        this.#change.fire(affecting([at]));
      },
    };
  }

  dispose(): void {
    this.#unwatch?.();
    this.#unwatch = undefined;
    this.#change.dispose();
  }

  /** The written layer, read once and held — and the subscription to whoever else writes it,
   * taken out here so nothing is listened to in a render that never asks a question. */
  #read(): Record<string, unknown> {
    if (this.#values) return this.#values;
    this.#values = { ...this.#store?.read() };
    this.#unwatch = this.#store?.watch?.(() => this.#reread());
    return this.#values;
  }

  /** Somebody else wrote the store. What actually moved is what fires: a store that reports
   * its own writes back is a comparison of two equal documents and no event. */
  #reread(): void {
    const before = this.#values ?? {};
    const after = { ...this.#store?.read() };
    const moved = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
      (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
    );
    this.#values = after;
    if (moved.length) this.#change.fire(affecting(moved));
  }
}

/**
 * What changed, as VSCode's event reads it: a key is affected by its own change, by a change to
 * anything under it, and by a change to the section it is in — `editor.tabSize` moves for
 * whoever asked about `editor`, and whoever asked about `editor.tabSize` moves when `editor`
 * itself was replaced.
 */
const affecting = (keys: readonly string[]): ConfigurationChangeEvent => ({
  affectsConfiguration: (section) =>
    keys.some(
      (key) => key === section || key.startsWith(`${section}.`) || section.startsWith(`${key}.`),
    ),
});
