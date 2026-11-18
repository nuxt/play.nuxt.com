<script setup lang="ts">
import { EDITABLE } from './composables/usePlayground'

const { phase, error, timings, snapshotInfo, logs, previewUrl, files, start, save, shareUrl } = usePlayground()
const toast = useToast()

const iframe = ref<HTMLIFrameElement | null>(null)
const current = ref(EDITABLE[0]!)
const panel = ref('timings')
const logEl = ref<HTMLElement | null>(null)

onMounted(() => start(iframe.value!))

let saveTimer: ReturnType<typeof setTimeout> | undefined
function onEdit(value: string) {
  files[current.value] = value
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => save(current.value), 400)
}

async function share() {
  const url = await shareUrl()
  history.replaceState(null, '', url)
  await navigator.clipboard?.writeText(url).catch(() => {})
  toast.add({ title: 'Link copied', description: 'It carries the files you changed from the starter.', color: 'success' })
}

watch(logs, () => nextTick(() => logEl.value?.scrollTo({ top: logEl.value.scrollHeight })))

const phaseLabel: Record<string, string> = {
  idle: 'Idle', booting: 'Booting VM', downloading: 'Downloading starter', restoring: 'Restoring starter',
  starting: 'Starting nuxt dev', rendering: 'Rendering', ready: 'Ready', error: 'Error'
}
const phaseColor = computed(() => phase.value === 'ready' ? 'success' : phase.value === 'error' ? 'error' : 'warning')

const steps = computed(() => {
  const rows: { label: string, at?: number, delta?: number }[] = []
  const list: [keyof typeof timings, string][] = [
    ['boot', 'Vivari.boot()'],
    ['snapshot', `Starter downloaded${snapshotInfo.value ? ` (${(snapshotInfo.value.bytes / 1048576).toFixed(1)} MB, ${snapshotInfo.value.name})` : ''}`],
    ['restore', 'Starter restored (node_modules included)'],
    ['spawn', 'nuxt dev spawned'],
    ['serverReady', 'Port 3000 answering'],
    ['firstRender', 'App rendered in preview'],
    ['hydrated', 'App hydrated']
  ]
  // The download runs alongside boot, so it is timed from page load and does not
  // move the baseline for the next step.
  let prev = 0
  for (const [key, label] of list) {
    const at = timings[key]
    if (key === 'snapshot') {
      rows.push({ label: `${label}, alongside boot`, at, delta: at })
      continue
    }
    rows.push({ label, at, delta: at !== undefined ? at - prev : undefined })
    if (at !== undefined) prev = at
  }
  return rows
})
const fmt = (ms?: number) => ms === undefined ? '…' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`
</script>

<template>
  <UApp>
    <div class="h-dvh flex flex-col">
      <header class="h-12 shrink-0 flex items-center gap-3 px-4 border-b border-default">
        <UIcon name="i-simple-icons-nuxtdotjs" class="size-5 text-primary" />
        <span class="font-semibold">Nuxt Playground</span>
        <UBadge variant="subtle" color="neutral" size="sm">spike</UBadge>
        <UBadge :color="phaseColor" variant="subtle" size="sm" data-testid="phase">
          {{ phaseLabel[phase] }}<template v-if="phase === 'ready' && timings.hydrated"> in {{ fmt(timings.hydrated) }}</template>
        </UBadge>
        <div class="ms-auto flex items-center gap-2">
          <UButton icon="i-lucide-share-2" label="Share" color="neutral" variant="outline" size="sm" :disabled="phase === 'error'" @click="share" />
        </div>
      </header>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :title="error" class="rounded-none" />

      <div class="flex-1 min-h-0 grid grid-cols-[180px_1fr_1fr]">
        <nav class="border-e border-default p-2 flex flex-col gap-1">
          <p class="px-2 py-1 text-xs font-medium text-muted uppercase">Files</p>
          <UButton
            v-for="path in EDITABLE" :key="path" :label="path" icon="i-lucide-file-code"
            :variant="path === current ? 'soft' : 'ghost'" :color="path === current ? 'primary' : 'neutral'"
            size="sm" class="justify-start font-mono" @click="current = path"
          />
        </nav>

        <section class="min-h-0 flex flex-col border-e border-default">
          <div class="h-9 shrink-0 flex items-center px-3 text-sm font-mono text-muted border-b border-default">{{ current }}</div>
          <textarea
            :value="files[current] ?? ''" spellcheck="false" :disabled="files[current] === undefined"
            class="flex-1 min-h-0 w-full resize-none p-3 font-mono text-[13px] leading-5 bg-default focus:outline-none"
            aria-label="Editor" @input="onEdit(($event.target as HTMLTextAreaElement).value)"
          />
        </section>

        <section class="min-h-0 flex flex-col">
          <div class="h-9 shrink-0 flex items-center gap-2 px-3 text-sm text-muted border-b border-default">
            <UIcon name="i-lucide-globe" class="size-4" /> <span class="font-mono">localhost:3000</span>
          </div>
          <div class="relative flex-1 min-h-0 bg-white">
            <iframe ref="iframe" :src="previewUrl ?? undefined" title="Preview" class="absolute inset-0 size-full border-0" />
            <div v-if="phase !== 'ready' && phase !== 'rendering' && phase !== 'error'" class="absolute inset-0 grid place-items-center bg-default">
              <div class="flex items-center gap-2 text-sm text-muted">
                <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> {{ phaseLabel[phase] }}…
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer class="h-80 shrink-0 border-t border-default flex flex-col">
        <UTabs
          v-model="panel" :content="false" size="xs" variant="link" class="px-2 border-b border-default"
          :items="[{ label: 'Cold start', value: 'timings', icon: 'i-lucide-timer' }, { label: 'Terminal', value: 'terminal', icon: 'i-lucide-terminal' }]"
        />
        <div v-if="panel === 'timings'" class="flex-1 min-h-0 overflow-auto p-3">
          <table class="text-sm w-full max-w-2xl" data-testid="timings">
            <thead class="text-muted text-left">
              <tr><th class="font-medium pb-1">Step</th><th class="font-medium pb-1 text-right">Since page load</th><th class="font-medium pb-1 text-right">Step took</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in steps" :key="row.label" class="border-t border-default">
                <td class="py-1">{{ row.label }}</td>
                <td class="py-1 text-right tabular-nums font-mono">{{ fmt(row.at) }}</td>
                <td class="py-1 text-right tabular-nums font-mono text-muted">{{ fmt(row.delta) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <pre v-else ref="logEl" class="flex-1 min-h-0 overflow-auto p-3 text-xs font-mono whitespace-pre-wrap">{{ logs || 'No output yet.' }}</pre>
      </footer>
    </div>
  </UApp>
</template>
