<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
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
const modalBackdropRef = ref<HTMLDivElement | null>(null)
const modalPanelRef = ref<HTMLDivElement | null>(null)
const waterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)

let activeEnterAnim: Animation | null = null
let activeScrimAnim: Animation | null = null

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

function cancelModalAnims() {
  activeEnterAnim?.cancel()
  activeEnterAnim = null
  activeScrimAnim?.cancel()
  activeScrimAnim = null
}

watch(
  () => ui.mobileDetailOpen,
  (open) => {
    if (!open) {
      cancelModalAnims()
      return
    }
    cancelModalAnims()
    void nextTick(() => {
      const panel = modalPanelRef.value
      const backdrop = modalBackdropRef.value
      if (!panel) return
      void triggerMobileHaptic('light')

      const prefersReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (prefersReduced || typeof panel.animate !== 'function') return

      const targetRect = panel.getBoundingClientRect()
      const origin = ui.mobileDetailOriginRect
      let dx = 0
      let dy = 34
      if (origin && targetRect.width > 10 && targetRect.height > 10) {
        const ox = origin.left + origin.width / 2
        const oy = origin.top + origin.height / 2
        const tx = targetRect.left + targetRect.width / 2
        const ty = targetRect.top + targetRect.height / 2
        dx = Math.max(-220, Math.min(220, (ox - tx) * 0.52))
        dy = Math.max(-220, Math.min(220, (oy - ty) * 0.52))
      }

      if (backdrop && typeof backdrop.animate === 'function') {
        activeScrimAnim = backdrop.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 380,
          easing: 'ease-out'
        })
      }

      // Motion-inspired damped WAAPI spring curve (480ms, subtle 3.9% spring overshoot & velvety settle)
      const springEasing =
        'linear(0, 0.008, 0.032, 0.073, 0.132, 0.207, 0.296, 0.396, 0.501, 0.607, 0.708, 0.799, 0.878, 0.941, 0.988, 1.019, 1.035, 1.039, 1.034, 1.023, 1.011, 1.001, 0.994, 0.991, 0.992, 0.995, 0.998, 1, 1.001, 1)'

      activeEnterAnim = panel.animate(
        [
          {
            opacity: 0,
            transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.80)`
          },
          {
            opacity: 1,
            transform: 'translate3d(0, 0, 0) scale(1)'
          }
        ],
        {
          duration: 480,
          easing: springEasing
        }
      )
    })
  }
)

onBeforeUnmount(() => {
  cancelModalAnims()
})
</script>

<template>
  <div ref="containerRef" class="relative flex h-full min-w-0 flex-1 overflow-hidden">
    <!-- Formula Home stays mounted underneath so water glass refracts the live workspace -->
    <div ref="workspaceHostRef" class="flex h-full min-w-0 flex-1 overflow-hidden">
      <StateWorkspace />
    </div>

    <!-- Unified Cross-Platform (Linux / Windows / Android) Liquid-Water-Glass Secondary Modal -->
    <div
      v-if="ui.mobileDetailOpen"
      ref="modalBackdropRef"
      data-testid="mobile-detail-modal"
      class="fixed inset-0 z-40 flex items-center justify-center bg-black/38"
      :class="isNarrowPhone ? 'p-0' : 'p-2 sm:p-4 lg:p-7'"
      :style="isNarrowPhone ? undefined : { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }"
      @click.self="ui.closeMobileDetail()"
    >
      <div
        ref="modalPanelRef"
        data-testid="mobile-detail-panel"
        data-water-glass-modal="true"
        class="relative flex h-full w-full overflow-hidden will-change-transform"
        :class="
          isNarrowPhone
            ? 'max-h-full rounded-none border-0 shadow-none'
            : 'max-h-[96%] max-w-6xl rounded-[22px] border shadow-2xl lg:max-h-[92%]'
        "
        :style="
          isNarrowPhone
            ? { background: 'transparent' }
            : { background: 'transparent', borderColor: 'rgba(255, 255, 255, 0.24)' }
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
  </div>
</template>
