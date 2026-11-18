// Builds the playground's starter snapshot: Nuxt's minimal starter (../starter)
// installed with Vivari's own npm inside its VM (so the wasm32 bindings the
// browser needs get picked), then packed with the same op `vivari.restore()`
// reads. The playground restores it and runs `nuxt dev` without any install.
//
//   VIVARI_DIR=~/proto/vivari [WARM=1] node scripts/build-starter-snapshot.mjs
//
// WARM=1 also runs `nuxt dev` once and renders `/`, so `.nuxt` and Vite's
// dependency cache ship in the snapshot. Needs Vivari's Node harness, which is
// repository-internal (scripts/lib/spike-harness.mjs), and a vendored npm
// (see that file's header).
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const VIVARI = resolve(process.env.VIVARI_DIR || join(process.env.HOME, "proto/vivari"));
const { bootSpikeKernel, writeProject, npmInstall, waitListen, httpGet, defaultEnv } = await import(
  pathToFileURL(join(VIVARI, "scripts/lib/spike-harness.mjs")).href
);

const HERE = new URL("..", import.meta.url).pathname;
const STARTER = join(HERE, "starter");
const warm = process.env.WARM === "1"; // not an argv flag: the harness reads argv[2] as the npm path
const OUT = join(HERE, `public/snapshots/nuxt-minimal${warm ? "-warm" : ""}.vvsnap`);
const DIR = "/home/user/app";

const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files[relative(STARTER, p)] = readFileSync(p, name.endsWith(".ico") ? undefined : "utf8");
  }
})(STARTER);

const h = await bootSpikeKernel({ npm: true });
h.kernel.mkdirp("/tmp");
h.kernel.mkdirp(DIR);
writeProject(h.kernel, DIR, files);

let t = Date.now();
const inst = await npmInstall(h, { dir: DIR });
console.log(`npm install: exit ${inst.code} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
if (inst.code !== 0) process.exit(1);

// Vite 8's rolldown needs its wasm32 binding in the VM. Add it without touching
// the starter's package.json if npm did not pick it.
const rolldownPkg = `${DIR}/node_modules/rolldown/package.json`;
if (!h.kernel.exists(`${DIR}/node_modules/@rolldown/binding-wasm32-wasi`)) {
  const v = JSON.parse(h.kernel.readFile(rolldownPkg)).version;
  console.log(`adding @rolldown/binding-wasm32-wasi@${v} (--no-save)`);
  const r = await npmInstall(h, { dir: DIR, extraArgs: [`@rolldown/binding-wasm32-wasi@${v}`, "--no-save"] });
  if (r.code !== 0) process.exit(1);
}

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
const prune = process.env.PRUNE !== "0";
// FULL=1 also keeps the unpruned snapshot, for comparison; deployments do not need it.
if (!prune) await writeSnapshot(OUT);
else if (process.env.FULL === "1") await writeSnapshot(OUT.replace(/\.vvsnap$/, "-full.vvsnap"));

// The default snapshot drops what nothing reads while `nuxt dev` runs: type
// declarations, source maps and package docs. Licenses stay.
if (prune) {
  const fs = h.kernelFs.fs;
  const DROP_FILE = /(\.d\.[cm]?ts|\.d\.ts\.map|\.map|\.md|\.markdown)$|^(readme|changelog|history|changes)(\..*)?$/i;
  const DROP_DIR = /^(__tests__|\.github)$/;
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
