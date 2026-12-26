<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { playWheelTickSound, unlockAudioContext } from '@/core/petSoundEngine'
import { isAndroidNative, triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

export type LiquidSliderPreset = number | { value: number; label: string }

const props = withDefaults(
  defineProps<{
    modelValue: number
    min?: number
    max?: number
    step?: number
    label?: string
    unit?: string
    decimals?: number
    readoutSuffix?: string
    iconVariant?: 'speed' | 'font'
    presets?: LiquidSliderPreset[]
    /** Map slider progress piecewise-linearly across preset anchors and lock tick labels directly under thumb center */
    alignTicks?: boolean
    presetTestIdPrefix?: string
    testId?: string
    valueTestId?: string
    compact?: boolean
  }>(),
  {
    min: 0.25,
    max: 2.5,
    step: 0.05,
    label: '演示速度',
    unit: 'x',
    decimals: 2,
    readoutSuffix: '',
    iconVariant: 'speed',
    presets: () => [0.25, 0.5, 1, 1.5, 2],
    alignTicks: false,
    presetTestIdPrefix: '',
    testId: 'liquid-glass-slider',
    valueTestId: 'liquid-glass-slider-value',
    compact: false
  }
)

const normalizedPresets = computed<Array<{ value: number; label: string }>>(() =>
  props.presets.map((item) =>
    typeof item === 'number'
      ? { value: item, label: `${item}${props.unit}` }
      : item
  )
)

const emit = defineEmits<{
  'update:modelValue': [value: number]
  commit: [value: number]
}>()

const { isAndroidTouchMode } = useViewportLayout()

const trackRef = ref<HTMLDivElement | null>(null)
const trackWidthPx = ref(240)
const isDragging = ref(false)
const isHovered = ref(false)

const tickAnchors = computed<number[]>(() => {
  if (!props.alignTicks || normalizedPresets.value.length < 2) return []
  const raw = [props.min, ...normalizedPresets.value.map((p) => p.value), props.max]
    .filter((v) => Number.isFinite(v) && v >= props.min - 1e-6 && v <= props.max + 1e-6)
    .sort((a, b) => a - b)
  const unique: number[] = []
  for (const v of raw) {
    if (unique.length === 0 || Math.abs(v - unique[unique.length - 1]) > 1e-4) {
      unique.push(v)
    }
  }
  return unique.length >= 2 ? unique : []
})

// Normalized visual slider position [0..1] + spring-driven liquid glass morph state
function valueToNorm(val: number): number {
  const anchors = tickAnchors.value
  if (anchors.length >= 2) {
    const lo = anchors[0]
    const hi = anchors[anchors.length - 1]
    const v = Math.max(lo, Math.min(hi, val))
    const segments = anchors.length - 1
    for (let i = 0; i < segments; i++) {
      const a = anchors[i]
      const b = anchors[i + 1]
      if (v <= b || i === segments - 1) {
        const local = Math.max(0, Math.min(1, (v - a) / Math.max(1e-6, b - a)))
        return (i + local) / segments
      }
    }
  }
  const span = Math.max(1e-6, props.max - props.min)
  return Math.max(0, Math.min(1, (val - props.min) / span))
}

function normToValue(norm: number): number {
  const n = Math.max(0, Math.min(1, norm))
  const anchors = tickAnchors.value
  if (anchors.length >= 2) {
    const segments = anchors.length - 1
    const scaled = n * segments
    const i = Math.min(segments - 1, Math.floor(scaled))
    const local = scaled - i
    return anchors[i] + local * (anchors[i + 1] - anchors[i])
  }
  return props.min + n * (props.max - props.min)
}

function snapValue(raw: number): number {
  const clamped = Math.max(props.min, Math.min(props.max, raw))
  const stepped = Math.round((clamped - props.min) / props.step) * props.step + props.min
  return Number(Math.max(props.min, Math.min(props.max, stepped)).toFixed(4))
}

const displayNorm = ref(valueToNorm(props.modelValue))
const targetNorm = ref(displayNorm.value)
const glassProgress = ref(0) // 0 = solid opaque white pill, 1 = inflated crystal liquid glass lens
const glassVel = ref(0)
const stretchX = ref(1)
const stretchY = ref(1)

let normVel = 0
let rafId: number | null = null
let lastFrameTime = 0
let activePointerId: number | null = null
let touchAxisLock: 'none' | 'pending' | 'horizontal' = 'none'
let touchDownX = 0
let touchDownY = 0
let lastPointerX = 0
let lastPointerTime = 0
let lastFeedbackStep = Math.round(props.modelValue / Math.max(0.05, props.step))
let lastTickAt = 0
let resizeObserver: ResizeObserver | null = null

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function measureTrack(): void {
  const el = trackRef.value
  if (!el) return
  const w = el.getBoundingClientRect().width
  if (w > 24) trackWidthPx.value = w
}

function wakeLoop(): void {
  if (rafId !== null || typeof requestAnimationFrame === 'undefined') return
  lastFrameTime = typeof performance !== 'undefined' ? performance.now() : Date.now()
  rafId = requestAnimationFrame(stepPhysics)
}

function stepPhysics(now: number): void {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastFrameTime) / 1000))
  lastFrameTime = now

  let keepRunning = false

  // 1) Thumb position spring (snappy 1:1 while dragging, smooth glide on preset/track tap)
  if (!isDragging.value) {
    const posForce = (targetNorm.value - displayNorm.value) * 320 - normVel * 28
    normVel += posForce * dt
    displayNorm.value += normVel * dt
    if (Math.abs(targetNorm.value - displayNorm.value) < 0.0005 && Math.abs(normVel) < 0.002) {
      displayNorm.value = targetNorm.value
      normVel = 0
    } else {
      keepRunning = true
    }
  }

  // 2) Liquid glass inflation/deflation spring (elastic overshoot on press & crisp solidify on release)
  const targetGlass = isDragging.value ? 1 : 0
  const glassStiffness = isDragging.value ? 340 : 280
  const glassDamping = isDragging.value ? 20 : 22
  const gForce = (targetGlass - glassProgress.value) * glassStiffness - glassVel.value * glassDamping
  glassVel.value += gForce * dt
  glassProgress.value += glassVel.value * dt

  if (Math.abs(targetGlass - glassProgress.value) < 0.001 && Math.abs(glassVel.value) < 0.004) {
    glassProgress.value = targetGlass
    glassVel.value = 0
  } else {
    keepRunning = true
  }

  // 3) Velocity-driven squash & stretch recovery
  const decay = 1 - Math.exp(-16 * dt)
  stretchX.value += (1 - stretchX.value) * decay
  stretchY.value += (1 - stretchY.value) * decay
  if (Math.abs(stretchX.value - 1) > 0.001 || Math.abs(stretchY.value - 1) > 0.001) {
    keepRunning = true
  } else {
    stretchX.value = 1
    stretchY.value = 1
  }

  if (keepRunning || isDragging.value) {
    rafId = requestAnimationFrame(stepPhysics)
  } else {
    rafId = null
  }
}

