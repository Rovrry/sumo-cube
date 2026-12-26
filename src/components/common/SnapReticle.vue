<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isMicroFxEnabled } from '@/utils/microFx'

const props = withDefaults(
  defineProps<{
    mode?: 'snap' | 'target'
    /** CSS selector inside parent container for the active/selected element (used in 'snap' mode) */
    activeSelector?: string
    /** CSS selector inside parent container for hoverable elements (used in 'target' mode, or hover preview in 'snap') */
    hoverSelector?: string
    /** Reactive trigger to re-sync layout when selection/items change */
    watchKey?: string | number | null
    /** Border radius for 'snap' mode */
    radius?: number
    disabled?: boolean
  }>(),
  {
    mode: 'snap',
    activeSelector: '[data-active-step="true"]',
    hoverSelector: 'button',
    watchKey: null,
    radius: 12,
    disabled: false
  }
)

const anchorRef = ref<HTMLElement | null>(null)
const visible = ref(false)
const boxX = ref(0)
const boxY = ref(0)
const boxW = ref(0)
const boxH = ref(0)
const hoveredEl = ref<HTMLElement | null>(null)

let parentEl: HTMLElement | null = null
let resizeObserver: ResizeObserver | null = null
let touchFadeTimer: ReturnType<typeof setTimeout> | null = null

function measureElement(target: HTMLElement | null) {
  if (!parentEl || !target || props.disabled || !isMicroFxEnabled()) {
    visible.value = false
    return
  }
  const pRect = parentEl.getBoundingClientRect()
  const tRect = target.getBoundingClientRect()
  if (tRect.width <= 0 || tRect.height <= 0) {
    visible.value = false
    return
  }
  boxX.value = Math.round((tRect.left - pRect.left) * 10) / 10
  boxY.value = Math.round((tRect.top - pRect.top) * 10) / 10
  boxW.value = Math.round(tRect.width * 10) / 10
  boxH.value = Math.round(tRect.height * 10) / 10
  visible.value = true
}

function syncActive() {
  if (!parentEl) return
  if (props.mode === 'target') {
    measureElement(hoveredEl.value)
    return
  }
  // In 'snap' mode: follow active element primarily; fall back to hovered element when nothing active
  const active = props.activeSelector ? parentEl.querySelector<HTMLElement>(props.activeSelector) : null
  measureElement(active ?? hoveredEl.value)
}

function handlePointerOver(e: PointerEvent) {
  if (!parentEl || props.disabled || !isMicroFxEnabled()) return
  if (e.pointerType === 'touch') return
  const target = e.target instanceof Element ? e.target.closest<HTMLElement>(props.hoverSelector) : null
  if (target && parentEl.contains(target)) {
    hoveredEl.value = target
    if (props.mode === 'target') {
      measureElement(target)
    } else {
      const active = props.activeSelector ? parentEl.querySelector<HTMLElement>(props.activeSelector) : null
      if (!active) measureElement(target)
    }
  }
}

function handlePointerDown(e: PointerEvent) {
  if (!parentEl || props.disabled || !isMicroFxEnabled()) return
  if (props.mode !== 'target') return
  const target = e.target instanceof Element ? e.target.closest<HTMLElement>(props.hoverSelector) : null
  if (target && parentEl.contains(target)) {
    hoveredEl.value = target
    measureElement(target)
    if (e.pointerType === 'touch') {
      if (touchFadeTimer) clearTimeout(touchFadeTimer)
      touchFadeTimer = setTimeout(() => {
        hoveredEl.value = null
        visible.value = false
      }, 320)
    }
  }
}

function handlePointerLeave() {
  hoveredEl.value = null
  if (props.mode === 'target') {
    visible.value = false
  } else {
    syncActive()
  }
}

watch(
  () => [props.watchKey, props.disabled],
  () => {
    void nextTick(syncActive)
  }
)

onMounted(() => {
  parentEl = anchorRef.value?.parentElement ?? null
  if (!parentEl) return
  parentEl.addEventListener('pointerover', handlePointerOver, { passive: true })
  parentEl.addEventListener('pointerdown', handlePointerDown, { passive: true })
  parentEl.addEventListener('pointerleave', handlePointerLeave, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      syncActive()
    })
    resizeObserver.observe(parentEl)
  }
  void nextTick(syncActive)
})

onBeforeUnmount(() => {
  if (touchFadeTimer) {
    clearTimeout(touchFadeTimer)
    touchFadeTimer = null
  }
  if (parentEl) {
    parentEl.removeEventListener('pointerover', handlePointerOver)
    parentEl.removeEventListener('pointerdown', handlePointerDown)
    parentEl.removeEventListener('pointerleave', handlePointerLeave)
  }
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <span
    ref="anchorRef"
    aria-hidden="true"
    :data-testid="mode === 'target' ? 'fx-target-reticle' : 'fx-snap-frame'"
    class="cb-snap-reticle pointer-events-none absolute left-0 top-0 z-10"
    :class="mode === 'target' ? 'is-target' : 'is-snap'"
    :style="{
      opacity: visible ? 1 : 0,
      width: `${boxW}px`,
      height: `${boxH}px`,
      borderRadius: `${radius}px`,
      transform: `translate3d(${boxX}px, ${boxY}px, 0)`
    }"
  >
    <template v-if="mode === 'target'">
      <span class="cb-reticle-corner cb-rc-tl" />
      <span class="cb-reticle-corner cb-rc-tr" />
      <span class="cb-reticle-corner cb-rc-bl" />
      <span class="cb-reticle-corner cb-rc-br" />
    </template>
  </span>
</template>

<style scoped>
.cb-snap-reticle {
  will-change: transform, width, height, opacity;
  transition:
    transform 230ms cubic-bezier(0.22, 1.18, 0.36, 1),
    width 230ms cubic-bezier(0.22, 1.18, 0.36, 1),
    height 230ms cubic-bezier(0.22, 1.18, 0.36, 1),
    opacity 150ms ease;
}

.cb-snap-reticle.is-snap {
  border: 1.5px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent),
    0 4px 14px -4px color-mix(in srgb, var(--accent) 36%, transparent);
}

.cb-reticle-corner {
  position: absolute;
  width: 7px;
  height: 7px;
  border-color: var(--accent);
  border-style: solid;
  border-width: 0;
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--accent) 45%, transparent));
}

.cb-rc-tl {
  top: -2px;
  left: -2px;
  border-top-width: 2px;
  border-left-width: 2px;
  border-top-left-radius: 3px;
}

.cb-rc-tr {
  top: -2px;
  right: -2px;
  border-top-width: 2px;
  border-right-width: 2px;
  border-top-right-radius: 3px;
}

.cb-rc-bl {
  bottom: -2px;
  left: -2px;
  border-bottom-width: 2px;
  border-left-width: 2px;
  border-bottom-left-radius: 3px;
}

.cb-rc-br {
  bottom: -2px;
  right: -2px;
  border-bottom-width: 2px;
  border-right-width: 2px;
  border-bottom-right-radius: 3px;
}
</style>
