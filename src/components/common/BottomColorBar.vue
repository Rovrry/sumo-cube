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
    class="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-xl border"
    :class="compact ? 'px-3.5 py-2.5' : 'p-4'"
    style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
  >
    <!-- Bottom Color Selector (6 Large Tactile WCA Pill Buttons with Swatch + Label) -->
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-[13px] font-semibold whitespace-nowrap" style="color: var(--text-primary)">
        {{ isEn ? 'Bottom (D)' : '底色' }}
      </span>
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="colorId in ALL_WCA_COLORS"
          :key="`bottom-${colorId}`"
          type="button"
          :data-testid="`bottom-color-${colorId}`"
          :aria-label="`${isEn ? 'Set bottom color to' : '切换底色为'} ${labelOf(colorId)}`"
          :title="`${isEn ? 'Bottom' : '底面'}: ${labelOf(colorId)} → ${isEn ? 'Top' : '顶面'}: ${labelOf(WCA_COLOR_DEFS[colorId].opposite)}`"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-semibold transition-all hover:scale-[1.03]"
          :style="
            settings.formulaBottomColor === colorId
              ? {
                  background: 'var(--accent-soft)',
                  borderColor: 'var(--accent)',
                  color: 'var(--text-primary)',
                  boxShadow: '0 0 0 1px var(--accent)'
                }
              : {
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }
          "
          @click="settings.setFormulaBottomColor(colorId)"
        >
          <span
            class="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
            :style="{
              backgroundColor: WCA_COLOR_DEFS[colorId].hex,
              borderColor: isLightColor(colorId) ? 'rgba(100, 116, 139, 0.7)' : 'rgba(15, 23, 42, 0.25)'
            }"
          >
            <Check
              v-if="settings.formulaBottomColor === colorId"
              class="h-2.5 w-2.5 stroke-[3.2]"
              :style="{ color: isLightColor(colorId) ? '#0F172A' : '#FFFFFF' }"
            />
          </span>
          <span>{{ labelOf(colorId) }}</span>
        </button>
      </div>
    </div>

    <div class="hidden h-5 w-px shrink-0 sm:block" style="background: var(--border-subtle)" />

    <!-- Valid Adjacent Front Color Selector (4 Large Physical WCA Neighbor Pills) -->
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-[13px] font-semibold whitespace-nowrap" style="color: var(--text-primary)">
        {{ isEn ? 'Front (F)' : '前面' }}
      </span>
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="frontId in settings.validFormulaFrontColors"
          :key="`front-${frontId}`"
          type="button"
          :data-testid="`front-color-${frontId}`"
          :aria-label="`${isEn ? 'Set front color to' : '切换前面为'} ${labelOf(frontId)}`"
          :title="`${isEn ? 'Front' : '正面'}: ${labelOf(frontId)}`"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-semibold transition-all hover:scale-[1.03]"
          :style="
            settings.formulaFrontColor === frontId
              ? {
                  background: 'var(--accent-soft)',
                  borderColor: 'var(--accent)',
                  color: 'var(--text-primary)',
                  boxShadow: '0 0 0 1px var(--accent)'
                }
              : {
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }
          "
          @click="settings.setFormulaFrontColor(frontId)"
        >
          <span
            class="h-3.5 w-3.5 shrink-0 rounded-full border"
            :style="{
              backgroundColor: WCA_COLOR_DEFS[frontId].hex,
              borderColor: isLightColor(frontId) ? 'rgba(100, 116, 139, 0.7)' : 'rgba(15, 23, 42, 0.25)'
            }"
          />
          <span>{{ labelOf(frontId) }}</span>
        </button>
      </div>
    </div>

    <!-- Live 4-Face Orientation Summary Chip + Reset -->
    <div class="ml-auto flex flex-wrap items-center gap-2">
      <span
        data-testid="bottom-color-summary"
        class="inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-[12.5px] font-semibold"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-primary)"
      >
        <span class="inline-flex items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.D }"
          />
          <span>{{ isEn ? `D ${palette.faceLabelsEn.D}` : `${palette.faceLabelsZh.D}底` }}</span>
        </span>
        <span class="opacity-35">·</span>
        <span class="inline-flex items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.U }"
          />
          <span>{{ isEn ? `U ${palette.faceLabelsEn.U}` : `${palette.faceLabelsZh.U}顶` }}</span>
        </span>
        <span class="opacity-35">·</span>
        <span class="inline-flex items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.F }"
          />
          <span>{{ isEn ? `F ${palette.faceLabelsEn.F}` : `${palette.faceLabelsZh.F}前` }}</span>
        </span>
        <span class="opacity-35">·</span>
        <span class="inline-flex items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.R }"
          />
          <span>{{ isEn ? `R ${palette.faceLabelsEn.R}` : `${palette.faceLabelsZh.R}右` }}</span>
        </span>
      </span>

      <button
        v-if="!palette.isCanonical"
        type="button"
        data-testid="bottom-color-reset-btn"
        class="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors hover:border-[var(--accent)]"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--accent)"
        @click="settings.resetFormulaColorScheme()"
      >
        <RotateCcw class="h-3.5 w-3.5" />
        <span>{{ isEn ? 'White Base' : '恢复白底' }}</span>
      </button>
    </div>
  </div>
</template>
