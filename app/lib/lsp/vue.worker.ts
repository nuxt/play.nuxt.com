// Vue's language server (Volar, the engine of vue-tsc and the VS Code extension) in a
// worker, spoken to over LSP by codelet's `lsp()` client. TypeScript runs in this
// worker, not in the VM; its files come from three places:
//   - the documents codelet opens (every file in the tree, as the user edits them);
//   - the types pack (public/types/*.json, written by build-starter-snapshot.mjs),
//     the starter's node_modules declarations, which the snapshot is pruned of;
//   - the VM, through `vm/*` requests the page answers: .nuxt (the auto-import and
//     component declarations nuxt writes) and packages installed later.
import './shims'
import ts from 'typescript'
import { createConnection, createServer, createTypeScriptProject, FileType, type FileStat } from '@volar/language-server/browser'
import { createParsedCommandLine, createParsedCommandLineByJson, createVueLanguagePlugin, names, VueVirtualCode } from '@vue/language-core'
import { createVueLanguageServicePlugins, type LanguageService } from '@vue/language-service'
import { create as createTypeScriptSemanticPlugin } from 'volar-service-typescript/lib/plugins/semantic'
import { create as createTypeScriptDirectiveCommentPlugin } from 'volar-service-typescript/lib/plugins/directiveComment'
import { getComponentDirectives } from '@vue/typescript-plugin/lib/requests/getComponentDirectives'
import { getComponentNames } from '@vue/typescript-plugin/lib/requests/getComponentNames'
import { getComponentProps } from '@vue/typescript-plugin/lib/requests/getComponentProps'
import { getComponentSlots } from '@vue/typescript-plugin/lib/requests/getComponentSlots'
import { getElementAttrs } from '@vue/typescript-plugin/lib/requests/getElementAttrs'
import { getElementNames } from '@vue/typescript-plugin/lib/requests/getElementNames'
import { isRefAtPosition } from '@vue/typescript-plugin/lib/requests/isRefAtPosition'
import { URI } from 'vscode-uri'
import { ROOT } from './root'

const connection = createConnection()
const server = createServer(connection)

