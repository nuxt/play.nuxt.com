// The editor's LSP client (app/lib/extensions/lsp) wired to the Vue language server in
// vue.worker.ts. The channel answers the worker's `vm/*` requests from the VM, and tells it
// when nuxt rewrites .nuxt or an install changes node_modules.
import { lsp, type Channel } from '~/lib/extensions/lsp'
import { DEFAULT_STARTER, starterNamed } from '#shared/starters'
import { ROOT } from './root'

/** The VM's project directory, by `/`-rooted paths. */
export interface ProjectFs {
  stat: (path: string) => Promise<{ type: 1 | 2, mtime: number, size: number } | null>
  readFile: (path: string) => Promise<string | null>
  readDirectory: (path: string) => Promise<[string, 1 | 2][]>
  /** Calls back with each path that changes in .nuxt and node_modules' entries; returns the unsubscribe. */
  watchGenerated: (listener: (path: string) => void) => () => void
  /** Calls back with whether the VM is still setting the project up (an install, nuxt dev starting or restarting), now and on each change; returns the unsubscribe. */
  watchSettling: (listener: (settling: boolean) => void) => () => void
  exec: (command: string, args: string[]) => Promise<{ code: number, output: string }>
}

// Prints every symlink pnpm made in node_modules, as /-rooted paths to their real
// ones: what the worker resolves packages through, as it cannot read links itself.
const LINKS = `
const fs = require('node:fs')
const root = process.cwd()
const nm = root + '/node_modules'
const links = {}
const linksIn = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const path = dir + '/' + entry.name
    if (entry.isSymbolicLink()) { try { links[path.slice(root.length)] = fs.realpathSync(path).slice(root.length) } catch {} }
    else if (entry.isDirectory() && entry.name.startsWith('@')) linksIn(path)
  }
}
linksIn(nm)
linksIn(nm + '/.pnpm/node_modules')
for (const id of fs.readdirSync(nm + '/.pnpm')) if (fs.existsSync(nm + '/.pnpm/' + id + '/node_modules')) linksIn(nm + '/.pnpm/' + id + '/node_modules')
console.log(JSON.stringify(links))
`

// Prints every declaration and package.json of the packages `ids` names (pnpm's
// directories in node_modules/.pnpm), as the types pack holds the starter's, up to
// MAX_BYTES: TypeScript finds a package's files one import at a time, and read from the
// VM one by one, each costs it a round of reads and a rebuild of its program (zod's
// 258 declarations took 25 s). `ids` lists the packages read whole.
const MAX_BYTES = 32 * 1048576
const PACKAGES = (ids: string[]) => `
const fs = require('node:fs')
const root = process.cwd()
const files = {}
const read = []
let bytes = 0
for (const id of ${JSON.stringify(ids)}) {
  const found = {}
  let size = 0
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const path = dir + '/' + entry.name
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile() && (entry.name === 'package.json' || /\\.d\\.([cm]?ts|vue\\.ts)$/.test(entry.name))) {
        const text = fs.readFileSync(path, 'utf8')
        found[path.slice(root.length)] = text
        size += text.length
      }
    }
  }
  try { walk(root + '/node_modules/.pnpm/' + id + '/node_modules') } catch { continue }
  if (bytes + size > ${MAX_BYTES}) continue
  bytes += size
  Object.assign(files, found)
  read.push(id)
}
console.log(JSON.stringify({ ids: read, files }))
`

const DEBUG = new URLSearchParams(location.search).has('lspdebug')

// codelet's file:// URIs are /-rooted; the server's are under ROOT (see root.ts).
const mapStrings = (value: unknown, map: (s: string) => string): any =>
  typeof value === 'string'
    ? map(value)
    : Array.isArray(value)
      ? value.map(v => mapStrings(v, map))
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, map)]))
        : value
const toServer = (message: any) => {
  const out = mapStrings(message, s => s.startsWith('file:///') ? `file://${ROOT}${s.slice(7)}` : s)
  // A readonly tab's contents, which codelet asks for by path.
  if (out?.method === 'codelet/readFile') out.params.path = ROOT + out.params.path
  return out
}
const fromServer = (message: unknown) => mapStrings(message, s => s.replaceAll(`file://${ROOT}/`, 'file:///'))

interface Position { line: number, character: number }
const offsetAt = (text: string, { line, character }: Position) => {
  let at = 0
  for (let i = 0; i < line && at >= 0; i++) at = text.indexOf('\n', at) + 1
  return at + character
}

