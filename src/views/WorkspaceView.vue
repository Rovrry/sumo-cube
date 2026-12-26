<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import StateWorkspace from '@/components/layout/StateWorkspace.vue'
import StateDetailPane from '@/components/layout/StateDetailPane.vue'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore, type OriginCardRect } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

defineOptions({ name: 'WorkspaceView' })

const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone } = useViewportLayout()
const containerRef = ref<HTMLDivElement | null>(null)
const workspaceHostRef = ref<HTMLDivElement | null>(null)
const modalPanelRef = ref<HTMLDivElement | null>(null)
const waterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)

let activeAnims: Animation[] = []
let cachedOriginRect: OriginCardRect | null = null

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
  for (const a of activeAnims) {
    try {
      a.cancel()
    } catch {
      // Ignore already-finished animations
    }
  }
  activeAnims = []
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function computeDetailMorphGeometry(panel: HTMLElement, origin: OriginCardRect | null) {
  const end = panel.getBoundingClientRect()
  const endW = Math.max(1, end.width)
  const endH = Math.max(1, end.height)
  const endRadius = isNarrowPhone.value ? 0 : 22

  let srcW = Math.min(endW * 0.62, 260)
  let srcH = Math.min(endH * 0.32, 190)
  let srcCx = end.left + endW * 0.5
  let srcCy = end.top + endH * 0.5 + 18

  if (origin && origin.width > 12 && origin.height > 12) {
    srcW = Math.min(endW * 0.92, Math.max(84, origin.width))
    srcH = Math.min(endH * 0.82, Math.max(64, origin.height))
    srcCx = origin.left + origin.width * 0.5
    srcCy = origin.top + origin.height * 0.5
  }

  const endCx = end.left + endW * 0.5
  const endCy = end.top + endH * 0.5
  const tx = Math.round((srcCx - endCx) * 10) / 10
  const ty = Math.round((srcCy - endCy) * 10) / 10

  const insetX = Math.max(0, Math.round(((endW - srcW) * 0.5) * 10) / 10)
  const insetY = Math.max(0, Math.round(((endH - srcH) * 0.5) * 10) / 10)
  const startRadius = Math.min(Math.round(Math.min(srcW, srcH) * 0.36), 18)

  return {
    tx,
    ty,
    startClip: `inset(${insetY}px ${insetX}px ${insetY}px ${insetX}px round ${startRadius}px)`,
    endClip: `inset(0px 0px 0px 0px round ${endRadius}px)`
  }
}

function getDetailForegroundEl(panel: HTMLElement): HTMLElement | null {
  return panel.querySelector<HTMLElement>('[data-detail-modal-content="true"]')
}

function handleDetailEnter(el: Element, done: () => void) {
  cancelModalAnims()
  const backdrop = el as HTMLElement
  const panel = backdrop.querySelector<HTMLElement>('[data-testid="mobile-detail-panel"]') ?? modalPanelRef.value
  cachedOriginRect = ui.mobileDetailOriginRect ? { ...ui.mobileDetailOriginRect } : null
  void triggerMobileHaptic('light')

  if (!panel || typeof panel.animate !== 'function' || prefersReducedMotion()) {
    done()
    return
  }

  const geom = computeDetailMorphGeometry(panel, cachedOriginRect)
  const content = getDetailForegroundEl(panel)
  const targetBg =
    typeof getComputedStyle === 'function' ? getComputedStyle(backdrop).backgroundColor : 'rgba(0, 0, 0, 0.38)'

  const anims: Animation[] = []

  // 1) Smooth backdrop scrim reveal (keeps morphing glass card crisp from t=0ms)
  if (typeof backdrop.animate === 'function') {
    anims.push(
      backdrop.animate([{ backgroundColor: 'rgba(0, 0, 0, 0)' }, { backgroundColor: targetBg }], {
        duration: 300,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both'
      })
    )
  }

  // 2) Shared-element GPU clip-path + transform morph from tapped formula card -> full modal
  const panelAnim = panel.animate(
    [
      {
        clipPath: geom.startClip,
        transform: `translate3d(${geom.tx}px, ${geom.ty}px, 0) scale(0.96)`,
        opacity: 0.9
      },
      {
        clipPath: geom.endClip,
        transform: 'translate3d(0px, 0px, 0) scale(1)',
        opacity: 1
      }
    ],
    {
      duration: 410,
      easing: 'cubic-bezier(0.18, 0.98, 0.24, 1)',
      fill: 'both'
    }
  )
  anims.push(panelAnim)

  // 3) Staggered content glide-in after water-glass shell opens past ~28%
  if (content && typeof content.animate === 'function') {
    anims.push(
      content.animate(
        [
          { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.98)', offset: 0 },
          { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.98)', offset: 0.26 },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)', offset: 1 }
        ],
        {
          duration: 410,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'both'
        }
      )
    )
  }

  activeAnims = anims
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    for (const a of anims) {
      try {
        a.cancel()
      } catch {
        // Ignore
      }
    }
    if (activeAnims === anims) {
      activeAnims = []
    }
    done()
  }

  panelAnim.onfinish = finish
  panelAnim.oncancel = finish
}

