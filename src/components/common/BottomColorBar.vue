<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import { Check, ChevronRight, Palette, RotateCcw, X } from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import LiquidGlassDialog from '@/components/common/LiquidGlassDialog.vue'
import { ALL_WCA_COLORS, WCA_COLOR_DEFS } from '@/core/cubeColorScheme'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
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
const ui = useUiStore()
const { isEn } = useI18n()
const { isNarrowPhone } = useViewportLayout()
const useModalTrigger = computed(() => props.compact)

const palette = computed(() => settings.formulaColorPalette)
const glassLensEnabled = computed(() => true)
const isDark = computed(() => settings.themeMode === 'dark')

function isLightColor(id: WcaColorId): boolean {
  return id === 'white' || id === 'yellow'
}

function labelOf(id: WcaColorId): string {
  return isEn.value ? WCA_COLOR_DEFS[id].en : WCA_COLOR_DEFS[id].zh
}

onBeforeUnmount(() => {
  if (props.compact) {
    ui.closeBottomColor()
  }
})
</script>

<template>
  <div
    data-testid="bottom-color-bar"
    class="cb-glass-panel rounded-xl"
    :class="
      useModalTrigger
        ? isNarrowPhone
          ? 'px-2.5 py-1.5'
          : 'px-3.5 py-2'
        : 'flex flex-wrap items-center gap-x-3.5 gap-y-2.5 p-4'
    "
  >
    <!-- Compact Summary Bar (Both Desktop & Android -> Opens Secondary Modal on Click) -->
    <div v-if="useModalTrigger" class="flex items-center justify-between gap-2">
      <button
        type="button"
        data-testid="bottom-color-summary"
        class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left font-semibold"
        :class="isNarrowPhone ? 'text-[11.5px]' : 'text-[12.5px]'"
        style="color: var(--text-primary)"
        @click="ui.openBottomColor()"
      >
        <span class="shrink-0 opacity-70">{{ isEn ? 'Base:' : '配色' }}</span>
        <span class="inline-flex shrink-0 items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.D }"
          />
          <span>{{ isEn ? `D ${palette.faceLabelsEn.D}` : `${palette.faceLabelsZh.D}底` }}</span>
        </span>
        <span class="opacity-35">·</span>
        <span class="inline-flex shrink-0 items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.F }"
          />
          <span>{{ isEn ? `F ${palette.faceLabelsEn.F}` : `${palette.faceLabelsZh.F}前` }}</span>
        </span>
        <span class="opacity-35">·</span>
        <span class="inline-flex shrink-0 items-center gap-1">
          <span
            class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
            :style="{ backgroundColor: palette.faceHex.U }"
          />
          <span>{{ isEn ? `U ${palette.faceLabelsEn.U}` : `${palette.faceLabelsZh.U}顶` }}</span>
        </span>
        <template v-if="!isNarrowPhone">
          <span class="opacity-35">·</span>
          <span class="inline-flex shrink-0 items-center gap-1">
            <span
              class="h-2.5 w-2.5 rounded-full border border-slate-500/50"
              :style="{ backgroundColor: palette.faceHex.R }"
            />
            <span>{{ isEn ? `R ${palette.faceLabelsEn.R}` : `${palette.faceLabelsZh.R}右` }}</span>
          </span>
        </template>
      </button>

      <div class="flex shrink-0 items-center gap-1.5">
        <button
          v-if="!palette.isCanonical"
          type="button"
          data-testid="bottom-color-reset-btn"
          class="cb-glass-action-btn inline-flex cursor-pointer items-center gap-1 rounded-md px-2 font-semibold"
          :class="isNarrowPhone ? 'h-6 text-[11px]' : 'h-7 text-[11.5px]'"
          style="color: var(--accent)"
          @click="settings.resetFormulaColorScheme()"
        >
          <RotateCcw class="h-3 w-3" />
          <span>{{ isEn ? 'Reset' : '白底' }}</span>
        </button>
        <button
          type="button"
          data-testid="bottom-color-open-btn"
          class="cb-glass-action-btn inline-flex cursor-pointer items-center gap-0.5 rounded-md px-2 font-medium"
          :class="isNarrowPhone ? 'h-6 text-[11px]' : 'h-7 text-[11.5px]'"
          @click="ui.openBottomColor()"
        >
          <span>{{ isEn ? 'Colors' : '换底色' }}</span>
          <ChevronRight class="h-3 w-3" />
        </button>
      </div>
    </div>

    <!-- Compact Mode Secondary Modal (Unified LiquidGlassDialog) -->
    <LiquidGlassDialog
      v-if="useModalTrigger"
      :open="ui.bottomColorOpen"
      test-id="bottom-color-modal"
      max-width-class="max-w-md"
      z-index-class="z-[120]"
      @close="ui.closeBottomColor()"
    >
      <!-- Modal Header -->
      <div
        class="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4"
        :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)' }"
      >
        <div class="flex min-w-0 items-center gap-2">
          <Palette class="h-4 w-4 shrink-0" style="color: var(--accent)" />
          <h2 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
            {{ isEn ? 'Base & Front Orientation' : '换底色与朝向' }}
          </h2>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <button
            v-if="!palette.isCanonical"
            type="button"
            data-testid="bottom-color-modal-reset-btn"
            class="cb-glass-action-btn inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
            style="color: var(--accent)"
            @click="settings.resetFormulaColorScheme()"
          >
            <RotateCcw class="h-3 w-3" />
            <span>{{ isEn ? 'White Base' : '恢复白底' }}</span>
          </button>
          <button
            type="button"
            data-testid="bottom-color-close-btn"
            :aria-label="isEn ? 'Close' : '关闭'"
            class="cb-glass-action-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
            @click="ui.closeBottomColor()"
          >
            <X class="h-4 w-4" />
          </button>
        </div>
      </div>

            <!-- Modal Body -->
            <div class="cb-scroll min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-4">
              <!-- Live 4-Face Orientation Preview Bar -->
              <div
                class="cb-glass-chip flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold"
                :style="{
                  background: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.56)',
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.1)',
                  color: 'var(--text-primary)'
                }"
              >
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="h-3 w-3 rounded-full border border-slate-500/50"
                    :style="{ backgroundColor: palette.faceHex.D }"
                  />
                  <span>{{ isEn ? `D ${palette.faceLabelsEn.D}` : `${palette.faceLabelsZh.D}底` }}</span>
                </span>
                <span class="opacity-35">·</span>
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="h-3 w-3 rounded-full border border-slate-500/50"
                    :style="{ backgroundColor: palette.faceHex.U }"
                  />
                  <span>{{ isEn ? `U ${palette.faceLabelsEn.U}` : `${palette.faceLabelsZh.U}顶` }}</span>
                </span>
                <span class="opacity-35">·</span>
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="h-3 w-3 rounded-full border border-slate-500/50"
                    :style="{ backgroundColor: palette.faceHex.F }"
                  />
                  <span>{{ isEn ? `F ${palette.faceLabelsEn.F}` : `${palette.faceLabelsZh.F}前` }}</span>
                </span>
                <span class="opacity-35">·</span>
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="h-3 w-3 rounded-full border border-slate-500/50"
                    :style="{ backgroundColor: palette.faceHex.R }"
                  />
                  <span>{{ isEn ? `R ${palette.faceLabelsEn.R}` : `${palette.faceLabelsZh.R}右` }}</span>
                </span>
              </div>

              <!-- 6 WCA Bottom Colors -->
              <div>
                <div class="mb-2 text-xs font-semibold" style="color: var(--text-secondary)">
                  {{ isEn ? 'Bottom Color (D)' : '选择底面颜色 (D)' }}
                </div>
                <div
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="isEn ? 'Bottom Color' : '底色选择'"
                  data-glass-host=""
                  data-testid="bottom-color-group"
                  class="grid grid-cols-3 gap-2"
                  style="--cb-segmented-inactive-color: var(--text-secondary)"
                >
                  <GlassLens
                    :value="settings.formulaBottomColor"
                    orientation="grid"
                    :drag-select="true"
                    :touch-hold-ms="190"
                    :disabled="!glassLensEnabled"
                  />
                  <button
                    v-for="colorId in ALL_WCA_COLORS"
                    :key="`modal-bottom-${colorId}`"
                    type="button"
                    role="radio"
                    :aria-checked="settings.formulaBottomColor === colorId"
                    :data-testid="`bottom-color-${colorId}`"
                    class="relative inline-flex h-10 cursor-pointer select-none items-center justify-center gap-2 rounded-xl border px-3 text-[13px] font-semibold transition-colors"
                    :style="
                      settings.formulaBottomColor === colorId
                        ? {
                            background: 'transparent',
                            borderColor: isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(15, 23, 42, 0.14)',
                            boxShadow: isDark
                              ? 'inset 0 1px 0 rgba(255, 255, 255, 0.22)'
                              : 'inset 0 1px 0 rgba(255, 255, 255, 0.92)',
                            color: 'var(--text-primary)'
                          }
                        : {
                            background: isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.48)',
                            borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)',
                            boxShadow: isDark
                              ? 'inset 0 1px 0 rgba(255, 255, 255, 0.1)'
                              : 'inset 0 1px 0 rgba(255, 255, 255, 0.85)',
                            color: 'var(--text-secondary)'
                          }
                    "
                    @click="settings.setFormulaBottomColor(colorId)"
                  >
                    <span
                      v-if="settings.formulaBottomColor === colorId"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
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

              <!-- 4 Valid Adjacent Front Colors -->
              <div>
                <div class="mb-2 text-xs font-semibold" style="color: var(--text-secondary)">
                  {{ isEn ? 'Front Color (F)' : '选择正面朝向 (F)' }}
                </div>
                <div
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="isEn ? 'Front Color' : '前面选择'"
                  data-glass-host=""
                  data-testid="front-color-group"
                  class="grid grid-cols-2 gap-2"
                  style="--cb-segmented-inactive-color: var(--text-secondary)"
                >
                  <GlassLens
                    :key="settings.formulaBottomColor"
                    :value="settings.formulaFrontColor"
                    orientation="grid"
                    :drag-select="true"
                    :touch-hold-ms="190"
                    :disabled="!glassLensEnabled"
                  />
                  <button
                    v-for="frontId in settings.validFormulaFrontColors"
                    :key="`modal-front-${frontId}`"
                    type="button"
                    role="radio"
                    :aria-checked="settings.formulaFrontColor === frontId"
                    :data-testid="`front-color-${frontId}`"
                    class="relative inline-flex h-10 cursor-pointer select-none items-center justify-center gap-2 rounded-xl border px-3 text-[13px] font-semibold transition-colors"
                    :style="
                      settings.formulaFrontColor === frontId
                        ? {
                            background: 'transparent',
                            borderColor: isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(15, 23, 42, 0.14)',
                            boxShadow: isDark
                              ? 'inset 0 1px 0 rgba(255, 255, 255, 0.22)'
                              : 'inset 0 1px 0 rgba(255, 255, 255, 0.92)',
                            color: 'var(--text-primary)'
                          }
                        : {
                            background: isDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.48)',
                            borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)',
                            boxShadow: isDark
                              ? 'inset 0 1px 0 rgba(255, 255, 255, 0.1)'
                              : 'inset 0 1px 0 rgba(255, 255, 255, 0.85)',
                            color: 'var(--text-secondary)'
                          }
                    "
                    @click="settings.setFormulaFrontColor(frontId)"
                  >
                    <span
                      v-if="settings.formulaFrontColor === frontId"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-color-active pointer-events-none absolute inset-0 rounded-xl"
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
            </div>

            <!-- Modal Footer -->
            <div
              class="flex shrink-0 items-center justify-between gap-2 border-t px-5 py-3.5"
              :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)' }"
            >
              <span class="text-[11px]" style="color: var(--text-muted)">
                {{ isEn ? 'Syncs 2D legends & 3D cube live' : '全库图例与 3D 魔方演示实时同步' }}
              </span>
              <button
                type="button"
                data-testid="bottom-color-done-btn"
                class="cb-btn-primary h-9 cursor-pointer rounded-full px-5 text-xs font-semibold shadow-sm"
                @click="ui.closeBottomColor()"
              >
                {{ isEn ? 'Done' : '完成' }}
              </button>
            </div>
    </LiquidGlassDialog>

    <template v-if="!useModalTrigger">
    <!-- Bottom Color Selector (6 Large Tactile WCA Pill Buttons with Swatch + Label) -->
    <div class="flex flex-wrap items-center gap-2">
      <span class="shrink-0 whitespace-nowrap text-[13px] font-semibold" style="color: var(--text-primary)">
        {{ isEn ? 'Bottom (D)' : '底色' }}
      </span>
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Bottom Color' : '底色选择'"
        data-glass-host=""
        data-testid="bottom-color-group"
        class="flex flex-wrap items-center gap-1.5"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :value="settings.formulaBottomColor"
          orientation="grid"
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
    <div class="flex flex-wrap items-center gap-2">
      <span class="shrink-0 whitespace-nowrap text-[13px] font-semibold" style="color: var(--text-primary)">
        {{ isEn ? 'Front (F)' : '前面' }}
      </span>
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Front Color' : '前面选择'"
        data-glass-host=""
        data-testid="front-color-group"
        class="flex flex-wrap items-center gap-1.5"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :key="settings.formulaBottomColor"
          :value="settings.formulaFrontColor"
          orientation="grid"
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
    </template>
  </div>
</template>
