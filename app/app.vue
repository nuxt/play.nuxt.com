<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

const { phase, error, timings, snapshotInfo, logs, previewUrl, fs, start, shareUrl } = usePlayground()
const toast = useToast()

useSeoMeta({
  title: 'Nuxt Playground',
  description: 'Run Nuxt in your browser, edit it live, and share a link to what you built.'
})

const iframe = ref<HTMLIFrameElement | null>(null)
const workbenchEl = ref<HTMLElement | null>(null)
const panel = ref('timings')
// Below lg one panel shows at a time; from lg both sit side by side.
const view = ref('code')
const logEl = ref<HTMLElement | null>(null)

onMounted(() => start(iframe.value!))

// The workbench mounts once the starter is restored: its tree is the VM's project.
// Its module starts loading now, alongside the VM's boot.
const workbenchModule = import('./workbench')
let destroyWorkbench: (() => void) | undefined
watch(fs, async (files) => {
  if (!files || destroyWorkbench) return
  const { mountWorkbench } = await workbenchModule
  destroyWorkbench = mountWorkbench(workbenchEl.value!, files)
})
onBeforeUnmount(() => destroyWorkbench?.())

async function share() {
  const url = await shareUrl()
  history.replaceState(null, '', url)
  await navigator.clipboard?.writeText(url).catch(() => {})
  toast.add({ title: 'Share Link Copied', description: 'It holds the files you added, changed or deleted', color: 'success' })
}

watch(logs, () => nextTick(() => logEl.value?.scrollTo({ top: logEl.value.scrollHeight })))

const phaseLabel: Record<string, string> = {
  idle: 'Waiting…', booting: 'Booting VM…', downloading: 'Downloading starter…', restoring: 'Restoring starter…',
  starting: 'Starting nuxt dev…', rendering: 'Rendering…', ready: 'Ready', error: 'Failed'
}
const phaseBadge = computed(() => phase.value === 'ready'
  ? { color: 'success' as const, icon: 'i-lucide-circle-check' }
  : phase.value === 'error'
    ? { color: 'error' as const, icon: 'i-lucide-circle-x' }
    : { color: 'warning' as const, icon: 'i-lucide-loader-circle', ui: { leadingIcon: 'motion-safe:animate-spin' } })

const views = [{ label: 'Code', value: 'code' }, { label: 'Preview', value: 'preview' }]

interface Step { label: string, at?: number, delta?: number }
const fmt = (ms?: number) => ms === undefined ? '…' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`
const numeric = { class: { th: 'text-right whitespace-nowrap', td: 'text-right tabular-nums' } }
const columns: TableColumn<Step>[] = [
  { accessorKey: 'label', header: 'Step', meta: { class: { td: 'whitespace-normal' } } },
  { accessorKey: 'at', header: 'Since Page Load', cell: ({ row }) => fmt(row.original.at), meta: numeric },
  { accessorKey: 'delta', header: 'Step Took', cell: ({ row }) => fmt(row.original.delta), meta: numeric }
]
const steps = computed(() => {
  const rows: Step[] = []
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
</script>

<template>
  <UApp>
    <UDashboardGroup unit="%" storage="local" storage-key="playground">
      <UDashboardPanel id="code" resizable :default-size="55" :min-size="30" :max-size="75" :class="view !== 'code' && 'max-lg:hidden'">
        <UDashboardNavbar :toggle="false">
          <template #left>
            <a href="https://nuxt.com" aria-label="Nuxt home">
              <NuxtLogo class="h-6 w-auto" />
            </a>
            <h1 class="text-lg text-highlighted">Playground</h1>
            <UBadge variant="subtle" color="neutral" label="Spike" class="max-sm:hidden" />
            <UBadge variant="subtle" :color="phaseBadge.color" :icon="phaseBadge.icon" :ui="phaseBadge.ui" class="max-sm:hidden" data-testid="phase">
              {{ phaseLabel[phase] }}<template v-if="phase === 'ready' && timings.hydrated"> in {{ fmt(timings.hydrated) }}</template>
            </UBadge>
          </template>
          <template #right>
            <UTabs v-model="view" :items="views" :content="false" color="neutral" size="xs" class="lg:hidden" />
          </template>
        </UDashboardNavbar>

        <div class="relative flex-1 min-h-0">
          <div ref="workbenchEl" class="absolute inset-0" data-testid="workbench" />
          <div v-if="!fs" class="absolute inset-0 grid place-items-center text-sm text-muted">
            Loading files…
          </div>
        </div>
      </UDashboardPanel>

      <UDashboardPanel id="preview" :class="view !== 'preview' && 'max-lg:hidden'">
        <UDashboardNavbar :toggle="false">
          <template #left>
            <h2 class="text-lg text-highlighted max-lg:hidden">Preview</h2>
            <span class="font-mono text-sm text-muted max-sm:hidden">localhost:3000</span>
          </template>
          <template #right>
            <UTabs v-model="view" :items="views" :content="false" color="neutral" size="xs" class="lg:hidden" />
            <UColorModeButton />
            <UButton icon="i-lucide-share-2" label="Share Playground" :ui="{ label: 'max-sm:sr-only' }" :disabled="phase === 'error'" @click="share" />
          </template>
        </UDashboardNavbar>

        <UAlert
          v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" class="rounded-none"
          title="The Playground Failed to Start" :description="`${error}. Reload the page to try again.`"
        />

        <!-- color-scheme: light gives the app an opaque white canvas, as a browser tab would. -->
        <div class="relative flex-1 min-h-0">
          <iframe ref="iframe" :src="previewUrl ?? undefined" title="Preview" class="absolute inset-0 size-full border-0 [color-scheme:light]" />
          <div v-if="phase !== 'ready' && phase !== 'rendering' && phase !== 'error'" class="absolute inset-0 grid place-items-center bg-default text-sm text-muted">
            {{ phaseLabel[phase] }}
          </div>
        </div>

        <div class="h-72 shrink-0 border-t border-default flex flex-col">
          <UTabs
            v-model="panel" :content="false" color="neutral" variant="link" size="sm" class="px-2 border-b border-default"
            :items="[{ label: 'Cold Start', value: 'timings' }, { label: 'Terminal', value: 'terminal' }]"
          />
          <UTable v-if="panel === 'timings'" :data="steps" :columns="columns" :ui="{ th: 'py-2', td: 'py-2' }" class="flex-1 min-h-0" data-testid="timings" />
          <pre v-else ref="logEl" class="flex-1 min-h-0 overflow-auto p-4 text-sm font-mono whitespace-pre-wrap">{{ logs || 'No output yet' }}</pre>
        </div>
      </UDashboardPanel>
    </UDashboardGroup>
  </UApp>
</template>