// What the editor's LSP client gets wrong, fixed on the way through. `texts` is each
// open document as the client last sent it, `asked` each pending completion's place.
function fixUp(message: any, texts: Map<string, string>, asked: Map<number, { uri: string, position: Position }>) {
  // TypeScript answers a space trigger with nothing, so the server's space trigger
  // (attributes after a tag name) goes. Ctrl+Space after a space used to send it too;
  // the editor now sends Ctrl+Space as invoked (app/lib/workbench/components/language.ts).
  const triggers = message?.id === 0 && message.result?.capabilities?.completionProvider
  if (triggers) triggers.triggerCharacters = triggers.triggerCharacters?.filter((c: string) => c !== ' ')
  // An item's edit replaces the range it had when asked for; the client applies that
  // same range after more typing, so `bu`, typed on to `bui`, accepted `build` as
  // `buildi`. An edit that only replaces the word before the cursor becomes plain
  // text, which the client puts in place of the word as it is when accepted.
  const at = asked.get(message?.id)
  if (!at) return message
  asked.delete(message.id)
  const text = texts.get(at.uri)
  for (const item of message.result?.items ?? message.result ?? []) {
    const edit = item.textEdit
    const range = edit && (edit.range ?? edit.replace)
    if (!range || text === undefined || range.start.line !== at.position.line || range.end.line !== at.position.line || range.end.character < at.position.character) continue
    const replaced = text.slice(offsetAt(text, range.start), offsetAt(text, at.position))
    if (!/^[\w$]*$/.test(replaced) || range.end.character !== at.position.character) continue
    item.insertText = edit.newText
    delete item.textEdit
  }
  return message
}

// The declarations and tsconfigs nuxt generated, by path.
async function readGenerated(project: ProjectFs) {
  const files: Record<string, string> = {}
  await Promise.all(['/.nuxt', '/.nuxt/types', '/.nuxt/schema'].map(async (dir) => {
    for (const [name, type] of await project.readDirectory(dir)) {
      if (type !== 1 || !/\.(d\.[cm]?ts|json)$/.test(name)) continue
      const text = await project.readFile(`${dir}/${name}`)
      if (text !== null) files[`${dir}/${name}`] = text
    }
  }))
  return files
}

