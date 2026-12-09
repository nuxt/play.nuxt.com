<script setup lang="ts">
// An extension's webview: its HTML in a sandboxed srcdoc frame, styled by the --cl-* colors
// of the theme showing, and the message channel both ways (acquireVsCodeApi().postMessage).
import { onBeforeUnmount, ref, watch } from 'vue'
import type { WebviewChannel } from '../../extensions/host/webview.ts'
import { fontSize, type Theme, type TokenStyle } from '../../theme.ts'
import { useWorkbench } from '../shell.ts'

const props = defineProps<{ channel: WebviewChannel, html: string, scripts?: boolean, forms?: boolean, commands?: boolean, title: string }>()

const { theme } = useWorkbench()
const frame = ref<HTMLIFrameElement>()

function listener(event: MessageEvent) {
  if (!event.source || event.source !== frame.value?.contentWindow) return
  const data = event.data as { __codelet?: string, level?: string, args?: unknown[], command?: unknown } | null
  if (data?.__codelet === 'log' && Array.isArray(data.args)) {
    const level = (data.level && data.level in console ? data.level : 'log') as 'log'
    console[level](`[${props.title}]`, ...data.args)
  } else if (data?.__codelet === 'command' && typeof data.command === 'string') {
    props.channel.command(data.command, Array.isArray(data.args) ? data.args : [])
  } else {
    props.channel.receive(event.data)
  }
}
window.addEventListener('message', listener)
let posted = props.channel.onDidPost(message => frame.value?.contentWindow?.postMessage(message, '*'))
watch(() => props.channel, (channel) => {
  posted.dispose()
  posted = channel.onDidPost(message => frame.value?.contentWindow?.postMessage(message, '*'))
})
onBeforeUnmount(() => {
  window.removeEventListener('message', listener)
  posted.dispose()
})

const sandbox = () => [props.scripts && 'allow-scripts', (props.forms ?? props.scripts) && 'allow-forms'].filter(Boolean).join(' ')

// Forwards the frame's console to the page's, so an extension's errors are not lost.
const SPY
  = `<script>(()=>{const s=v=>v instanceof Error?v.stack||v.name+": "+v.message:`
    + `typeof v==="object"&&v?(()=>{try{return JSON.stringify(v)}catch{return String(v)}})():String(v);`
    + `const out=(level,args)=>parent.postMessage({__codelet:"log",level,args:args.map(s)},"*");`
    + `for(const m of["log","info","warn","error","debug"]){const o=console[m];`
    + `console[m]=(...a)=>{o.apply(console,a);out(m,a)}}`
    + `addEventListener("error",e=>{if(e instanceof ErrorEvent)return out("error",`
    + `[e.error||e.message,e.filename?e.filename+":"+e.lineno+":"+e.colno:""].filter(Boolean));`
    + `const u=e.target&&(e.target.src||e.target.href);if(u)out("error",["Failed to load "+u])},true);`
    + `addEventListener("unhandledrejection",e=>out("error",[e.reason]))})();<\/script>`

// `command:` links run the command they name, as in VS Code.
const LINKS
  = `<script>addEventListener("click",e=>{const a=e.target&&e.target.closest&&`
    + `e.target.closest('a[href^="command:"]');if(!a)return;e.preventDefault();`
    + `const h=a.getAttribute("href").slice(8),q=h.indexOf("?");let args=[];`
    + `if(q>=0){try{const v=JSON.parse(decodeURIComponent(h.slice(q+1)));args=Array.isArray(v)?v:[v]}catch{}}`
    + `parent.postMessage({__codelet:"command",`
    + `command:decodeURIComponent(q<0?h:h.slice(0,q)),args},"*")});<\/script>`

const NONCE = /content\s*=\s*["'][^"']*'nonce-([\w+/=-]+)'/i

const styleOf = (style: TokenStyle) => Object.entries(style).map(([property, value]) => `${property.replace(/[A-Z]/g, upper => `-${upper.toLowerCase()}`)}:${value}`).join(';')

function framed(html: string, theme: Theme, commands?: boolean) {
  const injected = SPY + (commands ? LINKS : '')
    + `<script>window.acquireVsCodeApi=(()=>{let s;return()=>({`
    + `postMessage:m=>parent.postMessage(m,"*"),getState:()=>s,setState:n=>(s=n)})})();<\/script>`
    + `<style>:root{color-scheme:${theme.dark ? 'dark' : 'light'};--cl-bg:${theme.bg};`
    + `--cl-fg:${theme.fg};--cl-muted:${theme.muted};--cl-line:${theme.line};`
    + `--cl-accent:${theme.accent};--cl-panel:${theme.panel}}`
    + `body{margin:0;padding:8px;font:${fontSize}px ${getComputedStyle(document.body).fontFamily};`
    + `color:var(--cl-fg);background:var(--cl-bg)}`
    + Object.entries(theme.tokens).map(([name, style]) => `.cl-${name}{${styleOf(style)}}`).join('')
    + `</style>`
  const nonce = NONCE.exec(html)?.[1]
  const bootstrap = nonce ? injected.replaceAll('<script>', `<script nonce="${nonce}">`).replaceAll('<style>', `<style nonce="${nonce}">`) : injected
  const head = /<head[^>]*>/i.exec(html)
  return head ? html.replace(head[0], head[0] + bootstrap) : bootstrap + html
}
</script>

<template>
  <iframe
    ref="frame"
    :sandbox="sandbox()"
    :srcdoc="framed(html, theme, commands)"
    :title="title"
    class="block size-full border-0 bg-default"
  />
</template>
