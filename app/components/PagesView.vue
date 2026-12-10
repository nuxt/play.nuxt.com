<script setup lang="ts">
// The Pages view's pane (app/pages.ts reads the routes and drives the preview).
import { reactive, ref } from 'vue'
import type { Page, PagesModel } from '../pages'

const props = defineProps<{ model: PagesModel }>()

// The route whose params are being asked for, and what was typed for each route.
const asking = ref<string | null>(null)
const typed = reactive<Record<string, Record<string, string>>>({})

/** The path in pieces, each param marked to draw in the primary color. */
function pieces(path: string) {
  const out: { text: string, param: boolean }[] = []
  let at = 0
  for (const m of path.matchAll(/:\w+(?:\([^)]*\))?[?*+]?/g)) {
    out.push({ text: path.slice(at, m.index), param: false }, { text: m[0], param: true })
    at = m.index + m[0].length
  }
  out.push({ text: path.slice(at), param: false })
  return out.filter(piece => piece.text)
}

/** The file under pages/, and the layer it comes from when it is not the app's own. */
function fileOf(file: string | null) {
  if (!file) return { name: 'No file', layer: '' }
  const at = file.lastIndexOf('/pages/')
  const root = at < 0 ? '' : file.slice(0, at)
  return {
    name: at < 0 ? file.slice(1) : file.slice(at + 7),
    layer: root && root !== '/app' && root !== '/src' ? root.slice(1) : ''
  }
}

const here = (page: Page) => props.model.current.matched.at(-1) === page.id
// A route whose params can all be left out, as [[lang]], opens without them.
const direct = (page: Page) => page.params.every(p => p.optional)
const placeholder = (p: Page['params'][number]) => p.repeatable ? (p.optional ? 'a/b (optional)' : 'a/b') : p.optional ? 'optional' : ''

function open(page: Page) {
  // A route the preview is on starts from its params.
  const values = typed[page.id] ??= {}
  if (props.model.current.matched.includes(page.id)) {
    for (const p of page.params) {
      const now = props.model.current.params[p.name]
      if (values[p.name] === undefined && now !== undefined) values[p.name] = Array.isArray(now) ? now.join('/') : now
    }
  }
  asking.value = page.id
}
const toggle = (page: Page) => asking.value === page.id ? (asking.value = null) : open(page)

function select(page: Page) {
  if (page.file) props.model.open(page.file)
  if (direct(page)) props.model.go(page.id)
  else if (asking.value !== page.id) open(page)
}
const go = (page: Page) => props.model.go(page.id, typed[page.id])
</script>

<template>
  <div class="flex flex-col flex-1 min-h-0">
    <div class="flex items-center gap-1.5 min-w-0 ps-3 pe-1.5 pb-1.5 border-b border-default text-xs">
      <span class="shrink-0 size-1.5 rounded-full" :class="model.live ? 'bg-success' : 'bg-(--ui-text-dimmed)'" />
      <span class="flex-1 min-w-0 truncate font-mono" :title="model.current.path">
        <span class="text-muted">{{ model.live ? 'Preview' : 'Not running' }}</span> {{ model.current.path }}
      </span>
      <UTooltip portal=".cl-shell" text="Read the routes again">
        <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" size="xs" square aria-label="Read the routes again" @click="model.refresh()" />
      </UTooltip>
    </div>

    <div class="flex-1 min-h-0 overflow-auto py-1" aria-live="polite">
      <p v-if="model.state.status === 'waiting'" class="m-2 text-xs text-muted">
        The routes show once nuxt dev is running.
      </p>
      <p v-else-if="model.state.status === 'error'" class="m-2 text-xs text-muted">
        The routes could not be read: {{ model.state.error }}.
      </p>
      <p v-else-if="model.state.status === 'empty'" class="m-2 text-xs/5 text-muted">
        No pages yet. Each <code class="font-mono text-default">.vue</code> file in <code class="font-mono text-default">app/pages/</code> becomes a route, and <code class="font-mono text-default">&lt;NuxtPage /&gt;</code> in <code class="font-mono text-default">app.vue</code> shows the current one.
      </p>
      <template v-for="page in model.state.status === 'ready' ? model.state.pages : []" v-else :key="page.id">
        <div
          class="relative flex items-center gap-1 pe-1.5 hover:bg-elevated/60"
          :class="here(page) && 'bg-primary/10 before:absolute before:inset-y-0 before:start-0 before:w-0.5 before:bg-primary'"
          :style="{ paddingInlineStart: `${12 + page.depth * 14}px` }"
          :aria-current="here(page) ? 'page' : undefined"
        >
          <button
            type="button"
            class="flex flex-col flex-1 min-w-0 gap-px py-1 text-start cursor-pointer focus-visible:outline-1 focus-visible:outline-primary focus-visible:-outline-offset-1"
            :title="[page.file && `Open ${page.file.slice(1)}`, direct(page) && 'show it in the preview'].filter(Boolean).join(' and ')"
            @click="select(page)"
          >
            <span class="truncate font-mono text-xs text-highlighted" :title="page.path">
              <span v-for="(piece, i) in pieces(page.path)" :key="i" :class="piece.param && 'text-primary'">{{ piece.text }}</span>
            </span>
            <span class="truncate text-[11px] text-muted">
              {{ fileOf(page.file).name }}
              <UBadge v-if="fileOf(page.file).layer" :label="fileOf(page.file).layer" color="neutral" variant="outline" size="sm" class="ms-1" />
              <template v-if="page.alias.length"> · also {{ page.alias.join(', ') }}</template>
            </span>
          </button>
          <span v-if="here(page)" role="img" aria-label="The preview shows this route" title="The preview shows this route" class="shrink-0 size-1.5 mx-1 rounded-full bg-primary" />
          <UButton
            v-if="page.params.length"
            icon="i-lucide-arrow-right"
            :color="asking === page.id ? 'primary' : 'neutral'"
            variant="ghost"
            size="xs"
            square
            :title="`Fill in ${page.params.map(p => `:${p.name}`).join(', ')} and open it in the preview`"
            :aria-label="`Fill in ${page.params.map(p => `:${p.name}`).join(', ')} and open it in the preview`"
            :aria-expanded="asking === page.id"
            @click="toggle(page)"
          />
        </div>
        <form
          v-if="asking === page.id && page.params.length"
          class="flex flex-col gap-1.5 px-3 pt-1 pb-2"
          @submit.prevent="go(page)"
          @keydown.esc="asking = null"
        >
          <label v-for="(p, i) in page.params" :key="p.name" class="flex items-center gap-1.5 text-xs">
            <span class="shrink-0 min-w-12 font-mono text-primary">:{{ p.name }}</span>
            <UInput
              v-model="typed[page.id]![p.name]"
              :name="p.name"
              :placeholder="placeholder(p)"
              :autofocus="i === 0"
              autocomplete="off"
              :spellcheck="false"
              size="xs"
              class="flex-1 min-w-0"
              :ui="{ base: 'font-mono' }"
            />
          </label>
          <div class="flex items-center gap-1.5 text-[11px]">
            <span v-if="model.failures[page.id]" class="text-error">{{ model.failures[page.id] }}</span>
            <span v-else class="text-muted">Enter opens it in the preview</span>
            <UButton type="submit" label="Go" size="xs" class="ms-auto" />
          </div>
        </form>
      </template>
    </div>
  </div>
</template>
