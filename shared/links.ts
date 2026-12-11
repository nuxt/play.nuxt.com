// A share link's hash: `files=` (the gzipped diff, see server/api/share.post.ts), then
// what the page shows of it, each optional and in this order:
// `#files=…&open=nuxt.config.ts,app/app.vue&active=app/app.vue&view=pages&preview=/about`. base64url has
// no `&`, so links from before these parameters read the same.

/** What the page shows of a project: also kept with its draft (app/drafts.ts). */
export interface Layout {
  /** The editor's tabs, in order, as paths inside the project. */
  open?: string[]
  /** The tab shown; the first without one. */
  active?: string
  /** The sidebar's view: files, search, modules or pages. */
  view?: string
  /** The path, query and hash the preview shows. */
  preview?: string
}

// Readable in the address bar: only what would end a value or a path is escaped.
const encode = (value: string) => value.replace(/[%&#,+\s]/g, encodeURIComponent)
const decode = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** The hash, without `#`, of a link to `files` (encoded, or '' for none) shown as `layout`. */
export function linkHash(files: string, { open, active, view, preview }: Layout) {
  return [
    files && `files=${files}`,
    open?.length && `open=${open.map(encode).join(',')}`,
    open?.length && active && active !== open[0] && `active=${encode(active)}`,
    view && `view=${encode(view)}`,
    preview && preview !== '/' && `preview=${encode(preview)}`
  ].filter(Boolean).join('&')
}

/** A link's hash (with or without `#`), read back. */
export function parseHash(hash: string) {
  const params = new Map(hash.replace(/^#/, '').split('&').map((part) => {
    const at = part.indexOf('=')
    return at < 0 ? [part, ''] : [part.slice(0, at), part.slice(at + 1)]
  }))
  const layout: Layout = {}
  const open = params.get('open')?.split(',').map(decode).map(p => p.replace(/^\/+/, '')).filter(Boolean)
  if (open?.length) layout.open = open
  if (params.get('active')) layout.active = decode(params.get('active')!).replace(/^\/+/, '')
  if (params.get('view')) layout.view = decode(params.get('view')!)
  const preview = params.get('preview') && decode(params.get('preview')!)
  if (preview) layout.preview = preview.startsWith('/') ? preview : `/${preview}`
  return { files: params.get('files') ?? '', layout }
}
