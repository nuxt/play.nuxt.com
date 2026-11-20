// WebMCP (https://webmachinelearning.github.io/webmcp/): the playground's own actions
// as tools that an agent driving this tab can call, through the browser's agent, an
// extension, Playwright or agent-browser, instead of typing into the editor. Chrome and
// Edge expose document.modelContext in an origin trial or behind a flag; elsewhere
// nothing registers. Paths are as in share links: inside the project, no leading slash.
import type { FileSystem } from 'codelet/workbench'
import { HIDDEN } from './composables/usePlayground'

interface ModelContext {
  registerTool(tool: object, options?: { signal?: AbortSignal }): Promise<void>
}

export interface PlaygroundTools {
  /** The editor's files; null until the starter is restored. */
  files: () => FileSystem | null
  /** Sends a file's editor text to the VM, as Mod-S does. */
  save: (path: string) => unknown
  /** The share link of the project as the editor shows it, which the address bar then shows. */
  share: () => Promise<string>
  status: () => object
  /** Loads a path in the preview from the server. */
  openPreview: (path: string) => void
}

const rooted = (path: string) => `/${path.replace(/^\/+/, '')}`

export function registerTools(playground: PlaygroundTools, signal: AbortSignal) {
  const modelContext = (document as Document & { modelContext?: ModelContext }).modelContext
  if (!modelContext) return
  const project = () => {
    const files = playground.files()
    if (!files) throw new Error('The project is still loading: call get_status until phase is "ready".')
    return files
  }
  const tools = [
    {
      name: 'get_status',
      title: 'Get playground status',
      description: 'Where the playground is: the Nuxt version it runs (nuxt.major is 4, the default, or 5 for Nuxt 5 nightly, which the page loads at ?nuxt=5), its start phase (ready once the preview has rendered), the preview\'s path, HTTP status and title (and its text when it is an error page), the last lines of the terminal, where nuxt dev logs build errors, and the project\'s files, without node_modules and .nuxt.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async () => JSON.stringify({ ...playground.status(), files: playground.files()?.files().map(p => p.slice(1)) ?? [] })
    },
    {
      name: 'read_file',
      title: 'Read a project file',
      description: 'The text of a file in the Nuxt project, such as "app/app.vue" or "nuxt.config.ts", as the editor holds it.',
      inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Path inside the project, such as app/app.vue' } }, required: ['path'] },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async ({ path }: { path: string }) => {
        const files = project()
        if (files.stat(rooted(path)) !== 'file') throw new Error(`No file at ${path}`)
        return files.read(rooted(path))
      }
    },
    {
      name: 'write_files',
      title: 'Write project files',
      description: 'Creates, replaces or deletes files in the Nuxt project and saves them, so nuxt dev rebuilds and the preview updates (call get_status after to see it). Keys are paths inside the project, such as "app/pages/index.vue"; a null value deletes the file. A package.json that adds dependencies is not installed until the page loads again: run the share link.',
      inputSchema: {
        type: 'object',
        properties: { files: { type: 'object', description: 'Path to the file\'s full new text, or null to delete it', additionalProperties: { type: ['string', 'null'] } } },
        required: ['files']
      },
      execute: async ({ files: changes }: { files: Record<string, string | null> }) => {
        const files = project()
        const entries = Object.entries(changes).map(([path, text]) => [rooted(path), text] as const)
        const hidden = entries.find(([p]) => p.split('/').some(segment => HIDDEN.includes(segment)))
        if (hidden) throw new Error(`${hidden[0].slice(1)} is generated or installed, not part of the project`)
        for (const [path, text] of entries) {
          if (text === null) {
            if (files.exists(path)) files.delete(path)
          } else {
            files.write(path, text)
            await playground.save(path)
          }
        }
        return `Wrote ${entries.length} file(s).`
      }
    },
    {
      name: 'open_preview',
      title: 'Open a page in the preview',
      description: 'Starts loading a path of the app, such as "/" or "/about", in the preview from nuxt dev, as a full page load: an error thrown while rendering shows up there, where hot updates may keep the old page. Call get_status once preview.loading is false to read the page\'s status and error.',
      inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Path, query and hash, such as /about?x=1' } }, required: ['path'] },
      // It returns before the page loads: Chrome 157 ends a tool call with no output
      // when a frame of the page navigates during it.
      execute: async ({ path }: { path: string }) => {
        playground.openPreview(path.startsWith('/') ? path : `/${path}`)
        return `Loading ${path} in the preview.`
      }
    },
    {
      name: 'create_share_link',
      title: 'Create a share link',
      description: 'A URL that opens this project in the Nuxt playground for anyone, on the Nuxt version it runs now (?nuxt=5 for Nuxt 5): the files added, changed or deleted from that version\'s starter, gzipped into the link. This is the reproduction to hand to a person.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => playground.share()
    }
  ]
  for (const tool of tools) modelContext.registerTool(tool, { signal }).catch(e => console.warn('[webmcp]', tool.name, e))
}
