<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, ChevronDown, ChevronUp, RotateCcw } from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import { ALL_WCA_COLORS, WCA_COLOR_DEFS } from '@/core/cubeColorScheme'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import { useViewportLayout } from '@/utils/mobileEnv'
import type { WcaColorId } from '@/types/domain'

const props = withDefaults(
  defineProps<{
    compact?: boolean
  }>(),
  {
    compact: false
  }
)

const settings = useSettingStore()
const { isEn } = useI18n()
const { isNarrowPhone } = useViewportLayout()
const phoneExpanded = ref(false)
const isCollapsiblePhone = computed(() => props.compact && isNarrowPhone.value)

const palette = computed(() => settings.formulaColorPalette)
const glassLensEnabled = computed(() => true)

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
    class="rounded-xl border"
    :class="
      isCollapsiblePhone
        ? 'px-2.5 py-1.5'
        : compact
          ? 'flex flex-wrap items-center gap-x-3.5 gap-y-2.5 px-3.5 py-2.5'
          : 'flex flex-wrap items-center gap-x-3.5 gap-y-2.5 p-4'
    "
    style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
  >
    <!-- Portrait Phone Compact Summary Bar (Expands 6 Bottom + 4 Front Colors on Tap) -->
    <div v-if="isCollapsiblePhone" class="flex items-center justify-between gap-2">
      <button
        type="button"
        data-testid="bottom-color-summary"
        class="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11.5px] font-semibold"
        style="color: var(--text-primary)"
        @click="phoneExpanded = !phoneExpanded"
      >
        <span class="shrink-0 opacity-70">{{ isEn ? 'Base:' : '配色' }}</span>
        <span class="inline-flex shrink-0 items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.D }"
          />
          <span>{{ isEn ? `D${palette.faceLabelsEn.D[0]}` : `${palette.faceLabelsZh.D}底` }}</span>
        </span>
        <span class="opacity-35">·</span>
        <span class="inline-flex shrink-0 items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.F }"
          />
          <span>{{ isEn ? `F${palette.faceLabelsEn.F[0]}` : `${palette.faceLabelsZh.F}前` }}</span>
        </span>
        <span class="opacity-35">·</span>
        <span class="inline-flex shrink-0 items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.U }"
          />
          <span>{{ isEn ? `U${palette.faceLabelsEn.U[0]}` : `${palette.faceLabelsZh.U}顶` }}</span>
        </span>
      </button>

      <div class="flex shrink-0 items-center gap-1">
        <button
          v-if="!palette.isCanonical"
          type="button"
          data-testid="bottom-color-reset-btn"
          class="inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-semibold"
          style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--accent)"
          @click="settings.resetFormulaColorScheme()"
        >
          <RotateCcw class="h-3 w-3" />
          <span>{{ isEn ? 'Reset' : '白底' }}</span>
        </button>
        <button
          type="button"
          class="inline-flex h-6 items-center gap-0.5 rounded-md border px-1.5 text-[11px] font-medium"
          style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-secondary)"
          @click="phoneExpanded = !phoneExpanded"
        >
          <span>{{ phoneExpanded ? (isEn ? 'Hide' : '收起') : isEn ? 'Edit' : '换底色' }}</span>
          <ChevronUp v-if="phoneExpanded" class="h-3 w-3" />
          <ChevronDown v-else class="h-3 w-3" />
        </button>
      </div>
    </div>

    <template v-if="!isCollapsiblePhone || phoneExpanded">
    <!-- Bottom Color Selector (6 Large Tactile WCA Pill Buttons with Swatch + Label) -->
    <div class="flex items-center gap-2" :class="isCollapsiblePhone ? 'mt-2 overflow-x-auto pb-0.5' : 'flex-wrap'" :style="isCollapsiblePhone ? { scrollbarWidth: 'none' } : undefined">
      <span class="shrink-0 whitespace-nowrap font-semibold" :class="isCollapsiblePhone ? 'text-[11.5px]' : 'text-[13px]'" style="color: var(--text-primary)">
        {{ isEn ? 'Bottom (D)' : '底色' }}
      </span>
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Bottom Color' : '底色选择'"
        data-glass-host=""
        data-testid="bottom-color-group"
        class="flex items-center gap-1.5"
        :class="isCollapsiblePhone ? 'flex-nowrap shrink-0' : 'flex-wrap'"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :value="settings.formulaBottomColor"
          :orientation="isCollapsiblePhone ? 'horizontal' : 'grid'"
          :drag-select="true"
          :touch-hold-ms="190"
          :disabled="!glassLensEnabled"
        />
        <button
          v-for="colorId in ALL_WCA_COLORS"
          :key="`bottom-${colorId}`"
          type="button"
          role="radio"
          :aria-checked="settings.formulaBottomColor === colorId"
          :data-testid="`bottom-color-${colorId}`"
          :aria-label="`${isEn ? 'Set bottom color to' : '切换底色为'} ${labelOf(colorId)}`"
          :title="`${isEn ? 'Bottom' : '底面'}: ${labelOf(colorId)} → ${isEn ? 'Top' : '顶面'}: ${labelOf(WCA_COLOR_DEFS[colorId].opposite)}`"
          class="relative inline-flex h-8 select-none items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-semibold transition-colors"
          :style="
            settings.formulaBottomColor === colorId
              ? {
                  background: 'transparent',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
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
            v-if="settings.formulaBottomColor === colorId"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-lg"
            style="background: var(--accent-soft)"
          />
          <span
            class="relative z-20 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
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
          <span class="relative z-20">{{ labelOf(colorId) }}</span>
        </button>
      </div>
    </div>

    <div class="hidden h-5 w-px shrink-0 sm:block" style="background: var(--border-subtle)" />

    <!-- Valid Adjacent Front Color Selector (4 Large Physical WCA Neighbor Pills) -->
    <div class="flex items-center gap-2" :class="isCollapsiblePhone ? 'mt-1.5 overflow-x-auto pb-0.5' : 'flex-wrap'" :style="isCollapsiblePhone ? { scrollbarWidth: 'none' } : undefined">
      <span class="shrink-0 whitespace-nowrap font-semibold" :class="isCollapsiblePhone ? 'text-[11.5px]' : 'text-[13px]'" style="color: var(--text-primary)">
        {{ isEn ? 'Front (F)' : '前面' }}
      </span>
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Front Color' : '前面选择'"
        data-glass-host=""
        data-testid="front-color-group"
        class="flex items-center gap-1.5"
        :class="isCollapsiblePhone ? 'flex-nowrap shrink-0' : 'flex-wrap'"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :key="settings.formulaBottomColor"
          :value="settings.formulaFrontColor"
          :orientation="isCollapsiblePhone ? 'horizontal' : 'grid'"
          :drag-select="true"
          :touch-hold-ms="190"
          :disabled="!glassLensEnabled"
        />
        <button
          v-for="frontId in settings.validFormulaFrontColors"
          :key="`front-${frontId}`"
          type="button"
          role="radio"
          :aria-checked="settings.formulaFrontColor === frontId"
          :data-testid="`front-color-${frontId}`"
          :aria-label="`${isEn ? 'Set front color to' : '切换前面为'} ${labelOf(frontId)}`"
          :title="`${isEn ? 'Front' : '正面'}: ${labelOf(frontId)}`"
          class="relative inline-flex h-8 select-none items-center gap-1.5 rounded-lg border px-2.5 text-[13px] font-semibold transition-colors"
          :style="
            settings.formulaFrontColor === frontId
              ? {
                  background: 'transparent',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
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
            v-if="settings.formulaFrontColor === frontId"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-lg"
            style="background: var(--accent-soft)"
          />
          <span
            class="relative z-20 h-3.5 w-3.5 shrink-0 rounded-full border"
            :style="{
              backgroundColor: WCA_COLOR_DEFS[frontId].hex,
              borderColor: isLightColor(frontId) ? 'rgba(100, 116, 139, 0.7)' : 'rgba(15, 23, 42, 0.25)'
            }"
          />
          <span class="relative z-20">{{ labelOf(frontId) }}</span>
        </button>
      </div>
    </div>

    <!-- Live 4-Face Orientation Summary Chip + Reset -->
    <div v-if="!isCollapsiblePhone" class="ml-auto flex flex-wrap items-center gap-2">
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
    </template>
  </div>
</template>
