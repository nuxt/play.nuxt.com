import type { CancellationToken } from "./languages.ts";
import type { Pseudoterminal } from "./terminal.ts";
import type { ProviderResult, WorkspaceFolder } from "./types.ts";

/**
 * What kind of task this is and whatever that kind needs to tell one of its own from another —
 * VSCode's own shape, JSON all the way down. `type` is what a provider is registered for and
 * the whole of what a {@link TaskFilter} reads.
 */
export interface TaskDefinition {
  readonly type: string;
  [name: string]: any;
}

/**
 * Whose task it is. One tree here, so `Workspace` and the folder it stands for are the same
 * answer said two ways, and `Global` is a task belonging to no tree at all.
 */
export const TaskScope = {
  Global: 1,
  Workspace: 2,
} as const;
export type TaskScope = (typeof TaskScope)[keyof typeof TaskScope];

/**
 * What a task is _for_, as VSCode's own four. Nothing here runs a group — there is no "Run Build
 * Task" and no `tasks.json` to name a default in — so a group is what one extension says about a
 * task and another reads off it, which is also why `isDefault` is never anything else.
 */
export class TaskGroup {
  static readonly Clean = new TaskGroup("clean");
  static readonly Build = new TaskGroup("build");
  static readonly Rebuild = new TaskGroup("rebuild");
  static readonly Test = new TaskGroup("test");
  /** VSCode's own is a reader's `tasks.json` naming one task of the group the default. There is
   * no such file here, so this is `undefined` — which is VSCode's answer for a group nobody
   * named a default in, rather than a gap. */
  readonly isDefault: boolean | undefined;
  /** Private as VSCode's is: a group is one of the four above and never a fifth. */
  private constructor(readonly id: string) {}
}

/**
 * What running a task means: a callback handing back the terminal it will run in, and the one
 * of VSCode's three executions codelet can answer. The other two — a shell command line and a
 * program with arguments — name something to spawn, and there is nothing in a page to spawn
 * either with; VSCode says the same of itself in the web, where `executeTask` throws for both
 * and only this one runs.
 *
 * The callback is asked once per {@link TaskExecution}, with the definition the task was made
 * with. Nothing should run before {@link Pseudoterminal.open}, as in VSCode: the tab exists by
 * then and its writes have somewhere to land. `onDidClose` is the task ending, and the code it
 * carries is that terminal's exit status rather than a process's — which is why the two events
 * about a process are not here ({@link ../../../.agents/extensions/host.md}).
 *
 * A pty that writes `OSC 633 ; D` — VSCode's own shell-integration report for a command that
 * finished — ends the task there instead, without ending the terminal. That is the one way a
 * task outlives nothing and its tab outlives it, which is what a reader wants of a build log,
 * and the only thing the host reads out of a terminal's bytes.
 */
export class CustomExecution {
  constructor(
    public callback: (resolvedDefinition: TaskDefinition) => PromiseLike<Pseudoterminal>,
  ) {}
}

/**
 * Something to run, as VSCode's own class. Three of its members are left out rather than
 * narrowed, all three for one reason — they ask the workbench to do something codelet will not:
 * `problemMatchers` names matchers nothing here parses output against, `runOptions` is about
 * re-running from a UI that does not exist, and `presentationOptions` is a panel this workbench
 * has one move for, which is the one it makes ({@link ../host.ts}).
 *
 * What is left is what a task _is_ — which the host is only the pipe for: one extension writes
 * it, another reads it off `fetchTasks`, and codelet reads `definition`, `name` and `execution`
 * and nothing else.
 */
export class Task {
  /** A second line under the name wherever one is drawn. */
  detail?: string;
  /** The provider's claim about its own task rather than anything codelet does with it: a
   * watch task and a one-shot are the same terminal here. */
  isBackground = false;
  group?: TaskGroup;
  constructor(
    public definition: TaskDefinition,
    /** VSCode's own type is wider by an `undefined`, its deprecated constructor taking no scope
     * at all; this one is the constructor that does. */
    public readonly scope: TaskScope | WorkspaceFolder | undefined,
    public name: string,
    /** Who it came from — `npm`, `gulp` — for a list showing two extensions' tasks at once. */
    public source: string,
    public execution?: CustomExecution,
  ) {}
}

/**
 * What answers `fetchTasks`, registered for one `type`. VSCode's exact interface, `resolveTask`
 * included: it is never called here — it exists to fill in a task read out of a `tasks.json`,
 * and there is no such file — but an interface short of it would be a provider VSCode would not
 * take, which is the one thing the subset rule refuses.
 */
export interface TaskProvider<T extends Task = Task> {
  provideTasks(token: CancellationToken): ProviderResult<T[]>;
  resolveTask(task: T, token: CancellationToken): ProviderResult<T>;
}

/** A task that is running, and the way to stop it: `terminate` closes the terminal it is in,
 * which is the same end the reader closing that tab is. */
export interface TaskExecution {
  task: Task;
  terminate(): void;
}

export interface TaskStartEvent {
  readonly execution: TaskExecution;
}

export interface TaskEndEvent {
  readonly execution: TaskExecution;
}

/**
 * Which tasks to fetch. VSCode's `version` is left out: it is the version of the `tasks.json`
 * schema a task was read out of, and every task here came from a provider.
 */
export interface TaskFilter {
  type?: string;
}
