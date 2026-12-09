/** Anything an extension can hand back to be torn down later. VSCode's exact shape. */
export class Disposable {
  static from(...disposableLikes: { dispose: () => any }[]): Disposable {
    return new Disposable(() => {
      for (const item of disposableLikes) item.dispose();
    });
  }

  constructor(public dispose: () => any) {}
}

/**
 * A subscribable, as VSCode declares it: calling the event *is* subscribing, and the
 * `Disposable` it answers with unsubscribes.
 */
export interface Event<T> {
  (listener: (e: T) => any, thisArgs?: any, disposables?: Disposable[]): Disposable;
}

/** State lives in the constructor's closure: a `#private` field would brand the class. */
export class EventEmitter<T> {
  event: Event<T>;
  fire: (data: T) => void;
  dispose: () => void;

  constructor() {
    const listeners = new Set<(e: T) => any>();
    this.event = (listener, thisArgs, disposables) => {
      const bound = thisArgs ? listener.bind(thisArgs) : listener;
      listeners.add(bound);
      const disposable = new Disposable(() => listeners.delete(bound));
      disposables?.push(disposable);
      return disposable;
    };
    this.fire = (data) => {
      for (const listener of listeners) listener(data);
    };
    this.dispose = () => listeners.clear();
  }
}
