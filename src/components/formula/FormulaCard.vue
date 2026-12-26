<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowLeftRight,
  Box,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  FlipHorizontal2,
  GripVertical,
  PlusCircle,
  Trash2
} from 'lucide-vue-next'
import { remapColorTermsInText } from '@/core/cubeColorScheme'
import { invertFormula, mirrorFormulaLR } from '@/core/formulaTransforms'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import { useViewportLayout } from '@/utils/mobileEnv'
import type { CubeMode, FormulaRecord, GripHand } from '@/types/domain'
import FormulaGraphic from '@/components/formula/FormulaGraphic.vue'

const props = defineProps<{
  formula: FormulaRecord
  mode: CubeMode
  active3d?: boolean
  syncedStep?: number | null
  showGraphicsDefault?: boolean
}>()

const emit = defineEmits<{
  (e: 'toggle-mastered'): void
  (e: 'edit'): void
  (e: 'delete'): void
  (e: 'copy', text: string): void
  (e: 'preview-3d'): void
  (e: 'select-step', stepIndex: number): void
  (e: 'preview-derived-3d', payload: { kind: 'inverse' | 'mirror'; formula: string; isScramble: boolean }): void
  (e: 'save-derived', payload: { kind: 'inverse' | 'mirror'; formula: string; isScramble: boolean }): void
}>()

const settings = useSettingStore()
const { isEn } = useI18n()
const { isNarrowPhone } = useViewportLayout()

const showGraphic = ref(true)
const copied = ref(false)
const activeDerived = ref<'inverse' | 'mirror' | null>(null)

const HAND_LABELS: Record<GripHand, string> = {
  top: '上起手',
  middle: '中起手',
  bottom: '下起手',
  '': ''
}

const displayRemark = computed(() =>
  props.formula.remark ? remapColorTermsInText(props.formula.remark, settings.formulaColorPalette, settings.locale) : ''
)

const derivedFormulaText = computed(() => {
  if (!activeDerived.value) return ''
  return activeDerived.value === 'inverse'
    ? invertFormula(props.formula.formatted, props.mode)
    : mirrorFormulaLR(props.formula.formatted, props.mode)
})

function toggleDerived(kind: 'inverse' | 'mirror') {
  activeDerived.value = activeDerived.value === kind ? null : kind
}

async function copyFormula(text: string) {
  emit('copy', text)
  copied.value = true
  setTimeout(() => {
    copied.value = false
  }, 1400)
}
</script>

