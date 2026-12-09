// xterm, imported dynamically by app.vue so it loads while the VM boots.
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { tokenHex } from './color'

const theme = () => ({
  background: tokenHex('--ui-bg'),
  foreground: tokenHex('--ui-text'),
  cursor: tokenHex('--ui-primary'),
  selectionBackground: tokenHex('--ui-bg-accented')
})

// Wide mode's width. Nuxt CLI's dashboard cuts each line to the terminal's width, so
// a wider terminal, scrolled sideways in the panel, shows its long log lines whole.
const WIDE_COLS = 240

/** Opens a terminal in `parent`, sized to it; returns it, its wide mode switch and its teardown. */
export function mountTerminal(parent: HTMLElement, wide = false) {
  const term = new Terminal({
    // The VM's TTY writes bare \n, as a real one's output processing would not.
    convertEol: true,
    cursorBlink: true,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: 13,
    scrollback: 5000,
    theme: theme()
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.open(parent)
  // The panel collapses to nothing: fit only a size someone can see.
  const fitVisible = () => {
    const size = parent.clientHeight ? fit.proposeDimensions() : undefined
    if (!size) return
    const cols = wide ? Math.max(size.cols, WIDE_COLS) : size.cols
    // A classic scrollbar (not an overlay one) takes its height from the bottom rows.
    const bar = parent.offsetHeight - parent.clientHeight
    const rowHeight = term.element!.querySelector<HTMLElement>('.xterm-rows > div')?.offsetHeight
    const rows = bar && rowHeight ? Math.max(1, size.rows - Math.ceil(bar / rowHeight)) : size.rows
    if (cols !== term.cols || rows !== term.rows) term.resize(cols, rows)
  }
  const setWide = (value: boolean) => {
    wide = value
    parent.style.overflowX = wide ? 'auto' : ''
    fitVisible()
  }
  setWide(wide)
  // Focus scrolls xterm's input, which sits at the cursor, into view: in wide mode that
  // would jump the panel sideways to wherever the dashboard left its hidden cursor.
  const keepScroll = () => {
    const left = parent.scrollLeft
    requestAnimationFrame(() => { parent.scrollLeft = left })
  }
  parent.addEventListener('focusin', keepScroll)
  const resize = new ResizeObserver(fitVisible)
  resize.observe(parent)
  // Follow the page's colors: its color mode (UColorModeButton, a class on <html>) and an
  // editor theme painting the page (inline tokens on <html>, PlaygroundEditor.vue).
  const observer = new MutationObserver(() => { term.options.theme = theme() })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  return {
    term,
    setWide,
    destroy() {
      parent.removeEventListener('focusin', keepScroll)
      resize.disconnect()
      observer.disconnect()
      term.dispose()
    }
  }
}
