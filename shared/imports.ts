// A project imported from a forge by the page's own path: a directory of a public
// repository, such as /github/nuxt/examples/examples/routing/pages. The page loads
// it over the starter (usePlayground.ts) from GET /api/import/<the same path>
// (server/api/import/[...path].get.ts), which reads it through forges (forges.link).
//
//   /<forge>/<owner>/<repo>[/<dir>]           the default branch
//   /<forge>/<owner>/<repo>/tree/<ref>[/<dir>] a branch, tag or commit, as GitHub's
//                                             web URLs have it (GitLab's -/tree/<ref>,
//                                             Codeberg's src/branch/<ref> and
//                                             Bitbucket's src/<ref> work too; a blob
//                                             URL imports its file's directory)
//   ?ref=<ref>                                a ref with a slash in it, over the path's
//
// <forge> is a name below or its host, so a web URL opens with its https:// replaced by
// the playground's origin. A GitLab project in a subgroup ends at the "-" of its web
// URL: /gitlab/group/subgroup/project/-/tree/main/playground.

export const FORGES = {
  github: { label: 'GitHub', host: 'github.com', icon: 'i-simple-icons-github' },
  gitlab: { label: 'GitLab', host: 'gitlab.com', icon: 'i-simple-icons-gitlab' },
  codeberg: { label: 'Codeberg', host: 'codeberg.org', icon: 'i-simple-icons-codeberg' },
  bitbucket: { label: 'Bitbucket', host: 'bitbucket.org', icon: 'i-simple-icons-bitbucket' }
} as const
export type ForgeName = keyof typeof FORGES

export interface ImportSource {
  forge: ForgeName
  /** The namespace, which has slashes for a GitLab subgroup. */
  owner: string
  name: string
  /** The directory inside the repository, without slashes around it; '' for its root. */
  dir: string
  /** A branch, tag or commit; the default branch when absent. */
  ref?: string
}

const forgeNamed = (segment: string) => (Object.keys(FORGES) as ForgeName[]).find(f => f === segment || FORGES[f].host === segment)

/** The import a playground path names, such as /github/nuxt/examples/examples/hello-world; undefined for any other path. */
export function parseImport(pathname: string, ref?: string | null): ImportSource | undefined {
  let segments: string[]
  try {
    segments = pathname.split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return undefined
  }
  if (/^https?:$/.test(segments[0] ?? '')) segments.shift()
  const forge = forgeNamed(segments.shift() ?? '')
  if (!forge) return undefined
  let owner: string | undefined
  let name: string | undefined
  let rest: string[]
  const dash = forge === 'gitlab' ? segments.indexOf('-') : -1
  if (dash > 1) {
    name = segments[dash - 1]
    owner = segments.slice(0, dash - 1).join('/')
    rest = segments.slice(dash + 1)
  } else {
    [owner, name] = segments
    rest = segments.slice(2)
  }
  name = name?.replace(/\.git$/, '')
  if (!owner || !name) return undefined
  // The web URL's route to a ref: tree/<ref>, blob/<ref>, src/<ref> or src/branch/<ref>.
  let at: string | undefined
  if (['tree', 'blob', 'src'].includes(rest[0]!) && rest.length > 1) {
    const kind = forge === 'codeberg' && ['branch', 'tag', 'commit'].includes(rest[1]!) ? 1 : 0
    at = rest[1 + kind]
    // A blob URL is a file's: its directory is imported.
    rest = rest.slice(2 + kind, rest[0] === 'blob' ? -1 : undefined)
  }
  return { forge, owner, name, dir: rest.join('/'), ref: ref || at || undefined }
}

/**
 * The import a pasted URL names: a forge's web URL, with or without https://, such as
 * github.com/nuxt/nuxt/tree/main/playground, or a playground import URL.
 */
export function parseImportUrl(input: string): ImportSource | undefined {
  const text = input.trim()
  let url: URL
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return undefined
  }
  const ref = url.searchParams.get('ref')
  return parseImport(`/${url.hostname.replace(/^www\./, '')}${url.pathname}`, ref) ?? parseImport(url.pathname, ref)
}

/** The playground path of an import, with its ref in ?ref= when it has one. */
export function importPath({ forge, owner, name, dir, ref }: ImportSource) {
  const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/')
  // "-" ends a subgroup's project path, as in GitLab's own URLs.
  const path = `/${forge}/${encode(owner)}/${encodeURIComponent(name)}${owner.includes('/') ? '/-' : ''}${dir ? `/${encode(dir)}` : ''}`
  return ref ? `${path}?ref=${encodeURIComponent(ref)}` : path
}

/** The directory's page on its forge, at `ref` (a commit sha once known). */
export function importWebUrl({ forge, owner, name, dir }: ImportSource, ref: string) {
  const root = `https://${FORGES[forge].host}/${owner}/${name}`
  const tree = { github: 'tree', gitlab: '-/tree', codeberg: 'src/commit', bitbucket: 'src' }[forge]
  return `${root}/${tree}/${ref}${dir ? `/${dir}` : ''}`
}

/** A short name for an import: owner/repo/dir. */
export const importName = ({ owner, name, dir }: ImportSource) => [owner, name, dir].filter(Boolean).join('/')