<template>
  <div
    data-fx-glow=""
    class="cb-surface cb-card-interactive group relative rounded-2xl border"
    :class="isNarrowPhone ? 'p-3' : 'p-4'"
    :data-selected="active3d ? 'true' : 'false'"
    :style="{
      borderColor: !active3d && formula.mastered && !formula.isScramble ? '#10B981' : undefined
    }"
  >
    <!-- Portrait Phone Stacked Full-Width Layout -->
    <template v-if="isNarrowPhone">
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            v-if="formula.isScramble"
            class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400"
          >
            打乱/Setup
          </span>
          <span
            v-if="formula.hand"
            class="rounded px-1.5 py-0.5 text-[11px] font-medium"
            style="background: var(--accent-soft); color: var(--accent)"
          >
            {{ HAND_LABELS[formula.hand] }}
          </span>
          <span
            v-if="formula.mastered && !formula.isScramble"
            class="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
          >
            <CheckCircle2 class="h-3 w-3" />已掌握
          </span>
          <span
            v-if="!formula.isScramble && !formula.hand && !formula.mastered"
            class="text-[11px] font-medium"
            style="color: var(--text-muted)"
          >
            {{ isEn ? 'Algorithm' : '主公式' }}
          </span>
        </div>

        <button
          type="button"
          data-fx-spark="accent"
          data-fx-magnetic="3.5"
          class="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-semibold transition-colors"
          :style="
            active3d
              ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)', borderColor: 'var(--accent)' }
              : { background: 'var(--bg-surface-muted)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }
          "
          title="在上方 3D 魔方中动画演示该公式"
          @click="emit('preview-3d')"
        >
          <Box class="h-3.5 w-3.5" />
          <span>3D 演示</span>
        </button>
      </div>

      <p
        class="mt-2.5 w-full select-none break-words font-mono font-semibold leading-snug tracking-wide"
        style="color: var(--text-primary); font-size: var(--cb-formula-font-size, 19px)"
      >
        {{ formula.formatted }}
      </p>

      <!-- Horizontal Full-Width Derived Pills + Quick Icon Actions -->
      <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="formula-invert-btn"
            class="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-medium transition-colors"
            :style="
              activeDerived === 'inverse'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
            "
            :title="isEn ? 'Derive exact inverse / setup sequence' : '一键派生逆公式（可直接用作复原前的 Setup 打乱）'"
            @click="toggleDerived('inverse')"
          >
            <ArrowLeftRight class="h-3 w-3 shrink-0" />
            <span>{{ isEn ? 'Inverse' : '逆公式/打乱' }}</span>
          </button>

          <button
            type="button"
            data-testid="formula-mirror-btn"
            class="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-medium transition-colors"
            :style="
              activeDerived === 'mirror'
                ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
            "
            :title="isEn ? 'Derive exact Left/Right mirrored algorithm' : '一键派生左右手对称镜像公式'"
            @click="toggleDerived('mirror')"
          >
            <FlipHorizontal2 class="h-3 w-3 shrink-0" />
            <span>{{ isEn ? 'Mirror' : '左右镜像' }}</span>
          </button>
        </div>

        <div class="flex items-center gap-0.5">
          <button
            type="button"
            data-fx-spark="accent"
            class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            :aria-label="copied ? '已复制' : '复制公式'"
            style="color: var(--text-secondary)"
            @click="copyFormula(formula.formatted)"
          >
            <Check v-if="copied" class="h-3.5 w-3.5 text-emerald-500" />
            <Copy v-else class="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            aria-label="切换图形公式显示"
            :style="{ color: showGraphic ? 'var(--accent)' : 'var(--text-muted)' }"
            @click="showGraphic = !showGraphic"
          >
            <Eye class="h-3.5 w-3.5" />
          </button>
          <button
            v-if="!formula.isScramble"
            type="button"
            data-fx-spark="boom:emerald"
            class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            :aria-label="formula.mastered ? '取消已掌握' : '标记为已掌握'"
            :class="formula.mastered ? 'text-emerald-500' : ''"
            :style="formula.mastered ? undefined : { color: 'var(--text-muted)' }"
            @click="emit('toggle-mastered')"
          >
            <CheckCircle2 class="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            aria-label="编辑公式"
            style="color: var(--text-secondary)"
            @click="emit('edit')"
          >
            <Edit3 class="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-md text-red-500 transition-colors hover:bg-red-500/10"
            aria-label="删除公式"
            @click="emit('delete')"
          >
            <Trash2 class="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </template>

    <!-- Desktop & Tablet Side-by-Side Layout -->
    <div v-else class="flex items-start justify-between gap-3">
      <div class="flex min-w-0 flex-1 items-start gap-2">
        <GripVertical class="mt-1 h-4 w-4 shrink-0 cursor-grab opacity-40 group-hover:opacity-80" style="color: var(--text-muted)" />
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span
              v-if="formula.isScramble"
              class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400"
            >
              打乱/Setup
            </span>
            <span
              v-if="formula.hand"
              class="rounded px-1.5 py-0.5 text-[11px] font-medium"
              style="background: var(--accent-soft); color: var(--accent)"
            >
              {{ HAND_LABELS[formula.hand] }}
            </span>
            <span
              v-if="formula.mastered && !formula.isScramble"
              class="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
            >
              <CheckCircle2 class="h-3 w-3" />已掌握
            </span>
          </div>

          <p
            class="mt-2 select-none break-words font-mono font-semibold leading-snug tracking-wide"
            style="color: var(--text-primary); font-size: var(--cb-formula-font-size, 19px)"
          >
            {{ formula.formatted }}
          </p>

          <!-- Quick Formula Logic Tools: Inverse (Setup) & L-R Hand Mirror -->
          <div class="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="formula-invert-btn"
              class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
              :style="
                activeDerived === 'inverse'
                  ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                  : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
              "
              :title="isEn ? 'Derive exact inverse / setup sequence' : '一键派生逆公式（可直接用作复原前的 Setup 打乱）'"
              @click="toggleDerived('inverse')"
            >
              <ArrowLeftRight class="h-3 w-3" />
              <span>{{ isEn ? 'Inverse / Setup' : '逆公式 / 打乱' }}</span>
            </button>

            <button
              type="button"
              data-testid="formula-mirror-btn"
              class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors"
              :style="
                activeDerived === 'mirror'
                  ? { background: 'var(--accent-soft)', color: 'var(--accent)', borderColor: 'var(--accent)' }
                  : { color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }
              "
              :title="isEn ? 'Derive exact Left/Right mirrored algorithm' : '一键派生左右手对称镜像公式'"
              @click="toggleDerived('mirror')"
            >
              <FlipHorizontal2 class="h-3 w-3" />
              <span>{{ isEn ? 'L/R Mirror' : '左右镜像' }}</span>
            </button>
          </div>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-fx-spark="accent"
          data-fx-magnetic="3.5"
          class="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors"
          :style="
            active3d
              ? { background: 'var(--accent)', color: 'var(--accent-fg, #fff)', borderColor: 'var(--accent)' }
              : { background: 'var(--bg-surface-muted)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }
          "
          title="在上方 3D 魔方中动画演示该公式"
          @click="emit('preview-3d')"
        >
          <Box class="h-3.5 w-3.5" />
          <span>3D 演示</span>
        </button>

        <button
          type="button"
          data-fx-spark="accent"
          class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          :aria-label="copied ? '已复制' : '复制公式'"
          :title="copied ? '已复制' : '复制公式'"
          style="color: var(--text-secondary)"
          @click="copyFormula(formula.formatted)"
        >
          <Check v-if="copied" class="h-3.5 w-3.5 text-emerald-500" />
          <Copy v-else class="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          aria-label="切换图形公式显示"
          title="切换图形公式显示"
          :style="{ color: showGraphic ? 'var(--accent)' : 'var(--text-muted)' }"
          @click="showGraphic = !showGraphic"
        >
          <Eye class="h-3.5 w-3.5" />
        </button>

        <button
          v-if="!formula.isScramble"
          type="button"
          data-fx-spark="boom:emerald"
          class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          :aria-label="formula.mastered ? '取消已掌握' : '标记为已掌握'"
          :title="formula.mastered ? '取消已掌握' : '标记为已掌握'"
          :class="formula.mastered ? 'text-emerald-500' : ''"
          :style="formula.mastered ? undefined : { color: 'var(--text-muted)' }"
          @click="emit('toggle-mastered')"
        >
          <CheckCircle2 class="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          class="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          aria-label="编辑公式"
          title="编辑公式"
          style="color: var(--text-secondary)"
          @click="emit('edit')"
        >
          <Edit3 class="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          class="flex h-7 w-7 items-center justify-center rounded-md text-red-500 transition-colors hover:bg-red-500/10"
          aria-label="删除公式"
          title="删除公式"
          @click="emit('delete')"
        >
          <Trash2 class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <!-- Derived Inverse / Mirror Formula Drawer -->
    <div
      v-if="activeDerived && derivedFormulaText"
      data-testid="formula-derived-panel"
      class="mt-3 rounded-xl border px-3 py-2.5"
      style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-[11px] font-semibold" style="color: var(--accent)">
          {{
            activeDerived === 'inverse'
              ? isEn
                ? 'Inverse / Setup Sequence'
                : '逆公式（Setup 打乱序列）'
              : isEn
                ? 'Left ↔ Right Mirrored Formula'
                : '左右手镜像公式'
          }}
        </span>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-if="mode !== '4x4'"
            type="button"
            data-testid="formula-derived-preview-3d"
            class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors hover:border-[var(--accent)]"
            style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-primary)"
            @click="
              emit('preview-derived-3d', {
                kind: activeDerived,
                formula: derivedFormulaText,
                isScramble: activeDerived === 'inverse'
              })
            "
          >
            <Box class="h-3 w-3" />
            <span>{{ isEn ? '3D Preview' : '3D 演示' }}</span>
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors hover:border-[var(--accent)]"
            style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-secondary)"
            @click="emit('copy', derivedFormulaText)"
          >
            <Copy class="h-3 w-3" />
            <span>{{ isEn ? 'Copy' : '复制' }}</span>
          </button>
          <button
            type="button"
            data-testid="formula-derived-save"
            class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors hover:border-[var(--accent)]"
            style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--accent)"
            @click="
              emit('save-derived', {
                kind: activeDerived,
                formula: derivedFormulaText,
                isScramble: activeDerived === 'inverse'
              })
            "
          >
            <PlusCircle class="h-3 w-3" />
            <span>{{ isEn ? 'Save to Case' : '存为备选' }}</span>
          </button>
        </div>
      </div>
      <p
        data-testid="formula-derived-text"
        class="mt-1.5 select-none break-words font-mono text-[13.5px] font-semibold leading-snug"
        style="color: var(--text-primary)"
      >
        {{ derivedFormulaText }}
      </p>
    </div>

    <div v-if="showGraphic" class="mt-3 border-t pt-3" :class="isNarrowPhone ? '' : 'mt-3.5 pt-3.5'">
      <div class="mb-2 text-[11px]" style="color: var(--text-muted)">
        {{
          isNarrowPhone
            ? isEn
              ? 'Tap a step to jump 3D:'
              : '点击步骤同步跳转 3D 进度：'
            : isEn
              ? 'Click any move card to jump the 3D cube directly to that step:'
              : '点击任意步骤卡片可高亮进度并同步跳转上方 3D 魔方至该步：'
        }}
      </div>
      <div :class="isNarrowPhone ? 'overflow-x-auto pb-1' : ''" :style="isNarrowPhone ? { scrollbarWidth: 'none' } : undefined">
        <FormulaGraphic
          :formula="formula.formatted"
          :mode="mode"
          :synced-step="syncedStep"
          @select-step="emit('select-step', $event)"
        />
      </div>
    </div>

    <p v-if="displayRemark" class="mt-3 text-xs leading-relaxed" style="color: var(--text-secondary)">
      {{ isEn ? 'Note: ' : '备注：' }}{{ displayRemark }}
    </p>
  </div>
</template>
