<script setup lang="ts">
import { TEMPLATE_CATEGORIES, type NuxtTemplate, type TemplatesResponse } from '#shared/templates'

// Picks an open-source template from nuxt.com/templates (GET /api/templates) and opens
// it through the playground's repository import flow (/api/import), so any failure
// (rate limit, missing directory, size cap) shows here before leaving the page.
const props = defineProps<{
  /** Whether the project on this page has changes, which its draft keeps. */
  changed: boolean
  /** What this page is, as in "come back when you open <here> again". */
  here: string
  leave: (url: string) => Promise<void>
}>()
const open = defineModel<boolean>('open', { default: false })

const query = ref('')
const category = ref('all')

const templates = ref<NuxtTemplate[]>([])
const loaded = ref(false)
const loading = ref(false)
const loadError = ref('')
const brokenImages = reactive(new Set<string>())

const importing = ref<string | null>(null)
const failure = ref('')
let check: AbortController | undefined

const categories = computed(() => {
  const present = new Set(templates.value.map(t => t.category))
  return [
    { value: 'all', label: 'All' },
    ...TEMPLATE_CATEGORIES.filter(c => present.has(c.value))
  ]
})

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  const c = category.value
  return templates.value.filter((t) => {
    if (c !== 'all' && t.category !== c) return false
    if (!q) return true
    return [t.name, t.description, t.repo, t.category].some(s => s.toLowerCase().includes(q))
  })
})

const formatStars = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n)

