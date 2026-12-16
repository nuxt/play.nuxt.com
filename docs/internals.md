# How the playground works

These notes are for maintainers. They cover how each part of the playground works, the snapshot build and its cache, the Vivari patch and the upstream pull requests, the deployment, and known issues.

## Architecture

- `starters/`: Nuxt's official minimal starters, each with one change:
  `devtools: { enabled: false }` (DevTools cost ~1.5 s per cold start; users can turn it back on).
  `v4` (`gh:nuxt/starter#v4`) is the default; `v5` (`gh:nuxt/starter#v5-nightly` moved from
  `nuxt-nightly@5x` to the published alphas, `"nuxt": "^5.0.0-alpha.0"`, with `nitro` v3)
  opens at `?nuxt=5`. A URL without `?nuxt=`,
  such as every share link made before there were two, opens on v4. `shared/starters.ts`
  lists them for the page and `POST /api/share`.
- `scripts/build-starter-snapshot.mjs`: installs a starter (`STARTER=v4`, the default, or `v5`) with pnpm inside
  Vivari's VM (headless, in Node), so the wasm32 bindings the browser needs are
  picked, shrinks the shared memory rolldown's binding asks for (1 GiB growing to
  4 GiB, of which iOS Safari fits two per tab) to 250 MiB growing to 1 GiB, and packs it with the op `vivari.restore()` reads into
  `nuxt-<starter>.vvsnap`, pruned of type declarations, source maps and package docs
  (v4: 33.2 MB, 7,306 files; v5: 24.3 MB, 2,800 files, as Nuxt 5 depends on far less). pnpm runs with the store and cache the terminal's pnpm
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
  Preview panels, styled after [nuxt.com/design.md](https://nuxt.com/design.md)): the editor
  (`app/components/PlaygroundEditor.vue` over `app/lib/`, below: file tree, tabs, search, HTML and JSON language servers),
  preview (which lists each startup step with its progress and time until
  `nuxt dev` answers, with Nuxt's loading screen at first; its navbar shows and edits the path, reloads it from the
  server, checks the page's SEO tags and previews its social cards (`app/seo.ts` reads the preview's `<head>` from
  the live DOM, and while the popover is open fetches the server's HTML and loads the cards' images from the VM,
  or through `/api/proxy` from another host), sets the app's light, dark or system mode when it uses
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
  deleted from the starter, gzipped into the URL hash, after `?nuxt=5` on Nuxt 5, then
  the open tabs, the sidebar's view and the preview's path where they differ from what
  the link opens on anyway: `#files=…&open=nuxt.config.ts,app/app.vue&active=app/app.vue&view=pages&preview=/about`
  (`active` only when it is not the first tab),
  read and written by `shared/links.ts`. A link without `open` opens the files it adds or
  changes, the first in path order shown, or `app/app.vue`). The
  menu by the title switches between Nuxt 4 and Nuxt 5 alpha, with each one's exact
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
  It also holds the editor's text of each unsaved file, which comes back unsaved, and the
  open tabs, sidebar view and preview path, which come back over the link's.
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
- `server/api/share.post.ts`: share links without a browser, for agents, which the
  `create-reproduction` tool of nuxt.com's MCP server (`https://nuxt.com/mcp`, in the
  nuxt/nuxt.com repository) calls too. Agents find them from `public/llms.txt`,
  `GET /api/share` (the contract as JSON), and the served HTML's `<link rel="help">` and
  `<noscript>`, which is what a fetch that doesn't run the page reads. `POST /api/share`
  with `{ "files": { "app/pages/index.vue": "…", "README.md": null } }` answers `{ "url" }`.
  A link is `/#files=` and the base64url of the gzipped JSON of those files: paths inside
  the project, each with its text, or null for a starter file to delete. Nothing is stored.
  Share links, the page's and these, leave out `pnpm-lock.yaml`: once `package.json` changes it
  is the whole file, and opening the link installs from `package.json`. With `"repo"` (a
  directory's web URL, such as `https://github.com/nuxt/examples/tree/main/examples/hello-world`)
  and optionally `"ref"`, the link opens that import and `files` are what differs from it.
  `"open"` (paths, the first shown) and `"preview"` (a path) go after the files in the hash.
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
  is v5 when the project's `nuxt` is any 5, such as `^5`, an alpha or a nightly (the page loads again at `?nuxt=5`),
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
- `app/modules.ts`: the workbench's Modules view, an extension with its own
  activity-bar container whose state `app/components/ModulesView.vue` draws with Nuxt UI
  (a `type: "component"` view, registered with `codelet.window.createComponentView`), listing [nuxt.com/api/v1/modules](https://nuxt.com/api/v1/modules) (proxied at `/api/modules`: it sends no CORS headers)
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
- `app/pages.ts`: the workbench's Pages view, built like Modules (drawn by
  `app/components/PagesView.vue`): each route with the
  file under `pages/` it comes from, nested routes indented. The routes are Nuxt's own,
  read from the module nuxt dev's Vite serves for its router (`#build/routes`), so file
  names, route groups and `definePageMeta`'s `path` and `alias` come out as Nuxt makes
  them, on Nuxt 4 and 5. It reads them again when a page is added, renamed,
  deleted or saved. vue-router's matcher, built from them, marks the route the preview is
  on and fills a dynamic route's params: a click opens the file and, for a route without
  required params, shows it in the preview; the arrow on a dynamic route asks for its
  params, and Enter opens it. Its activity-bar icon is Lucide's signpost (an activity-bar container takes
  only the name of one of the workbench's icons, `app/lib/workbench/components/icons.ts`).
- `app/lib/` (all but `lsp/`): the workbench, a copy of [codelet](https://docs.codelet.sh) by
  Pooya Parsa (MIT, `app/lib/LICENSE.md`), taken from its `main` branch as of its last
  commit (August 18, 2026), with its
  Preact workbench rewritten as Vue components over Nuxt UI. `editor/` (CodeMirror),
  `extensions/` (the extension host, its VS Code-shaped API, the LSP client, Search and the
  HTML and JSON servers), `theme.ts` and `themes/` are codelet's TypeScript, cut to the
  modules the playground reaches, and without the `vscode.chat`, `vscode.lm` and
  `vscode.authentication` namespaces, the language-server tools for AI agents, or the sealed
  secrets store (`context.secrets` lasts as long as the page); codelet's other extensions, its floating windows,
  secondary sidebar, workspace stack, welcome page and server rendering are not copied.
  `workbench/Workbench.vue` and `workbench/components/` are the Vue workbench, and
  `workbench/shell.ts` its state and the bridge the host drives it through. Its chrome reads
  Nuxt UI's tokens, which an editor theme sets from its own colors, and its menus, palette
  and dialogs are Nuxt UI's. Typing writes the editor's file system, as codelet 0.2.0 did
  (codelet's `main` keeps unsaved text in buffers instead), so the ● the playground draws
  for a file the VM does not have yet is the only unsaved marker. Fixes over codelet:
  Ctrl+Space asks the language server as an invoked completion
  (`workbench/components/language.ts`), an empty query keeps the server's order and word
  suggestions show only when no server answers (`editor/complete.ts`), the HTML server
  answers an empty list where it has no highlights (`extensions/lsp/serve.ts`), and an
  extension's edit to an open file writes the file (`extensions/host.ts`).
- `app/themes.ts`: the editor themes that **Preferences: Color Theme** offers in the
  command palette and the activity bar's theme button. This is the workbench's own
  picker (Nuxt UI's command palette), which it shows when it gets more than one theme. It previews the row
  it's on, keeps the row on Enter, and puts the starting theme back on Escape. It's the only
  control for the page's look: there is no separate light/dark button. The first two rows,
  **Playground Dark** (the default) and **Playground Light**, are Nuxt UI's own colors. The
  editor themes color the whole page: the workbench, the header, the preview bar and the
  terminal take Nuxt UI tokens painted from the theme (`app/lib/workbench/tokens.ts`, set
  on `<html>` by `app/components/PlaygroundEditor.vue`), with Nuxt green kept as the primary
  color. Every theme sets the page's color mode to its own light or dark. The choice is kept in
  `localStorage` (`playground-editor-theme`). A previewed theme applies on the next frame:
  when codelet re-rendered from inside the picker's own preview, fast typing or arrow keys
  left copies of the picker on screen. GitHub Light and Dark keep rangi 2.1's colors
  (`app/themes.ts`): rangi 2.2 paints a Vue template's `<`, `>` and `=` red.
- `app/lib/lsp/`: the editor's Vue language server, [Volar](https://github.com/vuejs/language-tools)
  (`@vue/language-service`, what vue-tsc and the VS Code extension run) in a worker
  (`vue.worker.ts`, 1.7 MB gzipped, mostly TypeScript), spoken to over LSP by
  the workbench's `lsp()` client (`vue.ts`). It type-checks scripts and templates with
  Nuxt's auto-imports, components and route types: it reads `.nuxt` and the
  project from the VM, the starter's declarations from the types pack, and the
  packages `pnpm add` installs later from the VM's `node_modules`. The VM's watcher
  reports what changes in `.nuxt` and `node_modules`. When it starts and after each
  install, it reads every package the pack doesn't hold whole (their declarations and
  `package.json` files, up to 32 MB, in one command in the VM), as it reads `.nuxt`:
  TypeScript finds files one import at a time, and read from the VM one by one, each
  file cost a rebuild of its program (a share link with zod took 25 s of them). Each
  symlink an install makes or moves is reported with its `package.json`, because Volar
  keeps a directory it once found missing as missing: a package looked up before it was
  installed stayed unresolved, `useServerQuery(listPosts)` showed `Ref<unknown, unknown>`
  until Nuxt rewrote its tsconfigs, or for good. The status bar reads "typescript:
  Loading types" (LSP work-done progress) while the VM installs, nuxt dev starts or
  restarts, or the Modules view installs or removes a module, and while reads from the
  VM are pending. It sees the project at
  `/project` (`root.ts`): TypeScript never lists the filesystem's root when it
  expands tsconfig includes. Completions in a template expression also come from the
  second place Vue generates it, inside setup, as `@vue/typescript-plugin` adds them in
  VS Code: without that, `@click="he"` offered the component instance's members but not
  the `hello` the script declares. In empty quotes they come from where the generated
  `__VLS_ctx.` starts, and what setup declares ranks first. Touch screens go without it (about 0.6 GB more memory in
  Safari). The editor keeps its word suggestions (every word
  in the file) out of a list the server answered, as VS Code does. It also ranks an empty query by
  the server's `sortText` instead of by label length, and sends Ctrl+Space as
  an invoked completion, as VS Code does, not as the trigger character before the cursor:
  after `@click="` that was a `"` trigger, which Volar answers with nothing.

Query parameters: `?nuxt=5` runs the Nuxt 5 alpha starter, `?snap=full` (or any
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

## Vivari patch

`@vivari/core` is the npm release 1.5.0, which carries every Vivari fix this playground found while bringing Nuxt up in it. pnpm applies four more from `patches/@vivari__core@1.5.0.patch` (`patchedDependencies` in `pnpm-workspace.yaml`). The first three are in the built process worker, the last in the Service Worker (`sw.js`):

- `fs.writeFileSync(fd, string)`, which `FileHandle.writeFile` calls, writes to the fd, as Node does. Vivari opened a file named after the fd at `/` instead, so pnpm, which writes `pnpm-lock.yaml` through a `FileHandle`, left it empty. `scripts/vercel-build.sh` makes the same fix in the Vivari checkout that builds the snapshots (`patches/vivari-writefile-fd.patch`).
- `process.getBuiltinModule(id)` (Node 22.3) exists. Nitro 3, which Nuxt 5 runs on, reaches `node:fs` and `node:url` through it. Without it, every page of the v5 starter answered 500 ("globalThis.process.getBuiltinModule is not a function").
- A module namespace, from `import * as ns` or `import()`, has no `__esModule` and its `Symbol.toStringTag` is "Module", as in Node. Vivari compiles ESM to CommonJS and handed out the exports object, flag included, as the namespace. vite-node, which runs Nuxt 4's server code in dev, reads `__esModule` on a namespace's `default` and then uses that object in place of the module. zod 4's default export is its `z` namespace, so `import { z } from 'zod'` was undefined and every page that used zod on the server answered 500 ("Cannot read properties of undefined (reading 'object')"). `require()` of the same module still carries the flag, as Node's `require(esm)` does.
- A preview's POST reaches the app with the `Origin` a browser would send it. The browser adds `Origin` to a fetch after the Service Worker, so the app got none, and a form navigation's carried the playground's origin, not the app's (`http://127.0.0.1:3000`). Apps that check it refused every form and action: `@nuxthub/functions` answered "Cross-site requests to server functions are forbidden". A request from the preview's own pages now carries the app's own origin; a form posted from another site keeps that site's, and is still refused.

`/assets/**` is served immutable, so each change to the patch renames the files it changes: the process worker, and the kernel worker and the debugger that load it, are `process-worker-CtNkND-1.js`, `kernel-worker-B7U0INMM-1.js` and `debugger-CF9EELLk-1.js`, and the SDK's `index.js` loads the new kernel worker. If you change the patch again, rename them again. `/sw.js` is served `no-cache`, so it keeps its name. 1.5.0's first two fixes are upstream in Vivari 1.13.2 ([#95](https://github.com/maitrungduc1410/vivari/pull/95)); once a Vivari release has all four, depend on it and delete the patch.

Two more workarounds live in the playground's own code, not in Vivari:

- The VM's pnpm 11 skips `@img/sharp-wasm32` on linux/wasm32, so sharp, and with it @nuxt/image's IPX, can't load. pnpm 12 doesn't have this problem. Every pnpm the playground runs gets a global pnpmfile (`~/.config/pnpm/pnpmfile.cjs`, through `pnpm_config_global_pnpmfile`). Its `readPackage` hook drops `@img/sharp-freebsd-wasm32` from sharp's optional dependencies. That package is the second path to `@img/sharp-wasm32` that made pnpm skip it.
- The playground boots Vivari with `depCache: false`. Vivari's dependency cache packs `node_modules` into OPFS `vv-depcache/` after each install with a new lockfile. With `@nuxt/ui`, that's 591 MB, pnpm's store and caches included. Vivari reads it back only when `node_modules` is missing, which the starter snapshot never allows. `installs.ts` keeps the packed install instead, and the playground deletes the `vv-depcache/` that earlier visits left.

These upstream pull requests came out of this playground, each with the problem it fixed in the playground:

- [#46](https://github.com/maitrungduc1410/vivari/pull/46): without it, Nuxt never renders.
- [#47](https://github.com/maitrungduc1410/vivari/pull/47): the preview stayed blank in Safari and on iOS.
- [#49](https://github.com/maitrungduc1410/vivari/pull/49): `import("file:///…?query")` gets its own module instance, so edits to `nuxt.config.ts` apply.
- [#50](https://github.com/maitrungduc1410/vivari/pull/50): pnpm 11's registry client stopped aborting every response.
- [#52](https://github.com/maitrungduc1410/vivari/pull/52): `nuxt dev` shows its dashboard, and Ctrl+C, `r`, and `q` work in the terminal.
- [#54](https://github.com/maitrungduc1410/vivari/pull/54): `server.close()` closes keep-alive connections, so `r` and `q` stopped hanging.
- [#57](https://github.com/maitrungduc1410/vivari/pull/57): Nuxt DevTools starts.
- [#58](https://github.com/maitrungduc1410/vivari/pull/58) and [#59](https://github.com/maitrungduc1410/vivari/pull/59): the DevTools panel loads inside the preview.
- [#64](https://github.com/maitrungduc1410/vivari/pull/64): a popped-out preview's navigation reaches the kernel's tab.
- [#66](https://github.com/maitrungduc1410/vivari/pull/66): NuxtHub's SQLite database runs, through `@libsql/client`.
- [#67](https://github.com/maitrungduc1410/vivari/pull/67): Tailwind finds `tailwindcss` under pnpm.
- [#68](https://github.com/maitrungduc1410/vivari/pull/68): sessions keep their cookie.
- [#69](https://github.com/maitrungduc1410/vivari/pull/69): adds the `depCache` option.
- [#70](https://github.com/maitrungduc1410/vivari/pull/70): a redirect to the app's root stays in the preview.
- [#71](https://github.com/maitrungduc1410/vivari/pull/71): sharp runs, so IPX resizes images.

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
(`scripts/vercel-build.sh`): it clones `maitrungduc1410/vivari` at `v1.5.0`,
builds Vivari's Wasm (cached per Vivari commit in `node_modules/.cache`, which
Vercel's build cache keeps), generates both starters' snapshots into `public/snapshots/`, and
runs `nuxt build`, so the snapshots ship as same-origin static files; a visitor downloads
only the one they run. Each snapshot is cached there too, on its own, keyed on its starter's files, the snapshot script, the
Vivari patch and the `.vivari` commit (the build's harness, not the browser's `@vivari/core`);
v5's key also holds the newest Nuxt 5 release at least 24 hours old (what pnpm's
minimumReleaseAge resolves to), so the first deploy a day after a new alpha picks it up
and rebuilds v5 alone (about 30 s; v4 takes about 45 s). A cache hit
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

- `@vivari/core` 1.5.0 creates its workers from `new URL("/assets/…", import.meta.url)`,
  which resolves to the site root, so the SDK's `dist/assets/` has to be served at
  `/assets/` (the postinstall copies it to `public/assets`).
- The snapshot generator imports Vivari's repository-internal Node harness
  (`scripts/lib/spike-harness.mjs`); there is no public API to build a snapshot
  outside a browser yet.
