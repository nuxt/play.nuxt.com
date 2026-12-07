# How the playground works

These notes are for maintainers. They cover how each part of the playground works, the snapshot build and its cache, the Vivari fixes this repository vendors and the upstream pull requests they wait on, the deployment, and known issues.

## Architecture

- `starters/`: Nuxt's official minimal starters, each with one change:
  `devtools: { enabled: false }` (DevTools cost ~1.5 s per cold start; users can turn it back on).
  `v4` (`gh:nuxt/starter#v4`) is the default; `v5` (`gh:nuxt/starter#v5-nightly`) runs Nuxt 5
  nightly (`"nuxt": "npm:nuxt-nightly@5x"`) and opens at `?nuxt=5`. A URL without `?nuxt=`,
  such as every share link made before there were two, opens on v4. `shared/starters.ts`
  lists them for the page and `POST /api/share`.
- `scripts/build-starter-snapshot.mjs`: installs a starter (`STARTER=v4`, the default, or `v5`) with pnpm inside
  Vivari's VM (headless, in Node), so the wasm32 bindings the browser needs are
  picked, shrinks the shared memory rolldown's binding asks for (1 GiB growing to
  4 GiB, of which iOS Safari fits two per tab) to 250 MiB growing to 1 GiB, and packs it with the op `vivari.restore()` reads into
  `nuxt-<starter>.vvsnap`, pruned of type declarations, source maps and package docs
  (v4: 33.2 MB, 7,306 files; v5: 17.4 MB, 2,606 files, as Nuxt 5 depends on far less). pnpm runs with the store and cache the terminal's pnpm
  uses, inside `node_modules`, and the snapshot keeps the store's index and the
  lockfile's supply-chain verdict from them, so `pnpm add` in the browser only adds
  the new package. The store's files are hard links to `node_modules/.pnpm`, which
  the snapshot cannot hold, so it carries their list (`links.json`) and the
  playground links them again after the restore; pnpm needs them when a new peer
  relinks a package (`@pinia/nuxt` relinks `nuxt`). `PRUNE=0` writes it unpruned instead; `FULL=1` also
  writes the unpruned `nuxt-<starter>-full.vvsnap`. `WARM=1` also runs `nuxt dev` once so
  `.nuxt` and Vite's cache ship in it; that measured no faster. It also writes
  the types pack, `public/types/nuxt-<starter>.json` (v4: 13.7 MB, 2.2 MB gzipped; v5: 11.1 MB, 1.8 MB): the
  declarations the pruning drops, read by TypeScript in the VM through the `.nuxt`
  tsconfigs, plus every `package.json` and pnpm's symlinks.
- `app/composables/usePlayground.ts`: boots Vivari, downloads the snapshot while
  the VM boots, restores it to `/home/user/app`, runs
  `node node_modules/nuxt/bin/nuxt.mjs dev` (no npm), points the preview at port
  3000, and times every step (also as `playground:<step>` performance marks,
  which `scripts/bench-cold-start.sh` records).
