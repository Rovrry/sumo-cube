<script setup lang="ts">
import { Inbox } from 'lucide-vue-next'
import InteractiveGridBackdrop from '@/components/common/InteractiveGridBackdrop.vue'
import { useSettingStore } from '@/stores/settingStore'

defineProps<{
  title: string
  description?: string
}>()

const settings = useSettingStore()
</script>

<template>
  <div class="relative flex flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-6 py-12 text-center" style="border-color: var(--border-strong)">
    <InteractiveGridBackdrop variant="cubes" :disabled="!settings.microFxEnabled" />
    <div class="relative z-10 flex h-12 w-12 items-center justify-center rounded-full" style="background: var(--bg-surface-muted); color: var(--text-muted)">
      <Inbox class="h-6 w-6" />
    </div>
    <h3 class="relative z-10 mt-3 text-sm font-semibold" style="color: var(--text-primary)">{{ title }}</h3>
    <p v-if="description" class="relative z-10 mt-1 max-w-xs text-xs leading-relaxed" style="color: var(--text-muted)">
      {{ description }}
    </p>
    <div v-if="$slots.action" class="relative z-10 mt-4">
      <slot name="action" />
    </div>
  </div>
</template>