watch(
  () => props.modelValue,
  (val) => {
    const n = valueToNorm(val)
    targetNorm.value = n
    if (!isDragging.value) {
      if (typeof requestAnimationFrame === 'undefined') {
        displayNorm.value = n
      } else {
        wakeLoop()
      }
    }
  }
)

function maybeFeedback(val: number, force = false): void {
  const stepUnit = Math.max(0.05, props.step)
  const stepIdx = Math.round(val / stepUnit)
  if (!force && stepIdx === lastFeedbackStep) return
  lastFeedbackStep = stepIdx

  if (!isAndroidNative() && !isAndroidTouchMode.value) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const isPreset = normalizedPresets.value.some((p) => Math.abs(p.value - val) < Math.max(0.025, props.step * 0.45))
  const minInterval = isPreset ? 22 : 44
  if (!force && now - lastTickAt < minInterval) return
  lastTickAt = now

  void triggerMobileHaptic('light')
  playWheelTickSound()
}

function updateFromClientX(clientX: number, allowSquash = true): void {
  const el = trackRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const w = Math.max(48, rect.width)
  trackWidthPx.value = w
  const halfIdle = 19
  const usable = Math.max(12, w - halfIdle * 2)
  const norm = clamp((clientX - rect.left - halfIdle) / usable, 0, 1)

  if (allowSquash) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = Math.max(8, now - lastPointerTime)
    const speedPxPerSec = Math.abs(clientX - lastPointerX) / (dt / 1000)
    lastPointerX = clientX
    lastPointerTime = now
    const boost = clamp(speedPxPerSec / 1400, 0, 1) * 0.085
    stretchX.value = 1 + boost
    stretchY.value = 1 - boost * 0.55
  }

  displayNorm.value = norm
  targetNorm.value = norm

  const nextVal = snapValue(normToValue(norm))
  if (Math.abs(nextVal - props.modelValue) > 1e-4) {
    emit('update:modelValue', nextVal)
    maybeFeedback(nextVal)
  }
}

