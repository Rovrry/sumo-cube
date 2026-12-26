<script setup lang="ts">
import { Inbox } from 'lucide-vue-next'

defineProps<{
  title: string
  description?: string
}>()
</script>

<template>
  <div class="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center" style="border-color: var(--border-strong)">
    <div class="flex h-12 w-12 items-center justify-center rounded-full" style="background: var(--bg-surface-muted); color: var(--text-muted)">
      <Inbox class="h-6 w-6" />
    </div>
    <h3 class="mt-3 text-sm font-semibold" style="color: var(--text-primary)">{{ title }}</h3>
    <p v-if="description" class="mt-1 max-w-xs text-xs leading-relaxed" style="color: var(--text-muted)">
      {{ description }}
    </p>
    <div v-if="$slots.action" class="mt-4">
      <slot name="action" />
    </div>
  </div>
</template>
