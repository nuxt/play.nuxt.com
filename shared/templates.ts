import { FORGES, importPath, importWebUrl, parseImport, parseImportUrl, type ForgeName, type ImportSource } from './imports'

// Templates from nuxt.com/templates that have a public repository the playground can
// import (GET /api/templates). Paid templates without a public repository, archived
// repositories and the Nuxt module starter (a workspace, not an app) are left out.

export const TEMPLATE_CATEGORIES = [
  { value: 'starter', label: 'Starters' },
  { value: 'dashboard', label: 'Dashboard' },
  { value: 'saas', label: 'SaaS' },
  { value: 'landing', label: 'Landing' },
  { value: 'docs', label: 'Docs' },
  { value: 'ai', label: 'AI' },
  { value: 'content', label: 'Blog & Content' },
  { value: 'portfolio', label: 'Portfolio' },
  { value: 'ecommerce', label: 'E-commerce' },
  { value: 'app', label: 'Apps' }
] as const

export interface NuxtTemplate {
  slug: string
  name: string
  description: string
  category: string
  /** Playground import path, such as /github/nuxt-ui-templates/dashboard. */
  importPath: string
  /** Repository slug shown on the card, such as nuxt-ui-templates/dashboard. */
  repo: string
  /** Web URL to the repository (or its branch/directory) on its forge. */
  repoUrl: string
  branch?: string
  dir?: string
  /** Preview screenshot on nuxt.com (16:9 webp); absent for starters. */
  image?: string
  icon?: string
  official: boolean
  featured: boolean
  starter: boolean
  demo?: string
  stars?: number
  nuxtMajor?: number
  /** Declares required environment variables on nuxt.com (deploy.env). */
  needsEnv: boolean
  checkStatus?: 'passed' | 'failed'
}

export interface TemplatesResponse {
  templates: NuxtTemplate[]
}

const SOURCE_PREFIXES: Record<string, ForgeName> = {
  gh: 'github',
  github: 'github',
  gitlab: 'gitlab',
  codeberg: 'codeberg',
  bitbucket: 'bitbucket'
}

/**
 * Resolves a nuxt.com template entry's `source` (e.g. `gh:nuxt-content/docus/.starters/default`)
 * or `repo` (e.g. `nuxt-ui-templates/dashboard`, with optional `branch`) into an ImportSource,
 * verifying it round-trips cleanly through `importPath` and `parseImport`.
 */
export function templateImportSource(entry: { repo?: string, source?: string, branch?: string }): ImportSource | undefined {
  let candidate: ImportSource | undefined
  if (entry.source) {
    const match = entry.source.match(/^([a-z]+):([^#]+?)(?:#(.+))?$/)
    const forge = match && SOURCE_PREFIXES[match[1]!]
    if (forge && match[2]) {
      const [owner, name, ...rest] = match[2].split('/').filter(Boolean)
      if (owner && name) {
        candidate = { forge, owner, name, dir: rest.join('/'), ref: match[3] || entry.branch || undefined }
      }
    }
  }
  if (!candidate && entry.repo) {
    if (entry.repo.includes('://')) {
      const parsed = parseImportUrl(entry.repo)
      candidate = parsed ? { ...parsed, ref: parsed.ref ?? (entry.branch || undefined) } : undefined
    } else {
      const [owner, name, ...rest] = entry.repo.split('/').filter(Boolean)
      if (owner && name) {
        candidate = { forge: 'github', owner, name, dir: rest.join('/'), ref: entry.branch || undefined }
      }
    }
  }
  if (!candidate) return undefined
  const [pathname, search] = importPath(candidate).split('?')
  const roundTrip = parseImport(pathname!, search ? new URLSearchParams(search).get('ref') : undefined)
  if (
    !roundTrip
    || roundTrip.forge !== candidate.forge
    || roundTrip.owner !== candidate.owner
    || roundTrip.name !== candidate.name
    || roundTrip.dir !== candidate.dir
    || roundTrip.ref !== candidate.ref
  ) {
    return undefined
  }
  return candidate
}

export function templateRepoUrl(source: ImportSource): string {
  if (!source.ref && !source.dir) return `https://${FORGES[source.forge].host}/${source.owner}/${source.name}`
  return importWebUrl(source, source.ref ?? 'HEAD')
}

export function templateImportPath(entry: { repo?: string, source?: string, branch?: string }): string | undefined {
  const source = templateImportSource(entry)
  return source ? importPath(source) : undefined
}