async function load(force = false) {
  if (loading.value || (loaded.value && !force)) return
  loading.value = true
  loadError.value = ''
  try {
    const res = await fetch('/api/templates')
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      throw new Error(body?.message ?? `The server answered HTTP ${res.status}`)
    }
    const data = await res.json() as TemplatesResponse
    templates.value = data.templates
    loaded.value = true
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

watch(open, (shown) => {
  if (shown) {
    void load()
    return
  }
  check?.abort()
  importing.value = null
  failure.value = ''
})

async function pick(template: NuxtTemplate) {
  if (importing.value) return
  const controller = new AbortController()
  check = controller
  importing.value = template.slug
  failure.value = ''
  try {
    // The same request the import's page makes, so its answer comes from the cache there.
    const r = await fetch(`/api/import${template.importPath}`, { signal: controller.signal })
    if (controller.signal.aborted || check !== controller) return
    if (!r.ok) {
      const body = await r.json().catch(() => null)
      if (controller.signal.aborted || check !== controller) return
      failure.value = body?.message ?? `The server answered HTTP ${r.status}`
      importing.value = null
      return
    }
    await props.leave(template.importPath)
  } catch (e) {
    if (controller.signal.aborted || check !== controller || (e as Error).name === 'AbortError') return
    failure.value = `Could not import ${template.name}: ${(e as Error).message}`
    importing.value = null
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Import a Nuxt Template"
    :ui="{ content: 'sm:max-w-3xl', body: 'flex flex-col gap-3', footer: 'justify-between gap-4' }"
  >
    <template #description>
      Open-source templates from
      <a href="https://nuxt.com/templates" target="_blank" rel="noopener" class="underline underline-offset-2 hover:text-highlighted">nuxt.com/templates</a>.
    </template>

    <template #body>
      <UInput
        v-model="query"
        autofocus
        icon="i-lucide-search"
        placeholder="Search templates by name, description or repository…"
        autocomplete="off"
        spellcheck="false"
        class="w-full"
        :ui="{ base: 'max-sm:text-base' }"
        data-testid="template-search"
      >
        <template v-if="query" #trailing>
          <UButton icon="i-lucide-x" size="xs" color="neutral" variant="ghost" aria-label="Clear search" @click="query = ''" />
        </template>
      </UInput>

      <div v-if="loaded && categories.length > 1" class="flex flex-wrap gap-1" role="tablist" aria-label="Template categories">
        <UButton
          v-for="item in categories"
          :key="item.value"
          :label="item.label"
          size="xs"
          :color="category === item.value ? 'primary' : 'neutral'"
          :variant="category === item.value ? 'soft' : 'ghost'"
          role="tab"
          :aria-selected="category === item.value"
          @click="category = item.value"
        />
      </div>

      <UAlert
        v-if="failure"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="This Template Can’t Be Imported"
        :description="failure"
        data-testid="template-import-error"
      />

      <div v-if="loading" class="flex items-center justify-center gap-2 py-12 text-sm text-muted" data-testid="template-loading">
        <UIcon name="i-lucide-loader-circle" class="size-4 motion-safe:animate-spin" />
        Loading templates from nuxt.com…
      </div>

      <UAlert
        v-else-if="loadError"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="Could Not Load Templates"
        :description="loadError"
        :actions="[{ label: 'Retry', color: 'neutral', variant: 'outline', onClick: () => load(true) }]"
        data-testid="template-load-error"
      />

      <div
        v-else-if="!filtered.length"
        class="py-10 text-center text-sm text-muted"
        data-testid="template-empty"
      >
        No templates match your filter.
      </div>

      <div
        v-else
        class="overflow-y-auto max-h-[55vh] -mx-1 px-1 py-0.5"
      >
        <ul
          class="grid grid-cols-1 sm:grid-cols-2 gap-3"
          data-testid="template-list"
        >
          <li
            v-for="template in filtered"
            :key="template.slug"
            class="flex flex-col rounded-lg border border-default bg-elevated/30 overflow-hidden"
          >
            <div class="aspect-video w-full bg-elevated/60 border-b border-default overflow-hidden grid place-items-center">
              <!-- nuxt.com sends Access-Control-Allow-Origin: *, so crossorigin="anonymous" lets COEP: require-corp load it. -->
              <img
                v-if="template.image && !brokenImages.has(template.slug)"
                :src="template.image"
                :alt="`${template.name} template preview`"
                crossorigin="anonymous"
                loading="lazy"
                class="size-full object-cover object-top"
                @error="brokenImages.add(template.slug)"
              >
              <UIcon v-else :name="template.icon || 'i-simple-icons-nuxt'" class="size-8 text-muted" />
            </div>

            <div class="flex flex-col flex-1 gap-1.5 p-3">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-sm font-medium text-highlighted">{{ template.name }}</span>
                <UBadge v-if="template.starter" label="Starter" size="xs" color="primary" variant="subtle" />
                <UBadge v-else-if="template.official" label="Official" size="xs" color="primary" variant="subtle" />
                <UTooltip v-if="template.needsEnv" text="Declares required environment variables; may need configuration to run fully.">
                  <UBadge label="Needs env" size="xs" color="neutral" variant="subtle" />
                </UTooltip>
                <UBadge v-if="template.nuxtMajor && template.nuxtMajor < 4" :label="`Nuxt ${template.nuxtMajor}`" size="xs" color="neutral" variant="subtle" />
              </div>

              <p v-if="template.description" class="text-xs text-muted line-clamp-2">
                {{ template.description }}
              </p>

              <div class="mt-auto pt-2 flex items-center justify-between gap-2">
                <a
                  :href="template.repoUrl"
                  target="_blank"
                  rel="noopener"
                  class="inline-flex items-center gap-2 min-w-0 text-xs text-dimmed hover:text-highlighted transition-colors"
                  :title="`${template.repo}${template.dir ? `/${template.dir}` : ''}${template.branch ? `@${template.branch}` : ''}`"
                >
                  <span class="inline-flex items-center gap-1 min-w-0 font-mono">
                    <UIcon name="i-simple-icons-github" class="size-3 shrink-0" />
                    <span class="truncate">{{ template.repo }}</span>
                  </span>
                  <span v-if="template.stars" class="inline-flex items-center gap-0.5 shrink-0 tabular-nums">
                    <UIcon name="i-lucide-star" class="size-3" />
                    {{ formatStars(template.stars) }}
                  </span>
                </a>

                <div class="flex items-center gap-1 shrink-0">
                  <UTooltip :text="`View ${template.name} on nuxt.com`">
                    <UButton
                      :to="`https://nuxt.com/templates/${encodeURIComponent(template.slug)}`"
                      target="_blank"
                      rel="noopener"
                      icon="i-lucide-arrow-up-right"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :aria-label="`View ${template.name} on nuxt.com`"
                    />
                  </UTooltip>
                  <UButton
                    label="Import"
                    size="xs"
                    color="neutral"
                    variant="solid"
                    icon="i-lucide-arrow-down"
                    :loading="importing === template.slug"
                    :disabled="Boolean(importing && importing !== template.slug)"
                    :data-testid="`import-template-${template.slug}`"
                    @click="pick(template)"
                  />
                </div>
              </div>
            </div>
          </li>
        </ul>
      </div>
    </template>

    <template #footer>
      <p class="text-xs text-muted min-w-0" data-testid="template-draft-note">
        <template v-if="changed">
          Importing opens it in place of {{ here }}. Your changes stay saved in this browser.
        </template>
        <template v-else>
          Importing opens it in place of {{ here }}, which has no changes to keep.
        </template>
      </p>
      <UButton label="Cancel" color="neutral" variant="outline" class="shrink-0" @click="open = false" />
    </template>
  </UModal>
</template>
