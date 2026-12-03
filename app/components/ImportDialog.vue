<script setup lang="ts">
import { FORGES, importPath, parseImportUrl } from '#shared/imports'

// Imports a repository from its pasted web URL: it opens the import's own page
// (#shared/imports), once GET /api/import has answered with the project, so what
// stops an import (a private repository, a missing directory, a rate limit) shows here.
const props = defineProps<{
  /** Whether the project on this page has changes, which its draft keeps. */
  changed: boolean
  /** What this page is, as in "come back when you open <here> again". */
  here: string
  leave: (url: string) => Promise<void>
}>()
const open = defineModel<boolean>('open', { default: false })

const forges = Object.values(FORGES).map(f => f.label)
const forgeList = `${forges.slice(0, -1).join(', ')} or ${forges.at(-1)}`

const url = ref('')
// The invalid-URL message waits for a blur or a submit, not the first keystroke.
const touched = ref(false)
const source = computed(() => parseImportUrl(url.value))
const path = computed(() => source.value && importPath(source.value))
const invalid = computed(() => touched.value && !!url.value.trim() && !source.value)
const checking = ref(false)
const failure = ref('')
let check: AbortController | undefined

watch(url, () => {
  failure.value = ''
  check?.abort()
  checking.value = false
})
watch(open, (shown) => {
  if (shown) return
  check?.abort()
  checking.value = false
  failure.value = ''
  touched.value = false
})

async function submit() {
  touched.value = true
  if (!path.value || checking.value) return
  check = new AbortController()
  checking.value = true
  failure.value = ''
  try {
    // The same request the import's page makes, so its answer comes from the cache there.
    const r = await fetch(`/api/import${path.value}`, { signal: check.signal })
    if (!r.ok) {
      const body = await r.json().catch(() => null)
      failure.value = body?.message ?? `The server answered HTTP ${r.status}`
      checking.value = false
      return
    }
    await props.leave(path.value)
  } catch (e) {
    if ((e as Error).name === 'AbortError') return
    failure.value = `The import could not be checked: ${(e as Error).message}`
    checking.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open" title="Import a Repository"
    :description="`A Nuxt project from a public repository on ${forgeList}: its root, or a directory at a branch, tag or commit.`"
    :ui="{ footer: 'justify-end' }"
  >
    <template #body>
      <form id="import-form" class="flex flex-col gap-4" novalidate @submit.prevent="submit">
        <UFormField label="Repository URL" name="url" :error="invalid ? `Not a repository URL on ${forgeList}` : undefined">
          <!-- 16 px text on phones, where smaller text zooms the page on focus. -->
          <UInput
            v-model="url" autofocus inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="https://github.com/nuxt/nuxt/tree/main/playground" class="w-full" :ui="{ base: 'max-sm:text-base' }"
            data-testid="import-url" @blur="touched = true"
          />
        </UFormField>

        <dl v-if="source" class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-md bg-elevated/50 px-3 py-2.5 text-sm" data-testid="import-resolved">
          <dt class="text-muted">Repository</dt>
          <dd class="flex items-center gap-1.5 min-w-0 text-highlighted">
            <UIcon :name="FORGES[source.forge].icon" class="size-4 shrink-0" />
            <span class="truncate" :title="`${source.owner}/${source.name} on ${FORGES[source.forge].label}`">{{ source.owner }}/{{ source.name }}</span>
          </dd>
          <dt class="text-muted">Ref</dt>
          <dd class="truncate" :class="source.ref ? 'font-mono text-highlighted' : 'text-muted'" :title="source.ref">{{ source.ref ?? 'Default branch' }}</dd>
          <dt class="text-muted">Directory</dt>
          <dd class="truncate" :class="source.dir ? 'font-mono text-highlighted' : 'text-muted'" :title="source.dir">{{ source.dir || 'Repository root' }}</dd>
        </dl>

        <UAlert v-if="failure" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="This Repository Can't Be Imported" :description="failure" data-testid="import-error" />

        <p class="text-xs text-muted" data-testid="import-draft-note">
          <template v-if="changed">
            Importing opens it in place of {{ here }}. Your changes stay saved in this browser and come back when you open {{ here }} again.
          </template>
          <template v-else>
            Importing opens it in place of {{ here }}, which has no changes to keep.
          </template>
        </p>
      </form>
    </template>
    <template #footer>
      <UButton label="Cancel" color="neutral" variant="outline" @click="open = false" />
      <UButton type="submit" form="import-form" label="Import" icon="i-lucide-import" :loading="checking" :disabled="!!url.trim() && !source" data-testid="import-submit" />
    </template>
  </UModal>
</template>
