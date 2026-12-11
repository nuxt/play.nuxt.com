import { STARTERS } from '#shared/starters'

// What POST /api/share takes, for an agent that finds the endpoint and GETs it first.
// /llms.txt says the same in prose.
export default defineEventHandler((event) => {
  const origin = getRequestURL(event).origin
  return {
    description: 'Creates a Nuxt Playground share link: a URL that opens a Nuxt project in the browser with your files. Use it for bug reproductions and small demos. Nothing is stored: the files are in the URL.',
    method: 'POST',
    url: `${origin}/api/share`,
    contentType: 'application/json',
    body: {
      type: 'object',
      properties: {
        files: {
          type: 'object',
          description: 'The files that differ from the starter (Nuxt\'s minimal starter: app/app.vue, nuxt.config.ts, package.json, public/, tsconfig.json). Keys are paths inside the project, such as "app/app.vue" or "app/pages/index.vue"; values are the full text, or null to delete a starter file. Add dependencies in package.json; they install when the link opens.',
          additionalProperties: { type: ['string', 'null'] }
        },
        nuxt: { enum: Object.values(STARTERS).map(s => Number(s.major)), description: '5 for the Nuxt 5 nightly starter; Nuxt 4 when left out.' },
        repo: { type: 'string', description: 'Start from a directory of a public GitHub, GitLab, Codeberg or Bitbucket repository instead of the starter, by its web URL, such as https://github.com/nuxt/examples/tree/main/examples/hello-world. "files" are then what differs from it.' },
        ref: { type: 'string', description: 'A branch, tag or commit of "repo".' },
        open: { type: 'array', items: { type: 'string' }, description: 'The files the editor opens, as tabs, such as ["nuxt.config.ts", "app/app.vue"]; the first is the one shown. Without it, the editor opens the files in "files" that differ from the starter, in path order, or app/app.vue when none do.' },
        preview: { type: 'string', description: 'The path the preview opens on, such as "/about"; "/" when left out.' }
      },
      required: ['files']
    },
    response: { url: `${origin}/#files=H4sIA…` },
    example: `curl -X POST ${origin}/api/share -H 'content-type: application/json' -d '{ "files": { "app/app.vue": "<template><h1>Hello</h1></template>" } }'`,
    mcp: { server: 'https://nuxt.com/mcp', tool: 'create-reproduction' },
    docs: `${origin}/llms.txt`
  }
})
