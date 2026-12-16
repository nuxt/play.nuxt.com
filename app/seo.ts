// What the page in the preview tells search engines and link previews: its <head>, read
// from the live DOM every 500 ms (the playground runs its own Vue, so it cannot watch the
// app's useHead), which follows client-side navigations and HMR. While the SEO popover is
// open, the server's HTML for the same URL is fetched too, as a crawler that runs no
// JavaScript gets it, so a tag the app only sets after hydration shows as such, and the
// cards' images are loaded.
// The preview is same-origin: its document is readable, and a fetch() made from its
// window reaches the VM through the Service Worker, as the page's own requests do.

export interface PreviewHead {
  lang?: string
  title?: string
  /** <meta> content by name or property, lowercased; the first of each wins, as crawlers read it. */
  meta: Record<string, string>
  canonical?: string
  icon?: string
}

export interface PreviewImage { src: string, width: number, height: number }

export type CheckState = 'pass' | 'warn' | 'missing'
export interface SeoCheck { key: string, label: string, value?: string, state: CheckState, hint: string }

// The host the app thinks it runs on, which a link preview would show.
export const PREVIEW_HOST = 'localhost:3000'

export function readHead(doc: Document): PreviewHead {
  const meta: Record<string, string> = {}
  for (const el of doc.querySelectorAll('meta[name], meta[property]')) {
    const key = (el.getAttribute('property') || el.getAttribute('name'))?.trim().toLowerCase()
    const content = el.getAttribute('content')
    if (key && content !== null && !(key in meta)) meta[key] = content.trim()
  }
  const link = (rel: string) => doc.querySelector(`link[rel~="${rel}" i]`)?.getAttribute('href')?.trim() || undefined
  return {
    lang: doc.documentElement.getAttribute('lang')?.trim() || undefined,
    title: doc.querySelector('head title')?.textContent?.trim() || undefined,
    meta,
    canonical: link('canonical'),
    icon: link('icon')
  }
}

const isAbsolute = (url: string) => /^https?:\/\//i.test(url)
// An absolute URL that does not parse, such as "https://", which no crawler can fetch.
const isInvalid = (url: string) => {
  if (!isAbsolute(url)) return false
  try { return !new URL(url).host } catch { return true }
}
const chars = (n: number) => `${n} character${n === 1 ? '' : 's'}`

/** Each tag with its value and state, in the order the popover lists them. */
export function checkHead(head: PreviewHead, extra: { ssr?: PreviewHead | null, image?: PreviewImage | null, imageFailed?: boolean, favicon?: boolean }): SeoCheck[] {
  const { meta } = head
  const checks: SeoCheck[] = []

  // A tag a platform replaces with another one the page has, as og:title with the <title>, passes.
  const length = (key: string, label: string, value: string | undefined, min: number, max: number, missing: string, cut: string, fallback?: string) => {
    if (!value) return checks.push(fallback ? { key, label, state: 'pass', hint: fallback } : { key, label, state: 'missing', hint: missing })
    const n = value.length
    checks.push({ key, label, value, state: n > max || n < min ? 'warn' : 'pass', hint: n > max ? `${chars(n)}: ${cut} past about ${max}` : n < min ? `${chars(n)}: aim for ${min} to ${max}` : chars(n) })
  }
  length('title', '<title>', head.title, 10, 60, 'Search results and tabs show the URL instead', 'Google cuts titles')
  length('description', 'description', meta.description, 50, 160, 'Google picks a snippet from the page’s text', 'Google cuts descriptions')
  length('og:title', 'og:title', meta['og:title'], 1, 90, 'Social cards show the URL', 'Facebook cuts titles', head.title && 'Falls back to the <title>')
  length('og:description', 'og:description', meta['og:description'], 1, 200, 'Social cards show no description', 'social cards cut descriptions', meta.description && 'Falls back to the description')

  const image = meta['og:image']
  if (!image) checks.push({ key: 'og:image', label: 'og:image', state: 'missing', hint: 'Links share without an image' })
  else if (isInvalid(image)) checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'warn', hint: 'Not a valid URL' })
  else if (!isAbsolute(image)) checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'warn', hint: 'Relative: crawlers need an absolute URL, such as https://example.com/og.png' })
  else if (extra.imageFailed) checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'warn', hint: 'The image did not load' })
  else if (extra.image && extra.image.width < 600) checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'warn', hint: `${extra.image.width} × ${extra.image.height}: large cards want 1200 × 630` })
  else checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'pass', hint: extra.image ? `${extra.image.width} × ${extra.image.height}` : '' })

  const card = meta['twitter:card']
  if (!card) checks.push({ key: 'twitter:card', label: 'twitter:card', state: 'missing', hint: image ? 'X shows a small card: summary_large_image shows the image wide' : 'X shows a small card' })
  else if (!['summary', 'summary_large_image', 'app', 'player'].includes(card)) checks.push({ key: 'twitter:card', label: 'twitter:card', value: card, state: 'warn', hint: 'Not a card type: summary or summary_large_image' })
  else checks.push({ key: 'twitter:card', label: 'twitter:card', value: card, state: 'pass', hint: card === 'summary' ? 'Small card' : card === 'summary_large_image' ? 'Wide image' : '' })

  // Optional: search engines pick the URL themselves; it matters when several URLs serve one page.
  if (!head.canonical) checks.push({ key: 'canonical', label: 'canonical', state: 'pass', hint: 'Optional' })
  else if (isInvalid(head.canonical)) checks.push({ key: 'canonical', label: 'canonical', value: head.canonical, state: 'warn', hint: 'Not a valid URL' })
  else checks.push({ key: 'canonical', label: 'canonical', value: head.canonical, state: isAbsolute(head.canonical) ? 'pass' : 'warn', hint: isAbsolute(head.canonical) ? '' : 'Relative: use an absolute URL' })

  checks.push(head.lang
    ? { key: 'lang', label: '<html lang>', value: head.lang, state: 'pass', hint: '' }
    : { key: 'lang', label: '<html lang>', state: 'missing', hint: 'Search engines and screen readers guess the language' })

  const robots = meta.robots
  checks.push(robots && /noindex|none/i.test(robots)
    ? { key: 'robots', label: 'robots', value: robots, state: 'warn', hint: 'Search engines leave this page out' }
    : { key: 'robots', label: 'robots', value: robots, state: 'pass', hint: 'Indexable' })

  if (head.icon) checks.push({ key: 'icon', label: 'favicon', value: head.icon, state: 'pass', hint: '' })
  else if (extra.favicon) checks.push({ key: 'icon', label: 'favicon', value: '/favicon.ico', state: 'pass', hint: 'Found without a <link>' })
  else checks.push({ key: 'icon', label: 'favicon', state: 'missing', hint: extra.favicon === undefined ? 'Checking /favicon.ico…' : 'Browsers and Google show a default icon' })

  // What the server's HTML lacks, a crawler that runs no JavaScript never sees.
  const ssr = extra.ssr
  if (ssr) {
    const inSsr: Record<string, unknown> = { 'title': ssr.title, 'canonical': ssr.canonical, 'lang': ssr.lang, 'icon': ssr.icon ?? (extra.favicon || undefined), ...ssr.meta }
    for (const check of checks) {
      if (check.value && check.key !== 'robots' && !inSsr[check.key]) {
        check.state = 'warn'
        check.hint = 'Set only after hydration: crawlers that run no JavaScript miss it'
      }
    }
  }
  return checks
}

