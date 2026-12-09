/**
 * Every version of anything this package loads at runtime, in one place.
 *
 * **Pinned, so a release of somebody else's package never changes what a page already deployed
 * loads.** That is the reason for all of them and it is said once here rather than sixteen times
 * beside them; a pin below carries a note only where there is something else to know about it.
 *
 * Nothing here is bundled. Every one of these numbers ends up in a URL — a module a worker
 * imports, a wasm the page fetches, an asset beside it — so this file is the whole of what a bump
 * touches, and `apps/cdn` reads it too, its mirror being these packages at these versions
 * (../.agents/cdn.md). Which of them the mirror carries is `apps/cdn`'s own to say: that is a
 * decision about a deployment, where this is a decision about a version.
 *
 * **Bare versions, and the name is the call site's.** Two reasons rather than taste. Every option
 * bag that takes a `version` takes a bare one, so a default has to be the same shape as the
 * override that replaces it; and three of these are not the version of a package at all but of
 * what one carries, which has no name to put in front of it.
 *
 * **It imports nothing and must go on importing nothing.** `apps/cdn/modules.ts` reaches it across
 * the workspace by relative path and is run by node's own type stripping, which resolves no
 * `paths`, no extensions and no `import type` off anywhere else.
 */

/** The compiler behind `codelet/extensions/lsp/typescript`, and its `lib.*.d.ts` beside it. */
export const TYPESCRIPT = "6.0.3";

/** VSCode's own language services, one per entry under `codelet/extensions/lsp`. */
export const CSS_LANGUAGESERVICE = "6.3.10";
export const HTML_LANGUAGESERVICE = "5.6.2";
export const JSON_LANGUAGESERVICE = "5.7.2";

/**
 * 0.5.0 is not a version that can be pinned to: it default-imports `vscode-uri`, whose ESM build
 * has no default export, so a browser refuses the module before it runs a line of it. That is also
 * the release hover arrives in, which is why there is none.
 */
export const MARKDOWN_LANGUAGESERVICE = "0.4.0";

/** The two the markdown worker imports beside it: its token stream, and its URIs. */
export const MARKDOWN_IT = "14.1.0";
export const VSCODE_URI = "3.1.0";

/**
 * `vscode-markdown-languageservice` imports `vscode-languageserver` — the Node server package —
 * for three things it could have taken from anywhere: `DiagnosticSeverity`, `Emitter`,
 * `CancellationTokenSource`. Unaliased, a CDN resolves that to the current 10.x, whose protocol
 * build it cannot compile; the import 500s, the worker's module graph never loads, and the client
 * is unavailable before it has said anything. The protocol package is where all three come from
 * anyway and is written for a browser, so it is asked for them directly, at the release the
 * service is built against — which is what this number is, and why it moves with the one above it
 * rather than with the protocol's own releases.
 */
export const LANGUAGESERVER_PROTOCOL = "3.17.5";

/** The document the four language servers are all written against (`lsp/serve.ts`). */
export const LANGUAGESERVER_TEXTDOCUMENT = "1.0.12";

/** The engine behind `node` on a page with no machine, and the type stripper in front of it. */
export const QUICKJS_WASI = "3.3.1";
export const SUCRASE = "3.35.1";

/** The shell itself, whatever the page is. `uname -r` answers with this. */
export const JUST_BASH = "3.2.0";

/** StackBlitz's SDK, and the machine `node` and the package managers are processes on. */
export const WEBCONTAINER_API = "1.6.4";

/** The terminal, and the two addons `codelet/extensions/terminal` mounts on it. */
export const XTERM = "6.0.0";
export const XTERM_FIT = "0.11.0";
export const XTERM_WEB_LINKS = "0.12.0";

/** The markdown renderer behind the preview, and the wasm fetched from beside it. */
export const MD4X = "0.0.25";

/**
 * pi, which is the agent `codelet/extensions/pi-agent` is a port for. Both of its packages move
 * together — they are one repository and one version — so there is one number here.
 */
export const PI = "0.84.1";

/**
 * php-wasm, which is `php-cli-wasm` and a `php-wasm-<extension>` per extension a host asks for,
 * all published together at one version — and **which of the six interpreters in them**: the
 * asset fetched is `php${PHP}-cli-web.mjs` and the wasm beside it, so the two are a pair and move
 * together or neither does. `PHP` is not a package version and there is nothing to install at it.
 */
export const PHP_WASM = "0.1.0";
export const PHP = "8.4";

/**
 * pyodide, and **the CPython in it**, the same pairing once more: `python -V` has to answer
 * without booting six megabytes to find out. Neither is an npm version — `PYODIDE` is the tag of a
 * distribution, `v` and all, and `PYTHON` is only what it reports — so neither is a thing the
 * mirror could hold or a `pnpm install` could check.
 */
export const PYODIDE = "v314.0.3";
export const PYTHON = "3.14.0";
