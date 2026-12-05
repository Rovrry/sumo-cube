<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import StateWorkspace from '@/components/layout/StateWorkspace.vue'
import StateDetailPane from '@/components/layout/StateDetailPane.vue'
import { DEFAULT_DETAIL_WIDTH, useSettingStore } from '@/stores/settingStore'

const settings = useSettingStore()
const containerRef = ref<HTMLDivElement | null>(null)
const isDragging = ref(false)

function handlePointerMove(e: PointerEvent) {
  if (!isDragging.value || !containerRef.value) return
  const rect = containerRef.value.getBoundingClientRect()
  const proposed = rect.right - e.clientX
  const maxAllowed = Math.max(420, Math.floor(rect.width - 260))
  settings.setDetailPaneWidth(Math.min(proposed, maxAllowed))
}

function stopDrag() {
  if (!isDragging.value) return
  isDragging.value = false
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  window.removeEventListener('pointermove', handlePointerMove)
  window.removeEventListener('pointerup', stopDrag)
}

function startDrag(e: PointerEvent) {
  e.preventDefault()
  isDragging.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('pointermove', handlePointerMove)
  window.addEventListener('pointerup', stopDrag)
}

function resetWidth() {
  settings.setDetailPaneWidth(DEFAULT_DETAIL_WIDTH)
}

onBeforeUnmount(() => {
  stopDrag()
})
</script>

<template>
  <div ref="containerRef" class="flex h-full min-w-0 flex-1 overflow-hidden">
    <StateWorkspace v-show="!settings.detailExpanded" />

    <div
      v-if="!settings.detailExpanded"
      class="cb-splitter"
      :data-dragging="isDragging ? 'true' : 'false'"
      title="左右拖动调节右侧公式详情区宽度（双击恢复默认）"
      @pointerdown="startDrag"
      @dblclick="resetWidth"
    />

    <StateDetailPane />
  </div>
</template>