// The types pack is the starter's: every declaration and package.json of the
// packages the .nuxt tsconfigs read, at their real paths in pnpm's node_modules/.pnpm,
// and the symlinks pnpm made, which the snapshot keeps but this worker cannot read.
interface Pack { ids: string[], links: Record<string, string>, files: Record<string, string> }
let pack: Pack | undefined
let ids = new Set<string>()
let links = new Map<string, string>()
const packDirs = new Map<string, Map<string, FileType>>()
const addEntry = (path: string, type: FileType) => {
  for (let child = path; child !== '/'; type = FileType.Directory) {
    const at = child.lastIndexOf('/')
    const dir = child.slice(0, at) || '/'
    let entries = packDirs.get(dir)
    if (!entries) packDirs.set(dir, entries = new Map())
    if (entries.has(child.slice(at + 1))) return
    entries.set(child.slice(at + 1), type)
    child = dir
  }
}
// What nuxt generated in .nuxt, read from the VM in one go: the server would
// otherwise find those files one round of reads at a time, rebuilding its programs
// after each. The page says when one changes.
const generated = new Map<string, string>()
connection.onNotification('playground/changed', ({ paths }: { paths: string[] }) => {
  for (const path of paths) generated.delete(path)
})
// The worker is named after the starter (vue.ts).
const packFetch = fetch(new URL(`/types/nuxt-${self.name}.json`, self.location.origin)).then(r => r.json() as Promise<Pack>)
// The packages in the VM that the pack does not hold, such as a share link's or a
// module's, added to it whole: their declarations and package.json files, read in one
// go, as .nuxt is. TypeScript would otherwise find them one import at a time, each a
// round of reads from the VM and a rebuild of its program: zod's 258 declarations took
// 25 s that way. A package too big to read (vue.ts) is left to those reads.
async function loadPackages() {
  const next = await connection.sendRequest<Record<string, string> | null>('vm/links', {})
  if (!next) return
  links = new Map(Object.entries(next))
  for (const path of links.keys()) addEntry(path, FileType.Directory)
  const fresh = new Set<string>()
  for (const real of links.values()) {
    const id = /^\/node_modules\/\.pnpm\/([^/]+)\//.exec(real)?.[1]
    if (id && !ids.has(id)) fresh.add(id)
  }
  if (!fresh.size) return
  const read = await connection.sendRequest<{ ids: string[], files: Record<string, string> } | null>('vm/packages', { ids: [...fresh] })
  for (const [path, text] of Object.entries(read?.files ?? {})) {
    pack!.files[path] = text
    addEntry(path, FileType.File)
  }
  for (const id of read?.ids ?? []) ids.add(id)
}
// Started by the first read, which comes once the connection listens. Every read
// waits for it, and for the packages an install brought, which chain on to it.
let ready: Promise<void> | undefined
const whenReady = () => ready ??= busyWhile(Promise.all([
  connection.sendRequest<Record<string, string>>('vm/generated', {}),
  packFetch
]).then(([files, p]) => {
  for (const [path, text] of Object.entries(files ?? {})) generated.set(path, text)
  for (const path of Object.keys(p.files)) addEntry(path, FileType.File)
  for (const path of Object.keys(p.links)) addEntry(path, FileType.Directory)
  ids = new Set(p.ids)
  links = new Map(Object.entries(p.links))
  pack = p
}).then(() => loadPackages().catch(() => {})))
// The page says so after an install, before it reports the files that changed.
connection.onNotification('playground/installed', () => {
  ready = busyWhile(whenReady().then(() => loadPackages().catch(() => {})))
})

const normalize = (path: string) => {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return `/${out.join('/')}`
}
// What TypeScript resolves pnpm's packages through: a package's dependencies are
// siblings of its real directory, not of the node_modules/<name> symlink. `path` and
// the links are the project's, `/`-rooted.
const realpathInProject = (path: string) => {
  let out = ''
  for (const part of path.split('/').slice(1)) if (part) out = links.get(`${out}/${part}`) ?? `${out}/${part}`
  return out || '/'
}
// The project's path of a server path under ROOT (see root.ts).
const inProject = (path: string) => path === ROOT ? '/' : path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length) : undefined
// Where Volar looks for TypeScript's lib files when TypeScript runs in a browser.
const LIB = '/node_modules/typescript/lib'
const realpath = (path: string) => {
  path = normalize(path)
  const project = inProject(path)
  if (project === undefined) return path
  const real = realpathInProject(project)
  return real === '/' ? ROOT : ROOT + real
}
// TypeScript in a worker has no `sys`, and Volar takes realpath and case sensitivity
// from the one of the TypeScript it is given: this one, whose exports are getters.
const tsWithSys: typeof ts = Object.create(ts, { sys: { value: {
  args: [],
  newLine: '\n',
  useCaseSensitiveFileNames: true,
  realpath,
  resolvePath: normalize,
  directoryExists: () => false,
  fileExists: () => false,
  readFile: () => undefined,
  readDirectory: () => [],
  getDirectories: () => [],
  getCurrentDirectory: () => ROOT,
  getExecutingFilePath: () => `${LIB}/typescript.js`,
  write() {},
  writeFile() {},
  createDirectory() {},
  exit() {}
} } })

