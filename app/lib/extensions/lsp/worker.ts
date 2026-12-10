import type { Channel } from "./rpc.ts";

/**
 * A server as a worker, from source rather than a file: a bundler has nothing to resolve and no
 * `new URL(…, import.meta.url)` to understand. What the source imports is written where nothing
 * can rewrite it — a string, made when a client starts, of a URL a CDN answers as a module.
 */
export function worker(source: string): Channel {
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const worker = new Worker(url, { type: "module" });

  return {
    send: (message) => worker.postMessage(message),
    onMessage: (handler) => {
      const listener = (event: MessageEvent) => handler(event.data);
      worker.addEventListener("message", listener);
      return () => worker.removeEventListener("message", listener);
    },
    // A module that would not load — the CDN unreachable, a policy that blocks it — and
    // anything thrown after, both of which arrive here and nowhere else.
    onError: (handler) => {
      const listener = (event: ErrorEvent) => handler(event.error ?? event.message);
      worker.addEventListener("error", listener);
      return () => worker.removeEventListener("error", listener);
    },
    dispose: () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    },
  };
}
