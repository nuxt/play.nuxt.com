// Builds a starter snapshot of the playground: one of Nuxt's minimal starters
// (../starters/<id>: v4, the default, or v5 on nuxt-nightly) installed with pnpm inside Vivari's VM (so the wasm32 bindings the browser
// needs get picked), then packed with the same op `vivari.restore()` reads. The
// playground restores it and runs `nuxt dev` without any install.
//
// pnpm runs with the settings the browser's terminal gives it (store dir, import
// method), so `pnpm add` there finds the project installed as it would have done
// it and only adds the new package; with npm's layout it reinstalled all of Nuxt.
//
//   VIVARI_DIR=~/proto/vivari [STARTER=v5] [WARM=1] node scripts/build-starter-snapshot.mjs
//
// WARM=1 also runs `nuxt dev` once and renders `/`, so `.nuxt` and Vite's
// dependency cache ship in the snapshot. Needs Vivari's Node harness, which is
// repository-internal (scripts/lib/spike-harness.mjs), and pnpm vendored by
// Vivari's scripts/vendor-pnpm.mjs (in /tmp/vv-vendor-pnpm).
import { readdirSync, readFileSync, realpathSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const VIVARI = resolve(process.env.VIVARI_DIR || join(process.env.HOME, "proto/vivari"));
const { bootSpikeKernel, writeProject, waitListen, httpGet, defaultEnv } = await import(
  pathToFileURL(join(VIVARI, "scripts/lib/spike-harness.mjs")).href
);

const HERE = new URL("..", import.meta.url).pathname;
// Env vars, not argv flags: the harness reads argv[2] as the npm path.
const ID = process.env.STARTER || "v4";
const STARTER = join(HERE, "starters", ID);
const warm = process.env.WARM === "1";
const OUT = join(HERE, `public/snapshots/nuxt-${ID}${warm ? "-warm" : ""}.vvsnap`);
const DIR = "/home/user/app";

const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files[relative(STARTER, p)] = readFileSync(p, name.endsWith(".ico") ? undefined : "utf8");
  }
})(STARTER);

const h = await bootSpikeKernel();
h.kernel.mkdirp("/tmp");
h.kernel.mkdirp(DIR);
writeProject(h.kernel, DIR, files);

// The vendored pnpm and the SQLite engine its store index needs, as the browser's
// kernel loads them from /vendor/ (which this Node harness has no server for).
const VENDOR_PNPM = process.env.VV_VENDOR_PNPM || "/tmp/vv-vendor-pnpm/node_modules/pnpm";
const VFS_PNPM = "/usr/lib/node_modules/pnpm";
const SQLITE = "/usr/lib/vivari/sqlite3.wasm";
function load(hostDir, vfsDir) {
  h.kernel.mkdirp(vfsDir);
  for (const entry of readdirSync(hostDir, { withFileTypes: true })) {
    if (entry.isDirectory()) load(join(hostDir, entry.name), `${vfsDir}/${entry.name}`);
    else if (entry.isFile()) h.kernel.writeFile(`${vfsDir}/${entry.name}`, readFileSync(join(hostDir, entry.name)));
  }
}
load(VENDOR_PNPM, VFS_PNPM);
h.kernel.mkdirp("/usr/lib/vivari");
await h.kernelFs.fs.writeLarge(SQLITE, new Uint8Array(readFileSync(join(VIVARI, "packages/runtime/vendor/sqlite/sqlite3.wasm"))));