function cleanupListeners(): void {
  window.removeEventListener('pointermove', onWindowPointerMove, true)
  window.removeEventListener('pointerup', onWindowPointerUp, true)
  window.removeEventListener('pointercancel', onWindowPointerUp, true)
  window.removeEventListener('blur', finishDrag)
}

function onTrackPointerDown(e: PointerEvent): void {
  if (e.button !== 0) return
  measureTrack()
  if (isAndroidNative() || isAndroidTouchMode.value) {
    unlockAudioContext()
  }
  cleanupListeners()
  activePointerId = typeof e.pointerId === 'number' ? e.pointerId : null
  touchDownX = e.clientX
  touchDownY = e.clientY
  lastPointerX = e.clientX
  lastPointerTime = typeof performance !== 'undefined' ? performance.now() : Date.now()

  if (e.pointerType === 'touch') {
    // Disambiguate vertical page scroll vs horizontal slider drag on touch screens
    touchAxisLock = 'pending'
    isDragging.value = false
  } else {
    e.preventDefault()
    touchAxisLock = 'horizontal'
    isDragging.value = true
    updateFromClientX(e.clientX, false)
    wakeLoop()
  }

  window.addEventListener('pointermove', onWindowPointerMove, true)
  window.addEventListener('pointerup', onWindowPointerUp, true)
  window.addEventListener('pointercancel', onWindowPointerUp, true)
  window.addEventListener('blur', finishDrag)
}

function onWindowPointerMove(e: PointerEvent): void {
  if (activePointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== activePointerId) return

  if (touchAxisLock === 'pending') {
    const dx = Math.abs(e.clientX - touchDownX)
    const dy = Math.abs(e.clientY - touchDownY)
    if (dy > 8 && dy > dx * 1.15) {
      // Vertical page scroll wins -> abort cleanly without mutating value
      touchAxisLock = 'none'
      activePointerId = null
      cleanupListeners()
      return
    }
    if (dx > 8 && dx >= dy) {
      touchAxisLock = 'horizontal'
      isDragging.value = true
      if (isAndroidNative() || isAndroidTouchMode.value) {
        void triggerMobileHaptic('light')
      }
      updateFromClientX(e.clientX, false)
      wakeLoop()
    }
    return
  }

  if (!isDragging.value) return
  if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
    finishDrag()
    return
  }
  updateFromClientX(e.clientX, true)
}

function onWindowPointerUp(e: PointerEvent): void {
  if (activePointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== activePointerId) return
  if (touchAxisLock === 'pending') {
    // Stationary tap (<8px move) -> snap cleanly to tapped value
    touchAxisLock = 'none'
    activePointerId = null
    cleanupListeners()
    if (e.type === 'pointerup') {
      if (isAndroidNative() || isAndroidTouchMode.value) {
        void triggerMobileHaptic('light')
      }
      updateFromClientX(touchDownX, false)
      targetNorm.value = valueToNorm(props.modelValue)
      emit('commit', snapValue(normToValue(displayNorm.value)))
      wakeLoop()
    }
    return
  }
  if (!isDragging.value) return
  finishDrag()
}

function finishDrag(): void {
  touchAxisLock = 'none'
  if (!isDragging.value) {
    activePointerId = null
    cleanupListeners()
    return
  }
  isDragging.value = false
  activePointerId = null
  cleanupListeners()
  const committed = snapValue(normToValue(displayNorm.value))
  // Snap display norm cleanly to quantized value with spring settle
  targetNorm.value = valueToNorm(committed)
  emit('commit', committed)
  if (isAndroidNative() || isAndroidTouchMode.value) {
    void triggerMobileHaptic('light')
  }
  wakeLoop()
}

