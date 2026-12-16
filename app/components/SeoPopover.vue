<script setup lang="ts">
import { PREVIEW_HOST, seoLevel, usePreviewSeo, type CheckState } from '../seo'

// The preview bar's SEO button: a dot for whether the page in the preview has what search
// engines and link previews read (../seo.ts), and a popover with each tag and how the
// link would look on Google, X, Facebook and LinkedIn, and Slack.
const props = defineProps<{ iframe: HTMLIFrameElement | null, live: boolean, path: string }>()

const open = ref(false)
const { head, checks, image, xImage, icon } = usePreviewSeo(toRef(props, 'iframe'), open)

const level = computed(() => seoLevel(checks.value))
const counts = computed(() => ({
  missing: checks.value.filter(c => c.state === 'missing').length,
  warn: checks.value.filter(c => c.state === 'warn').length
}))
const summary = computed(() => {
  const { missing, warn } = counts.value
  if (!head.value) return 'SEO'
  if (!missing && !warn) return 'SEO: everything is set'
  return `SEO: ${[missing && `${missing} missing`, warn && `${warn} to check`].filter(Boolean).join(', ')}`
})

const stateIcon: Record<CheckState, string> = { pass: 'i-lucide-circle-check', warn: 'i-lucide-circle-alert', missing: 'i-lucide-circle-x' }
const stateColor: Record<CheckState, string> = { pass: 'text-success', warn: 'text-warning', missing: 'text-error' }

