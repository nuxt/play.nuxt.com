// node_modules after a start's `pnpm install`, kept in this browser so the next load
// of the same project restores it instead of installing again. One file per install,
// packed by vivari.snapshot(): OPFS writes one 100 MB file in ~0.15 s, and the same
// bytes as 20,000 files in ~80 s, which is why Vivari's own OPFS mirror leaves
// node_modules out. An install is keyed by what it ran from (see usePlayground.ts),
// starter snapshot included, so a new deployment's starter misses and installs again.
// <key>.json says which .vvsnap holds it and the lockfile the install wrote: a key
// taken before the install (a link's package.json on the starter's lockfile) and the
// one taken after it (a draft's package.json on that lockfile) point at the same file.

const DIR = 'installs'
// Each one is 20 to 60 MB: the oldest go, by when they were last restored or saved.
const KEEP = 3

interface Entry { snapshot: string, lockfile: string }

async function dir() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true })
}

/** Whether this browser can keep installs: Safari before 26 has no createWritable(). */
export const canKeepInstalls = () => typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype

async function write(handle: FileSystemDirectoryHandle, name: string, data: Uint8Array<ArrayBuffer> | string) {
  // The file changes only once the stream closes, so another tab never reads half of it.
  const stream = await (await handle.getFileHandle(name, { create: true })).createWritable()
  await stream.write(data)
  await stream.close()
}

export async function loadInstall(key: string) {
  const installs = await dir()
  const text = await (await (await installs.getFileHandle(`${key}.json`)).getFile()).text().catch(() => null)
  if (!text) return undefined
  const entry: Entry = JSON.parse(text)
  const bytes = new Uint8Array(await (await (await installs.getFileHandle(entry.snapshot)).getFile()).arrayBuffer())
  // Restored now: last to go.
  await write(installs, `${key}.json`, text)
  return { bytes, lockfile: entry.lockfile }
}

export async function saveInstall(keys: string[], bytes: Uint8Array<ArrayBuffer>, lockfile: string) {
  const installs = await dir()
  const snapshot = `${keys[0]}.vvsnap`
  await write(installs, snapshot, bytes)
  for (const key of keys) await write(installs, `${key}.json`, JSON.stringify({ snapshot, lockfile } satisfies Entry))
  // Keep the KEEP snapshots most recently used, and the keys that point at them.
  const entries: { name: string, at: number, snapshot: string }[] = []
  const snapshots: string[] = []
  for await (const [name, handle] of installs.entries()) {
    if (handle.kind !== 'file') continue
    if (name.endsWith('.vvsnap')) snapshots.push(name)
    if (!name.endsWith('.json')) continue
    const file = await (handle as FileSystemFileHandle).getFile()
    entries.push({ name, at: file.lastModified, snapshot: JSON.parse(await file.text()).snapshot })
  }
  const kept = new Set<string>()
  for (const entry of entries.sort((a, b) => b.at - a.at)) if (kept.size < KEEP) kept.add(entry.snapshot)
  for (const entry of entries) if (!kept.has(entry.snapshot)) await installs.removeEntry(entry.name)
  for (const name of snapshots) if (!kept.has(name)) await installs.removeEntry(name)
}

/** Drops every install this browser keeps, for Reset. */
export async function clearInstalls() {
  await (await navigator.storage.getDirectory()).removeEntry(DIR, { recursive: true })
}