function selectPreset(val: number): void {
  const next = snapValue(val)
  emit('update:modelValue', next)
  emit('commit', next)
  targetNorm.value = valueToNorm(next)
  maybeFeedback(next, true)
  wakeLoop()
}

function onSliderKeydown(e: KeyboardEvent): void {
  let delta = 0
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = props.step
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -props.step
  else if (e.key === 'Home') {
    e.preventDefault()
    selectPreset(props.min)
    return
  } else if (e.key === 'End') {
    e.preventDefault()
    selectPreset(props.max)
    return
  }
  if (delta !== 0) {
    e.preventDefault()
    selectPreset(props.modelValue + delta)
  }
}

// Rolling Odometer digit slots (matches reference video's vertical number drum!)
const formattedChars = computed(() => {
  const text = `${props.modelValue.toFixed(props.decimals)}${props.unit}`
  return text.split('').map((ch, idx) => ({
    key: `ch-${idx}-${text.length}`,
    ch,
    digit: ch >= '0' && ch <= '9' ? Number(ch) : null
  }))
})

const DIGITS_0_TO_9 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

// Exact optical projection inside the 64x36 magnified Liquid Glass capsule
const glassClamped = computed(() => clamp(glassProgress.value, 0, 1))
const thumbWidthPx = computed(() => 38 + (64 - 38) * glassProgress.value)
const thumbHeightPx = computed(() => 22 + (36 - 22) * glassProgress.value)

const thumbStyle = computed(() => {
  const p = clamp(displayNorm.value, 0, 1)
  const w = Math.max(32, thumbWidthPx.value)
  const h = Math.max(18, thumbHeightPx.value)
  return {
    left: `calc(19px + (100% - 38px) * ${p.toFixed(5)})`,
    width: `${w.toFixed(2)}px`,
    height: `${h.toFixed(2)}px`,
    transform: `translate3d(-50%, -50%, 0) scale(${stretchX.value.toFixed(4)}, ${stretchY.value.toFixed(4)})`
  }
})

const activeFillStyle = computed(() => {
  const p = clamp(displayNorm.value, 0, 1)
  return {
    width: p <= 0.001 ? '0px' : `calc(19px + (100% - 38px) * ${p.toFixed(5)})`
  }
})

// Magnified interior track & curved bezel refraction meniscus geometry (SVG 64x36 space)
const lensOptics = computed(() => {
  const p = clamp(displayNorm.value, 0, 1)
  const w = Math.max(80, trackWidthPx.value)
  const halfIdle = 19
  const cx = halfIdle + p * (w - halfIdle * 2)

  // Local SVG coords (0..64, center = 32)
  const localTrackStart = 32 - cx
  const localTrackEnd = 32 + (w - cx)

  // Clipped track bounds inside lens
  const grayX1 = clamp(localTrackStart, -6, 64)
  const grayX2 = clamp(localTrackEnd, 0, 70)
  const grayW = Math.max(0, grayX2 - grayX1)

  // Magnified active accent fill inside lens (extends cleanly through center with rounded cap)
  const blueEnd = p <= 0.005 ? localTrackStart : clamp(32 + (p - 0.5) * 16, localTrackStart, Math.min(54, localTrackEnd))
  const blueX1 = clamp(localTrackStart, -6, 64)
  const blueW = p <= 0.005 ? 0 : Math.max(0, blueEnd - blueX1)

  // Signature iOS 26 curved left bezel refraction crescent when colored track enters the left lens wall!
  const leftBlueMeniscus =
    p <= 0.01 ? 0 : clamp((10 - localTrackStart) / 14, 0, 1) * clamp((blueEnd - 4) / 10, 0, 1)
  const rightGrayMeniscus = clamp((localTrackEnd - 54) / 12, 0, 1)

  return {
    grayX1,
    grayW,
    blueX1,
    blueW,
    leftBlueMeniscus,
    rightGrayMeniscus
  }
})

function isPresetSelected(sp: number): boolean {
  return Math.abs(props.modelValue - sp) < Math.max(0.03, props.step * 0.45)
}

