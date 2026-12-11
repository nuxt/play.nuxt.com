<script setup lang="ts">
// The Modules view's pane (app/modules.ts holds its state and runs the CLI).
import { computed, onMounted, ref } from 'vue'
import type { Module, ModulesModel, UnlistedModule } from '../modules'

const props = defineProps<{ model: ModulesModel }>()

const ALL = 'all'
const query = ref('')
const category = ref(ALL)

const modules = computed(() => (props.model.catalog && 'modules' in props.model.catalog ? props.model.catalog.modules : []))
// Each category's icon on nuxt.com/modules (nuxt/nuxt.com, app/composables/useModules.ts).
const ICONS: Record<string, string> = {
  'AI': 'i-lucide-brain',
  'Analytics': 'i-lucide-chart-bar',
  'Animation': 'i-lucide-sparkles',
  'API & Data Fetching': 'i-lucide-unplug',
  'Authentication': 'i-lucide-key-round',
  'Backend & Database': 'i-lucide-database',
  'Charts & Maps': 'i-lucide-chart-pie',
  'CMS & Content': 'i-lucide-pencil',
  'CSS & Theming': 'i-lucide-palette',
  'Deployment': 'i-lucide-rocket',
  'Devtools': 'i-lucide-wrench',
  'Ecommerce & Payments': 'i-lucide-shopping-cart',
  'Email & Notifications': 'i-lucide-mail',
  'Forms & Validation': 'i-lucide-text-cursor-input',
  'i18n': 'i-lucide-languages',
  'Icons & Fonts': 'i-lucide-shapes',
  'Images & Media': 'i-lucide-image',
  'Mobile & Desktop': 'i-lucide-smartphone',
  'Monitoring & Logging': 'i-lucide-activity',
  'Performance': 'i-lucide-gauge',
  'Realtime': 'i-lucide-radio',
  'Security': 'i-lucide-shield',
  'SEO': 'i-lucide-search',
  'State Management': 'i-lucide-layers',
  'UI Components': 'i-lucide-component',
  'UI Frameworks': 'i-lucide-layout-dashboard',
  'Utilities': 'i-lucide-puzzle',
  'Widgets & Embeds': 'i-lucide-app-window'
}
const categories = computed(() => [
  { label: 'All categories', value: ALL, icon: 'i-lucide-layout-grid' },
  ...[...new Set(modules.value.map(m => m.category))].sort().map(name => ({ label: name, value: name, icon: ICONS[name] ?? 'i-lucide-box' }))
])
const categoryIcon = computed(() => categories.value.find(item => item.value === category.value)?.icon)

// As VS Code's Extensions view: what the project has first, then the rest by downloads.
const sections = computed(() => {
  const q = query.value.trim().toLowerCase()
  const c = category.value === ALL ? '' : category.value
  const shown = modules.value.filter(m => (!c || m.category === c)
    && (!q || [m.name, m.npm, m.description, m.category].some(s => s.toLowerCase().includes(q))))
  const installed = shown.filter(m => props.model.installed.includes(m.npm))
  const rest = shown.filter(m => !props.model.installed.includes(m.npm))
  // Without a category, Nuxt's own modules come before the community's.
  const official = c ? [] : rest.filter(m => m.type === 'official')
  const others = rest.filter(m => !official.includes(m))
  // The project's modules the catalog does not list have no category.
  const unlisted = c ? [] : props.model.unlisted.filter(m => !q || [m.npm, m.description].some(s => s.toLowerCase().includes(q)))
  return [
    { title: 'Installed', modules: installed, unlisted },
    { title: 'Official', modules: official, unlisted: [] },
    { title: q || c ? 'Results' : 'Popular', modules: others, unlisted: [] }
  ].filter(section => section.modules.length + section.unlisted.length)
})

const count = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n)

// The page's COEP keeps out icons from ipx.nuxt.com, nuxt.com's own;
// raw.githubusercontent.com sends Cross-Origin-Resource-Policy: cross-origin.
const iconUrl = (m: Module) => m.icon ? `https://raw.githubusercontent.com/nuxt/modules/main/icons/${m.icon}` : undefined

function action(m: Module) {
  const installed = props.model.installed.includes(m.npm)
  const busy = props.model.busy?.npm === m.npm ? props.model.busy.action : null
  return {
    installed,
    busy: Boolean(busy),
    label: busy === 'install' ? 'Installing…' : busy === 'uninstall' ? 'Uninstalling…' : installed ? 'Uninstall' : 'Install',
    title: `${installed ? `Uninstall ${m.npm} and remove it from` : `Install ${m.npm} and add it to`} nuxt.config.ts`
  }
}

const openNpm = (npm: string) => void window.open(`https://www.npmjs.com/package/${npm}`, '_blank', 'noopener')

/** Its version, or why it has none, and the layer that adds it. */
function details(m: UnlistedModule) {
  return [m.installed ? m.version && `v${m.version}` : 'Not installed', m.layer && `from ${m.layer}`].filter(Boolean).join(' · ')
}

onMounted(() => props.model.load())
</script>

