<script setup lang="ts">
// The Tracing view's pane (app/tracing.ts collects server + nuxt.* spans streamed from the VM).
import { ref, watch } from 'vue'
import type { TracingModel } from '../tracing'
import type { TraceRequest, TraceSpan, TraceSpanKind } from '../tracing-collector'

const props = defineProps<{ model: TracingModel }>()

const expandedReq = ref<string | null>(null)
const selectedSpan = ref<string | null>(null)

// Auto-expand the newest request on first arrival so the timeline is visible right away.
watch(() => props.model.requests[0]?.id, (newest, prev) => {
  if (newest && !expandedReq.value && !prev) expandedReq.value = newest
}, { immediate: true })

const KIND_BAR: Record<TraceSpanKind, string> = {
  server: 'bg-neutral-500/70 dark:bg-neutral-400/70',
  request: 'bg-emerald-500',
  render: 'bg-emerald-400',
  function: 'bg-teal-500',
  plugin: 'bg-sky-500',
  middleware: 'bg-violet-500',
  data: 'bg-amber-500',
  hook: 'bg-zinc-400 dark:bg-zinc-500',
  island: 'bg-cyan-500'
}

const KIND_TEXT: Record<TraceSpanKind, string> = {
  server: 'text-muted',
  request: 'text-emerald-600 dark:text-emerald-400',
  render: 'text-emerald-600 dark:text-emerald-400',
  function: 'text-teal-600 dark:text-teal-400',
  plugin: 'text-sky-600 dark:text-sky-400',
  middleware: 'text-violet-600 dark:text-violet-400',
  data: 'text-amber-600 dark:text-amber-400',
  hook: 'text-muted',
  island: 'text-cyan-600 dark:text-cyan-400'
}

function visibleSpans(req: TraceRequest) {
  const list = req.spans
  // Compute nesting depth by strict start/end containment so sequential fast spans stay siblings.
  const depths: number[] = []
  const stack: number[] = []
  for (let i = 0; i < list.length; i++) {
    const span = list[i]!
    const spanEnd = span.startOffset + span.duration
    while (stack.length) {
      const top = list[stack[stack.length - 1]!]!
      const topEnd = top.startOffset + top.duration
      if (span.startOffset >= topEnd || spanEnd > topEnd || top.duration === 0) stack.pop()
      else break
    }
    depths.push(Math.min(stack.length, 5))
    stack.push(i)
  }
  return list.map((span, i) => ({ span, depth: depths[i]! }))
}

function traceTotal(req: TraceRequest) {
  return Math.max(req.duration, ...req.spans.map(s => s.startOffset + s.duration), 0.1)
}

function barStyle(span: TraceSpan, req: TraceRequest) {
  const total = traceTotal(req)
  const left = Math.min(98.5, Math.max(0, (span.startOffset / total) * 100))
  const width = Math.min(100 - left, (span.duration / total) * 100)
  return { left: `${left.toFixed(2)}%`, width: `${width.toFixed(2)}%` }
}

