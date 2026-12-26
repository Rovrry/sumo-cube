<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import StateWorkspace from '@/components/layout/StateWorkspace.vue'
import StateDetailPane from '@/components/layout/StateDetailPane.vue'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

defineOptions({ name: 'WorkspaceView' })

const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone } = useViewportLayout()
const containerRef = ref<HTMLDivElement | null>(null)
const workspaceHostRef = ref<HTMLDivElement | null>(null)
const modalPanelRef = ref<HTMLDivElement | null>(null)
const waterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)

// Cached directional anchor offset from the tapped formula card (persists through leave transition)
const modalDx = ref(0)
const modalDy = ref(0)

watch(
  () => ui.mobileDetailOpen,
  (open) => {
    if (!open) return
    void triggerMobileHaptic('light')
    const origin = ui.mobileDetailOriginRect
    if (origin && typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
      const ox = origin.left + origin.width * 0.5
      const oy = origin.top + origin.height * 0.5
      const vx = window.innerWidth * 0.5
      const vy = window.innerHeight * 0.5
      modalDx.value = Math.round(Math.max(-360, Math.min(360, ox - vx)))
      modalDy.value = Math.round(Math.max(-420, Math.min(420, oy - vy)))
    } else {
      modalDx.value = 0
      modalDy.value = 28
    }
  },
  { immediate: true }
)

const modalMotionVars = computed(() => ({
  '--cb-modal-dx': `${modalDx.value}px`,
  '--cb-modal-dy': `${modalDy.value}px`,
  '--cb-modal-end-radius': isNarrowPhone.value ? '0px' : '22px'
}))

function handleModalPointerDown(e: PointerEvent) {
  waterGlassRef.value?.handleTrail(e.clientX, e.clientY, true, false)
}

function handleModalPointerMove(e: PointerEvent) {
  const isMouseHover = e.pointerType === 'mouse' && e.buttons === 0
  waterGlassRef.value?.handleTrail(e.clientX, e.clientY, false, isMouseHover)
}

function handleModalTouchMove(e: TouchEvent) {
  if (e.touches.length === 0) return
  const t = e.touches[0]
  waterGlassRef.value?.handleTrail(t.clientX, t.clientY, false, false)
}

function handleModalPointerEnd() {
  waterGlassRef.value?.resetTrail()
}
</script>

<template>
  <div ref="containerRef" class="relative flex h-full min-w-0 flex-1 overflow-hidden">
    <!-- Formula Home stays mounted underneath so water glass refracts the live workspace -->
    <div ref="workspaceHostRef" class="flex h-full min-w-0 flex-1 overflow-hidden">
      <StateWorkspace />
    </div>

    <!-- Unified Cross-Platform (Linux / Windows / Android) Liquid-Water-Glass Secondary Modal (Matches AboutModal Elastic Pill Morph) -->
    <Transition name="cb-about-modal">
      <div
        v-if="ui.mobileDetailOpen"
        data-testid="mobile-detail-modal"
        class="fixed inset-0 z-40 flex items-center justify-center bg-black/42"
        :class="isNarrowPhone ? 'p-0' : 'p-2 sm:p-4 lg:p-7'"
        :style="[
          modalMotionVars,
          isNarrowPhone ? undefined : { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }
        ]"
        @click.self="ui.closeMobileDetail()"
      >
        <div
          ref="modalPanelRef"
          data-testid="mobile-detail-panel"
          data-water-glass-modal="true"
          class="relative flex h-full w-full overflow-hidden"
          :class="
            isNarrowPhone
              ? 'max-h-full rounded-none border-0 shadow-none'
              : 'max-h-[96%] max-w-6xl rounded-[22px] border shadow-2xl lg:max-h-[92%]'
          "
          :style="
            isNarrowPhone
              ? {
                  isolation: 'isolate',
                  transform: 'translateZ(0)',
                  background: settings.themeMode === 'dark' ? '#12151f' : '#f4f7fc'
                }
              : {
                  isolation: 'isolate',
                  transform: 'translateZ(0)',
                  background: settings.themeMode === 'dark' ? '#12151f' : '#f4f7fc',
                  borderColor: 'rgba(255, 255, 255, 0.24)'
                }
          "
          @pointerdown.capture="handleModalPointerDown"
          @pointermove.capture="handleModalPointerMove"
          @pointerup.capture="handleModalPointerEnd"
          @pointercancel.capture="handleModalPointerEnd"
          @pointerleave="handleModalPointerEnd"
          @touchmove.capture.passive="handleModalTouchMove"
          @touchend.capture="handleModalPointerEnd"
        >
          <ModalWaterGlass
            ref="waterGlassRef"
            :source-el="null"
            :origin-rect="ui.mobileDetailOriginRect"
            :is-dark="settings.themeMode === 'dark'"
          />
          <div class="relative z-10 flex h-full w-full min-w-0 overflow-hidden">
            <StateDetailPane :mobile-full-width="true" />
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>
