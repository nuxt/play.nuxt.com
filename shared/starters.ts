// The starters the playground runs (../starters/<id>), each restored from its own
// snapshot (scripts/build-starter-snapshot.mjs). The URL names one with ?nuxt=5;
// without it, as in every link made before there were two, it is v4.
import v4 from '../starters/v4/package.json'
import v5 from '../starters/v5/package.json'

export const STARTERS = {
  v4: { label: 'Nuxt 4', major: '4', packageJson: v4 },
  v5: { label: 'Nuxt 5 alpha', major: '5', packageJson: v5 }
} as const
export type StarterId = keyof typeof STARTERS
export const DEFAULT_STARTER: StarterId = 'v4'

/** The starter a ?nuxt= value names, such as "5", 5 or "v5"; undefined for any other. */
export function starterNamed(value: unknown): StarterId | undefined {
  const id = `v${String(value ?? '').replace(/^v/, '')}`
  return id in STARTERS ? id as StarterId : undefined
}

/**
 * The starter for a project's `nuxt` dependency: v5 for any Nuxt 5, such as `^5`,
 * `5.0.0-alpha.0` or `npm:nuxt-nightly@5x`, else the default.
 */
export function starterFor(spec: unknown): StarterId {
  return typeof spec === 'string' && /(?:^|[\s^~=<>v|@])5(?:\.|$|x|\s)/.test(spec) ? 'v5' : DEFAULT_STARTER
}

/** Puts the starter in a playground URL: ?nuxt=5, or no parameter for the default. */
export function withStarter(url: URL, id: StarterId) {
  if (id === DEFAULT_STARTER) url.searchParams.delete('nuxt')
  else url.searchParams.set('nuxt', STARTERS[id].major)
  return url
}