function fmtMs(ms: number) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`
  if (ms >= 10) return `${ms.toFixed(1)}ms`
  return `${ms.toFixed(2)}ms`
}

function durationColor(ms: number) {
  if (ms >= 200) return 'text-error'
  if (ms >= 50) return 'text-warning'
  return 'text-muted'
}

function methodColor(method: string) {
  switch (method.toUpperCase()) {
    case 'GET': return 'text-emerald-600 dark:text-emerald-400'
    case 'POST': return 'text-amber-600 dark:text-amber-400'
    case 'PUT':
    case 'PATCH': return 'text-sky-600 dark:text-sky-400'
    case 'DELETE': return 'text-error'
    default: return 'text-muted'
  }
}

function statusClass(req: TraceRequest) {
  if (req.error || (req.status !== undefined && req.status >= 500)) return 'text-error'
  if (req.status !== undefined && req.status >= 400) return 'text-warning'
  return 'text-muted'
}

function toggleRequest(id: string) {
  expandedReq.value = expandedReq.value === id ? null : id
}

function toggleSpan(id: string) {
  selectedSpan.value = selectedSpan.value === id ? null : id
}
</script>

<template>
  <div class="flex flex-col flex-1 min-h-0">
    <!-- Top toolbar -->
    <div class="flex items-center gap-1.5 min-w-0 ps-3 pe-1.5 pb-1.5 border-b border-default text-xs">
      <span
        class="shrink-0 size-1.5 rounded-full"
        :class="model.live && model.recording ? 'bg-success' : model.recording ? 'bg-warning' : 'bg-(--ui-text-dimmed)'"
      />
      <span class="flex-1 min-w-0 truncate text-muted tabular-nums">
        {{ !model.live ? 'Waiting for server' : model.recording ? `${model.requests.length} traced` : 'Paused' }}
      </span>
      <UTooltip portal=".cl-shell" :text="model.recording ? 'Pause recording' : 'Resume recording'">
        <UButton
          :icon="model.recording ? 'i-lucide-pause' : 'i-lucide-play'"
          :color="model.recording ? 'neutral' : 'primary'"
          variant="ghost"
          size="xs"
          square
          :aria-label="model.recording ? 'Pause recording' : 'Resume recording'"
          @click="model.toggleRecording()"
        />
      </UTooltip>
      <UTooltip portal=".cl-shell" text="Clear traces">
        <UButton
          icon="i-lucide-trash-2"
          color="neutral"
          variant="ghost"
          size="xs"
          square
          aria-label="Clear traces"
          :disabled="!model.requests.length"
          @click="model.clear()"
        />
      </UTooltip>
    </div>

    <!-- Request list & timelines -->
    <div class="flex-1 min-h-0 overflow-auto" aria-live="polite">
      <p v-if="!model.live && !model.requests.length" class="m-3 text-xs/5 text-muted">
        Nuxt tracing spans appear here once <code class="font-mono text-default">nuxt dev</code> renders a request.
      </p>
      <p v-else-if="!model.requests.length" class="m-3 text-xs/5 text-muted">
        No requests traced yet. Reload the preview or visit a route to record <code class="font-mono text-default">nuxt.*</code> spans.
      </p>

      <div v-else class="divide-y divide-default">
        <div v-for="req in model.requests" :key="req.id" class="text-xs">
          <!-- Request header row -->
          <div
            class="group flex items-center gap-1.5 ps-2 pe-1.5 py-1.5 hover:bg-elevated/60"
            :class="expandedReq === req.id && 'bg-elevated/40'"
          >
            <button
              type="button"
              class="flex items-center gap-1.5 flex-1 min-w-0 text-start cursor-pointer focus-visible:outline-1 focus-visible:outline-primary"
              :aria-expanded="expandedReq === req.id"
              @click="toggleRequest(req.id)"
            >
              <UIcon
                name="i-lucide-chevron-right"
                class="size-3.5 shrink-0 text-muted transition-transform"
                :class="expandedReq === req.id && 'rotate-90'"
              />
              <span class="shrink-0 font-mono text-[10px] font-semibold" :class="methodColor(req.method)">
                {{ req.method }}
              </span>
              <span class="flex-1 min-w-0 truncate font-mono text-[11px] text-highlighted" :title="req.path">
                {{ req.path }}
              </span>
              <span v-if="req.status" class="shrink-0 font-mono text-[10px] tabular-nums" :class="statusClass(req)">
                {{ req.status }}
              </span>
              <span class="shrink-0 font-mono text-[10px] tabular-nums" :class="durationColor(req.duration)">
                {{ fmtMs(req.duration) }}
              </span>
            </button>
            <UTooltip portal=".cl-shell" text="Open in preview">
              <UButton
                icon="i-lucide-arrow-up-right"
                color="neutral"
                variant="ghost"
                size="xs"
                square
                aria-label="Open request in preview"
                class="opacity-70 group-hover:opacity-100"
                @click="model.openPreview(req.path)"
              />
            </UTooltip>
          </div>

          <!-- Expanded waterfall spans -->
          <div v-if="expandedReq === req.id" class="pb-1.5 bg-default/40">
            <div v-if="req.error" class="mx-2.5 my-1 px-2 py-1 rounded bg-error/10 text-[11px] text-error font-mono break-words">
              {{ req.error.message }}
            </div>

            <p v-if="!visibleSpans(req).length" class="px-3 py-1.5 text-[11px] text-muted">
              No spans in this request.
            </p>

            <template v-for="{ span, depth } in visibleSpans(req)" :key="span.id">
              <button
                type="button"
                class="w-full flex flex-col gap-0.5 px-2.5 py-1 text-start hover:bg-elevated/60 cursor-pointer focus-visible:outline-1 focus-visible:outline-primary"
                :class="selectedSpan === span.id && 'bg-primary/8'"
                @click="toggleSpan(span.id)"
              >
                <div class="flex items-center gap-1.5 min-w-0" :style="{ paddingInlineStart: `${depth * 10}px` }">
                  <span class="shrink-0 font-mono text-[10px]" :class="span.error ? 'text-error' : KIND_TEXT[span.kind]">
                    {{ span.kind }}
                  </span>
                  <span class="flex-1 min-w-0 truncate text-[11px] text-highlighted" :title="span.name">
                    {{ span.name }}
                  </span>
                  <span class="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                    {{ fmtMs(span.duration) }}
                  </span>
                </div>
                <!-- Full-width waterfall bar track -->
                <div class="relative h-1 w-full rounded-full bg-neutral-200/80 dark:bg-white/[0.08] overflow-hidden">
                  <span
                    class="absolute inset-y-0 min-w-[4px] rounded-full"
                    :class="span.error ? 'bg-error' : KIND_BAR[span.kind]"
                    :style="barStyle(span, req)"
                  />
                </div>
              </button>

              <!-- Span detail drawer -->
              <div
                v-if="selectedSpan === span.id"
                class="mx-2.5 mb-1.5 p-2 rounded border border-default bg-muted/40 flex flex-col gap-1.5 text-[11px]"
              >
                <div class="flex items-center justify-between gap-2 font-mono text-[10px] text-muted">
                  <span class="truncate" :title="`tracing:${span.channel}`">tracing:{{ span.channel }}</span>
                  <span class="shrink-0 whitespace-nowrap tabular-nums">+{{ fmtMs(span.startOffset) }} · {{ fmtMs(span.duration) }}</span>
                </div>

                <div v-if="span.error" class="p-1.5 rounded bg-error/10 text-error font-mono text-[10px] whitespace-pre-wrap break-words">
                  {{ span.error.message }}<template v-if="span.error.stack">{{ '\n' + span.error.stack }}</template>
                </div>

                <dl v-if="Object.keys(span.attrs).length" class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 font-mono text-[10px]">
                  <template v-for="(val, key) in span.attrs" :key="key">
                    <dt class="text-muted">{{ key }}</dt>
                    <dd class="text-highlighted truncate" :title="String(val)">{{ val }}</dd>
                  </template>
                </dl>

                <div class="flex items-center gap-1.5 pt-0.5">
                  <UButton
                    v-if="model.resolveFile(span, req)"
                    icon="i-lucide-file-code"
                    :label="model.resolveFile(span, req)!.slice(1)"
                    color="neutral"
                    variant="subtle"
                    size="xs"
                    class="max-w-full truncate"
                    @click="model.openFile(model.resolveFile(span, req)!, span.line)"
                  />
                  <UButton
                    icon="i-lucide-arrow-up-right"
                    label="Preview"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    class="ms-auto"
                    @click="model.openPreview(req.path)"
                  />
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
