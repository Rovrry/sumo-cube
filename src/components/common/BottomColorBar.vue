<script setup lang="ts">
import { computed } from 'vue'
import { Check, RotateCcw } from 'lucide-vue-next'
import { ALL_WCA_COLORS, WCA_COLOR_DEFS } from '@/core/cubeColorScheme'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import type { WcaColorId } from '@/types/domain'

withDefaults(
  defineProps<{
    compact?: boolean
  }>(),
  {
    compact: false
  }
)

const settings = useSettingStore()
const { isEn } = useI18n()

const palette = computed(() => settings.formulaColorPalette)

function isLightColor(id: WcaColorId): boolean {
  return id === 'white' || id === 'yellow'
}

function labelOf(id: WcaColorId): string {
  return isEn.value ? WCA_COLOR_DEFS[id].en : WCA_COLOR_DEFS[id].zh
}
</script>

<template>
  <div
    data-testid="bottom-color-bar"
    class="flex flex-wrap items-center gap-2"
    :class="compact ? 'rounded-xl border px-2.5 py-1.5' : 'rounded-xl border p-3.5'"
    style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
  >
    <!-- Bottom Color Selector (6 WCA Colors) -->
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="text-[11px] font-medium whitespace-nowrap" style="color: var(--text-secondary)">
        {{ isEn ? 'Bottom (D)' : '底色' }}
      </span>
      <div class="flex items-center gap-1">
        <button
          v-for="colorId in ALL_WCA_COLORS"
          :key="`bottom-${colorId}`"
          type="button"
          :data-testid="`bottom-color-${colorId}`"
          :aria-label="`${isEn ? 'Set bottom color to' : '切换底色为'} ${labelOf(colorId)}`"
          :title="`${isEn ? 'Bottom' : '底面'}: ${labelOf(colorId)} → ${isEn ? 'Top' : '顶面'}: ${labelOf(WCA_COLOR_DEFS[colorId].opposite)}`"
          class="relative flex items-center justify-center rounded-full border transition-transform hover:scale-110"
          :class="compact ? 'h-5 w-5' : 'h-6 w-6'"
          :style="{
            backgroundColor: WCA_COLOR_DEFS[colorId].hex,
            borderColor:
              settings.formulaBottomColor === colorId
                ? 'var(--accent)'
                : isLightColor(colorId)
                  ? 'rgba(100, 116, 139, 0.55)'
                  : 'rgba(15, 23, 42, 0.25)',
            boxShadow: settings.formulaBottomColor === colorId ? '0 0 0 2px var(--accent-soft)' : undefined
          }"
          @click="settings.setFormulaBottomColor(colorId)"
        >
          <Check
            v-if="settings.formulaBottomColor === colorId"
            class="h-3 w-3 stroke-[3]"
            :style="{ color: isLightColor(colorId) ? '#0F172A' : '#FFFFFF' }"
          />
        </button>
      </div>
    </div>

    <div class="h-4 w-px shrink-0" style="background: var(--border-subtle)" />

    <!-- Valid Adjacent Front Color Selector (4 Physical WCA Neighbors) -->
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="text-[11px] font-medium whitespace-nowrap" style="color: var(--text-secondary)">
        {{ isEn ? 'Front (F)' : '前面' }}
      </span>
      <div class="flex items-center gap-1">
        <button
          v-for="frontId in settings.validFormulaFrontColors"
          :key="`front-${frontId}`"
          type="button"
          :data-testid="`front-color-${frontId}`"
          :aria-label="`${isEn ? 'Set front color to' : '切换前面为'} ${labelOf(frontId)}`"
          :title="`${isEn ? 'Front' : '正面'}: ${labelOf(frontId)}`"
          class="relative flex items-center justify-center rounded-md border transition-transform hover:scale-105"
          :class="compact ? 'h-5 px-1.5 gap-1 text-[10px]' : 'h-6 px-2 gap-1 text-[11px]'"
          :style="
            settings.formulaFrontColor === frontId
              ? {
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--accent)',
                  color: 'var(--text-primary)'
                }
              : {
                  background: 'transparent',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)'
                }
          "
          @click="settings.setFormulaFrontColor(frontId)"
        >
          <span
            class="h-2.5 w-2.5 rounded-full border"
            :style="{
              backgroundColor: WCA_COLOR_DEFS[frontId].hex,
              borderColor: isLightColor(frontId) ? 'rgba(100, 116, 139, 0.55)' : 'rgba(15, 23, 42, 0.2)'
            }"
          />
          <span class="font-medium">{{ labelOf(frontId) }}</span>
        </button>
      </div>
    </div>

    <!-- Live Orientation Summary Chip + Reset -->
    <div class="ml-auto flex flex-wrap items-center gap-1.5 text-[10.5px]" style="color: var(--text-muted)">
      <span
        data-testid="bottom-color-summary"
        class="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-secondary)"
      >
        <span>{{ isEn ? `D ${palette.faceLabelsEn.D}` : `${palette.faceLabelsZh.D}底` }}</span>
        <span class="opacity-40">·</span>
        <span>{{ isEn ? `U ${palette.faceLabelsEn.U}` : `${palette.faceLabelsZh.U}顶` }}</span>
        <span class="opacity-40">·</span>
        <span>{{ isEn ? `F ${palette.faceLabelsEn.F}` : `${palette.faceLabelsZh.F}前` }}</span>
        <span class="opacity-40">·</span>
        <span>{{ isEn ? `R ${palette.faceLabelsEn.R}` : `${palette.faceLabelsZh.R}右` }}</span>
      </span>

      <button
        v-if="!palette.isCanonical"
        type="button"
        data-testid="bottom-color-reset-btn"
        class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium transition-colors hover:border-[var(--accent)]"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--accent)"
        @click="settings.resetFormulaColorScheme()"
      >
        <RotateCcw class="h-3 w-3" />
        <span>{{ isEn ? 'White Base' : '恢复白底' }}</span>
      </button>
    </div>
  </div>
</template>
