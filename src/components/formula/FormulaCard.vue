<script setup lang="ts">
import { ref } from 'vue'
import { Box, Check, CheckCircle2, Copy, Edit3, Eye, GripVertical, Trash2 } from 'lucide-vue-next'
import type { CubeMode, FormulaRecord, GripHand } from '@/types/domain'
import FormulaGraphic from '@/components/formula/FormulaGraphic.vue'

defineProps<{
  formula: FormulaRecord
  mode: CubeMode
  active3d?: boolean
  showGraphicsDefault?: boolean
}>()

const emit = defineEmits<{
  (e: 'toggle-mastered'): void
  (e: 'edit'): void
  (e: 'delete'): void
  (e: 'copy', text: string): void
  (e: 'preview-3d'): void
}>()

const showGraphic = ref(true)
const copied = ref(false)

const HAND_LABELS: Record<GripHand, string> = {
  top: '上起手',
  middle: '中起手',
  bottom: '下起手',
  '': ''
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
    class="cb-surface cb-card-interactive group relative rounded-2xl border p-4"
    :data-selected="active3d ? 'true' : 'false'"
    :style="{
      borderColor: !active3d && formula.mastered && !formula.isScramble ? '#10B981' : undefined
    }"
  >
    <div class="flex items-start justify-between gap-3">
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
            class="mt-2 select-all break-words font-mono font-semibold leading-snug tracking-wide"
            style="color: var(--text-primary); font-size: var(--cb-formula-font-size, 19px)"
          >
            {{ formula.formatted }}
          </p>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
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

    <div v-if="showGraphic" class="mt-3.5 border-t pt-3.5">
      <div class="mb-2 text-[11px]" style="color: var(--text-muted)">
        点击任意步骤卡片可高亮标记当前复原进度：
      </div>
      <FormulaGraphic :formula="formula.formatted" :mode="mode" />
    </div>

    <p v-if="formula.remark" class="mt-3 text-xs leading-relaxed" style="color: var(--text-secondary)">
      备注：{{ formula.remark }}
    </p>
  </div>
</template>
