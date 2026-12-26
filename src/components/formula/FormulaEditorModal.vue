<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { validateFormula } from '@/core/formulaValidator'
import type { CubeMode, FormulaRecord, GripHand } from '@/types/domain'
import MoveKeyboard from '@/components/formula/MoveKeyboard.vue'
import FormulaGraphic from '@/components/formula/FormulaGraphic.vue'
import { modalMorphHooks } from '@/utils/modalMorph'

const props = defineProps<{
  open: boolean
  mode: CubeMode
  editingFormula?: FormulaRecord | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', payload: { content: string; hand: GripHand; remark: string; isScramble: boolean }): void
}>()

const content = ref('')
const hand = ref<GripHand>('middle')
const remark = ref('')
const isScramble = ref(false)

watch(
  () => [props.open, props.editingFormula] as const,
  ([isOpen, editing]) => {
    if (!isOpen) return
    content.value = editing?.formatted ?? editing?.content ?? ''
    hand.value = editing?.hand ?? 'middle'
    remark.value = editing?.remark ?? ''
    isScramble.value = Boolean(editing?.isScramble)
  },
  { immediate: true }
)

const validation = computed(() => {
  if (!content.value.trim()) {
    return { valid: false, error: '' }
  }
  return validateFormula(content.value, props.mode)
})

const canSave = computed(() => Boolean(content.value.trim()) && validation.value.valid)

function handleKeyInput(key: string) {
  if (key === '退格') {
    const trimmed = content.value.trimEnd()
    const parts = trimmed.split(/\s+/)
    parts.pop()
    content.value = parts.join(' ')
    return
  }

  if (key === '2' || key === '3') {
    content.value = `${content.value.trimEnd()}${key}`
    return
  }

  const sep = !content.value || content.value.endsWith('(') || content.value.endsWith(' ') || key === ')' ? '' : ' '
  content.value = `${content.value}${sep}${key}`
}

function handleSubmit() {
  if (!canSave.value) return
  emit('save', {
    content: validation.value.formatted || content.value.trim(),
    hand: hand.value,
    remark: remark.value.trim(),
    isScramble: isScramble.value
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition :css="false" v-bind="modalMorphHooks">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        @click.self="emit('close')"
      >
      <div class="cb-glass-modal cb-scroll max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-5">
        <div class="flex items-center justify-between border-b pb-3">
          <h3 class="text-base font-semibold" style="color: var(--text-primary)">
            {{ editingFormula ? '编辑公式' : '添加新公式' }}（{{ mode }}）
          </h3>
          <button type="button" class="rounded p-1 hover:bg-black/5" @click="emit('close')">
            <X class="h-4 w-4" style="color: var(--text-muted)" />
          </button>
        </div>

        <div class="mt-4 space-y-4">
          <div>
            <label class="mb-1.5 block text-xs font-medium" style="color: var(--text-secondary)">
              字母公式（支持直接键入或下方快捷键盘）
            </label>
            <input
              v-model="content"
              data-testid="formula-input"
              type="text"
              placeholder="例如：R U R' U' R' F R2 U' R' U' R U R' F'"
              class="w-full rounded-lg border px-3 py-2.5 font-mono text-sm outline-none focus:ring-2"
              style="background: var(--bg-surface-muted); border-color: var(--border-strong); color: var(--text-primary)"
            />
            <p v-if="validation.error" class="mt-1.5 text-xs text-red-500">
              {{ validation.error }}
            </p>
            <p v-else-if="validation.valid && validation.formatted" class="mt-1.5 font-mono text-xs text-emerald-600 dark:text-emerald-400">
              格式化预览：{{ validation.formatted }}
            </p>
          </div>

          <div v-if="validation.valid && validation.formatted">
            <label class="mb-1.5 block text-xs font-medium" style="color: var(--text-secondary)">图形公式预览</label>
            <FormulaGraphic :formula="validation.formatted" :mode="mode" compact />
          </div>

          <MoveKeyboard :mode="mode" @key="handleKeyInput" />

          <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="mb-1.5 block text-xs font-medium" style="color: var(--text-secondary)">起手方式</label>
              <div class="flex gap-1.5">
                <button
                  v-for="opt in [
                    { v: 'top', l: '上起手' },
                    { v: 'middle', l: '中起手' },
                    { v: 'bottom', l: '下起手' }
                  ]"
                  :key="opt.v"
                  type="button"
                  class="flex-1 rounded-md px-2 py-1.5 text-xs font-medium"
                  :class="hand === opt.v ? 'cb-btn-primary' : 'cb-btn-ghost'"
                  @click="hand = opt.v as GripHand"
                >
                  {{ opt.l }}
                </button>
              </div>
            </div>

            <div class="flex items-end pb-1">
              <label class="inline-flex cursor-pointer items-center gap-2 text-xs" style="color: var(--text-secondary)">
                <input v-model="isScramble" type="checkbox" class="h-4 w-4 rounded" />
                <span>标记为打乱/Setup 公式（不计入掌握度）</span>
              </label>
            </div>
          </div>

          <div>
            <label class="mb-1.5 block text-xs font-medium" style="color: var(--text-secondary)">备注（手指技巧/观察提示）</label>
            <input
              v-model="remark"
              type="text"
              placeholder="例如：左手食指反拨 U'，流畅无停顿"
              class="w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            />
          </div>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="cb-btn-ghost rounded-lg px-4 py-2 text-sm" @click="emit('close')">取消</button>
          <button
            type="button"
            data-testid="formula-save-btn"
            class="cb-btn-primary rounded-lg px-4 py-2 text-sm font-medium"
            :disabled="!canSave"
            @click="handleSubmit"
          >
            保存公式
          </button>
        </div>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>
