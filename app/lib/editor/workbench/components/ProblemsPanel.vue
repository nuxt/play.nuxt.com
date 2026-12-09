<script setup lang="ts">
// The panel under the editor: every diagnostic, by file, each opening where it points.
import { reactive } from 'vue'
import { cursorOf } from '../../extensions/api/position.ts'
import { basename, dirname } from '../fs/path.ts'
import { useProblems, useWorkbench } from '../shell.ts'
import { severityOf, sourceOf } from './severity.ts'
import FileIcon from './FileIcon.vue'

const workbench = useWorkbench()
const { state, theme } = workbench
const problems = useProblems()
const shut = reactive(new Set<string>())
const ICONS = { error: 'i-lucide-circle-x', warning: 'i-lucide-triangle-alert', info: 'i-lucide-info', hint: 'i-lucide-info' } as const
</script>

<template>
  <section aria-label="Problems" class="flex flex-col min-h-0 border-t border-default bg-default">
    <header class="flex items-center shrink-0 h-8 ps-3 pe-1.5 gap-2">
      <h2 class="flex-1 text-[11px] font-medium! font-sans! uppercase tracking-wider text-highlighted">
        Problems
      </h2>
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="xs" square aria-label="Close panel" @click="state.panel = undefined" />
    </header>
    <div class="flex-1 min-h-0 overflow-y-auto pb-2 text-[13px]">
      <p v-if="problems.files.length === 0" class="px-4 py-1 text-muted">
        No problems have been detected in the workspace.
      </p>
      <template v-for="[path, found] in problems.files" :key="path">
        <div class="flex items-center gap-1.5 h-[22px] ps-3 pe-3 cursor-pointer select-none hover:bg-elevated" @click="shut.has(path) ? shut.delete(path) : shut.add(path)">
          <UIcon name="i-lucide-chevron-right" class="size-3.5 shrink-0 text-muted transition-transform" :class="!shut.has(path) && 'rotate-90'" />
          <FileIcon :name="basename(path)" class="size-3.5" />
          <span class="truncate">{{ basename(path) }}<span v-if="dirname(path) !== '/'" class="text-muted ms-1.5">{{ dirname(path).slice(1) }}</span></span>
          <span class="ms-auto text-muted">{{ found.length }}</span>
        </div>
        <template v-if="!shut.has(path)">
          <div
            v-for="(diagnostic, index) in [...found].sort((a, b) => a.range.start.compareTo(b.range.start))"
            :key="index"
            class="flex items-center gap-1.5 min-h-[22px] ps-9 pe-3 cursor-pointer hover:bg-elevated"
            @click="workbench.open(path, cursorOf(diagnostic.range))"
          >
            <UIcon :name="ICONS[severityOf(diagnostic).name]" class="size-3.5 shrink-0" :style="{ color: theme.dark ? severityOf(diagnostic).dark : severityOf(diagnostic).light }" />
            <span class="truncate">{{ diagnostic.message }}<span v-if="sourceOf(diagnostic)" class="text-muted ms-1.5">{{ sourceOf(diagnostic) }}</span></span>
            <span class="ms-auto shrink-0 text-muted tabular-nums">Ln {{ diagnostic.range.start.line + 1 }}, Col {{ diagnostic.range.start.character + 1 }}</span>
          </div>
        </template>
      </template>
    </div>
  </section>
</template>
