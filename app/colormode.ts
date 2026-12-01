// The color mode of the app in the preview, when it uses @nuxtjs/color-mode (directly
// or through Nuxt UI). The preview is same-origin, so its Nuxt app is reachable from
// Vue's mount container (#__nuxt, or one Vue marks on a client-side mount), and with
// it the object the module provides, `$colorMode`.
// Setting its preference lets the module do the rest with the app's own options:
// the class (prefix, suffix), the data attribute, and the storage and key it keeps
// the preference in, which a reload or a popped-out tab then opens on. The app can
// change it too, and the playground cannot watch the app's reactivity (it runs its
// own Vue), so it is read back every 250 ms.
// Tabs popped out of the preview follow it live, and it follows them: the Service
// Worker carries the preference between this page and its tabs (public/preview-sw.js).

export interface AppColorMode { preference: string, value: string, forced: boolean }

type VueApp = { $nuxt?: { $colorMode?: AppColorMode } }

const MESSAGE = 'playground-color-mode'

export function usePreviewColorMode(iframe: Ref<HTMLIFrameElement | null>) {
  const mode = shallowRef<AppColorMode | null>(null)
  let target: AppColorMode | undefined
  let loadedAt = Date.now()
  let timer: ReturnType<typeof setInterval> | undefined
  // What a popped-out tab set while the preview had no app to set it on.
  let wanted: string | undefined

  const toTabs = (preference: string) => navigator.serviceWorker?.controller?.postMessage({ type: MESSAGE, preference })

  function read() {
    let nuxtApp: VueApp['$nuxt']
    try {
      nuxtApp = iframe.value?.contentDocument?.querySelector<Element & { __vue_app__?: VueApp }>('#__nuxt, [data-v-app]')?.__vue_app__?.$nuxt
    } catch { /* a browser error page is cross-origin */ }
    // Nuxt CLI's loading screen and a restart show no app for a while: the switcher
    // stays until a page has gone 5 s without one.
    if (!nuxtApp) {
      if (Date.now() - loadedAt > 5000) mode.value = null
      return
    }
    target = nuxtApp.$colorMode
    if (target && wanted !== undefined) {
      target.preference = wanted
      wanted = undefined
    }
    const now = mode.value
    if (!target) mode.value = null
    else if (!now || now.preference !== target.preference || now.value !== target.value || now.forced !== target.forced) {
      // A new page reads its preference from storage; only the app's own change is sent.
      if (now && now.preference !== target.preference) toTabs(target.preference)
      mode.value = { preference: target.preference, value: target.value, forced: target.forced }
    }
  }

  function set(preference: string) {
    toTabs(preference)
    if (!target || !mode.value) {
      wanted = preference
      return
    }
    // The module's watcher sets the value next; the next read shows it.
    target.preference = preference
    mode.value = { ...mode.value, preference }
  }

  const fromTabs = (event: MessageEvent) => {
    if (event.data?.type === MESSAGE && event.data.preference !== mode.value?.preference) set(event.data.preference)
  }
  onMounted(() => {
    iframe.value!.addEventListener('load', () => {
      loadedAt = Date.now()
      target = undefined
    })
    navigator.serviceWorker?.addEventListener('message', fromTabs)
    navigator.serviceWorker?.startMessages()
    timer = setInterval(read, 250)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    navigator.serviceWorker?.removeEventListener('message', fromTabs)
  })

  return { mode: readonly(mode), set }
}
