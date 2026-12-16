// What the page in the preview tells search engines and link previews: its <head>, read
// from the live DOM every 500 ms (the playground runs its own Vue, so it cannot watch the
// app's useHead), which follows client-side navigations and HMR. While the SEO popover is
// open, the server's HTML for the same URL is fetched too, as a crawler that runs no
// JavaScript gets it, so a tag the app only sets after hydration shows as such.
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
    const key = (el.getAttribute('property') || el.getAttribute('name'))!.toLowerCase()
    const content = el.getAttribute('content')
    if (content !== null && !(key in meta)) meta[key] = content.trim()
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
const chars = (n: number) => `${n} character${n === 1 ? '' : 's'}`

/** Each tag with its value and state, in the order the popover lists them. */
export function checkHead(head: PreviewHead, extra: { ssr?: PreviewHead | null, image?: PreviewImage | null, imageFailed?: boolean, favicon?: boolean }): SeoCheck[] {
  const { meta } = head
  const checks: SeoCheck[] = []

  const length = (key: string, label: string, value: string | undefined, min: number, max: number, missing: string, cut: string) => {
    if (!value) return checks.push({ key, label, state: 'missing', hint: missing })
    const n = value.length
    checks.push({ key, label, value, state: n > max || n < min ? 'warn' : 'pass', hint: n > max ? `${chars(n)}: ${cut} past about ${max}` : n < min ? `${chars(n)}: aim for ${min} to ${max}` : chars(n) })
  }
  length('title', '<title>', head.title, 10, 60, 'Search results and tabs show the URL instead', 'Google cuts titles')
  length('description', 'description', meta.description, 50, 160, 'Google picks a snippet from the page’s text', 'Google cuts descriptions')
  length('og:title', 'og:title', meta['og:title'], 1, 90, head.title ? 'Social cards fall back to the <title>' : 'Social cards show the URL', 'Facebook cuts titles')
  length('og:description', 'og:description', meta['og:description'], 1, 200, meta.description ? 'Social cards fall back to the description' : 'Social cards show no description', 'social cards cut descriptions')

  const image = meta['og:image']
  if (!image) checks.push({ key: 'og:image', label: 'og:image', state: 'missing', hint: 'Links share without an image' })
  else if (!isAbsolute(image)) checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'warn', hint: 'Relative: crawlers need an absolute URL, such as https://example.com/og.png' })
  else if (extra.imageFailed) checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'warn', hint: 'The image did not load' })
  else if (extra.image && extra.image.width < 600) checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'warn', hint: `${extra.image.width} × ${extra.image.height}: large cards want 1200 × 630` })
  else checks.push({ key: 'og:image', label: 'og:image', value: image, state: 'pass', hint: extra.image ? `${extra.image.width} × ${extra.image.height}` : 'Loading…' })

  const card = meta['twitter:card']
  if (!card) checks.push({ key: 'twitter:card', label: 'twitter:card', state: 'missing', hint: image ? 'X shows a small card: summary_large_image shows the image wide' : 'X shows a small card' })
  else if (!['summary', 'summary_large_image', 'app', 'player'].includes(card)) checks.push({ key: 'twitter:card', label: 'twitter:card', value: card, state: 'warn', hint: 'Not a card type: summary or summary_large_image' })
  else checks.push({ key: 'twitter:card', label: 'twitter:card', value: card, state: 'pass', hint: card === 'summary' ? 'Small card' : card === 'summary_large_image' ? 'Wide image' : '' })

  if (!head.canonical) checks.push({ key: 'canonical', label: 'canonical', state: 'missing', hint: 'Search engines guess which URL is the page’s own' })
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
  const image = shallowRef<PreviewImage | null>(null)
  const icon = shallowRef<PreviewImage | null>(null)
  const imageFailed = ref(false)
  // Whether the preview's /favicon.ico answers with an image, checked once per page load.
  const favicon = ref<boolean>()
  let doc: Document | null = null
  let snapshot = ''
  // Blob URLs by the image's URL, for the current page load.
  let images = new Map<string, Promise<PreviewImage | null>>()

  const win = () => doc?.defaultView as (Window & typeof globalThis) | null | undefined

  // The preview's own URLs, root paths and localhost:3000's, are fetched from its window,
  // which the Service Worker sends into the VM. Another host's go through /api/proxy: this
  // page is COEP: require-corp, which blocks an image that sends no CORP header.
  function load(url: string) {
    const w = win()
    if (!w) return Promise.resolve(null)
    let promise = images.get(url)
    if (!promise) {
      promise = (async () => {
        let at = new URL(url, w.location.href)
        if (at.host === PREVIEW_HOST) at = new URL(at.pathname + at.search, w.location.href)
        const response = at.origin === location.origin
          ? await w.fetch(at.href)
          : await fetch(`/api/proxy?url=${encodeURIComponent(at.href)}`)
        if (!response.ok) return null
        const src = URL.createObjectURL(await response.blob())
        const img = new Image()
        img.src = src
        await img.decode()
        return { src, width: img.naturalWidth, height: img.naturalHeight }
      })().catch(() => null)
      images.set(url, promise)
    }
    return promise
  }

  function read() {
    let current: Document | null = null
    try { current = iframe.value?.contentDocument ?? null } catch { /* a browser error page is cross-origin */ }
    if (current !== doc) {
      doc = current
      for (const p of images.values()) void p.then(i => i && URL.revokeObjectURL(i.src))
      images = new Map()
      favicon.value = undefined
      ssr.value = null
      const w = win()
      w?.fetch('/favicon.ico', { method: 'HEAD' })
        .then((r) => { if (doc === current) favicon.value = r.ok && !!r.headers.get('content-type')?.startsWith('image/') })
        .catch(() => { if (doc === current) favicon.value = false })
    }
    // The loading screen and a document still parsing are not the app's page yet.
    const next = doc && doc.readyState !== 'loading' ? readHead(doc) : null
    const json = JSON.stringify(next) + (doc?.defaultView?.location.href ?? '')
    if (json === snapshot) return
    snapshot = json
    head.value = next
    if (open.value) fetchSsr()
  }

  watch(() => head.value?.meta['og:image'] ?? head.value?.meta['twitter:image'], async (url) => {
    image.value = null
    imageFailed.value = false
    if (!url) return
    const loaded = await load(url)
    if ((head.value?.meta['og:image'] ?? head.value?.meta['twitter:image']) !== url) return
    image.value = loaded
    imageFailed.value = !loaded
  })
  watch(() => head.value?.icon ?? (favicon.value ? '/favicon.ico' : undefined), async (url) => {
    icon.value = url ? await load(url) : null
  })

  // The HTML the server sends for the page's URL, as a crawler gets it.
  let ssrTimer: ReturnType<typeof setTimeout> | undefined
  function fetchSsr() {
    clearTimeout(ssrTimer)
    ssrTimer = setTimeout(async () => {
      const w = win()
      if (!w) return
      const from = doc
      try {
        const response = await w.fetch(w.location.href, { headers: { accept: 'text/html' }, cache: 'no-store' })
        const html = await response.text()
        if (doc === from) ssr.value = readHead(new DOMParser().parseFromString(html, 'text/html'))
      } catch { /* the page navigated away */ }
    }, 300)
  }
  watch(open, (isOpen) => { if (isOpen) fetchSsr() })

  const checks = computed(() => head.value
    ? checkHead(head.value, { ssr: open.value ? ssr.value : null, image: image.value, imageFailed: imageFailed.value, favicon: favicon.value })
    : [])

  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => { timer = setInterval(read, 500) })
  onBeforeUnmount(() => {
    clearInterval(timer)
    clearTimeout(ssrTimer)
  })

  return { head, ssr, checks, image, icon }
}