function presetTickStyle(spVal: number) {
  const base = isPresetSelected(spVal)
    ? { color: 'var(--accent)', fontWeight: 700 }
    : { color: 'var(--text-muted)', fontWeight: 500 }
  if (!props.alignTicks) return base
  const p = clamp(valueToNorm(spVal), 0, 1)
  return {
    ...base,
    left: `calc(19px + (100% - 38px) * ${p.toFixed(5)})`,
    transform: 'translateX(-50%)'
  }
}

const cardSheenStyle = computed(() => ({
  '--cb-lg-sheen-x': `${(displayNorm.value * 100).toFixed(1)}%`
}))

onMounted(() => {
  measureTrack()
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    resizeObserver = new ResizeObserver(() => measureTrack())
    resizeObserver.observe(trackRef.value)
  }
})

onBeforeUnmount(() => {
  cleanupListeners()
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <div
    :data-testid="testId"
    class="cb-lg-slider-card relative overflow-hidden rounded-2xl px-3.5 transition-[border-color,box-shadow] duration-200"
    :class="[compact ? 'py-2.5' : 'py-3', isDragging ? 'is-card-active' : '']"
    :style="cardSheenStyle"
  >
    <!-- Top Liquid Glass Rim Specular Highlight Tracking Slider Thumb -->
    <div aria-hidden="true" class="cb-lg-card-specular pointer-events-none absolute inset-0 rounded-2xl" />

    <!-- Header Row: Label + Rolling Odometer Value -->
    <div class="relative z-10 mb-1 flex items-center justify-between gap-2">
      <span class="text-[12.5px] font-semibold tracking-tight" style="color: var(--text-primary)">
        {{ label }}
      </span>
      <div
        :data-testid="valueTestId"
        class="cb-odometer-readout inline-flex items-center font-mono text-[13px] font-semibold tabular-nums"
        style="color: var(--text-secondary)"
      >
        <template v-for="item in formattedChars" :key="item.key">
          <span v-if="item.digit !== null" class="cb-odometer-slot">
            <span
              class="cb-odometer-strip"
              :style="{ transform: `translate3d(0, ${-item.digit * 10}%, 0)` }"
            >
              <span v-for="d in DIGITS_0_TO_9" :key="d" class="cb-odometer-digit">{{ d }}</span>
            </span>
          </span>
          <span v-else class="leading-none">{{ item.ch }}</span>
        </template>
        <span v-if="readoutSuffix" class="ml-0.5 text-[11.5px] font-medium opacity-75">{{ readoutSuffix }}</span>
      </div>
    </div>

    <!-- Slider Track Row: Left Icon · Liquid Glass Track & Lens · Right Icon -->
    <div class="relative z-10 flex items-center gap-2.5">
      <!-- Left Min Icon (Speed Dial or Small A) -->
      <button
        type="button"
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90"
        :style="{ color: displayNorm < 0.25 ? 'var(--accent)' : 'var(--text-muted)' }"
        :title="`${min}${unit}`"
        @click="selectPreset(min)"
      >
        <span v-if="iconVariant === 'font'" class="font-sans text-[12px] font-bold leading-none">A</span>
        <svg v-else viewBox="0 0 24 24" class="h-[17px] w-[17px]" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 19a7 7 0 1 1 7-7c0 2.6-1.4 4.8-3.6 6" />
          <path d="M12 12l-3-2.2" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      </button>

      <!-- Interactive Liquid Glass Slider Track (pan-y preserves smooth vertical scrolling on Android) -->
      <div
        ref="trackRef"
        role="slider"
        tabindex="0"
        data-testid="liquid-glass-slider-track"
        :aria-label="label"
        :aria-valuemin="min"
        :aria-valuemax="max"
        :aria-valuenow="modelValue"
        :data-dragging="isDragging ? 'true' : 'false'"
        class="relative flex h-10 flex-1 touch-pan-y select-none items-center outline-none"
        :class="isDragging ? 'cursor-grabbing' : 'cursor-grab'"
        @pointerdown="onTrackPointerDown"
        @pointerenter="isHovered = true"
        @pointerleave="isHovered = false"
        @keydown="onSliderKeydown"
      >
        <!-- Outer Pill Track Groove -->
        <div class="cb-lg-slider-groove relative h-[8px] w-full overflow-hidden rounded-full">
          <!-- Active Accent Fill -->
          <div
            class="absolute inset-y-0 left-0 rounded-full"
            :style="{
              ...activeFillStyle,
              background: 'var(--accent)'
            }"
          />
        </div>

        <!-- Morphing Thumb: Solid White Pill (Idle) <-> Inflated Crystal Liquid Glass Lens (Dragging) -->
        <div
          data-testid="liquid-glass-slider-thumb"
          class="cb-lg-slider-thumb pointer-events-none absolute top-1/2 overflow-hidden rounded-full will-change-transform"
          :class="{ 'is-glass-active': isDragging || glassClamped > 0.04, 'is-hovered': isHovered && !isDragging }"
          :style="thumbStyle"
        >
          <!-- Layer A: Idle Solid Luminous White Capsule -->
          <div
            aria-hidden="true"
            class="cb-lg-thumb-idle absolute inset-0 rounded-full"
            :style="{ opacity: (1 - glassClamped * 0.96).toFixed(3) }"
          />

          <!-- Layer B: Active Crystal Liquid Glass Optical Lens (Zero backdrop-filter) -->
          <div
            aria-hidden="true"
            class="cb-lg-thumb-glass absolute inset-0 overflow-hidden rounded-full"
            :style="{ opacity: glassClamped.toFixed(3) }"
          >
            <!-- Magnified Track & Curved Bezel Meniscus Refraction SVG -->
            <svg viewBox="0 0 64 36" class="h-full w-full" preserveAspectRatio="none">
              <defs>
                <!-- Left Curved Bezel Accent Refraction Gradient -->
                <linearGradient id="cb-lg-bezel-left" x1="0%" y1="50%" x2="100%" y2="50%">
                  <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.96" />
                  <stop offset="55%" stop-color="var(--accent)" stop-opacity="0.58" />
                  <stop offset="100%" stop-color="var(--accent)" stop-opacity="0" />
                </linearGradient>
                <!-- Magnified Track Soft Glass Diffusion Gradient -->
                <linearGradient id="cb-lg-track-blue" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.95" />
                  <stop offset="82%" stop-color="var(--accent)" stop-opacity="0.82" />
                  <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.72" />
                </linearGradient>
                <!-- Top Specular Glass Reflection Arc -->
                <linearGradient id="cb-lg-top-sheen" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.72" />
                  <stop offset="45%" stop-color="#FFFFFF" stop-opacity="0.14" />
                  <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
                </linearGradient>
              </defs>

              <!-- Magnified Gray Track Segment passing through the glass (10.5px vs 8px outer = 1.3x lens zoom) -->
              <rect
                v-if="lensOptics.grayW > 0"
                :x="lensOptics.grayX1"
                y="12.75"
                :width="lensOptics.grayW"
                height="10.5"
                rx="5.25"
                class="cb-lg-inner-gray"
              />

              <!-- Magnified Active Accent Bar passing through the glass -->
              <rect
                v-if="lensOptics.blueW > 0"
                :x="lensOptics.blueX1"
                y="12.75"
                :width="lensOptics.blueW"
                height="10.5"
                rx="5.25"
                fill="url(#cb-lg-track-blue)"
              />

              <!-- Signature Curved Left Bezel Meniscus Flare (blue bends vertically along curved glass wall!) -->
              <path
                v-if="lensOptics.leftBlueMeniscus > 0.01"
                d="M 15.5 1.8 C 4.5 4.4, 0.8 11.2, 0.8 18 C 0.8 24.8, 4.5 31.6, 15.5 34.2 C 8.4 29.4, 6.2 23.8, 6.2 18 C 6.2 12.2, 8.4 6.6, 15.5 1.8 Z"
                fill="url(#cb-lg-bezel-left)"
                :opacity="lensOptics.leftBlueMeniscus.toFixed(3)"
              />

              <!-- Subtle Right Curved Bezel Frosted Rim where gray track exits -->
              <path
                v-if="lensOptics.rightGrayMeniscus > 0.01"
                d="M 48.5 1.8 C 59.5 4.4, 63.2 11.2, 63.2 18 C 63.2 24.8, 59.5 31.6, 48.5 34.2 C 55.6 29.4, 57.8 23.8, 57.8 18 C 57.8 12.2, 55.6 6.6, 48.5 1.8 Z"
                class="cb-lg-inner-right-meniscus"
                :opacity="(lensOptics.rightGrayMeniscus * 0.48).toFixed(3)"
              />

              <!-- Crisp Upper Convex Crystal Specular Highlight -->
              <rect x="3" y="1.5" width="58" height="14" rx="7" fill="url(#cb-lg-top-sheen)" />
            </svg>
          </div>
        </div>
      </div>

      <!-- Right Max Icon (Lightning Bolt or Large A) -->
      <button
        type="button"
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90"
        :style="{ color: displayNorm > 0.75 ? 'var(--accent)' : 'var(--text-muted)' }"
        :title="`${max}${unit}`"
        @click="selectPreset(max)"
      >
        <span v-if="iconVariant === 'font'" class="font-sans text-[17px] font-bold leading-none">A</span>
        <svg v-else viewBox="0 0 24 24" class="h-[17px] w-[17px]" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M13 2L4.5 13.5H12L11 22L19.5 10.5H12L13 2Z" />
        </svg>
      </button>
    </div>

    <!-- Subtle One-Tap Preset Ticks -->
    <div
      v-if="normalizedPresets.length > 0"
      class="relative z-10 mt-0.5"
      :class="alignTicks ? 'mx-[34px] h-5' : 'flex flex-wrap items-center justify-between gap-1 px-6'"
    >
      <button
        v-for="sp in normalizedPresets"
        :key="sp.value"
        type="button"
        :data-testid="presetTestIdPrefix ? `${presetTestIdPrefix}${sp.value}` : undefined"
        class="cursor-pointer whitespace-nowrap rounded-md py-0.5 font-mono text-[10.5px] tabular-nums transition-colors"
        :class="alignTicks ? 'absolute top-0 px-1' : 'px-1.5'"
        :style="presetTickStyle(sp.value)"
        @click="selectPreset(sp.value)"
      >
        {{ sp.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Transparent Liquid Glass Card Shell (Zero backdrop-filter, lets live water glass shine through) */
.cb-lg-slider-card {
  background: linear-gradient(
    158deg,
    rgba(255, 255, 255, 0.085) 0%,
    rgba(255, 255, 255, 0.025) 48%,
    rgba(255, 255, 255, 0.055) 100%
  );
  border: 1px solid color-mix(in srgb, var(--border-strong) 65%, rgba(255, 255, 255, 0.22));
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.28),
    inset 1px 0 0 rgba(255, 255, 255, 0.1),
    inset 0 -1px 0 rgba(255, 255, 255, 0.08),
    0 12px 28px -16px rgba(0, 0, 0, 0.56);
}

.cb-lg-slider-card.is-card-active {
  border-color: color-mix(in srgb, var(--accent) 56%, rgba(255, 255, 255, 0.34));
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.42),
    inset 0 -1px 0 color-mix(in srgb, var(--accent) 26%, transparent),
    0 0 22px -8px color-mix(in srgb, var(--accent) 48%, transparent),
    0 14px 30px -16px rgba(0, 0, 0, 0.6);
}

.cb-lg-card-specular {
  background: radial-gradient(
    180px 70px at var(--cb-lg-sheen-x, 50%) 0%,
    color-mix(in srgb, var(--accent) 18%, rgba(255, 255, 255, 0.16)) 0%,
    transparent 74%
  );
  opacity: 0.72;
  transition: opacity 180ms ease;
}

.cb-lg-slider-card.is-card-active .cb-lg-card-specular {
  opacity: 1;
}

:global(html[data-theme-mode='light']) .cb-lg-slider-card {
  background: linear-gradient(
    158deg,
    rgba(255, 255, 255, 0.72) 0%,
    rgba(255, 255, 255, 0.44) 52%,
    rgba(255, 255, 255, 0.6) 100%
  );
  border-color: rgba(15, 23, 42, 0.11);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.96),
    inset 1px 0 0 rgba(255, 255, 255, 0.7),
    inset 0 -1px 0 rgba(15, 23, 42, 0.04),
    0 10px 24px -14px rgba(15, 23, 42, 0.18);
}

