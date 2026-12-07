import { z } from 'zod'
import { useEvent } from 'nitropack/runtime'

// POST /api/share as an MCP tool (server/utils/share.ts).
export default defineMcpTool({
  name: 'create_reproduction',
  title: 'Create a Nuxt Playground reproduction',
  description: 'Makes a play.nuxt.com share link: a URL that opens a Nuxt project running in the browser, with an editor, a terminal and a live preview. Use it for bug reproductions and small demos. Send only the files that differ from Nuxt\'s minimal starter (app/app.vue, nuxt.config.ts, package.json, public/, tsconfig.json). Nothing is stored: the files are in the URL.',
  inputSchema: {
    files: z.record(z.string(), z.string().nullable()).optional().describe('Paths inside the project, such as "app/app.vue" or "app/pages/index.vue", to their full text, or null to delete a starter file. Add dependencies in package.json; they install when the link opens.'),
    nuxt: z.union([z.literal(4), z.literal(5)]).optional().describe('5 for the Nuxt 5 nightly starter; Nuxt 4 when left out.'),
    repo: z.string().optional().describe('Start from a directory of a public GitHub, GitLab, Codeberg or Bitbucket repository instead of the starter, by its web URL, such as https://github.com/nuxt/examples/tree/main/examples/hello-world. "files" are then what differs from it.'),
    ref: z.string().optional().describe('A branch, tag or commit of "repo".')
  },
  outputSchema: { url: z.string().describe('The share link') },
  annotations: { readOnlyHint: true, openWorldHint: false },
  handler: async (input) => {
    try {
      const url = await createShareUrl(input, getRequestURL(useEvent()).origin)
      return { content: [{ type: 'text', text: url }], structuredContent: { url } }
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: (error as { message?: string }).message ?? String(error) }] }
    }
  }
})
