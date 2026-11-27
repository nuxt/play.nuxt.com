#!/usr/bin/env bash
# Vercel's build command: builds the starter snapshot into public/snapshots/,
# then the app, so the deployment serves the snapshot as a same-origin static
# file. Also works locally (it only installs Rust and wasm-pack when missing).
#
# The snapshot generator boots Vivari's Node harness from a checkout of the
# release @vivari/core comes from (#46, in it since 1.3.3, is what makes Nuxt render).
set -euo pipefail

VIVARI_REPO=${VIVARI_REPO:-https://github.com/maitrungduc1410/vivari}
VIVARI_REF=${VIVARI_REF:-v1.3.5}
export VIVARI_DIR="$PWD/.vivari"

rm -rf .vivari
git clone --quiet --depth 1 --branch "$VIVARI_REF" "$VIVARI_REPO" .vivari
sha=$(git -C .vivari rev-parse HEAD)
# The fix the vendored @vivari/core carries for fs.writeFileSync(fd, string), which pnpm
# writes pnpm-lock.yaml through: without it the snapshot's lockfile is empty.
git -C .vivari apply "$PWD/patches/vivari-writefile-fd.patch"

# Vivari ships no built Wasm. Its VFS, codec and crypto crates are built for
# Node, once per Vivari commit: node_modules/.cache survives in Vercel's build
# cache, so later builds copy them back instead of compiling.
cache="node_modules/.cache/vivari-wasm/$sha"
crates="vfs codec crypto"
if [ -f "$cache/done" ]; then
  echo "Vivari Wasm: cached for $sha"
  for crate in $crates; do cp -R "$cache/$crate" ".vivari/packages/$crate/pkg-node"; done
else
  echo "Vivari Wasm: building for $sha"
  if ! command -v cargo >/dev/null; then
    curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --target wasm32-unknown-unknown
  fi
  export PATH="$HOME/.cargo/bin:$PATH"
  rustup target add wasm32-unknown-unknown
  command -v wasm-pack >/dev/null || curl -sSfL https://rustwasm.github.io/wasm-pack/installer/init.sh | sh -s -- -f
  rm -rf "$cache" && mkdir -p "$cache"
  for crate in $crates; do
    wasm-pack build ".vivari/packages/$crate" --target nodejs --out-dir pkg-node
    # wasm-pack emits CommonJS without a "type", and Vivari's root package is
    # "type": "module" (Vivari's AGENTS.md, "build the Wasm").
    node -e "const f=require('fs'),p='.vivari/packages/$crate/pkg-node/package.json',j=JSON.parse(f.readFileSync(p));j.type='commonjs';f.writeFileSync(p,JSON.stringify(j,null,2))"
    cp -R ".vivari/packages/$crate/pkg-node" "$cache/$crate"
  done
  touch "$cache/done"
fi

# The terminal's npm and pnpm are the real CLIs, which the VM downloads from
# /vendor/ on first use, and pnpm's store index needs node:sqlite's Wasm.
# vendor-pnpm.mjs also leaves the pnpm tree in /tmp/vv-vendor-pnpm, which the
# snapshot script installs the starter with.
node .vivari/scripts/vendor-npm.mjs
node .vivari/scripts/vendor-pnpm.mjs
rm -rf public/vendor && mkdir -p public/vendor/sqlite
cp .vivari/packages/studio/public/vendor/npm-pack.bin .vivari/packages/studio/public/vendor/pnpm-pack.bin public/vendor/
cp .vivari/packages/runtime/vendor/sqlite/sqlite3.wasm public/vendor/sqlite/

# One snapshot per starter in starters/ (v4, the default, and v5 on nuxt-nightly),
# each reused while what it is built from stays the same: that starter's files (all
# of them, as the script reads them), the script, and the .vivari commit above,
# whose harness, runtime and vendored pnpm are what build it (the browser's
# @vivari/core in package.json plays no part). Its bytes then stay the same from
# deploy to deploy, and so does its ETag, so a returning visitor revalidates (304)
# instead of downloading it again. The starters have no lockfile, so a reused
# snapshot also keeps the dependency versions it resolved; REBUILD_SNAPSHOT=1 builds
# fresh ones. v5's key also holds the day: nuxt-nightly publishes several times a day,
# and the first deploy of each day picks up the latest (pnpm's minimumReleaseAge
# keeps it to one at least 24 hours old). Each starter has its own cache entry, so a
# new day rebuilds only v5.
# A cache hit skips build-starter-snapshot.mjs entirely: every file it writes must be
# listed in snap_outputs, or a cached deploy ships without it.
# The types pack also copies in TypeScript's lib files and Vue's template helper types.
pack_inputs=$(cat node_modules/typescript/package.json node_modules/@vue/language-core/package.json | grep '"version"')
for starter in v4 v5; do
  snap_outputs="public/snapshots/nuxt-$starter.vvsnap public/snapshots/nuxt-$starter.json public/types/nuxt-$starter.json"
  fresh=""
  [ "$starter" = v5 ] && fresh=$(date -u +%F)
  key=$( (find "starters/$starter" -type f | LC_ALL=C sort | xargs sha256sum; sha256sum scripts/build-starter-snapshot.mjs patches/vivari-writefile-fd.patch; echo "$sha $snap_outputs $pack_inputs $fresh") | sha256sum | cut -c1-16)
  snap_cache="node_modules/.cache/starter-snapshot/$starter/$key"
  if [ "${REBUILD_SNAPSHOT:-}" != 1 ] && [ -f "$snap_cache/done" ]; then
    echo "Starter snapshot $starter: cached for $key"
    for f in $snap_outputs; do mkdir -p "$(dirname "$f")" && cp "$snap_cache/$f" "$f"; done
  else
    echo "Starter snapshot $starter: building for $key"
    STARTER=$starter node scripts/build-starter-snapshot.mjs
    rm -rf "node_modules/.cache/starter-snapshot/$starter"
    for f in $snap_outputs; do mkdir -p "$snap_cache/$(dirname "$f")" && cp "$f" "$snap_cache/$f"; done
    touch "$snap_cache/done"
  fi
  test -s "public/snapshots/nuxt-$starter.vvsnap"
done
# Entries of the single starter before starters/ (nuxt-minimal), which nothing reads.
rm -rf node_modules/.cache/starter-snapshot/[0-9a-f]*

# public/sw.js and public/assets/ are gitignored copies from the SDK. postinstall
# makes them, but Vercel skips the install when the lockfile and its build cache
# match, and then the deployment serves the SPA fallback for every worker.
pnpm copy:sdk

# On Vercel, Nitro picks its vercel preset by itself.
npx nuxt build
