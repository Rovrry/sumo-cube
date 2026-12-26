<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { tokenizeFormula } from '@/core/formulaValidator'
import { useSettingStore } from '@/stores/settingStore'
import SnapReticle from '@/components/common/SnapReticle.vue'
import type { CubeMode, GraphicScale } from '@/types/domain'

const props = withDefaults(
  defineProps<{
    formula: string
    mode: CubeMode
    scale?: GraphicScale
    compact?: boolean
    interactive?: boolean
    /** Optional 0-based active move index synced from the 3D Cube Player */
    syncedStep?: number | null
  }>(),
  {
    compact: false,
    interactive: true,
    syncedStep: null
  }
)

const emit = defineEmits<{
  (e: 'select-step', stepIndex: number): void
}>()

const settings = useSettingStore()
const manualStep = ref<number | null>(null)

const activeStep = computed<number | null>(() => {
  if (typeof props.syncedStep === 'number' && props.syncedStep >= 0) {
    return props.syncedStep
  }
  return manualStep.value
})

watch(
  () => props.formula,
  () => {
    manualStep.value = null
  }
)

const effectiveScale = computed<GraphicScale>(() => {
  if (props.scale) return props.scale
  if (props.compact) return 'sm'
  return settings.graphicScale
})

const SIZE_CONFIG: Record<GraphicScale, { box: string; img: string; label: string; gap: string }> = {
  sm: { box: 'min-w-[46px] px-1.5 py-1.5', img: 'h-9 w-9', label: 'text-[11px]', gap: 'gap-2' },
  md: { box: 'min-w-[64px] px-2 py-2', img: 'h-[52px] w-[52px]', label: 'text-xs', gap: 'gap-2.5' },
  lg: { box: 'min-w-[84px] px-2.5 py-2.5', img: 'h-[72px] w-[72px]', label: 'text-sm', gap: 'gap-3' },
  xl: { box: 'min-w-[108px] px-3 py-3', img: 'h-[96px] w-[96px]', label: 'text-base', gap: 'gap-3.5' }
}

const sizeClasses = computed(() => SIZE_CONFIG[effectiveScale.value])

const moveItems = computed(() => {
  const tokens = tokenizeFormula(props.formula, props.mode)
  const result: Array<{ step: number; token: string; src: string | null }> = []
  let step = 1
  for (const token of tokens) {
    if (token === '(' || token === ')' || /^[0-9]+$/.test(token)) continue
    result.push({
      step: step++,
      token,
      src: settings.resolveMoveIconSrc(props.mode, token)
    })
  }
  return result
})

function toggleStep(idx: number) {
  if (!props.interactive) return
  manualStep.value = manualStep.value === idx ? null : idx
  emit('select-step', idx)
}
</script>

<template>
  <div class="relative flex flex-wrap items-center" :class="sizeClasses.gap">
    <SnapReticle
      v-if="interactive"
      mode="snap"
      active-selector='[data-active-step="true"]'
      hover-selector='[data-testid="graphic-move-item"]'
      :watch-key="`${activeStep ?? 'none'}-${formula}-${effectiveScale}`"
      :radius="12"
      :disabled="!settings.microFxEnabled"
    />
    <button
      v-for="(item, idx) in moveItems"
      :key="`${item.token}-${idx}`"
      type="button"
      data-testid="graphic-move-item"
      :data-active-step="activeStep === idx ? 'true' : 'false'"
      :data-fx-spark="interactive ? 'accent' : undefined"
      class="cb-move-tile relative flex flex-col items-center justify-center rounded-xl border text-center"
      :class="[sizeClasses.box, interactive ? 'cursor-pointer' : 'cursor-default']"
      :style="
        activeStep === idx
          ? {
              background: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              boxShadow: '0 0 0 1px var(--accent)'
            }
          : activeStep !== null && idx < activeStep
            ? {
                background: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-subtle)',
                opacity: 0.55
              }
            : {
                background: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-subtle)'
              }
      "
      :title="`第 ${item.step} 步：${item.token}（点击标记当前复原进度）`"
      @click="toggleStep(idx)"
    >
      <span
        class="absolute left-1.5 top-1 font-mono text-[10px] leading-none"
        :style="{ color: activeStep === idx ? 'var(--accent)' : 'var(--text-muted)' }"
      >
        {{ item.step }}
      </span>
      <img
        v-if="item.src"
        :src="item.src"
        :alt="item.token"
        :class="sizeClasses.img"
        class="mt-1.5 object-contain"
        draggable="false"
      />
      <span
        v-else
        class="mt-2 font-mono font-bold"
        :class="sizeClasses.label"
        style="color: var(--text-primary)"
      >
        {{ item.token }}
      </span>
      <span
        class="mt-1 font-mono font-semibold leading-none"
        :class="sizeClasses.label"
        :style="{ color: activeStep === idx ? 'var(--accent)' : 'var(--text-primary)' }"
      >
        {{ item.token }}
      </span>
    </button>
  </div>
</template>
