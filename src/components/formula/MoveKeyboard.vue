<script setup lang="ts">
import { computed } from 'vue'
import { KEYBOARD_COMMON_ROWS, getModeKeyboardRows } from '@/config/cubeModes'
import { useSettingStore } from '@/stores/settingStore'
import SnapReticle from '@/components/common/SnapReticle.vue'
import type { CubeMode } from '@/types/domain'

const props = defineProps<{
  mode: CubeMode
}>()

const emit = defineEmits<{
  (e: 'key', key: string): void
}>()

const settings = useSettingStore()
const modeRows = computed(() => getModeKeyboardRows(props.mode))
</script>

<template>
  <div class="relative space-y-1.5 rounded-lg p-2.5" style="background: var(--bg-surface-muted); border: 1px solid var(--border-subtle)">
    <SnapReticle
      mode="target"
      hover-selector="button"
      :radius="7"
      :disabled="!settings.microFxEnabled"
    />
    <div v-for="(row, rIdx) in KEYBOARD_COMMON_ROWS" :key="`common-${rIdx}`" class="grid grid-cols-6 gap-1.5">
      <button
        v-for="key in row"
        :key="key"
        type="button"
        :data-fx-spark="key === '退格' ? 'rose' : 'accent'"
        class="rounded-md border px-2 py-1.5 font-mono text-xs font-semibold transition-colors"
        :class="key === '退格' ? 'col-span-2 text-red-500' : ''"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-primary)"
        @click="emit('key', key)"
      >
        {{ key }}
      </button>
    </div>

    <div class="my-1 border-t" />

    <div v-for="(row, rIdx) in modeRows" :key="`mode-${rIdx}`" class="grid grid-cols-6 gap-1.5">
      <button
        v-for="key in row"
        :key="key"
        type="button"
        data-fx-spark="accent"
        class="rounded-md border px-2 py-1.5 font-mono text-xs font-semibold transition-colors"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-primary)"
        @click="emit('key', key)"
      >
        {{ key }}
      </button>
    </div>
  </div>
</template>