- `app/app.vue`: the Nuxt UI shell (a `UDashboardGroup` with resizable Code and
  Preview panels, styled after [nuxt.com/design.md](https://nuxt.com/design.md)): a [codelet](https://docs.codelet.sh) workbench
  (`app/workbench.ts`: file tree, tabs, search, HTML and JSON language servers),
  preview (which lists each startup step with its progress and time until
  `nuxt dev` answers, with Nuxt's loading screen at first; its navbar shows and edits the path, reloads it from the
  server, switches to a 390 px mobile width, sets the app's light, dark or system mode when it uses
  `@nuxtjs/color-mode` (alone or through Nuxt UI; `app/colormode.ts` sets the preference on the
  app's own `$colorMode`, so it keeps it with its own options, and the Service Worker keeps popped-out
  tabs on the same mode live), and opens it in a new tab, which the
  Service Worker routes back to this tab's VM; `public/preview-sw.js`, which imports the SDK's
  `sw.js`, gives that tab a page that reloads itself once a stopped `nuxt dev` is back, and
  sends a frame a preview navigates to a root path, such as Nuxt DevTools' panel at
  `/__nuxt_devtools__/client/`, to that path inside the preview, and answers an `/_ipx/` resize
  of an image over 4 megapixels (for an iPhone's memory), or one IPX fails on, with the image as it is: sharp in the
  VM decodes the whole image, about 16 bytes a pixel, and keeps that memory, so the portfolio
  template's 42-megapixel hero photos crashed the tab or failed), terminal (`app/terminal.ts`: xterm on Vivari's interactive
  `sh`, which types `nuxt dev` at start; Ctrl+C stops it, `npm i`, `pnpm add` and `nuxt add ui` run
  the real CLIs, served from `public/vendor/`), and Share (the files added, changed or
  deleted from the starter, gzipped into the URL hash, after `?nuxt=5` on Nuxt 5). The
  menu by the title switches between Nuxt 4 and Nuxt 5 nightly, with each one's exact
  version. A project that differs from its starter asks first: **Bring my changes**
  loads the other starter with them, as a share link (`package.json` takes the other
  starter's `nuxt`, `vue` and every field the visitor left as it was, and keeps what
  they added), and **Open the starter** loads the other one's own project. Either way
  the project left behind stays in its draft. The workbench's in-memory
  `FileSystem` and the VM's project directory are synced both ways in
  `usePlayground.ts`: an edit reaches the VM when the file is saved with Ctrl+S or
  Cmd+S (Vite HMR updates the preview), and its tab shows VS Code's unsaved dot until
  then; created, deleted and renamed files go right away, and the VM's own changes
  (npm, nuxt) come back through a small `fs.watch` process in the VM
  (`vivari.fs.watch` reports only the page's writes).
- `app/drafts.ts`: the draft, which brings your work back after a refresh. It holds
  what a share link holds: the files added, changed, or deleted from the starter.
  It also holds the editor's text of each unsaved file, which comes back unsaved.
  `usePlayground.ts` writes the draft to IndexedDB 400 ms after each change and
  applies it after the starter is restored. Each URL has its own draft: one for each
  starter and one per share link and starter (Nuxt 4's keep the keys they had before
  there were two). A share link therefore never shows the starter's
  draft, and the edits you make on a share link survive a refresh too. **Reset**
  deletes the draft of the current URL and reloads the page.
  `node_modules` always comes from the starter snapshot. When the `package.json` of a
  draft or a share link asks for other packages, `pnpm install --ignore-scripts` runs
  before `nuxt dev` (about 8 s for one module). The draft is a diff, so a new
  deployment's starter still reaches the files you didn't change.
- `server/utils/share.ts`: share links without a browser, for agents, made by
  `POST /api/share` and the `create_reproduction` tool of the remote MCP server at `/mcp`
  (`@nuxtjs/mcp-toolkit`, `server/mcp/tools/`). Agents find them from `public/llms.txt`,
  `GET /api/share` (the contract as JSON), and the served HTML's `<link rel="help">` and
  `<noscript>`, which is what a fetch that doesn't run the page reads. `POST /api/share`
  with `{ "files": { "app/pages/index.vue": "…", "README.md": null } }` answers `{ "url" }`.
  A link is `/#files=` and the base64url of the gzipped JSON of those files: paths inside
  the project, each with its text, or null for a starter file to delete. Nothing is stored.
  Share links, the page's and these, leave out `pnpm-lock.yaml`: once `package.json` changes it
  is the whole file, and opening the link installs from `package.json`. With `"repo"` (a
  directory's web URL, such as `https://github.com/nuxt/examples/tree/main/examples/hello-world`)
  and optionally `"ref"`, the link opens that import and `files` are what differs from it.
- Imports (`shared/imports.ts`, `server/api/import/[...path].get.ts`): the page's path
  opens a directory of a public repository as the project, in place of the starter's
  files. `/github/<owner>/<repo>/<dir>` is the default branch; `/github/<owner>/<repo>/tree/<ref>/<dir>`,
  as in GitHub's own URLs, or `?ref=`, a branch, tag or commit. `gitlab`, `codeberg` and
  `bitbucket` work the same, as does each one's host (`/github.com/…`), so a web URL opens
  with `https://` replaced by the playground's origin; a GitLab subgroup's project ends at
  its URL's `-` (`/gitlab/group/sub/project/-/tree/main/playground`). The page reads the
  files from `GET /api/import/<the same path>`, which reads the forge through
  [forges](https://forges.link) (one client for each forge's API) on the server, as the
  forges' raw file endpoints send no CORS headers. It resolves the ref to a commit and
  redirects to `?ref=<sha>` (cached a minute), whose answer never changes (cached a year
  on the CDN). On GitHub an import costs two API requests (the commit and the tree; the
  files come from `raw.githubusercontent.com`, outside the API's limit), which without a
  token is 60 an hour for the deployment: `NUXT_GITHUB_TOKEN` (no scopes) raises it to
  5,000, and a used-up limit says until when. It leaves out `node_modules`, build output
  and lockfiles, and files over 1 MB, and refuses over 2,000 files or 15 MB (refused from the
  tree's sizes before any file is read, except on GitLab, whose tree has none). The answer
  is streamed, which Vercel's 4.5 MB cap on a response leaves alone, and its CDN caches a
  streamed answer up to 20 MB. It also refuses
  a private or missing repository, ref or directory, and a directory with neither
  `nuxt.config` nor a `nuxt` dependency, each with a message that says so. The starter
  is v5 when the project's `nuxt` is 5 or its nightly (the page loads again at `?nuxt=5`),
  v4 otherwise, and `nuxt`, `vue` and `vue-router` run at the starter's versions:
  `node_modules` is the starter's, and the import's `package.json` installs on load like
  a share link's. Dependencies on the repository's workspace (`workspace:`, `link:`) go,
  `catalog:` ones install at their latest. A one-line toast counts what was changed or
  left out, and its Details (or the import's item in the menu by the title) lists them.
  A module's playground that loads the module from `../src` still fails: only its
  directory is imported. Its draft is keyed by the import's path, and Share links the
  import at the commit it loaded (`?ref=<sha>`) with `#files=` of what differs from it.
  **Bring my changes** to the other starter makes a plain share link of the project.
- `app/webmcp.ts`: [WebMCP](https://webmachinelearning.github.io/webmcp/) tools, for an agent
  driving this tab (Chrome's own agent, Playwright, agent-browser, the MCP-B relay):
  `get_status`, `read_file`, `write_files`, `open_preview`, `open_repository` (an import)
  and `create_share_link`. They
  register only where `document.modelContext` exists: Chrome and Edge in an origin trial,
  which this site has no token for yet, or Chrome started with `--enable-features=WebMCP`.
- `app/modules.ts`: the workbench's Modules view, a codelet extension with its own
  activity-bar container and a webview listing [nuxt.com/api/v1/modules](https://nuxt.com/api/v1/modules) (proxied at `/api/modules`: it sends no CORS headers)
  (search, category, icons, Official badge; without a category, official modules
  come first). Installed is read from `package.json`
  and `nuxt.config.ts`. Install runs `nuxt module add <pkg>` in the VM: Nuxt's CLI
  installs the module with pnpm (the starter's package manager) together with its
  required peers, such as Nuxt UI's `tailwindcss`, which its CSS imports, and adds it to
  `modules`; the config edit restarts `nuxt dev` with the module. Uninstall runs
  `nuxt module remove <pkg>`, and answers yes when it asks whether to remove the peers
  nothing else uses, so it undoes Install. A toast (Nuxt UI's `toast.promise`) follows
  each one through the CLI's steps and Nuxt's restart, read off the terminal, then says
  what was installed and how long the restart took, or why it failed.
- `app/pages.ts`: the workbench's Pages view, built like Modules: each route with the
  file under `pages/` it comes from, nested routes indented. The routes are Nuxt's own,
  read from the module nuxt dev's Vite serves for its router (`#build/routes`), so file
  names, route groups and `definePageMeta`'s `path` and `alias` come out as Nuxt makes
  them, on Nuxt 4 and 5. It reads them again when a page is added, renamed,
  deleted or saved. vue-router's matcher, built from them, marks the route the preview is
  on and fills a dynamic route's params: a click opens the file and, for a route without
  required params, shows it in the preview; the arrow on a dynamic route asks for its
  params, and Enter opens it. Its activity-bar icon is Lucide's signpost, which
  `patches/codelet@0.2.0.patch` adds to codelet's icon set (an activity-bar container
  takes only the name of one of codelet's own icons).
- `app/lsp/`: the editor's Vue language server, [Volar](https://github.com/vuejs/language-tools)
  (`@vue/language-service`, what vue-tsc and the VS Code extension run) in a worker
  (`vue.worker.ts`, 1.7 MB gzipped, mostly TypeScript), spoken to over LSP by
  codelet's `lsp()` client (`vue.ts`). It type-checks scripts and templates with
  Nuxt's auto-imports, components and route types: it reads `.nuxt` and the
  project from the VM, the starter's declarations from the types pack, and the
  packages `pnpm add` installs later from the VM's `node_modules`. The VM's watcher
  reports what changes in `.nuxt` and `node_modules`. It sees the project at
  `/project` (`root.ts`): TypeScript never lists the filesystem's root when it
  expands tsconfig includes. Completions in a template expression also come from the
  second place Vue generates it, inside setup, as `@vue/typescript-plugin` adds them in
  VS Code: without that, `@click="he"` offered the component instance's members but not
  the `hello` the script declares. In empty quotes they come from where the generated
  `__VLS_ctx.` starts, and what setup declares ranks first. Touch screens go without it (about 0.6 GB more memory in
  Safari). `patches/codelet@0.2.0.patch` keeps codelet's word suggestions (every word
  in the file) out of a list the server answered, as VS Code does. It also ranks an empty query by
  the server's `sortText` instead of by label length, and sends Ctrl+Space as
  an invoked completion, as VS Code does, not as the trigger character before the cursor:
  after `@click="` that was a `"` trigger, which Volar answers with nothing.

Query parameters: `?nuxt=5` runs the Nuxt 5 nightly starter, `?snap=full` (or any
`nuxt-<starter>-<name>.vvsnap`) picks another snapshot of it, `?compress=1` turns Vivari's whole-file VFS compression back on (off by
default: it makes the restore 12x slower in exchange for memory), `?nocache`
fetches the snapshot without the HTTP cache (a first visit), `?lsp=0` leaves out
the Vue language server and `?lsp=1` keeps it on a touch screen, `?lspdebug` logs
its traffic.

## Cold start (production build, headless Chromium in an Amp orb, 3 runs each)

| Variant | Restore | `nuxt dev` → port | Hydrate | Total to hydrated |
|---|---|---|---|---|
| Starter as published (DevTools on), VFS compression on | 7.1–7.2 s | 11.9–12.6 s | 1.6–1.8 s | 21.3–21.8 s |
| DevTools off | 7.1–7.2 s | 11.3–12.4 s | 0.7–0.8 s | 19.7–20.8 s |
| DevTools off + pruned | 6.0 s | 11.2–11.9 s | 0.7–1.1 s | 18.6–19.3 s |
| **DevTools off + pruned + no VFS compression (default)** | **0.4–0.5 s** | 11.4–12.0 s | 0.7–0.9 s | **13.2–13.8 s** |

The snapshot is served from the same machine, so downloads took ~0.4 s; over a real
network the 31.5 MB download overlaps the ~0.4 s boot and then delays the restore.

## Vendored Vivari fixes

`@vivari/core` is the npm release 1.3.6 plus twelve fixes and one option that are not upstream yet,
vendored as `vendor/vivari-core-1.3.6-fd-builtin-twin-tunnel-shim-libsql-request-depcache-redirect-instanceof-owner-sharp.tgz`. `fs.writeFileSync(fd, string)`,
which `FileHandle.writeFile` calls, writes to the fd, as Node does. Vivari opened a file
named after the fd at `/` instead, so pnpm, which writes `pnpm-lock.yaml` through a
`FileHandle`, left it empty. `scripts/vercel-build.sh` makes the same fix in the
checkout the snapshot is built with (`patches/vivari-writefile-fd.patch`). And
`process.getBuiltinModule(id)` (Node 22.3) exists: Nitro 3, which Nuxt 5 runs on, reaches
`node:fs` and `node:url` through it, and without it every page of the v5 starter answered
500 ("globalThis.process.getBuiltinModule is not a function"). And a port takes one
server per address family, as in Node
([#57](https://github.com/maitrungduc1410/vivari/pull/57)): Nuxt DevTools' devframe
listens on `localhost`, then on the same port at the other loopback address, and that
second listen failed with `EADDRINUSE`, so `nuxt dev` with DevTools on stopped at
`DF0052`. And a pnpm bin run through its `node_modules/.bin` shim sees the `NODE_PATH` the
shim exports, pnpm's hoisted `node_modules/.pnpm/node_modules`: Vivari runs the `.js` the
shim execs without the shim, and Tailwind resolves `@import "tailwindcss"` through
`NODE_PATH`, so an import whose `tailwindcss` comes only from `@nuxt/ui`'s peer, such as
[atidone](https://github.com/atinux/atidone), failed every page with "Can't resolve
'tailwindcss'". And `@libsql/client`'s local databases run on the VM's `node:sqlite`:
libsql's native addon has no wasm32 build, so NuxtHub's default SQLite database
(`hub: { db: 'sqlite' }`), which imports it at startup, crashed Nitro's dev worker ("worker
exited with code 1", from "Neon: unsupported Linux architecture: wasm32"). And a `Request`
a process builds keeps its `Cookie`, as Node's does: a browser's drops the headers the Fetch
spec forbids a page to set, and Nuxt's `useSession()` reads the cookie off a web `Request`,
so nuxt-auth-utils' `setUserSession()` lasted one response and atidone's `/todos` answered
401 after signing in. That `Request` is a subclass of the browser's, and a `Request` built
with the browser's class still passes `instanceof Request`, as Nitro 3's dev server needs:
env-runner's proxy (httpxy) reads the URL off a `Request`
and otherwise parses the object itself, so every page of the v5 starter answered "Cannot GET
/" ("Failed to construct 'URL': Invalid URL"). And sharp's wasm32 build runs, so
@nuxt/image's IPX resizes and converts images: `process.report.getReport()` exists, its
header naming glibc 2.35, where detect-libc reads the C library (sharp looked for a binary
named `linuxnull-wasm32`); `fs.fstatSync()` on fds 0-2 reports a terminal or a pipe and
`fs.writeSync(1|2)` writes to stdout and stderr instead of `EBADF`, which stopped
Emscripten's runtime before it initialized; and `crypto.randomFillSync()` fills a view on
a `SharedArrayBuffer`, as Node's does, which Emscripten does on its shared pthread memory
(resvg panicked on every SVG). Those nine are applied to the built `process-worker`, which
was renamed with the `kernel-worker` and the debugger that load it (`-5tvJ-bhO`) because
`/assets/**` is served immutable. The VM's pnpm 11 also skips `@img/sharp-wasm32` on
linux/wasm32 (pnpm 12 does not): the playground gives every pnpm it runs a global pnpmfile
(`~/.config/pnpm/pnpmfile.cjs`, through `pnpm_config_global_pnpmfile`) whose `readPackage`
drops `@img/sharp-freebsd-wasm32` from sharp's optional dependencies, the second path to it
that made pnpm skip it. The option is `Vivari.boot({ depCache: false })`, which the playground
passes: Vivari's dependency cache packed `node_modules` into OPFS `vv-depcache/` after each
install with a new lockfile (591 MB with `@nuxt/ui`, pnpm's store and caches included) and
read it back only when `node_modules` is missing, which the starter snapshot never leaves it;
`installs.ts` keeps the packed install instead. With it off, the kernel saves and restores
nothing and the file system worker (renamed `-7aINk-WC`) does not create the directory; the
playground deletes what earlier visits left there. And a frame inside the preview, such as the DevTools panel, reaches the
WebSocket tunnel: the shim `sw.js` injects into a preview now relays a child frame's
connection up to the playground and its replies back down. Without it the panel's RPC
socket never opened and the panel stayed on "Loading...". And a preview's redirect to its
own root stays in the preview: the Service Worker puts `/preview/<port>` on a `Location` such
as h3's `sendRedirect(event, '/todos')` writes. Followed as is, it left the preview (a
redirect keeps the referrer `preview-sw.js` decides by, the playground's when its path box
set the frame's `src`), and the preview showed the playground inside itself. And a request
started by a window that does not host the kernel goes to the window that does: the
Service Worker took any window outside `/preview/` for the kernel's, and a popped-out
preview whose router had rewritten its URL to the bare path is one, so its way back
into the preview (see `nuxt.config.ts`) was sent to itself and answered "Preview timed
out". Those three are in the vendored `sw.js`, which `pnpm copy:sdk` copies to `public/`
(served `no-cache`, so it keeps its name). Once they ship, depend on the npm release again.

1.3.6 is the first release with
[#54](https://github.com/maitrungduc1410/vivari/pull/54), which this playground used to
vendor: an `http.Server` knows its connections, so `closeAllConnections()` and
`closeIdleConnections()` close them. Vivari's `ConnectionsList` was always empty, so
`server.close()` waited for every keep-alive or streaming response to end. `nuxt dev`
closes its listener before a hard restart, so with `@nuxt/cli` 4.1 its `r` hung at
"Restarting Nuxt in a new process..." while the preview was open, and `q` took 15 s ("3
open connections").

1.3.5 is the first release with
[#52](https://github.com/maitrungduc1410/vivari/pull/52), which this playground used to
vendor: a program's stdout is a TTY when it writes to the terminal, with Node's
`emitKeypressEvents` and cursor helpers, and one Ctrl+C is one SIGINT. Without it `nuxt
dev` prints plain logs instead of its dashboard (status panel, logs view, single-key
shortcuts), and a second SIGINT made it exit with "Something went wrong". Fork messages
travel as JSON, as Node's default serialization does, so `nuxt dev`'s `r` (hard restart)
no longer hangs at "Restarting Nuxt in a new process...". A process's `ReadableStream` is
async iterable in Safari, which lacks `values()` and `Symbol.asyncIterator`: pnpm reads
every tarball with `for await` over the response body, so on iOS each download failed
with "undefined is not a function". `process.getActiveResourcesInfo()` exists: Nuxt's CLI
calls it when shutting down takes over 15 s, to say what is still open before it exits
anyway, and the TypeError left `q` stuck at "Cleaning up..." instead. The preview Service
Worker drops `X-Frame-Options`, and CSP's `frame-ancestors`, from preview responses:
Nitro's error handler, which Nuxt's uses, sends `DENY` on every error page, so an app
that threw showed the browser's broken-frame page in the preview while its pop-out tab
showed Nuxt's error. `/bin`'s programs are on `PATH` under their bare names, pnpm before
its first use too: Nuxt's CLI looks for `pnpm` on `PATH` itself before `nuxt add` or
`nuxt module add` installs with it, found only `/bin/pnpm.js` (or nothing, before pnpm's
first download) and stopped at "`pnpm` was not found". And a terminal `readline`
interface emits `keypress` events, as Node's does: clack's prompts listen for them, so
Nuxt CLI's questions (`nuxt module remove @nuxt/ui` asks whether to remove its peers) sat
waiting whatever was typed. 1.3.4 was the first release with every other fix the
playground needs, all found while bringing Nuxt up in it:
[#46](https://github.com/maitrungduc1410/vivari/pull/46) (without it Nuxt never renders),
[#47](https://github.com/maitrungduc1410/vivari/pull/47) (the preview stays blank in
Safari and on iOS), [#49](https://github.com/maitrungduc1410/vivari/pull/49)
(`import("file:///…?query")` gets its own module instance, as in Node; without it,
editing `nuxt.config.ts` prints "saved without changing config" and is never applied,
because @nuxt/kit reloads the config with a `?_N` query) and
[#50](https://github.com/maitrungduc1410/vivari/pull/50) (web streams carry the
closed-promise `stream.finished()` reads, and `performance.markResourceTiming` exists;
without them pnpm 11's registry client, undici's fetch, aborted every response, so each
`pnpm add` waited minutes on pnpm's retries).

## Build snapshots and benchmark by hand

```sh
pnpm install            # postinstall copies sw.js and the SDK's assets into public/
VIVARI_DIR=~/proto/vivari node scripts/build-starter-snapshot.mjs           # needs Vivari's repo + Wasm built
VIVARI_DIR=~/proto/vivari WARM=1 node scripts/build-starter-snapshot.mjs
pnpm build && node .output/server/index.mjs
scripts/bench-cold-start.sh http://localhost:3000 3
```

## Deployment

The Vercel project is linked to this repository (Git integration), so every push
deploys. `vercel.json` sets the build command to `pnpm build:vercel`
(`scripts/vercel-build.sh`): it clones `maitrungduc1410/vivari` at `v1.3.6`,
builds Vivari's Wasm (cached per Vivari commit in `node_modules/.cache`, which
Vercel's build cache keeps), generates both starters' snapshots into `public/snapshots/`, and
runs `nuxt build`, so the snapshots ship as same-origin static files; a visitor downloads
only the one they run. Each snapshot is cached there too, on its own, keyed on its starter's files, the snapshot script, the
Vivari patch and the `.vivari` commit (the build's harness, not the browser's `@vivari/core`);
v5's key also holds the day, so the first deploy of each day picks up a newer
`nuxt-nightly` (pnpm takes one at least 24 hours old) and rebuilds v5 alone (about 30 s;
v4 takes about 45 s). A cache hit
skips `build-starter-snapshot.mjs`, so every file it writes must be listed in
`snap_outputs` in `scripts/vercel-build.sh`. A deploy that changes none of the
inputs ships the same bytes and ETag, so
returning visitors revalidate it (304) instead of downloading 33 MB again. The
starters have no lockfile, so a cached snapshot also keeps its resolved dependency
versions; set `REBUILD_SNAPSHOT=1` on a deploy to build fresh ones. pnpm 12
comes from `packageManager` through Corepack (`ENABLE_EXPERIMENTAL_COREPACK=1` on
the project).

Every response must carry `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` (see `nuxt.config.ts`).

## Known issues

- Nuxt asks "Do you want to install @nuxt/image package?" when a page uses `<NuxtImg>`
  without the module (after Uninstall, say). Consola's prompt fails in Vivari's TTY
  (`dest.on is not a function`) and `nuxt dev` stops; run it again from the terminal.

- `@vivari/core` 1.3.6 creates its workers from `new URL("/assets/…", import.meta.url)`,
  which resolves to the site root, so the SDK's `dist/assets/` has to be served at
  `/assets/` (the postinstall copies it to `public/assets`).
- The snapshot generator imports Vivari's repository-internal Node harness
  (`scripts/lib/spike-harness.mjs`); there is no public API to build a snapshot
  outside a browser yet.