// What each platform shows, with the fallbacks each one reads.
const card = computed(() => {
  const h = head.value
  const m = h?.meta ?? {}
  // The first of og:url and canonical that parses as an absolute URL.
  const absolute = [m['og:url'], h?.canonical].map((u) => {
    try { return u && /^https?:\/\//i.test(u) ? new URL(u) : undefined } catch { return undefined }
  }).find(Boolean)
  const host = absolute?.host ?? PREVIEW_HOST
  const path = absolute?.pathname ?? props.path.split(/[?#]/)[0]!
  return {
    host,
    breadcrumb: [host, ...path.split('/').filter(Boolean)].join(' › '),
    site: m['og:site_name'] || host,
    title: h?.title,
    description: m.description,
    x: { title: m['twitter:title'] || m['og:title'] || h?.title, description: m['twitter:description'] || m['og:description'] || m.description, large: m['twitter:card'] === 'summary_large_image' },
    og: { title: m['og:title'] || h?.title, description: m['og:description'] || m.description },
    slack: { title: m['og:title'] || m['twitter:title'] || h?.title, description: m['og:description'] || m['twitter:description'] || m.description }
  }
})

const platforms = [
  { label: 'Google', value: 'google' },
  { label: 'X', value: 'x' },
  { label: 'Facebook · LinkedIn', value: 'og' },
  { label: 'Slack', value: 'slack' }
]
const platform = ref('google')
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end', sideOffset: 6 }" :ui="{ content: 'w-[26rem] max-w-[calc(100vw-1rem)]' }">
    <UTooltip :text="summary" :disabled="open">
      <UChip :show="live && !!head" :color="level" size="sm" inset>
        <UButton icon="i-lucide-scan-search" color="neutral" variant="ghost" size="sm" :aria-label="summary" :disabled="!live" data-testid="seo" />
      </UChip>
    </UTooltip>

    <template #content>
      <div class="max-h-[calc(100dvh-5rem)] overflow-y-auto" data-testid="seo-panel">
        <div class="flex items-baseline justify-between gap-3 px-3 pt-3 pb-2">
          <p class="text-sm font-medium text-highlighted">SEO and social cards</p>
          <code class="text-xs text-muted truncate">{{ path }}</code>
        </div>

        <p v-if="!head" class="px-3 pb-3 text-sm text-muted">The page has not loaded yet.</p>
        <template v-else>
          <ul class="px-1.5">
            <!-- A passing tag takes one line, its hint at the end; the others say what to fix below. -->
            <li v-for="check in checks" :key="check.key" class="flex gap-2 px-1.5 py-1" :data-state="check.state" :data-key="check.key">
              <UIcon :name="stateIcon[check.state]" class="size-4 shrink-0 mt-px" :class="stateColor[check.state]" />
              <div class="flex-1 min-w-0">
                <div class="flex items-baseline gap-2">
                  <code class="text-xs font-medium text-highlighted shrink-0">{{ check.label }}</code>
                  <span v-if="check.value" class="flex-1 min-w-0 text-xs text-default truncate" :title="check.value">{{ check.value }}</span>
                  <span v-if="check.state === 'pass'" class="ms-auto shrink-0 text-xs text-muted">{{ check.hint }}</span>
                </div>
                <p v-if="check.state !== 'pass'" class="text-xs text-muted">{{ check.hint }}</p>
              </div>
            </li>
          </ul>

          <div class="border-t border-default mt-1.5 p-3 flex flex-col gap-3">
            <UTabs v-model="platform" :items="platforms" :content="false" size="xs" color="neutral" variant="link" class="-mx-1" />

            <!-- Google: the favicon, the site and URL, the title as a link, the description. -->
            <div v-if="platform === 'google'" class="flex flex-col gap-1 font-[arial,sans-serif]" data-testid="seo-card-google">
              <div class="flex items-center gap-2.5">
                <span class="size-7 shrink-0 rounded-full bg-elevated ring ring-default grid place-items-center overflow-hidden">
                  <img v-if="icon" :src="icon.src" alt="" class="size-4.5 object-contain">
                  <UIcon v-else name="i-lucide-globe" class="size-4 text-muted" />
                </span>
                <div class="min-w-0 leading-tight">
                  <p class="text-sm text-highlighted truncate">{{ card.site }}</p>
                  <p class="text-xs text-muted truncate">https://{{ card.breadcrumb }}</p>
                </div>
              </div>
              <p class="text-lg leading-snug text-[#1a0dab] dark:text-[#99c3ff] line-clamp-1">{{ card.title || `https://${card.host}${path}` }}</p>
              <p class="text-sm leading-snug line-clamp-2" :class="card.description ? 'text-toned' : 'text-dimmed italic'">
                {{ card.description || 'No description: Google picks a snippet from the page’s text.' }}
              </p>
            </div>

            <!-- X: summary_large_image shows the image wide with the title on it; summary a square thumbnail. -->
            <div v-else-if="platform === 'x'" data-testid="seo-card-x">
              <div v-if="card.x.large && xImage" class="relative rounded-2xl overflow-hidden ring ring-default">
                <img :src="xImage.src" alt="" class="w-full aspect-[1.91] object-cover">
                <span class="absolute start-3 bottom-3 max-w-[calc(100%-1.5rem)] truncate rounded px-1.5 py-0.5 text-xs text-white bg-black/75">{{ card.x.title || card.host }}</span>
              </div>
              <div v-else class="flex rounded-2xl overflow-hidden ring ring-default">
                <div class="w-32 shrink-0 aspect-square bg-elevated grid place-items-center border-e border-default">
                  <img v-if="xImage" :src="xImage.src" alt="" class="size-full object-cover">
                  <UIcon v-else name="i-lucide-file-text" class="size-7 text-dimmed" />
                </div>
                <div class="min-w-0 px-3 py-2 flex flex-col justify-center gap-0.5 text-sm">
                  <p class="text-muted truncate">{{ card.host }}</p>
                  <p class="text-highlighted truncate">{{ card.x.title || card.host }}</p>
                  <p class="text-muted line-clamp-2">{{ card.x.description }}</p>
                </div>
              </div>
              <p v-if="card.x.large && xImage" class="mt-1 text-xs text-muted">From {{ card.host }}</p>
            </div>

            <!-- Facebook and LinkedIn: the image, then the domain, the title and the description. -->
            <div v-else-if="platform === 'og'" class="rounded-md overflow-hidden ring ring-default" data-testid="seo-card-og">
              <img v-if="image" :src="image.src" alt="" class="w-full aspect-[1.91] object-cover border-b border-default">
              <div class="bg-elevated/60 px-3 py-2 flex flex-col gap-0.5">
                <p class="text-xs uppercase text-muted truncate">{{ card.host }}</p>
                <p class="text-sm font-semibold text-highlighted line-clamp-2">{{ card.og.title || card.host }}</p>
                <p v-if="card.og.description" class="text-sm text-muted truncate">{{ card.og.description }}</p>
              </div>
            </div>

            <!-- Slack: a bar, the site's name, the title as a link, the description, the image. -->
            <div v-else class="flex gap-3" data-testid="seo-card-slack">
              <span class="w-1 shrink-0 rounded-full bg-accented" />
              <div class="min-w-0 flex flex-col gap-0.5 text-sm">
                <p class="font-bold text-highlighted truncate">{{ card.site }}</p>
                <p class="font-bold text-[#1264a3] dark:text-[#1d9bd1] line-clamp-2">{{ card.slack.title || `https://${card.host}${path}` }}</p>
                <p v-if="card.slack.description" class="text-default line-clamp-3">{{ card.slack.description }}</p>
                <img v-if="image" :src="image.src" alt="" class="mt-1.5 max-w-full max-h-52 w-auto self-start rounded-lg ring ring-default">
              </div>
            </div>
          </div>
        </template>
      </div>
    </template>
  </UPopover>
</template>