:global(html[data-theme-mode='light']) .cb-lg-slider-card.is-card-active {
  border-color: color-mix(in srgb, var(--accent) 48%, rgba(15, 23, 42, 0.14));
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.98),
    0 0 20px -8px color-mix(in srgb, var(--accent) 36%, transparent),
    0 12px 26px -14px rgba(15, 23, 42, 0.22);
}

/* Rolling Odometer Number Readout */
.cb-odometer-readout {
  height: 1.25em;
  line-height: 1.25em;
}

.cb-odometer-slot {
  display: inline-block;
  height: 1.25em;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%);
}

.cb-odometer-strip {
  display: flex;
  flex-direction: column;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.cb-odometer-digit {
  height: 1.25em;
  line-height: 1.25em;
  text-align: center;
}

/* Outer Pill Track Groove */
.cb-lg-slider-groove {
  background: rgba(148, 163, 184, 0.24);
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.22);
}

:global(html[data-theme-mode='light']) .cb-lg-slider-groove {
  background: rgba(15, 23, 42, 0.14);
  box-shadow: inset 0 1px 1.5px rgba(15, 23, 42, 0.08);
}

/* Morphing Thumb Outer Shadow & Bezel */
.cb-lg-slider-thumb {
  box-shadow:
    0 2px 8px rgba(0, 0, 0, 0.28),
    0 0 0 0.5px rgba(255, 255, 255, 0.18);
  transition: box-shadow 180ms ease;
}

