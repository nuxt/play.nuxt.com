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

/** Opens a terminal in `parent`, sized to it; returns it and its teardown. */
export function mountTerminal(parent: HTMLElement) {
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
  const fitVisible = () => parent.clientHeight && fit.fit()
  fitVisible()
  const resize = new ResizeObserver(fitVisible)
  resize.observe(parent)
  // The color mode is the page's (UColorModeButton): follow its class on <html>.
  const observer = new MutationObserver(() => { term.options.theme = theme() })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return {
    term,
    destroy() {
      resize.disconnect()
      observer.disconnect()
      term.dispose()
    }
  }
}