function handleDetailLeave(el: Element, done: () => void) {
  cancelModalAnims()
  const backdrop = el as HTMLElement
  const panel = backdrop.querySelector<HTMLElement>('[data-testid="mobile-detail-panel"]') ?? modalPanelRef.value

  if (!panel || typeof panel.animate !== 'function' || prefersReducedMotion()) {
    cachedOriginRect = null
    done()
    return
  }

  const geom = computeDetailMorphGeometry(panel, cachedOriginRect)
  const content = getDetailForegroundEl(panel)
  const currentBg =
    typeof getComputedStyle === 'function' ? getComputedStyle(backdrop).backgroundColor : 'rgba(0, 0, 0, 0.38)'

  const anims: Animation[] = []

  // 1) Inner detail content dissolves first (0-95ms), leaving a clean translucent liquid-glass shell
  if (content && typeof content.animate === 'function') {
    anims.push(
      content.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(0.975)' }
        ],
        {
          duration: 95,
          easing: 'ease-out',
          fill: 'forwards'
        }
      )
    )
  }

  // 2) Liquid-glass shell contracts smoothly right back onto the exact formula card rect
  const panelAnim = panel.animate(
    [
      {
        clipPath: geom.endClip,
        transform: 'translate3d(0px, 0px, 0) scale(1)'
      },
      {
        clipPath: geom.startClip,
        transform: `translate3d(${geom.tx}px, ${geom.ty}px, 0) scale(0.95)`
      }
    ],
    {
      duration: 310,
      delay: 42,
      easing: 'cubic-bezier(0.32, 0.04, 0.18, 1)',
      fill: 'forwards'
    }
  )
  anims.push(panelAnim)

  // Soft 68ms opacity handoff right as the shrinking card settles onto the grid card
  anims.push(
    panel.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 68,
      delay: 284,
      easing: 'ease-in',
      fill: 'forwards'
    })
  )

  // 3) Backdrop scrim fades cleanly alongside contraction
  if (typeof backdrop.animate === 'function') {
    anims.push(
      backdrop.animate([{ backgroundColor: currentBg }, { backgroundColor: 'rgba(0, 0, 0, 0)' }], {
        duration: 270,
        delay: 70,
        easing: 'ease-in',
        fill: 'forwards'
      })
    )
  }

  activeAnims = anims
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    cachedOriginRect = null
    for (const a of anims) {
      try {
        a.cancel()
      } catch {
        // Ignore
      }
    }
    if (activeAnims === anims) {
      activeAnims = []
    }
    done()
  }

  panelAnim.onfinish = finish
  panelAnim.oncancel = finish
}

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
    <Transition :css="false" @enter="handleDetailEnter" @leave="handleDetailLeave">
      <div
        v-if="ui.mobileDetailOpen"
        data-testid="mobile-detail-modal"
        class="fixed inset-0 z-40 flex items-center justify-center bg-black/42"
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
          <div
            data-detail-modal-content="true"
            class="relative z-10 flex h-full w-full min-w-0 overflow-hidden"
          >
            <StateDetailPane :mobile-full-width="true" />
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>