// The settings the browser's pnpm runs with: Vivari's kernel defaults (baseProcEnv
// in its kernel-worker.ts), with the store moved into node_modules by the
// playground's shell (app/composables/usePlayground.ts), and its cache too, so the
// snapshot carries them. .modules.yaml records the store and import method, and
// pnpm rebuilds node_modules from scratch when they differ from the ones it runs with.
const STORE = `${DIR}/node_modules/.pnpm-store`;
const CACHE = `${DIR}/node_modules/.pnpm-cache`;
const pnpmEnv = {
  ...defaultEnv(DIR),
  pnpm_config_package_import_method: "hardlink",
  pnpm_config_store_dir: STORE,
  pnpm_config_verify_store_integrity: "false",
  pnpm_config_cache_dir: CACHE,
  pnpm_config_strict_store_pkg_content_check: "false",
  pnpm_config_update_notifier: "false",
  XDG_DATA_HOME: "/home/user/.local/share",
  XDG_CACHE_HOME: "/home/user/.cache",
  XDG_STATE_HOME: "/home/user/.local/state",
  XDG_CONFIG_HOME: "/home/user/.config",
  VV_SQLITE_WASM_PATH: SQLITE,
};
let t = Date.now();
const inst = await h.kernel.start("node", [`${VFS_PNPM}/bin/pnpm.cjs`, "install"], { cwd: DIR, env: pnpmEnv, capture: true });
console.log(`pnpm install: exit ${inst.code} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
if (inst.code !== 0) {
  console.log(((inst.stdout || "") + (inst.stderr || "")).slice(-4000));
  process.exit(1);
}
// Vite 8's rolldown needs its wasm32 binding in the VM, which reports its CPU as
// wasm32, so pnpm picks that binding by itself.
if (!h.kernel.exists(`${DIR}/node_modules/.pnpm/node_modules/@rolldown/binding-wasm32-wasi`)) {
  console.log("@rolldown/binding-wasm32-wasi is missing from node_modules/.pnpm");
  process.exit(1);
}
// That binding asks for a 1 GiB shared Wasm memory that can grow to 4 GiB, once per
// process that loads rolldown. iOS Safari gives a tab about two of those: the third
// throws "Out of memory", which rolldown reports as "Cannot find native binding".
// Measured in iOS 26.5's Safari, six fit at 250 MiB (napi-rs's default) growing to
// 1 GiB, and `nuxt build` of the starter stays within the 250 MiB. The file is
// rewritten in place, so the store's hard link to it gets the same bytes.
const shrunk = await h.kernel.start("node", ["-e", `
  const fs = require("fs");
  const pnpm = "node_modules/.pnpm";
  for (const id of fs.readdirSync(pnpm).filter((id) => id.startsWith("@rolldown+binding-wasm32-wasi@"))) {
    const file = pnpm + "/" + id + "/node_modules/@rolldown/binding-wasm32-wasi/rolldown-binding.wasi.cjs";
    // Whatever the indentation: 1.2 indents with spaces, 1.3 with tabs.
    const from = /new WebAssembly\\.Memory\\(\\{(\\s*)initial: 16384,(\\s*)maximum: 65536,/;
    const source = fs.readFileSync(file, "utf8");
    if (!from.test(source)) throw new Error(file + " no longer asks for 16384 pages growing to 65536");
    fs.writeFileSync(file, source.replace(from, "new WebAssembly.Memory({$1initial: 4000,$2maximum: 16384,"));
    console.log(id + ": shared memory 4000 pages, up to 16384");
  }
`], { cwd: DIR, env: pnpmEnv, capture: true });
console.log(((shrunk.stdout || "") + (shrunk.stderr || "")).trim());
if (shrunk.code !== 0) process.exit(1);

// The default snapshot drops what nothing reads while `nuxt dev` runs: type
// declarations, source maps and package docs. Licenses stay.
const prune = process.env.PRUNE !== "0";
const DROP_FILE = /(\.d\.[cm]?ts|\.d\.ts\.map|\.map|\.md|\.markdown)$|^(readme|changelog|history|changes)(\..*)?$/i;
const DROP_DIR = /^(__tests__|\.github)$/;

// What `pnpm add` reads about the packages already installed, which without it
// took minutes in the browser, and what a relink needs:
// - the store's index: pnpm reads every installed package's entry, and without it
//   downloaded all ~500 of them again.
// - the store's files, which a package is imported from again when its name in
//   .pnpm changes, as it does when what satisfies its peers changes:
//   `pnpm add @pinia/nuxt` relinks nuxt and four of its packages, `@nuxt/ui` relinks
//   vue, `@nuxt/content` relinks @dxup/nuxt, which only depends on packages with
//   peers. Every store file is a hard link to a file in node_modules/.pnpm, which
//   the snapshot would hold twice (it has no hard links), so the snapshot holds
//   only links.json, each store file next to its twin, and the playground links
//   them again after the restore (LINKER in app/composables/usePlayground.ts). A
//   store file whose twin is pruned below comes back empty: the import only needs
//   it to exist, and verifyStoreIntegrity=false keeps pnpm from checking it.
// - the cache's record that this lockfile passed pnpm's supply-chain checks (the
//   24-hour minimumReleaseAge), or it fetches the full metadata of every package
//   to check them again. The packument cache next to it is left out.
const linked = await h.kernel.start("node", ["-e", `
  const fs = require("fs");
  const pruned = (rel) => ${prune} && (rel.split("/").some(s => ${DROP_DIR}.test(s)) || ${DROP_FILE}.test(rel.split("/").pop()));
  const twins = new Map();
  const walk = (dir, inPackage) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue;
      const p = dir + "/" + e.name, rel = inPackage ? inPackage + "/" + e.name : e.name;
      if (e.isDirectory()) walk(p, rel);
      // One store file can back several files (a LICENSE many packages share);
      // any of them that survives the pruning will do.
      else if (!twins.get(fs.statSync(p).ino)) twins.set(fs.statSync(p).ino, pruned(rel) ? null : p);
    }
  };
  for (const entry of fs.readdirSync("node_modules/.pnpm"))
    if (entry !== "node_modules" && fs.statSync("node_modules/.pnpm/" + entry).isDirectory()) walk("node_modules/.pnpm/" + entry, "");
  const files = ${JSON.stringify(`${STORE}/v11/files`)};
  const links = [];
  let kept = 0;
  for (const dir of fs.readdirSync(files)) for (const name of fs.readdirSync(files + "/" + dir)) {
    const p = files + "/" + dir + "/" + name, { ino } = fs.statSync(p);
    if (!twins.has(ino)) { kept++; continue; }
    links.push([dir + "/" + name, twins.get(ino)]);
    fs.unlinkSync(p);
  }
  fs.writeFileSync(${JSON.stringify(`${STORE}/v11/links.json`)}, JSON.stringify(links));
  for (const name of fs.readdirSync(${JSON.stringify(CACHE)}))
    if (name !== "lockfile-verified.jsonl") fs.rmSync(${JSON.stringify(CACHE)} + "/" + name, { recursive: true });
  console.log("store: " + links.length + " files to link at boot, " + kept + " kept without a twin");
`], { cwd: DIR, env: pnpmEnv, capture: true });
console.log((linked.stdout || "").trim() || linked.stderr);
if (linked.code !== 0) process.exit(1);
if (!h.kernel.exists(`${CACHE}/lockfile-verified.jsonl`)) {
  console.log("pnpm did not record the lockfile's supply-chain verification");
  process.exit(1);
}

// The types pack (public/types/nuxt-<id>.json): the declarations the pruning
// below drops, for the editor's language server (app/lib/lsp/vue.worker.ts). The
// starter's postinstall ran `nuxt prepare`, so .nuxt has the tsconfigs to read them
// through. TypeScript runs in the VM, so it resolves pnpm's symlinks as the browser
// sees them. The pack holds, at their real paths in node_modules/.pnpm, every
// declaration and package.json of each package the .nuxt tsconfigs' programs read
// and the package.json of every other package; the symlinks of node_modules, which
// the worker follows; and TypeScript's lib files.
const VFS_TS = "/tmp/vv-typescript";
load(realpathSync(join(HERE, "node_modules/typescript")), VFS_TS);
h.kernel.writeFile("/tmp/collect-types.cjs", `
const fs = require("node:fs");
const ts = require(${JSON.stringify(VFS_TS)});
const root = ${JSON.stringify(DIR)};
const nm = root + "/node_modules";
const files = {}, links = {}, ids = new Set();
const pnpmId = (path) => /^\\/node_modules\\/\\.pnpm\\/([^/]+)\\//.exec(path)?.[1];
for (const config of ["tsconfig.app.json", "tsconfig.node.json", "tsconfig.shared.json"]) {
  const parsed = ts.getParsedCommandLineOfConfigFile(root + "/.nuxt/" + config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} });
  if (!parsed) continue;
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
  for (const { fileName } of program.getSourceFiles()) {
    if (fileName.startsWith(${JSON.stringify(VFS_TS + "/lib/")})) files["/node_modules/typescript/lib/" + fileName.split("/").pop()] = fs.readFileSync(fileName, "utf8");
    else if (fileName.startsWith(nm + "/.pnpm/")) ids.add(pnpmId(fileName.slice(root.length)));
  }
}
for (const id of ids) (function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const path = dir + "/" + entry.name;
    if (entry.isDirectory()) walk(path);
    else if (entry.isFile() && (entry.name === "package.json" || /\\.d\\.[cm]?ts$/.test(entry.name))) files[path.slice(root.length)] = fs.readFileSync(path, "utf8");
  }
})(nm + "/.pnpm/" + id + "/node_modules");
// The other packages get their package.json only, which is enough for TypeScript to
// find they have no types without asking the VM, the slow part of a start.
for (const id of fs.readdirSync(nm + "/.pnpm")) {
  if (ids.has(id) || !fs.existsSync(nm + "/.pnpm/" + id + "/node_modules")) continue;
  ids.add(id);
  const linksIn = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const path = dir + "/" + entry.name;
      if (entry.isDirectory() && entry.name.startsWith("@")) linksIn(path);
      else if (entry.isDirectory() && fs.existsSync(path + "/package.json")) files[path.slice(root.length) + "/package.json"] = fs.readFileSync(path + "/package.json", "utf8");
    }
  };
  linksIn(nm + "/.pnpm/" + id + "/node_modules");
}
// Every symlink pnpm made, so the worker resolves packages installed later too.
const linksIn = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const path = dir + "/" + entry.name;
    if (entry.isSymbolicLink()) { try { links[path.slice(root.length)] = fs.realpathSync(path).slice(root.length) } catch {} }
    else if (entry.isDirectory() && entry.name.startsWith("@")) linksIn(path);
  }
};
// node_modules/.pnpm/node_modules is pnpm's hidden hoisting, which TypeScript also looks in.
linksIn(nm);
linksIn(nm + "/.pnpm/node_modules");
for (const id of fs.readdirSync(nm + "/.pnpm")) if (fs.existsSync(nm + "/.pnpm/" + id + "/node_modules")) linksIn(nm + "/.pnpm/" + id + "/node_modules");
fs.writeFileSync("/tmp/types-pack.json", JSON.stringify({ ids: [...ids].sort(), links, files }));
`);
t = Date.now();
const collect = await h.kernel.start("node", ["/tmp/collect-types.cjs"], { cwd: DIR, env: defaultEnv(DIR), capture: true });
if (collect.code !== 0) {
  console.log(((collect.stdout || "") + (collect.stderr || "")).slice(-4000));
  process.exit(1);
}
const packed = JSON.parse(h.kernel.readFile("/tmp/types-pack.json"));
// And the helper types the Vue language server's generated template code
// references, which are the worker's own (vueCompilerOptions.typesRoot).
const vueTypes = join(HERE, "node_modules/@vue/language-core/types");
for (const name of readdirSync(vueTypes)) packed.files[`/node_modules/@vue/language-core/types/${name}`] = readFileSync(join(vueTypes, name), "utf8");
const typesPack = JSON.stringify(packed);
mkdirSync(join(HERE, "public/types"), { recursive: true });
writeFileSync(join(HERE, `public/types/nuxt-${ID}.json`), typesPack);
console.log(`types pack: ${Object.keys(packed.files).length} files of ${packed.ids.length} packages, ${Object.keys(packed.links).length} links, ${(typesPack.length / 1048576).toFixed(1)} MB in ${((Date.now() - t) / 1000).toFixed(1)}s -> public/types/nuxt-${ID}.json`);

if (warm) {
  const PORT = 3000;
  t = Date.now();
  const bound = await waitListen(h, {
    dir: DIR, port: PORT,
    argv: ["node_modules/nuxt/bin/nuxt.mjs", "dev", "--port", String(PORT)],
    env: { ...defaultEnv(DIR), PORT: String(PORT), NUXT_TELEMETRY_DISABLED: "1" },
  });
  const r = bound ? await httpGet(h.kernel, PORT, "/") : { status: 0, body: "" };
  console.log(`warm-up: GET / -> ${r.status} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (r.status !== 200) process.exit(1);
}

