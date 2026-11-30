// codelet's FileSystem holds text, so a binary file is held as a data: URI, the
// form its explorer and media tabs read; it goes back to the VM as bytes. Share
// links, drafts and imports (server/api/import) hold files the same way.
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon' }
const utf8 = new TextDecoder('utf-8', { fatal: true })

/** A file's bytes as the editor holds them: its text, or a data: URI when it is binary. */
export function toText(path: string, bytes: Uint8Array) {
  try {
    const text = utf8.decode(bytes)
    if (!text.includes('\0')) return text
  } catch { /* not UTF-8 */ }
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return `data:${MIME[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'};base64,${btoa(bin)}`
}