<template>
  <div class="flex flex-col flex-1 min-h-0">
    <div class="flex flex-col gap-1.5 px-2 pb-2">
      <UInput
        v-model="query"
        type="search"
        icon="i-lucide-search"
        placeholder="Search modules"
        aria-label="Search modules"
        autocomplete="off"
        :spellcheck="false"
        size="sm"
        class="w-full"
      />
      <USelect
        v-model="category"
        :items="categories"
        :icon="categoryIcon"
        aria-label="Category"
        size="sm"
        portal=".cl-shell"
        :disabled="!modules.length"
        class="w-full"
      />
    </div>

    <div class="flex-1 min-h-0 overflow-auto pb-2" aria-live="polite">
      <p v-if="!model.catalog" class="m-2 text-xs text-muted">
        Loading modules from nuxt.com…
      </p>
      <div v-else-if="'error' in model.catalog" class="m-2 flex flex-col items-start gap-2 text-xs text-muted">
        <p>The modules could not be loaded: {{ model.catalog.error }}.</p>
        <UButton label="Retry" icon="i-lucide-refresh-cw" color="neutral" variant="outline" size="xs" @click="model.load(true)" />
      </div>
      <p v-else-if="!sections.length" class="m-2 text-xs text-muted">
        No module matches.
      </p>
      <section v-for="section in sections" v-else :key="section.title">
        <h3 class="sticky top-0 z-1 px-2 pt-2 pb-1 bg-muted text-[11px] font-semibold uppercase tracking-wider text-muted">
          {{ section.title }} · {{ section.modules.length + section.unlisted.length }}
        </h3>
        <div v-for="m in section.modules" :key="m.npm" class="flex gap-2.5 p-2 hover:bg-elevated/60">
          <UAvatar :src="iconUrl(m)" icon="i-lucide-puzzle" alt="" size="lg" loading="lazy" class="rounded-md bg-elevated" :ui="{ image: 'rounded-md object-contain' }" />
          <div class="flex flex-col flex-1 min-w-0 gap-0.5">
            <div class="flex items-center gap-1.5 min-w-0">
              <button type="button" :title="`Open ${m.name} on nuxt.com`" class="min-w-0 truncate text-sm font-semibold text-highlighted text-start hover:text-primary hover:underline focus-visible:text-primary focus-visible:underline focus-visible:outline-none cursor-pointer" @click="model.open(m.name)">
                {{ m.name }}
              </button>
              <UBadge v-if="m.type === 'official'" label="Official" variant="subtle" size="sm" class="shrink-0" />
              <!-- The API reports 0 for some packages, which reads as unused rather than unknown. -->
              <span v-if="m.downloads" :title="`${m.downloads.toLocaleString()} downloads in the last 30 days`" class="shrink-0 ms-auto inline-flex items-center gap-0.5 text-[11px] text-muted tabular-nums">
                <UIcon name="i-lucide-download" class="size-3" />{{ count(m.downloads) }}
              </span>
            </div>
            <p class="text-xs/4 text-muted line-clamp-2">
              {{ m.description }}
            </p>
            <div class="flex items-center gap-1.5 min-h-6 mt-0.5">
              <span class="flex-1 min-w-0 truncate text-[11px] text-dimmed">{{ m.npm }} · {{ m.category }}</span>
              <UButton
                :label="action(m).label"
                :title="action(m).title"
                :loading="action(m).busy"
                :disabled="Boolean(model.busy)"
                :color="action(m).installed || action(m).busy ? 'neutral' : 'primary'"
                :variant="action(m).installed || action(m).busy ? 'outline' : 'solid'"
                size="xs"
                class="shrink-0"
                @click="model.run(m.npm, action(m).installed ? 'uninstall' : 'install')"
              />
            </div>
            <pre v-if="model.errors[m.npm]" class="mt-1 max-h-30 overflow-auto rounded-md bg-error/10 px-1.5 py-1 text-[11px] text-error whitespace-pre-wrap">{{ model.errors[m.npm] }}</pre>
          </div>
        </div>
        <div v-for="m in section.unlisted" :key="m.npm" class="flex gap-2.5 p-2 hover:bg-elevated/60">
          <UAvatar icon="i-lucide-package" alt="" size="lg" class="rounded-md bg-elevated" />
          <div class="flex flex-col flex-1 min-w-0 gap-0.5">
            <div class="flex items-center gap-1.5 min-w-0">
              <button type="button" :title="`Open ${m.npm} on npm`" class="min-w-0 truncate text-sm font-semibold text-highlighted text-start hover:text-primary hover:underline focus-visible:text-primary focus-visible:underline focus-visible:outline-none cursor-pointer" @click="openNpm(m.npm)">
                {{ m.npm }}
              </button>
              <UBadge label="Unlisted" color="neutral" variant="subtle" size="sm" title="Not listed on nuxt.com/modules" class="shrink-0" />
            </div>
            <p v-if="m.description" class="text-xs/4 text-muted line-clamp-2">
              {{ m.description }}
            </p>
            <div class="flex items-center gap-1.5 min-h-6 mt-0.5">
              <span :title="m.installed ? undefined : `In nuxt.config.ts but not in node_modules${m.version ? `: v${m.version} is the latest on npm` : ''}`" class="flex-1 min-w-0 truncate text-[11px] text-dimmed tabular-nums">{{ details(m) }}</span>
              <!-- `nuxt module remove` edits the project's nuxt.config only, not a layer's. -->
              <UButton
                v-if="!m.layer"
                :label="model.busy?.npm === m.npm ? (m.installed ? 'Uninstalling…' : 'Removing…') : m.installed ? 'Uninstall' : 'Remove'"
                :title="m.installed ? `Uninstall ${m.npm} and remove it from nuxt.config.ts` : `Remove ${m.npm} from nuxt.config.ts`"
                :loading="model.busy?.npm === m.npm"
                :disabled="Boolean(model.busy)"
                color="neutral"
                variant="outline"
                size="xs"
                class="shrink-0"
                @click="model.run(m.npm, 'uninstall')"
              />
            </div>
            <pre v-if="model.errors[m.npm]" class="mt-1 max-h-30 overflow-auto rounded-md bg-error/10 px-1.5 py-1 text-[11px] text-error whitespace-pre-wrap">{{ model.errors[m.npm] }}</pre>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
