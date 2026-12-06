<script setup lang="ts">
import type { CubeFacesGrid } from '@/core/cube3dEngine'
import { FACE_HEX } from '@/core/cubeSimulator'

defineProps<{
  grid: CubeFacesGrid
  compact?: boolean
}>()

const FACE_ORDER: Array<{ key: keyof CubeFacesGrid; col: number; row: number; label: string }> = [
  { key: 'U', col: 2, row: 1, label: 'U' },
  { key: 'L', col: 1, row: 2, label: 'L' },
  { key: 'F', col: 2, row: 2, label: 'F' },
  { key: 'R', col: 3, row: 2, label: 'R' },
  { key: 'B', col: 4, row: 2, label: 'B' },
  { key: 'D', col: 2, row: 3, label: 'D' }
]
</script>

<template>
  <div class="inline-flex flex-col items-center gap-1.5 select-none">
    <div
      class="grid grid-cols-4 grid-rows-3"
      :class="compact ? 'gap-1' : 'gap-1.5'"
      role="img"
      aria-label="54 色智能魔方实时 2D 展开图"
    >
      <div
        v-for="face in FACE_ORDER"
        :key="face.key"
        :style="{ gridColumn: face.col, gridRow: face.row }"
        class="grid grid-cols-3 rounded-[5px] bg-slate-900/90 p-[2px] border border-slate-800/80 shadow-xs"
        :class="compact ? 'gap-[1.5px] w-[42px] h-[42px]' : 'gap-[2px] w-[54px] h-[54px]'"
      >
        <div
          v-for="(color, idx) in grid[face.key]"
          :key="idx"
          class="rounded-[2px] flex items-center justify-center font-mono font-bold leading-none transition-colors duration-100"
          :class="compact ? 'text-[7px]' : 'text-[8.5px]'"
          :style="{
            backgroundColor: FACE_HEX[color],
            color: color === 'D' || color === 'U' ? '#0F172A' : '#FFFFFF'
          }"
        >
          <span v-if="idx === 4">{{ face.label }}</span>
        </div>
      </div>
    </div>
    <span class="text-[10px]" style="color: var(--text-muted)">54 色实时展开图（U/L/F/R/B/D）</span>
  </div>
</template>
