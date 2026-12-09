/**
 * Where the server is, as far as this module is concerned. A worker, a WebSocket relay, an
 * object in a page for a test — whole JSON messages either way, so `Content-Length` framing,
 * which is a stream's problem, never arises.
 */
export interface Channel {
  send(message: unknown): void;
  /** Returns an unsubscribe, when the channel has one to give. */
  onMessage(handler: (message: any) => void): (() => void) | void;
  /**
   * The channel died — a worker that failed to load, a socket that closed. Optional, and a
   * channel without one is a client that waits on an answer nobody is coming to give.
   */
  onError?(handler: (error: unknown) => void): (() => void) | void;
  /** Torn down with the client: closing a socket, terminating a worker. */
  dispose?(): void;
}

/** JSON-RPC's own, and the only two this client can produce. */
const METHOD_NOT_FOUND = -32_601;
const DISPOSED = -32_003;

export interface Rpc {
  /**
   * An aborted `signal` sends `$/cancelRequest` and nothing else: the server still answers,
   * with a result or with an error, and either settles what is waiting here.
   */
  request<T = unknown>(method: string, params?: unknown, signal?: AbortSignal): Promise<T>;
  notify(method: string, params?: unknown): void;
  /** One handler per method, replacing any before it. */
  onNotification(method: string, handler: (params: any) => void): void;
  /**
   * The same for a request the server sends *here*, which is a notification that has to be
   * answered — a server left waiting on one hangs. What the handler returns is the result,
   * and `undefined` is `null`: nothing this client is asked has an answer with a shape.
   */
  onRequest(method: string, handler: (params: any) => unknown): void;
  /** The channel died: what was waiting has been rejected, and nothing more can be sent. */
  onError(handler: (error: unknown) => void): void;
  dispose(): void;
}

/**
 * The request-id correlator and the notification dispatcher, which is all a JSON-RPC client
 * is once framing is somebody else's. A request the server sends *here* is answered by
 * whatever `onRequest` registered for it and "method not found" otherwise — nothing in this
 * client registers capabilities or holds settings, and a request left unanswered would hang
 * the server rather than tell it so.
 */
export function connect(channel: Channel): Rpc {
  const pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  const handlers = new Map<string, (params: any) => void>();
  const answering = new Map<string, (params: any) => unknown>();
  let nextId = 0;
  let live = true;
  let disposed = false;
  let failed: ((error: unknown) => void) | undefined;

  const send = (message: object) => {
    if (live) channel.send({ jsonrpc: "2.0", ...message });
  };

  /** Nothing will answer these now, and a promise nobody settles is a leak with a stack. */
  const stop = (message: string) => {
    live = false;
    for (const settle of pending.values()) {
      settle.reject(Object.assign(new Error(message), { code: DISPOSED }));
    }
    pending.clear();
  };

  const unsubscribe = channel.onMessage((message) => {
    if (!message || typeof message !== "object") return;
    const { id, method } = message as { id?: number; method?: string };
    if (method !== undefined) {
      // A request rather than a notification when it carries an id. One nothing registered
      // for is answered "method not found" rather than left: a server waiting on a reply
      // that never comes hangs where one told no goes on.
      if (id === undefined) handlers.get(method)?.(message.params);
      else {
        const answer = answering.get(method);
        if (answer) send({ id, result: answer(message.params) ?? null });
        else send({ id, error: { code: METHOD_NOT_FOUND, message: `${method} is not handled` } });
      }
      return;
    }
    if (id === undefined) return;
    const settle = pending.get(id);
    if (!settle) return;
    pending.delete(id);
    if (message.error) settle.reject(new Error(message.error.message ?? "request failed"));
    else settle.resolve(message.result);
  });

  // A dead channel is every pending request answered at once, since none of them can be
  // answered any other way, and the client told so — it is the only one that can say what a
  // server going away means to what it registered.
  const unsubscribeError = channel.onError?.((error) => {
    stop("the language server stopped");
    failed?.(error);
  });

  return {
    request(method, params, signal) {
      if (!live) return Promise.reject(new Error("the language client is disposed"));
      const id = nextId++;
      signal?.addEventListener("abort", () => {
        if (pending.has(id)) send({ method: "$/cancelRequest", params: { id } });
      });
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        send({ id, method, params });
      });
    },
    notify: (method, params) => send({ method, params }),
    onNotification: (method, handler) => handlers.set(method, handler),
    onRequest: (method, handler) => answering.set(method, handler),
    onError: (handler) => {
      failed = handler;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop("the language client is disposed");
      handlers.clear();
      answering.clear();
      failed = undefined;
      unsubscribe?.();
      unsubscribeError?.();
      channel.dispose?.();
    },
  };
}
