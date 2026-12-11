// What the visitor changed, kept in this browser's IndexedDB so a refresh brings it
// back. A draft is the diff a share link carries, not a copy of the project: the
// starter comes from the deployment's snapshot each time, so a new starter still
// reaches the files the visitor never touched. localStorage would cap it at ~5 MB
// (pnpm-lock.yaml and images add up) and block the page on every write.
import type { Layout } from '#shared/links'

export interface Draft {
  /** As in a share link: what the VM held, by path, or null for a deleted starter file. */
  files: Record<string, string | null>
  /** The editor's text of each file that was not saved (Mod-S) to the VM. */
  unsaved: Record<string, string>
  /** The tabs, sidebar view and preview path, as a share link carries them; none in drafts from before. */
  layout?: Layout
  /** The digest of the starter the diff was taken against. */
  starter: string
  savedAt: number
}

const STORE = 'drafts'
// One draft for the starter and one per share link edited: the oldest go.
const KEEP = 20

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
let db: Promise<IDBDatabase> | undefined
async function store(mode: IDBTransactionMode) {
  db ??= (() => {
    const request = indexedDB.open('playground', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    return done(request)
  })()
  return (await db).transaction(STORE, mode).objectStore(STORE)
}

export async function loadDraft(key: string) {
  return await done<Draft | undefined>((await store('readonly')).get(key))
}

let pruned = false
export async function saveDraft(key: string, draft: Draft) {
  const drafts = await store('readwrite')
  await done(drafts.put(draft, key))
  if (pruned) return
  pruned = true
  const [keys, all] = await Promise.all([done(drafts.getAllKeys()), done<Draft[]>(drafts.getAll())])
  const oldest = keys.map((k, i) => ({ key: k, at: all[i]!.savedAt })).sort((a, b) => b.at - a.at).slice(KEEP)
  for (const { key } of oldest) drafts.delete(key)
}

export async function deleteDraft(key: string) {
  await done((await store('readwrite')).delete(key))
}

/** A short name for a text: a share link's payload, or the starter's files. */
export async function digest(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash).subarray(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('')
}