const nuxtVersion = JSON.parse(h.kernel.readFile(`${DIR}/node_modules/nuxt/package.json`)).version;
async function writeSnapshot(out, extra = {}) {
  const snap = await h.kernelFs.fs.snapshotTree(DIR, [".git"]);
  mkdirSync(join(HERE, "public/snapshots"), { recursive: true });
  writeFileSync(out, snap.bytes);
  const meta = { nuxt: nuxtVersion, files: snap.files, entries: snap.entries, bytes: snap.bytes.length, rawBytes: snap.rawBytes, warm, ...extra, builtAt: new Date().toISOString() };
  writeFileSync(out.replace(/\.vvsnap$/, ".json"), JSON.stringify(meta, null, 2));
  console.log(`snapshot: ${(snap.bytes.length / 1048576).toFixed(1)} MB (raw ${(snap.rawBytes / 1048576).toFixed(1)} MB), ${snap.files} files -> ${relative(HERE, out)}`);
}
// FULL=1 also keeps the unpruned snapshot, for comparison; deployments do not need it.
if (!prune) await writeSnapshot(OUT);
else if (process.env.FULL === "1") await writeSnapshot(OUT.replace(/\.vvsnap$/, "-full.vvsnap"));

if (prune) {
  const fs = h.kernelFs.fs;
  let files = 0, bytes = 0;
  const walk = (dir) => {
    for (const name of fs.readdir(dir)) {
      const p = `${dir}/${name}`;
      const st = fs.lstat(p);
      if (st.kind === "dir") {
        if (DROP_DIR.test(name)) { dropTree(p); continue; }
        walk(p);
      } else if (st.kind === "file" && DROP_FILE.test(name)) {
        files++; bytes += st.size || 0;
        fs.unlink(p);
      }
    }
  };
  const dropTree = (dir) => {
    for (const name of fs.readdir(dir)) {
      const p = `${dir}/${name}`;
      const st = fs.lstat(p);
      if (st.kind === "dir") dropTree(p);
      else { files++; bytes += st.size || 0; fs.unlink(p); }
    }
    fs.rmdir(dir);
  };
  walk(`${DIR}/node_modules`);
  console.log(`pruned ${files} files (${(bytes / 1048576).toFixed(1)} MB) from node_modules`);
  await writeSnapshot(OUT, { pruned: { files, bytes } });
}
process.exit(0);