// What the pack answers for alone, so TypeScript's many lookups there never wait on
// the VM: the packages it holds, the names pnpm would have linked, and the two this
// worker brings (TypeScript's lib files, Vue's template helper types), which are not
// in the VM at all.
const packOwns = (real: string) => {
  if (/^\/node_modules\/(typescript|@vue\/language-core)(\/|$)/.test(real)) return true
  // pnpm links every package into node_modules, its scopes and the hidden hoisting in
  // node_modules/.pnpm/node_modules, so a name there that is not a link (realpath
  // resolved those) does not exist.
  if (/^\/node_modules\/(\.pnpm\/node_modules\/)?(@[^/]+\/)?[^./][^/]*(\/|$)/.test(real)) return true
  const id = /^\/node_modules\/\.pnpm\/([^/]+)(\/|$)/.exec(real)?.[1]
  return !!id && ids.has(id)
}
// A program built while some of its files were still on their way from the VM
// typed them as missing, and the server does not check again by itself: once the
// reads settle, it is told to publish the diagnostics again.
let pending = 0
let refresh: ReturnType<typeof setTimeout> | undefined
const vm = async <T>(method: string, path: string) => {
  pending++
  clearTimeout(refresh)
  report()
  try {
    return await connection.sendRequest<T>(method, { path })
  } finally {
    if (--pending === 0) refresh = setTimeout(() => void server.languageFeatures.requestRefresh(false), 300)
    report()
  }
}

// Whether types are still on their way, which the editor shows in its status bar: while
// the VM sets the project up (the page says: nuxt dev writes .nuxt as it starts), while
// packages load, and while reads from the VM are pending. Sent as LSP work-done
// progress once it has lasted 250 ms, and ended once it has been over for a second, so
// a quick read shows nothing, the gaps between rounds of reads do not flicker it, and
// the problems the last round settles are published before it ends.
let settling = false
let loads = 0
let progress: Promise<{ done: () => void }> | undefined
let reportTimer: ReturnType<typeof setTimeout> | undefined
function report() {
  const busy = settling || loads > 0 || pending > 0
  clearTimeout(reportTimer)
  reportTimer = setTimeout(() => {
    if (busy && !progress) {
      progress = connection.window.createWorkDoneProgress().then((reporter) => {
        reporter.begin('Loading types')
        return reporter
      })
    } else if (!busy && progress) {
      void progress.then(reporter => reporter.done())
      progress = undefined
    }
  }, busy ? 250 : 1000)
}
function busyWhile(work: Promise<void>) {
  loads++
  report()
  return work.finally(() => {
    loads--
    report()
  })
}
connection.onNotification('playground/settling', (params: { settling: boolean }) => {
  settling = params.settling
  report()
})
const directory: FileStat = { type: FileType.Directory, ctime: 0, mtime: 0, size: 0 }

// Outside ROOT there are only ROOT's and LIB's directories, and LIB's files.
const outsideEntries = (path: string) => {
  const entries = new Map<string, FileType>()
  for (const target of [ROOT, LIB]) {
    const prefix = path === '/' ? '/' : `${path}/`
    if (target.startsWith(prefix)) entries.set(target.slice(prefix.length).split('/')[0]!, FileType.Directory)
  }
  if (path === LIB) for (const name of packDirs.get(LIB)?.keys() ?? []) entries.set(name, FileType.File)
  return entries
}

server.fileSystem.install('file', {
  async stat(uri): Promise<FileStat | undefined> {
    await whenReady()
    const path = normalize(uri.path)
    const project = inProject(path)
    if (project === undefined) {
      const text = path.startsWith(`${LIB}/`) ? pack!.files[path] : undefined
      if (text !== undefined) return { type: FileType.File, ctime: 0, mtime: 0, size: text.length }
      return path === '/' || `${ROOT}/`.startsWith(`${path}/`) || `${LIB}/`.startsWith(`${path}/`) ? directory : undefined
    }
    const real = realpathInProject(project)
    const text = pack!.files[real] ?? generated.get(project)
    if (text !== undefined) return { type: FileType.File, ctime: 0, mtime: 0, size: text.length }
    if (packOwns(real)) return packDirs.has(real) ? directory : undefined
    return await vm<FileStat | null>('vm/stat', project) ?? (packDirs.has(real) ? directory : undefined)
  },
  async readFile(uri) {
    await whenReady()
    const path = normalize(uri.path)
    const project = inProject(path)
    if (project === undefined) return path.startsWith(`${LIB}/`) ? pack!.files[path] : undefined
    const real = realpathInProject(project)
    if (real in pack!.files) return pack!.files[real]
    if (generated.has(project)) return generated.get(project)
    if (packOwns(real)) return undefined
    return await vm<string | null>('vm/readFile', project) ?? undefined
  },
  async readDirectory(uri) {
    await whenReady()
    const path = normalize(uri.path)
    const project = inProject(path)
    if (project === undefined) return [...outsideEntries(path)]
    const real = realpathInProject(project)
    const entries = new Map(packDirs.get(real))
    if (!packOwns(real)) {
      for (const [name, type] of await vm<[string, FileType][]>('vm/readDirectory', project) ?? []) entries.set(name, type)
    }
    return [...entries]
  }
})

