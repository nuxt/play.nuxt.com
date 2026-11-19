// Where the Vue language server sees the project. codelet's paths are /-rooted, but
// TypeScript never lists the filesystem's root when it expands a tsconfig's include
// patterns, so .nuxt/tsconfig.node.json's ../nuxt.config.* would match nothing there.
// The channel in vue.ts moves every file:// URI between the two.
export const ROOT = '/project'