function channel(project: ProjectFs): Channel {
  // Its name is the starter, whose types pack it reads (usePlayground.ts reads ?nuxt= the same way).
  const starter = starterNamed(new URLSearchParams(location.search).get('nuxt')) ?? DEFAULT_STARTER
  const worker = new Worker(new URL('./vue.worker.ts', import.meta.url), { type: 'module', name: starter })
  const handlers = new Set<(message: any) => void>()
  const texts = new Map<string, string>()
  const asked = new Map<number, { uri: string, position: Position }>()
  worker.addEventListener('message', async ({ data }) => {
    const method: string | undefined = data?.method
    if (DEBUG) {
      console.debug(`[vue-lsp] ${Math.round(performance.now())} <-`, JSON.stringify(data).slice(0, 3000))
      if (data?.id === 0) performance.mark('vue-lsp:initialized')
      if (data?.method === 'textDocument/publishDiagnostics' && data.params.diagnostics.length) performance.mark('vue-lsp:diagnostics')
    }
    if (data?.id === undefined || !method?.startsWith('vm/')) {
      const message = fixUp(fromServer(data), texts, asked)
      for (const handler of handlers) handler(message)
      return
    }
    const { path } = data.params ?? {}
    let result: unknown = null
    try {
      if (method === 'vm/stat') result = await project.stat(path)
      else if (method === 'vm/readFile') result = await project.readFile(path)
      else if (method === 'vm/readDirectory') result = await project.readDirectory(path)
      else if (method === 'vm/generated') {
        const files = await readGenerated(project)
        for (const path of Object.keys(files)) known.add(path)
        result = files
      }
      else if (method === 'vm/links' || method === 'vm/packages') {
        const { code, output } = await project.exec('node', ['-e', method === 'vm/links' ? LINKS : PACKAGES(data.params.ids)])
        if (code === 0) result = JSON.parse(output.trim().split('\n').pop()!)
        if (method === 'vm/links' && result) relinked(result as Record<string, string>)
      }
    } catch { /* missing: null */ }
    worker.postMessage({ jsonrpc: '2.0', id: data.id, result })
  })
  // What the language server cannot see change through codelet's documents: what
  // nuxt writes to .nuxt, and the packages an install links into node_modules. A
  // rewrite of a path the server has seen exist is a change, which costs it less than
  // a creation (that also has it parse its tsconfigs again).
  const known = new Set<string>()
  const change = async (path: string) => {
    const exists = !!await project.stat(path)
    const type = !exists ? 3 as const : known.has(path) ? 2 as const : 1 as const
    if (exists) known.add(path)
    else known.delete(path)
    return { uri: `file://${ROOT}${path}`, type }
  }
  const notify = (changes: { uri: string, type: 1 | 2 | 3 }[]) => {
    // A changed .nuxt tsconfig reaches the root tsconfig.json's project through its references.
    if (changes.some(c => c.uri.includes('/.nuxt/tsconfig'))) changes.push({ uri: `file://${ROOT}/tsconfig.json`, type: 2 })
    if (DEBUG) console.debug('[vue-lsp] changed', changes.map(c => `${c.type} ${c.uri}`).join(', '))
    worker.postMessage({ jsonrpc: '2.0', method: 'playground/changed', params: { paths: changes.map(c => c.uri.slice(`file://${ROOT}`.length)) } })
    worker.postMessage({ jsonrpc: '2.0', method: 'workspace/didChangeWatchedFiles', params: { changes } })
  }
  // Volar keeps a directory it once found missing as missing, and takes a created
  // directory for a file, so a package looked up before it was installed stayed
  // unresolved (`@nuxthub/functions/server`: until nuxt's tsconfigs changed and the server
  // read the project again, or never). A file inside a directory marks it as there, so
  // each link an install made or moved is reported with its package.json. The first
  // answer, read before the server looked anything up, only sets what came before.
  let links: Record<string, string> | undefined
  const relinked = (next: Record<string, string>) => {
    const moved = links && Object.keys(next).filter(path => links![path] !== next[path])
    links = next
    if (moved?.length) notify(moved.map(path => ({ uri: `file://${ROOT}${path}/package.json`, type: 1 as const })))
  }
  const nuxt = new Set<string>()
  const packages = new Set<string>()
  let nuxtTimer: ReturnType<typeof setTimeout> | undefined
  let packagesTimer: ReturnType<typeof setTimeout> | undefined
  const unwatch = project.watchGenerated((path) => {
    if (path.startsWith('/.nuxt/')) {
      nuxt.add(path)
      clearTimeout(nuxtTimer)
      nuxtTimer = setTimeout(async () => {
        const paths = [...nuxt]
        nuxt.clear()
        notify(await Promise.all(paths.map(change)))
      }, 200)
    } else if (path.startsWith('/node_modules/')) {
      // An install touches thousands of files: wait for it to settle, then have the
      // server read the symlinks and the new packages it left (vm/links, vm/packages)
      // before telling it which packages came and went.
      packages.add(path)
      clearTimeout(packagesTimer)
      packagesTimer = setTimeout(async () => {
        const paths = [...packages]
        packages.clear()
        worker.postMessage({ jsonrpc: '2.0', method: 'playground/installed' })
        notify(await Promise.all(paths.map(change)))
      }, 1000)
    }
  })
  const unwatchSettling = project.watchSettling(settling => worker.postMessage({ jsonrpc: '2.0', method: 'playground/settling', params: { settling } }))
  return {
    send: (message) => {
      if (DEBUG) console.debug(`[vue-lsp] ${Math.round(performance.now())} ->`, JSON.stringify(message).slice(0, 3000))
      // The server only listens for the changes reported above when the client says it
      // sends them, which the editor's LSP client does not.
      const m = message as { method?: string, params?: { capabilities?: Record<string, any> } }
      if (m.method === 'initialize' && m.params?.capabilities) {
        if (DEBUG) performance.mark('vue-lsp:initialize')
        m.params.capabilities.workspace = { ...m.params.capabilities.workspace, didChangeWatchedFiles: { dynamicRegistration: false } }
      }
      const doc = m as { id?: number, params?: any }
      if (m.method === 'textDocument/didOpen') texts.set(doc.params.textDocument.uri, doc.params.textDocument.text)
      // Each change replaces a range, or the whole document when it has none.
      else if (m.method === 'textDocument/didChange') {
        let text = texts.get(doc.params.textDocument.uri) ?? ''
        for (const change of doc.params.contentChanges as { range?: { start: Position, end: Position }, text: string }[]) {
          text = change.range ? text.slice(0, offsetAt(text, change.range.start)) + change.text + text.slice(offsetAt(text, change.range.end)) : change.text
        }
        texts.set(doc.params.textDocument.uri, text)
      }
      else if (m.method === 'textDocument/didClose') texts.delete(doc.params.textDocument.uri)
      else if (m.method === 'textDocument/completion') asked.set(doc.id!, { uri: doc.params.textDocument.uri, position: doc.params.position })
      worker.postMessage(toServer(message))
    },
    onMessage: (handler) => {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    onError: (handler) => {
      const listener = (e: ErrorEvent) => handler(e.error ?? e.message)
      worker.addEventListener('error', listener)
      return () => worker.removeEventListener('error', listener)
    },
    dispose: () => {
      unwatch()
      unwatchSettling()
      clearTimeout(nuxtTimer)
      clearTimeout(packagesTimer)
      worker.terminate()
    }
  }
}

export function vue(project: ProjectFs) {
  return lsp({
    // The status bar, the Problems view and the restart command label the server by it:
    // what it checks is TypeScript, in .vue files as much as .ts ones.
    name: 'typescript',
    languages: ['vue', 'typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
    serves: ['/node_modules/', '/.nuxt/'],
    channel: () => channel(project)
  })
}