.cb-lg-slider-thumb.is-hovered {
  box-shadow:
    0 4px 12px rgba(0, 0, 0, 0.32),
    0 0 0 1px color-mix(in srgb, var(--accent) 45%, rgba(255, 255, 255, 0.35));
}

.cb-lg-slider-thumb.is-glass-active {
  box-shadow:
    0 12px 24px -6px rgba(0, 0, 0, 0.36),
    0 3px 10px -2px rgba(0, 0, 0, 0.2),
    0 0 0 1px rgba(255, 255, 255, 0.42);
}

:global(html[data-theme-mode='light']) .cb-lg-slider-thumb {
  box-shadow:
    0 2px 7px rgba(15, 23, 42, 0.16),
    0 0 0 0.5px rgba(15, 23, 42, 0.07);
}

:global(html[data-theme-mode='light']) .cb-lg-slider-thumb.is-glass-active {
  box-shadow:
    0 12px 24px -6px rgba(15, 23, 42, 0.22),
    0 3px 8px -2px rgba(15, 23, 42, 0.1),
    0 0 0 1px rgba(255, 255, 255, 0.88);
}

/* Idle Solid White Pill */
.cb-lg-thumb-idle {
  background: linear-gradient(180deg, #ffffff 0%, #eef2f7 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95);
}

/* Active Crystal Liquid Glass Lens Interior */
.cb-lg-thumb-glass {
  background: radial-gradient(
    130% 110% at 50% 15%,
    rgba(255, 255, 255, 0.22) 0%,
    rgba(15, 23, 42, 0.42) 58%,
    rgba(255, 255, 255, 0.14) 100%
  );
  box-shadow:
    inset 0 1.5px 1.5px rgba(255, 255, 255, 0.56),
    inset 0 -2px 4px rgba(255, 255, 255, 0.24),
    inset 1.5px 0 3px rgba(255, 255, 255, 0.24),
    inset -1.5px 0 3px rgba(255, 255, 255, 0.24);
}

:global(html[data-theme-mode='light']) .cb-lg-thumb-glass {
  background: radial-gradient(
    130% 110% at 50% 15%,
    rgba(255, 255, 255, 0.96) 0%,
    rgba(244, 246, 250, 0.9) 58%,
    rgba(255, 255, 255, 0.95) 100%
  );
  box-shadow:
    inset 0 2px 2px rgba(255, 255, 255, 0.98),
    inset 0 -2px 4px rgba(255, 255, 255, 0.85),
    inset 1.5px 0 3px rgba(15, 23, 42, 0.08),
    inset -1.5px 0 3px rgba(15, 23, 42, 0.08);
}

.cb-lg-inner-gray {
  fill: rgba(148, 163, 184, 0.3);
}

:global(html[data-theme-mode='light']) .cb-lg-inner-gray {
  fill: rgba(15, 23, 42, 0.15);
}

.cb-lg-inner-right-meniscus {
  fill: rgba(148, 163, 184, 0.45);
}

:global(html[data-theme-mode='light']) .cb-lg-inner-right-meniscus {
  fill: rgba(15, 23, 42, 0.16);
}
</style>