const TYPES_ROOT = `${ROOT}/node_modules/@vue/language-core/types`
const project = createTypeScriptProject(tsWithSys, undefined, async ({ configFileName, sys }) => {
  // The parse reads through `sys`, which answers from what it has read so far: parse
  // again until a parse asks for nothing new.
  let commandLine
  for (;;) {
    const version = sys.version
    commandLine = configFileName
      ? createParsedCommandLine(ts, sys, configFileName)
      : createParsedCommandLineByJson(ts, sys, sys.getCurrentDirectory(), {})
    await sys.sync()
    if (sys.version === version) break
  }
  commandLine.vueOptions.typesRoot = TYPES_ROOT
  return {
    languagePlugins: [createVueLanguagePlugin(ts, commandLine.options, commandLine.vueOptions, (uri: URI) => uri.path)]
  }
})

// What the Vue plugins ask tsserver for in VS Code, answered from this worker's own
// TypeScript program, as the Vue SFC playground does.
async function context(fileName: string) {
  const uri = URI.file(fileName)
  const service = await project.getLanguageService(uri) as LanguageService
  const language = service.context.language
  // Provided by volar-service-typescript's semantic plugin.
  const tsService = (service.context.inject as (key: string) => ts.LanguageService)('typescript/languageService')
  const program = tsService.getProgram()!
  const sourceScript = language.scripts.get(uri)
  const root = sourceScript?.generated?.root
  // The requests are written for tsserver, whose scripts are keyed by file name, not URI.
  return { language: language as any, tsService, program, sourceScript: sourceScript as any, virtualCode: root instanceof VueVirtualCode ? root : undefined }
}
const vuePlugins = createVueLanguageServicePlugins(ts, {
  async getComponentDirectives(fileName) {
    return getComponentDirectives(ts, (await context(fileName)).program, fileName)
  },
  async getComponentNames(fileName) {
    const c = await context(fileName)
    return c.virtualCode && getComponentNames(ts, c.program, c.virtualCode)
  },
  async getComponentProps(fileName, position) {
    const c = await context(fileName)
    return c.virtualCode && getComponentProps(ts, c.tsService, c.program, c.language, c.sourceScript, c.virtualCode, position)
  },
  async getComponentSlots(fileName) {
    const c = await context(fileName)
    return c.virtualCode && getComponentSlots(ts, c.program, c.virtualCode)
  },
  async getElementAttrs(fileName, tag) {
    return getElementAttrs(ts, (await context(fileName)).program, fileName, tag)
  },
  async getElementNames(fileName) {
    return getElementNames(ts, (await context(fileName)).program, fileName)
  },
  async isRefAtPosition(fileName, position) {
    const c = await context(fileName)
    return c.virtualCode && isRefAtPosition(ts, c.language, c.program, c.sourceScript, c.virtualCode, position)
  },
  collectExtractProps: () => undefined,
  getComponentMeta: () => undefined,
  getImportPathForFile: () => undefined,
  resolveModuleName: () => undefined,
  getDocumentHighlights: () => undefined,
  getEncodedSemanticClassifications: () => undefined,
  getQuickInfoAtPosition: () => undefined,
  getAutoImportSuggestions: () => undefined,
  resolveAutoImportCompletionEntry: () => undefined
}).filter(plugin => !['vue-extract-file', 'vue-document-drop', 'vue-document-highlights', 'typescript-semantic-tokens', 'vue-template (jade)', 'pug-beautify'].includes(plugin.name!))