/** The worst of the checks, for the toolbar's dot: no title or description is an error. */
export function seoLevel(checks: SeoCheck[]): 'success' | 'warning' | 'error' {
  if (checks.some(c => (c.key === 'title' || c.key === 'description') && c.state === 'missing')) return 'error'
  return checks.every(c => c.state === 'pass') ? 'success' : 'warning'
}

export function usePreviewSeo(iframe: Ref<HTMLIFrameElement | null>, open: Ref<boolean>) {
  const head = shallowRef<PreviewHead | null>(null)
  const ssr = shallowRef<PreviewHead | null>(null)
  // Whether the preview's /favicon.ico answers with an image, checked once per document.
  const favicon = ref<boolean>()
  // Bumped on each new document: what was loaded for the one before is dropped.
  const generation = ref(0)
  // The images the cards show, by resolved URL, as blob URLs; null for one that failed.
  const images = shallowRef<Record<string, PreviewImage | null>>({})
  let doc: Document | null = null
  let snapshot = ''

  const win = () => doc?.defaultView as (Window & typeof globalThis) | null | undefined

  // A URL as the page means it: resolved against its base (its own URL, or its <base>), so
  // the same relative og:image on two pages is two images, and localhost:3000's as the preview's own.
  function resolve(url: string | undefined) {
    const w = win()
    if (!url || !w) return undefined
    try {
      let at = new URL(url, w.document.baseURI)
      if (at.host === PREVIEW_HOST) at = new URL(at.pathname + at.search, w.location.href)
      return at.href
    } catch { return undefined }
  }
  // A browser looks for the implicit favicon at the document's own origin, whatever its <base>.
  const implicitIcon = () => {
    // The initial about:blank, before the preview has a page, is no base for a path.
    try {
      const w = win()
      return w ? new URL('/favicon.ico', w.location.href).href : undefined
    } catch { return undefined }
  }
  const urls = computed(() => {
    void generation.value
    const m = head.value?.meta ?? {}
    return {
      og: resolve(m['og:image'] ?? m['twitter:image']),
      // X reads twitter:image first.
      x: resolve(m['twitter:image'] ?? m['og:image']),
      icon: head.value?.icon ? resolve(head.value.icon) : favicon.value ? implicitIcon() : undefined
    }
  })

  // The preview's own URLs are fetched from its window, which the Service Worker sends into
  // the VM. Another host's go through /api/proxy: this page is COEP: require-corp, which
  // blocks an image that sends no CORP header.
  async function load(url: string): Promise<PreviewImage | null> {
    const w = win()
    if (!w) return null
    let src: string | undefined
    try {
      const response = new URL(url).origin === location.origin
        ? await w.fetch(url)
        : await fetch(`/api/proxy?url=${encodeURIComponent(url)}`)
      if (!response.ok) return null
      src = URL.createObjectURL(await response.blob())
      const img = new Image()
      img.src = src
      await img.decode()
      return { src, width: img.naturalWidth, height: img.naturalHeight }
    } catch {
      if (src) URL.revokeObjectURL(src)
      return null
    }
  }
  const revoke = (list: (PreviewImage | null)[]) => list.forEach(i => i && URL.revokeObjectURL(i.src))

  // Images load only while the popover is open, so a page's metadata alone never sends a
  // request through the proxy, and only the current ones are kept. Each URL loads once per
  // document, whatever else in the head changes meanwhile, and shows as soon as it has
  // loaded; one no longer wanted when it arrives, or loaded for an earlier document, is freed.
  let wanted: string[] = []
  const pending = new Map<string, Promise<void>>()
  watch(() => [open.value, generation.value, urls.value.og, urls.value.x, urls.value.icon].join('\n'), () => {
    const u = urls.value
    wanted = open.value ? [...new Set([u.og, u.x, u.icon].filter((url): url is string => !!url))] : []
    revoke(Object.entries(images.value).filter(([url]) => !wanted.includes(url)).map(([, i]) => i))
    images.value = Object.fromEntries(Object.entries(images.value).filter(([url]) => wanted.includes(url)))
    const gen = generation.value
    for (const url of wanted) {
      if (url in images.value || pending.has(url)) continue
      const loading: Promise<void> = load(url).then((loaded) => {
        if (pending.get(url) === loading) pending.delete(url)
        if (gen === generation.value && wanted.includes(url)) images.value = { ...images.value, [url]: loaded }
        else revoke([loaded])
      })
      pending.set(url, loading)
    }
  })
  const pick = (url: string | undefined) => (url && images.value[url]) || null
  const image = computed(() => pick(urls.value.og))
  const xImage = computed(() => pick(urls.value.x))
  const icon = computed(() => pick(urls.value.icon))
  const imageFailed = computed(() => !!urls.value.og && images.value[urls.value.og] === null)

  function read() {
    let current: Document | null = null
    try { current = iframe.value?.contentDocument ?? null } catch { /* a browser error page is cross-origin */ }
    if (current !== doc) {
      doc = current
      revoke(Object.values(images.value))
      images.value = {}
      pending.clear()
      generation.value++
      // A new document is read again, and its server HTML fetched, even when its head is the same.
      snapshot = ''
      favicon.value = undefined
      const w = win()
      const probe = implicitIcon()
      if (w && probe) w.fetch(probe, { method: 'HEAD' })
        .then((r) => { if (doc === current) favicon.value = r.ok && !!r.headers.get('content-type')?.startsWith('image/') })
        .catch(() => { if (doc === current) favicon.value = false })
    }
    // The loading screen and a document still parsing are not the app's page yet.
    const next = doc && doc.readyState !== 'loading' ? readHead(doc) : null
    // With the URL and the base the image URLs resolve against, so a change to either alone resolves them again.
    const json = JSON.stringify(next) + (doc?.defaultView?.location.href ?? '') + (doc?.baseURI ?? '')
    if (json === snapshot) return
    snapshot = json
    head.value = next
    if (open.value) fetchSsr()
  }

  // The HTML the server sends for the page's URL, as a crawler gets it. Only the latest
  // request counts, and only while the page is still at the URL it asked for; a newer one
  // aborts it, so a head that keeps changing never has several bodies read at once.
  let ssrTimer: ReturnType<typeof setTimeout> | undefined
  let ssrRun = 0
  let ssrAbort: AbortController | undefined
  function fetchSsr() {
    clearTimeout(ssrTimer)
    ssrAbort?.abort()
    const abort = ssrAbort = new AbortController()
    const id = ++ssrRun
    ssr.value = null
    ssrTimer = setTimeout(async () => {
      const w = win()
      if (!w || !open.value) return
      const url = w.location.href
      try {
        const response = await w.fetch(url, { headers: { accept: 'text/html' }, cache: 'no-store', signal: abort.signal })
        if (!response.ok) return
        const html = await response.text()
        if (id === ssrRun && win()?.location.href === url) ssr.value = readHead(new DOMParser().parseFromString(html, 'text/html'))
      } catch { /* the page navigated away */ }
    }, 300)
  }
  // Closing the popover withdraws a comparison that is queued or in flight.
  watch(open, (isOpen) => {
    if (isOpen) return fetchSsr()
    clearTimeout(ssrTimer)
    ssrAbort?.abort()
  })

  const checks = computed(() => head.value
    ? checkHead(head.value, { ssr: open.value ? ssr.value : null, image: image.value, imageFailed: imageFailed.value, favicon: favicon.value })
    : [])

  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => { timer = setInterval(read, 500) })
  onBeforeUnmount(() => {
    clearInterval(timer)
    clearTimeout(ssrTimer)
    ssrAbort?.abort()
    revoke(Object.values(images.value))
  })

  return { head, checks, image, xImage, icon }
}
