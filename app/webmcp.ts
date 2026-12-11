// WebMCP (https://webmachinelearning.github.io/webmcp/): the playground's own actions
// as tools that an agent driving this tab can call, through the browser's agent, an
// extension, Playwright or agent-browser, instead of typing into the editor. Chrome and
// Edge expose document.modelContext in an origin trial or behind a flag; elsewhere
// nothing registers. Paths are as in share links: inside the project, no leading slash.
import type { FileSystem } from '~/lib/workbench/fs/filesystem'
import { HIDDEN } from './composables/usePlayground'
import { importPath, parseImport } from '#shared/imports'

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
      description: 'Where the playground is: the Nuxt version it runs (nuxt.major is 4, the default, or 5 for Nuxt 5 nightly, which the page loads at ?nuxt=5), the repository directory it imported, if any (import: its files, commit sha, and what was changed or left out to run it), its start phase (ready once the preview has rendered), the preview\'s path, HTTP status and title (and its text when it is an error page), the last lines of the terminal, where nuxt dev logs build errors, and the project\'s files, without node_modules and .nuxt.',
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
      name: 'open_repository',
      title: 'Open a repository directory',
      description: 'Loads the page again on a Nuxt project from a public repository on GitHub, GitLab, Codeberg or Bitbucket, in place of the starter: a directory of it, such as a Nuxt module\'s playground or an example, at a branch, tag or commit. Its package.json\'s dependencies are installed, and nuxt, vue and vue-router run at the starter\'s versions. The page navigates, so call get_status after it until phase is "ready" (or "error", with the reason).',
      inputSchema: {
        type: 'object',
        properties: {
          repo: { type: 'string', description: 'The directory\'s web URL, such as https://github.com/nuxt/examples/tree/main/examples/hello-world, or github/<owner>/<repo>/<dir>' },
          ref: { type: 'string', description: 'A branch, tag or commit, over the one in the URL; the default branch without either' }
        },
        required: ['repo']
      },
      execute: async ({ repo, ref }: { repo: string, ref?: string }) => {
        const source = parseImport(repo, ref)
        if (!source) throw new Error(`Not a repository directory on GitHub, GitLab, Codeberg or Bitbucket: ${repo}`)
        const path = importPath(source)
        // After returning: a navigation during the call ends it with no output (see open_preview).
        setTimeout(() => location.assign(path), 100)
        return `Loading ${path}.`
      }
    },
    {
      name: 'create_share_link',
      title: 'Create a share link',
      description: 'A URL that opens this project in the Nuxt playground for anyone, on the Nuxt version it runs now (?nuxt=5 for Nuxt 5): the files added, changed or deleted from that version\'s starter, gzipped into the link, and the editor\'s open tabs and the preview\'s path. On a project imported from a repository, the link is that import at the commit it loaded, with the files changed from it. This is the reproduction to hand to a person.',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => playground.share()
    }
  ]
  for (const tool of tools) modelContext.registerTool(tool, { signal }).catch(e => console.warn('[webmcp]', tool.name, e))
}