// In VS Code, @vue/typescript-plugin also asks TypeScript for completions at the second
// place a template expression is generated, inside setup, where its bindings and
// auto-imports are in scope (its preprocessLanguageService). Without it `@click="h"`
// lists only the component instance's members, not the `hello` setup declares. That
// code expects tsserver's positions, which come after the source file's text, so this
// is the same merge on this project's positions. An empty expression (`@click=""`) has
// no second place: it is generated as `__VLS_ctx.` alone, and the names in scope are
// asked for where that starts, which is inside setup too.
const typescriptPlugin = createTypeScriptSemanticPlugin(ts)
const createTypeScript = typescriptPlugin.create
typescriptPlugin.create = (context) => {
  const created = createTypeScript(context)
  const service = created.provide!['typescript/languageService']() as ts.LanguageService
  const getCompletions = service.getCompletionsAtPosition.bind(service)
  service.getCompletionsAtPosition = (fileName, position, ...rest) => {
    const result = getCompletions(fileName, position, ...rest)
    const sourceScript = context.language.scripts.get(URI.file(fileName))
    const root = sourceScript?.generated?.root
    const serviceScript = root instanceof VueVirtualCode && sourceScript!.generated!.languagePlugin.typescript?.getServiceScript(root)
    if (!result || !serviceScript) return result
    const map = context.language.maps.get(serviceScript.code, sourceScript!)
    const offsets: number[] = []
    for (const [sourceOffset] of map.toSourceLocation(position)) {
      for (const [offset, mapping] of map.toGeneratedLocation(sourceOffset)) {
        if ((mapping.data as { __importCompletion?: boolean }).__importCompletion) offsets.push(offset)
      }
    }
    const access = `${names.ctx}.`
    if (!offsets.length && serviceScript.code.snapshot.getText(position - access.length, position) === access) offsets.push(position - access.length)
    const seen = new Set(result.entries.map(entry => entry.name))
    for (const offset of offsets) {
      for (const entry of getCompletions(fileName, offset, ...rest)?.entries ?? []) {
        if (entry.kind !== 'warning' && !entry.name.startsWith('__VLS_') && !seen.has(entry.name)) {
          seen.add(entry.name)
          // What setup declares ranks above the instance's members and Nuxt's auto-imports
          // (TypeScript's LocalDeclarationPriority): with nothing typed yet, `hello` comes
          // first instead of after a hundred auto-imports.
          result.entries.push(entry.sortText <= '11' ? { ...entry, sortText: '10' } : entry)
        }
      }
    }
    return result
  }
  return created
}

connection.onInitialize(params => server.initialize(params, project, [
  typescriptPlugin,
  createTypeScriptDirectiveCommentPlugin(),
  ...vuePlugins
]))
connection.onInitialized(() => {
  server.initialized()
  // Only then does the server hear the page's workspace/didChangeWatchedFiles (what
  // nuxt writes to .nuxt, what an install links): the patterns are the client's to
  // watch, and the page reports those paths whatever they are.
  void server.fileWatcher.watchFiles(['**/*'])
})
connection.onShutdown(server.shutdown)
// codelet opens a definition outside the tree (a package's .d.ts) as a readonly tab it
// fills through this request.
connection.onRequest('codelet/readFile', async ({ path }: { path: string }) => await server.fileSystem.readFile(URI.file(path)) ?? '')
connection.listen()
