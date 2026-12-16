import { importPath } from '#shared/imports'
import { templateImportSource, templateRepoUrl, type NuxtTemplate, type TemplatesResponse } from '#shared/templates'

// The open-source templates from nuxt.com/templates, normalized for the playground's
// template picker. nuxt.com serves its template entries through its content list API
// (/api/content/site/list, under /templates/*) and their daily build/metadata check
// through /api/templates/health, without CORS headers.

const NUXT_CONTENT_LIST = 'https://nuxt.com/api/content/site/list'
const NUXT_TEMPLATE_HEALTH = 'https://nuxt.com/api/templates/health'
const CURRENT_NUXT_MAJOR = 4

interface RawContentItem {
  path: string
  data?: RawTemplate
}

interface RawTemplate {
  name?: string
  slug?: string
  description?: string
  kind?: string
  template?: string
  order?: number
  icon?: string
  repo?: string
  source?: string
  branch?: string
  demo?: string
  purchase?: string
  category?: string
  official?: boolean
  featured?: boolean
  deploy?: {
    env?: string[]
  }
}

interface RawTemplateHealth {
  archived?: boolean
  stars?: number
  nuxtMajor?: number
  check?: {
    status?: 'passed' | 'failed'
  }
}

const isOutdated = (health?: RawTemplateHealth) =>
  !!health && (!!health.archived || (health.nuxtMajor !== undefined && health.nuxtMajor < CURRENT_NUXT_MAJOR))

export default defineEventHandler(async (event): Promise<TemplatesResponse> => {
  const [listRes, healthRes] = await Promise.all([
    fetch(NUXT_CONTENT_LIST, { signal: AbortSignal.timeout(10_000) }),
    fetch(NUXT_TEMPLATE_HEALTH, { signal: AbortSignal.timeout(10_000) }).catch(() => null)
  ])
  if (!listRes.ok) {
    throw createError({ statusCode: 502, statusMessage: `nuxt.com answered HTTP ${listRes.status} for templates` })
  }

  const items = await listRes.json() as RawContentItem[]
  const health = healthRes?.ok ? await healthRes.json().catch(() => ({})) as Record<string, RawTemplateHealth> : {}

  const entries = items
    .filter(item => item.path.startsWith('/templates/') && !item.path.split('/').pop()!.startsWith('.') && item.data?.name && item.data?.slug)
    .map(item => item.data!)

  const templates: NuxtTemplate[] = []
  const order = new Map<string, number>()

  for (const entry of entries) {
    const slug = entry.slug!
    const h = health[slug]
    // nuxt.com/templates hides archived repositories from its gallery.
    if (h?.archived) continue
    // The module starter is a Nuxt module workspace, not a standalone Nuxt app.
    if (entry.template === 'module') continue

    const source = templateImportSource(entry)
    if (!source) continue

    const starter = entry.kind === 'starter'
    if (starter && entry.order !== undefined) order.set(slug, entry.order)

    templates.push({
      slug,
      name: entry.name!,
      description: entry.description ?? '',
      category: starter ? 'starter' : (entry.category ?? 'app'),
      importPath: importPath(source),
      repo: `${source.owner}/${source.name}`,
      repoUrl: templateRepoUrl(source),
      branch: source.ref,
      dir: source.dir || undefined,
      image: starter ? undefined : `https://nuxt.com/assets/templates/${encodeURIComponent(slug)}.webp`,
      icon: starter ? (entry.icon === 'i-custom-nuxt' ? 'i-simple-icons-nuxt' : entry.icon) : undefined,
      official: Boolean(entry.official || starter),
      featured: Boolean(entry.featured),
      starter,
      demo: entry.demo,
      stars: h?.stars,
      nuxtMajor: h?.nuxtMajor,
      needsEnv: Boolean(entry.deploy?.env?.length),
      checkStatus: h?.check?.status
    })
  }

  // Matches nuxt.com/templates's recommended ordering: current & passing first, then
  // featured and official templates, with starters ordered by their nuxt.com order.
  templates.sort((a, b) =>
    Number(isOutdated(health[a.slug])) - Number(isOutdated(health[b.slug]))
    || Number(a.checkStatus === 'failed') - Number(b.checkStatus === 'failed')
    || Number(b.featured) - Number(a.featured)
    || Number(b.official) - Number(a.official)
    || Number(a.starter) - Number(b.starter)
    || ((order.get(a.slug) ?? 99) - (order.get(b.slug) ?? 99))
    || ((b.stars ?? -1) - (a.stars ?? -1))
    || a.name.localeCompare(b.name)
  )

  setHeader(event, 'Cache-Control', 'public, max-age=300, s-maxage=3600')
  return { templates }
})
