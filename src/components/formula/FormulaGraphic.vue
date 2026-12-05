<script setup lang="ts">
import { computed } from 'vue'
import { tokenizeFormula } from '@/core/formulaValidator'
import { useSettingStore } from '@/stores/settingStore'
import type { CubeMode } from '@/types/domain'

const props = defineProps<{
  formula: string
  mode: CubeMode
  compact?: boolean
}>()

const settings = useSettingStore()

const moveItems = computed(() => {
  const tokens = tokenizeFormula(props.formula, props.mode)
  const result: Array<{ token: string; src: string | null }> = []
  for (const token of tokens) {
    if (token === '(' || token === ')' || /^[0-9]+$/.test(token)) continue
    result.push({
      token,
      src: settings.resolveMoveIconSrc(props.mode, token)
    })
  }
  return result
})
</script>

<template>
  <div class="flex flex-wrap items-center gap-1.5">
    <div
      v-for="(item, idx) in moveItems"
      :key="`${item.token}-${idx}`"
      data-testid="graphic-move-item"
      class="flex flex-col items-center justify-center rounded-lg border px-1 py-1"
      :class="compact ? 'min-w-[34px]' : 'min-w-[44px]'"
      style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
      :title="item.token"
    >
      <img
        v-if="item.src"
        :src="item.src"
        :alt="item.token"
        :class="compact ? 'h-6 w-6' : 'h-8 w-8'"
        class="object-contain"
        draggable="false"
      />
      <span
        v-else
        class="font-mono text-xs font-semibold"
        style="color: var(--text-primary)"
      >
        {{ item.token }}
      </span>
      <span class="mt-0.5 font-mono text-[10px] leading-none" style="color: var(--text-muted)">
        {{ item.token }}
      </span>
    </div>
  </div>
</template>
