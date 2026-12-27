<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'

const shadowFilterId = `cb-gravity-card-shadow-${Math.random().toString(36).slice(2, 9)}`

export interface GravityFontPreset {
  value: number
  label: string
}

export interface GravityFontTier {
  maxRatio: number
  label: string
  weight: number
}

const props = withDefaults(
  defineProps<{
    modelValue: number
    min: number
    max: number
    step?: number
    label: string
    unit?: string
    decimals?: number
    readoutSuffix?: string
    presets?: readonly GravityFontPreset[]
    tiers?: readonly GravityFontTier[]
    testId?: string
    valueTestId?: string
    presetTestIdPrefix?: string
    compact?: boolean
    disabled?: boolean
  }>(),
  {
    step: 1,
    unit: 'px',
    decimals: 0,
    readoutSuffix: '',
    presets: () => [],
    tiers: () => [
      { maxRatio: 0.14, label: 'Thin', weight: 200 },
      { maxRatio: 0.34, label: 'Light', weight: 300 },
      { maxRatio: 0.56, label: 'Regular', weight: 400 },
      { maxRatio: 0.78, label: 'Bold', weight: 700 },
      { maxRatio: 0.96, label: 'Black', weight: 900 },
      { maxRatio: 1.01, label: 'Too big', weight: 900 }
    ],
    testId: undefined,
    valueTestId: undefined,
    presetTestIdPrefix: undefined,
    compact: false,
    disabled: false
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: number]
  commit: [value: number]
}>()

// Layout geometry constants (real CSS pixels)
const CARD_PAD_X = 24
const CARD_BASE_H = 146
const CARD_RADIUS = 18
const TRACK_BASE_Y = 122
const POUCH_DROP_MAX = 64
const TRACK_SAG_MAX = 31
const CARD_SAG_MAX = 30
const DOT_COUNT = 7
const DOT_INSET = 0.055

const cardHostRef = ref<HTMLDivElement | null>(null)
const trackRef = ref<HTMLDivElement | null>(null)
const cardWidth = ref(360)

const dragging = ref(false)
const touchPending = ref(false)
const activePointerId = ref<number | null>(null)
const activePointerType = ref<string>('mouse')
const touchStartX = ref(0)
const touchStartY = ref(0)
const dragRatio = ref<number | null>(null)
const lastEmitted = ref<number>(props.modelValue)

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

function snapValue(raw: number): number {
  const clamped = clamp(raw, props.min, props.max)
  const step = props.step > 0 ? props.step : 1
  const snapped = Math.round((clamped - props.min) / step) * step + props.min
  const fixed = Number(snapped.toFixed(6))
  return clamp(fixed, props.min, props.max)
}

function valueToRatio(v: number): number {
  const span = props.max - props.min
  if (span <= 0) return 0
  return clamp((v - props.min) / span, 0, 1)
}

function ratioToValue(ratio: number): number {
  return snapValue(props.min + clamp(ratio, 0, 1) * (props.max - props.min))
}

const logicalRatio = computed<number>(() => {
  if (dragging.value && dragRatio.value !== null) {
    return dragRatio.value
  }
  return valueToRatio(props.modelValue)
})

const isOverloaded = computed<boolean>(() => {
  if (dragging.value && dragRatio.value !== null) {
    return dragRatio.value >= 0.985 || ratioToValue(dragRatio.value) >= props.max
  }
  return props.modelValue >= props.max
})

// Spring-animated physical state
interface SpringVar {
  x: number
  v: number
}

const initialRatio = valueToRatio(props.modelValue)
const initialOverloaded = props.modelValue >= props.max

const springs = reactive<{
  pos: SpringVar
  trackSag: SpringVar
  cardSag: SpringVar
  letterDrop: SpringVar
  pouchMorph: SpringVar
}>({
  pos: { x: initialRatio, v: 0 },
  trackSag: { x: initialOverloaded ? 0 : computeTargetTrackSag(initialRatio), v: 0 },
  cardSag: { x: initialOverloaded ? 0 : computeTargetCardSag(initialRatio), v: 0 },
  letterDrop: { x: initialOverloaded ? POUCH_DROP_MAX : 0, v: 0 },
  pouchMorph: { x: initialOverloaded ? 1 : 0, v: 0 }
})

function computeTargetTrackSag(r: number): number {
  return TRACK_SAG_MAX * Math.pow(clamp(r, 0, 1), 1.55)
}

function computeTargetCardSag(r: number): number {
  return CARD_SAG_MAX * Math.pow(clamp(r, 0, 1), 1.55)
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

let rafId: number | null = null
let lastFrameTs = 0

function getTargets() {
  const r = logicalRatio.value
  const overloaded = isOverloaded.value
  return {
    pos: r,
    // When overloaded, "a" falls off the track so the relieved track springs straight back up to 0!
    trackSag: overloaded ? 0 : computeTargetTrackSag(r),
    cardSag: overloaded ? 0 : computeTargetCardSag(r),
    letterDrop: overloaded ? POUCH_DROP_MAX : 0,
    pouchMorph: overloaded ? 1 : 0
  }
}

function stepSpring(s: SpringVar, target: number, k: number, c: number, dt: number): boolean {
  const force = (target - s.x) * k - s.v * c
  s.v += force * dt
  s.x += s.v * dt
  return Math.abs(target - s.x) > 0.002 || Math.abs(s.v) > 0.002
}

function runSpringFrame(ts: number) {
  if (!lastFrameTs) lastFrameTs = ts
  const rawDt = (ts - lastFrameTs) / 1000
  lastFrameTs = ts
  const dt = Math.min(0.032, Math.max(0.004, rawDt))
  const subDt = dt * 0.5
  const targets = getTargets()

  let active = false
  for (let i = 0; i < 2; i++) {
    // While actively dragging, keep horizontal tracking ultra-tight; on click/preset, spring smoothly
    if (dragging.value && dragRatio.value !== null) {
      springs.pos.x = targets.pos
      springs.pos.v = 0
    } else {
      active = stepSpring(springs.pos, targets.pos, 320, 28, subDt) || active
    }
    // Slightly under-damped springs for playful rebound when track snaps back & letter drops into pouch
    active = stepSpring(springs.trackSag, targets.trackSag, 290, 17, subDt) || active
    active = stepSpring(springs.cardSag, targets.cardSag, 230, 19, subDt) || active
    active = stepSpring(springs.letterDrop, targets.letterDrop, 210, 15.5, subDt) || active
    active = stepSpring(springs.pouchMorph, targets.pouchMorph, 195, 16.5, subDt) || active
  }

  if (active) {
    rafId = requestAnimationFrame(runSpringFrame)
  } else {
    springs.pos.x = targets.pos
    springs.pos.v = 0
    springs.trackSag.x = targets.trackSag
    springs.trackSag.v = 0
    springs.cardSag.x = targets.cardSag
    springs.cardSag.v = 0
    springs.letterDrop.x = targets.letterDrop
    springs.letterDrop.v = 0
    springs.pouchMorph.x = targets.pouchMorph
    springs.pouchMorph.v = 0
    rafId = null
    lastFrameTs = 0
  }
}

function kickSprings() {
  const targets = getTargets()
  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    springs.pos.x = targets.pos
    springs.pos.v = 0
    springs.trackSag.x = targets.trackSag
    springs.trackSag.v = 0
    springs.cardSag.x = targets.cardSag
    springs.cardSag.v = 0
    springs.letterDrop.x = targets.letterDrop
    springs.letterDrop.v = 0
    springs.pouchMorph.x = targets.pouchMorph
    springs.pouchMorph.v = 0
    return
  }
  if (rafId === null) {
    lastFrameTs = 0
    rafId = requestAnimationFrame(runSpringFrame)
  }
}

watch([logicalRatio, isOverloaded], () => {
  kickSprings()
})

watch(
  () => props.modelValue,
  (val) => {
    lastEmitted.value = val
    if (!dragging.value) {
      kickSprings()
    }
  }
)

// Visual tier name & weight for header
const activeTier = computed<GravityFontTier>(() => {
  const r = clamp(springs.pos.x, 0, 1)
  if (isOverloaded.value) {
    return props.tiers[props.tiers.length - 1] ?? { maxRatio: 1, label: 'Too big', weight: 900 }
  }
  for (let i = 0; i < props.tiers.length - 1; i++) {
    if (r <= props.tiers[i].maxRatio) {
      return props.tiers[i]
    }
  }
  return props.tiers[Math.max(0, props.tiers.length - 2)] ?? { maxRatio: 1, label: 'Black', weight: 900 }
})

const formattedValue = computed(() => {
  const displayVal = dragging.value && dragRatio.value !== null ? ratioToValue(dragRatio.value) : props.modelValue
  const fixed = props.decimals > 0 ? displayVal.toFixed(props.decimals) : String(Math.round(displayVal))
  return `${fixed}${props.unit}${props.readoutSuffix}`
})

// Dynamic SVG geometry
const trackX0 = computed(() => CARD_PAD_X)
const trackX1 = computed(() => Math.max(CARD_PAD_X + 120, cardWidth.value - CARD_PAD_X))
const trackSpan = computed(() => trackX1.value - trackX0.value)

function trackDeflectionAt(u: number, loadU: number, sag: number): number {
  if (Math.abs(sag) < 0.01) return 0
  const clampedU = clamp(u, 0, 1)
  const cantilever = Math.pow(clampedU, 1.85)
  const localDip = Math.exp(-Math.pow((clampedU - loadU) / 0.34, 2)) * Math.min(1, clampedU * 2.4)
  return sag * (0.76 * cantilever + 0.28 * localDip)
}

function trackYAt(u: number): number {
  const loadU = clamp(0.06 + springs.pos.x * 0.88, 0.06, 0.94)
  return TRACK_BASE_Y + trackDeflectionAt(u, loadU, springs.trackSag.x)
}

function buildTrackPath(endU: number): string {
  const steps = 28
  const clampedEnd = clamp(endU, 0.01, 1)
  const parts: string[] = []
  for (let i = 0; i <= steps; i++) {
    const u = (clampedEnd * i) / steps
    const x = trackX0.value + u * trackSpan.value
    const y = trackYAt(u)
    parts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  return parts.join(' ')
}

const fillEndU = computed(() => {
  const p = clamp(springs.pos.x, 0, 1)
  return clamp(0.085 + p * 0.915, 0.085, 1)
})

const bgTrackPath = computed(() => buildTrackPath(1))
const activeTrackPath = computed(() => buildTrackPath(fillEndU.value))

const trackDots = computed(() => {
  const dots: Array<{ x: number; y: number; active: boolean }> = []
  const usable = 1 - DOT_INSET * 2
  for (let i = 0; i < DOT_COUNT; i++) {
    const u = DOT_INSET + (usable * i) / (DOT_COUNT - 1)
    dots.push({
      x: trackX0.value + u * trackSpan.value,
      y: trackYAt(u),
      active: u <= fillEndU.value + 0.008
    })
  }
  return dots
})

// Dynamic elastic card outline path
const totalBottomExtend = computed(() => {
  const sagPart = Math.max(0, springs.cardSag.x)
  const pouchPart = Math.max(0, springs.pouchMorph.x) * POUCH_DROP_MAX
  return Math.max(sagPart, pouchPart, sagPart * (1 - clamp(springs.pouchMorph.x, 0, 1)) + pouchPart)
})

const svgHeight = computed(() => {
  return Math.ceil(CARD_BASE_H + Math.max(0, totalBottomExtend.value) + 12)
})

const cardPath = computed(() => {
  const W = cardWidth.value
  const H0 = CARD_BASE_H
  const R = CARD_RADIUS
  const morph = clamp(springs.pouchMorph.x, 0, 1.15)
  const morphClamped = clamp(morph, 0, 1)
  const rightBottomY = H0 + totalBottomExtend.value

  // Flat cradle floor under the fallen "a" widens smoothly when pouchMorph -> 1
  const pouchFloorWidth = 48 * morphClamped
  const pouchFloorLeftX = Math.max(R + 88, W - R - pouchFloorWidth)
  const leftFlatEndX = Math.min(pouchFloorLeftX - 40, R + 54 * (1 - 0.12 * morphClamped))
  const dx = Math.max(24, pouchFloorLeftX - leftFlatEndX)

  const cp1x = pouchFloorLeftX - dx * (0.42 + 0.1 * morphClamped)
  const cp1y = rightBottomY
  const cp2x = leftFlatEndX + dx * (0.48 + 0.12 * morphClamped)
  const cp2y = H0

  return [
    `M 0 ${R}`,
    `Q 0 0 ${R} 0`,
    `L ${W - R} 0`,
    `Q ${W} 0 ${W} ${R}`,
    `L ${W} ${(rightBottomY - R).toFixed(2)}`,
    `Q ${W} ${rightBottomY.toFixed(2)} ${(W - R).toFixed(2)} ${rightBottomY.toFixed(2)}`,
    `L ${pouchFloorLeftX.toFixed(2)} ${rightBottomY.toFixed(2)}`,
    `C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${leftFlatEndX.toFixed(2)} ${H0}`,
    `L ${R} ${H0}`,
    `Q 0 ${H0} 0 ${H0 - R}`,
    'Z'
  ].join(' ')
})

// Parametric double-story lowercase "a" glyph (continuous hairline -> ultra-black at 60fps!)
const letterMetrics = computed(() => {
  const p = clamp(springs.pos.x, 0, 1)
  const morph = clamp(springs.pouchMorph.x, 0, 1)
  const loadU = clamp(0.06 + p * 0.88, 0.06, 0.94)

  // Center X of the letter along the track (settles neatly into pouch center when dropped)
  const xOnTrack = trackX0.value + loadU * trackSpan.value
  const xInPouch = Math.max(trackX0.value + 40, cardWidth.value - 54)
  const x = xOnTrack * (1 - morph) + xInPouch * morph

  // Baseline Y sits right on top of the bending track, then drops straight into the pouch
  const yTrack = trackYAt(loadU)
  const baselineOnTrack = yTrack - 6.5
  const baselineInPouch = CARD_BASE_H + springs.letterDrop.x - 10
  const baselineY = baselineOnTrack * (1 - morph) + baselineInPouch * morph

  // Local slope tilt while riding the sagging track; levels upright in the pouch
  const eps = 0.025
  const yPrev = trackYAt(clamp(loadU - eps, 0, 1))
  const yNext = trackYAt(clamp(loadU + eps, 0, 1))
  const slopeRad = Math.atan2(yNext - yPrev, 2 * eps * trackSpan.value)
  const tiltDeg = ((slopeRad * 180) / Math.PI) * 0.85 * (1 - morph)

  // Continuous stroke thickness + subtle scale growth as font size increases
  const weightCurve = Math.pow(p, 1.15)
  const strokeWidth = 2.35 + weightCurve * 11.2
  const scale = 0.82 + p * 0.16

  // Optical compensation keeps the inner counter open even at ultra-black weight
  const expand = weightCurve * 2.1
  const crownY = 9.5 - expand * 0.45
  const stemX = 48 + expand * 0.55
  const stemBottomY = 56.5 + strokeWidth * 0.22
  const bellyTopY = 33.4 + expand * 0.18
  const bellyLeftX = 11.8 - expand * 0.85
  const bellyBottomY = 57.2 + expand * 0.52

  const archPath = [
    `M ${(16.5 - expand * 0.3).toFixed(2)} ${(20.2 - expand * 0.25).toFixed(2)}`,
    `C ${(18.8 - expand * 0.2).toFixed(2)} ${(12.4 - expand * 0.3).toFixed(2)}`,
    `${(25.6).toFixed(2)} ${crownY.toFixed(2)}`,
    `${(34.0).toFixed(2)} ${crownY.toFixed(2)}`,
    `C ${(43.2 + expand * 0.35).toFixed(2)} ${crownY.toFixed(2)}`,
    `${stemX.toFixed(2)} ${(15.2).toFixed(2)}`,
    `${stemX.toFixed(2)} ${(25.2).toFixed(2)}`,
    `L ${stemX.toFixed(2)} ${stemBottomY.toFixed(2)}`
  ].join(' ')

  const bellyPath = [
    `M ${stemX.toFixed(2)} ${bellyTopY.toFixed(2)}`,
    `C ${(40.5).toFixed(2)} ${(bellyTopY - 0.6).toFixed(2)}`,
    `${(29.8).toFixed(2)} ${(bellyTopY - 0.4).toFixed(2)}`,
    `${(21.6 - expand * 0.3).toFixed(2)} ${(bellyTopY + 1.4).toFixed(2)}`,
    `C ${(13.8 - expand * 0.7).toFixed(2)} ${(bellyTopY + 3.4).toFixed(2)}`,
    `${bellyLeftX.toFixed(2)} ${(41.6).toFixed(2)}`,
    `${(bellyLeftX + 0.4).toFixed(2)} ${(47.6).toFixed(2)}`,
    `C ${(bellyLeftX + 1.0).toFixed(2)} ${(54.4 + expand * 0.4).toFixed(2)}`,
    `${(19.5 - expand * 0.2).toFixed(2)} ${bellyBottomY.toFixed(2)}`,
    `${(29.4).toFixed(2)} ${(bellyBottomY - 0.3).toFixed(2)}`,
    `C ${(39.0 + expand * 0.2).toFixed(2)} ${(bellyBottomY - 0.8).toFixed(2)}`,
    `${(stemX - 3.2).toFixed(2)} ${(52.6).toFixed(2)}`,
    `${stemX.toFixed(2)} ${(46.8).toFixed(2)}`
  ].join(' ')

  return {
    x,
    baselineY,
    tiltDeg,
    scale,
    strokeWidth,
    archPath,
    bellyPath,
    pouchShadowOpacity: clamp((morph - 0.25) * 0.26, 0, 0.22),
    pouchShadowRx: 20 * scale
  }
})

// Pointer interaction with vertical-scroll touch protection & deferred commit
function clientXToRatio(clientX: number): number {
  const el = trackRef.value
  if (!el) return logicalRatio.value
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return logicalRatio.value
  return clamp((clientX - rect.left) / rect.width, 0, 1)
}

function applyRatio(ratio: number) {
  const clamped = clamp(ratio, 0, 1)
  dragRatio.value = clamped
  const nextVal = ratioToValue(clamped)
  if (nextVal !== lastEmitted.value) {
    lastEmitted.value = nextVal
    emit('update:modelValue', nextVal)
  }
}

function attachWindowListeners() {
  if (typeof window === 'undefined') return
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerCancel)
}

function detachWindowListeners() {
  if (typeof window === 'undefined') return
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerCancel)
}

function onTrackPointerDown(e: PointerEvent) {
  if (props.disabled) return
  if (e.pointerType === 'mouse' && e.button !== 0) return

  activePointerId.value = e.pointerId
  activePointerType.value = e.pointerType || 'mouse'

  if (e.pointerType === 'touch') {
    // Scroll-safe touch guard: wait to distinguish horizontal scrub from vertical scroll
    touchPending.value = true
    touchStartX.value = e.clientX
    touchStartY.value = e.clientY
    attachWindowListeners()
    return
  }

  e.preventDefault()
  dragging.value = true
  touchPending.value = false
  applyRatio(clientXToRatio(e.clientX))
  attachWindowListeners()
}

function onWindowPointerMove(e: PointerEvent) {
  if (activePointerId.value !== null && e.pointerId !== activePointerId.value) return

  if (touchPending.value) {
    const dx = Math.abs(e.clientX - touchStartX.value)
    const dy = Math.abs(e.clientY - touchStartY.value)
    if (dx < 6 && dy < 6) return
    if (dy > dx * 1.15) {
      // User is scrolling vertically — abort slider drag cleanly
      touchPending.value = false
      dragging.value = false
      dragRatio.value = null
      activePointerId.value = null
      detachWindowListeners()
      return
    }
    touchPending.value = false
    dragging.value = true
  }

  if (!dragging.value) return
  applyRatio(clientXToRatio(e.clientX))
}

function finishDrag(e?: PointerEvent, cancelled = false) {
  if (e && activePointerId.value !== null && e.pointerId !== activePointerId.value) return
  const wasDragging = dragging.value
  const wasPendingTap = touchPending.value

  dragging.value = false
  touchPending.value = false
  activePointerId.value = null
  detachWindowListeners()

  if (cancelled) {
    dragRatio.value = null
    kickSprings()
    return
  }

  if (wasPendingTap && e) {
    // Clean short tap on touch without scrolling -> jump & commit
    const tappedVal = ratioToValue(clientXToRatio(e.clientX))
    dragRatio.value = null
    lastEmitted.value = tappedVal
    emit('update:modelValue', tappedVal)
    emit('commit', tappedVal)
    kickSprings()
    return
  }

  if (wasDragging) {
    const finalRatio = e ? clientXToRatio(e.clientX) : dragRatio.value ?? valueToRatio(props.modelValue)
    const finalVal = ratioToValue(finalRatio)
    dragRatio.value = null
    lastEmitted.value = finalVal
    emit('update:modelValue', finalVal)
    emit('commit', finalVal)
    kickSprings()
  }
}

function onWindowPointerUp(e: PointerEvent) {
  finishDrag(e, false)
}

function onWindowPointerCancel(e: PointerEvent) {
  finishDrag(e, true)
}

function onKeyDown(e: KeyboardEvent) {
  if (props.disabled) return
  const step = props.step > 0 ? props.step : 1
  let next: number | null = null
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = snapValue(props.modelValue + step)
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = snapValue(props.modelValue - step)
  else if (e.key === 'Home') next = props.min
  else if (e.key === 'End') next = props.max
  if (next === null) return
  e.preventDefault()
  lastEmitted.value = next
  emit('update:modelValue', next)
  emit('commit', next)
}

function selectPreset(val: number) {
  if (props.disabled) return
  const snapped = snapValue(val)
  lastEmitted.value = snapped
  emit('update:modelValue', snapped)
  emit('commit', snapped)
}

function isPresetActive(presetVal: number): boolean {
  const current = dragging.value && dragRatio.value !== null ? ratioToValue(dragRatio.value) : props.modelValue
  return Math.abs(current - presetVal) < Math.max(0.001, (props.step || 1) * 0.4)
}

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  const host = cardHostRef.value
  if (host) {
    const measured = host.getBoundingClientRect().width
    if (measured > 80) cardWidth.value = Math.round(measured)
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect?.width
        if (w && w > 80) {
          cardWidth.value = Math.round(w)
        }
      })
      resizeObserver.observe(host)
    }
  }
})

onBeforeUnmount(() => {
  detachWindowListeners()
  if (rafId !== null && typeof cancelAnimationFrame === 'function') {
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
    :data-overloaded="isOverloaded ? 'true' : 'false'"
    class="cb-gravity-font-root select-none"
  >
    <!-- Elastic Warm-Paper Card (SVG bottom edge bows under weight and stretches into a pouch at max) -->
    <div
      ref="cardHostRef"
      class="cb-gravity-card-stage relative w-full"
      :style="{ height: `${svgHeight}px` }"
    >
      <svg
        class="cb-gravity-svg block w-full overflow-visible"
        :viewBox="`0 0 ${cardWidth} ${svgHeight}`"
        :width="cardWidth"
        :height="svgHeight"
        aria-hidden="true"
      >
        <defs>
          <filter
            :id="shadowFilterId"
            x="-8%"
            y="-8%"
            width="116%"
            height="124%"
          >
            <feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#000000" flood-opacity="0.16" />
          </filter>
        </defs>

        <!-- Elastic cream card surface -->
        <path
          :d="cardPath"
          class="cb-gravity-card-surface"
          :filter="`url(#${shadowFilterId})`"
        />

        <!-- Inactive light-gray bending track -->
        <path
          :d="bgTrackPath"
          class="cb-gravity-track-bg"
          fill="none"
          stroke-width="7"
          stroke-linecap="round"
        />

        <!-- Active orange-red bending track -->
        <path
          :d="activeTrackPath"
          class="cb-gravity-track-active"
          fill="none"
          stroke-width="7"
          stroke-linecap="round"
        />

        <!-- 7 evenly spaced track dots (white inside orange-red fill, gray outside) -->
        <circle
          v-for="(dot, idx) in trackDots"
          :key="idx"
          :cx="dot.x"
          :cy="dot.y"
          r="1.65"
          :class="dot.active ? 'cb-gravity-dot-active' : 'cb-gravity-dot-idle'"
        />

        <!-- Subtle contact shadow inside the bottom-right pouch when "a" drops -->
        <ellipse
          v-if="letterMetrics.pouchShadowOpacity > 0.005"
          :cx="letterMetrics.x"
          :cy="letterMetrics.baselineY + 3"
          :rx="letterMetrics.pouchShadowRx"
          ry="3.6"
          fill="#161618"
          :opacity="letterMetrics.pouchShadowOpacity"
        />

        <!-- Parametric double-story lowercase "a" handle -->
        <g
          :transform="`translate(${letterMetrics.x.toFixed(2)}, ${letterMetrics.baselineY.toFixed(2)}) rotate(${letterMetrics.tiltDeg.toFixed(2)}) scale(${letterMetrics.scale.toFixed(4)}) translate(-31, -58)`"
          :class="[
            'cb-gravity-letter',
            isOverloaded ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-ew-resize'
          ]"
          style="pointer-events: auto"
          @pointerdown="onTrackPointerDown"
        >
          <!-- Generous invisible hit box for comfortable touch & mouse grabbing -->
          <rect x="-10" y="-6" width="84" height="80" fill="transparent" />
          <path
            :d="letterMetrics.archPath"
            fill="none"
            class="cb-gravity-letter-stroke"
            :stroke-width="letterMetrics.strokeWidth"
            stroke-linecap="butt"
            stroke-linejoin="round"
          />
          <path
            :d="letterMetrics.bellyPath"
            fill="none"
            class="cb-gravity-letter-stroke"
            :stroke-width="letterMetrics.strokeWidth"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </g>
      </svg>

      <!-- Card Header Overlay: Gray Label + Dynamic-Weight Tier Name (left) | Tabular Readout (right) -->
      <div class="pointer-events-none absolute inset-x-0 top-0 flex items-baseline justify-between gap-2 px-5 pt-4">
        <div class="flex min-w-0 items-baseline gap-2">
          <span class="cb-gravity-header-label truncate text-[13px] font-normal tracking-tight">
            {{ label }}
          </span>
          <span
            class="cb-gravity-header-tier shrink-0 text-[13.5px] tracking-tight transition-[font-weight] duration-150"
            :style="{ fontWeight: activeTier.weight }"
          >
            {{ activeTier.label }}
          </span>
        </div>
        <span
          :data-testid="valueTestId"
          class="cb-gravity-header-value shrink-0 font-mono text-[12.5px] tabular-nums"
        >
          {{ formattedValue }}
        </span>
      </div>

      <!-- Accessible Interactive Slider Track Hit Area (covers track + "a" strip, preserves vertical touch scroll) -->
      <div
        ref="trackRef"
        role="slider"
        tabindex="0"
        data-testid="gravity-font-slider-track"
        :aria-label="label"
        :aria-valuemin="min"
        :aria-valuemax="max"
        :aria-valuenow="modelValue"
        :aria-valuetext="`${activeTier.label} ${formattedValue}`"
        class="cb-gravity-hit-track absolute"
        :class="dragging ? 'cursor-grabbing' : isOverloaded ? 'cursor-grab' : 'cursor-ew-resize'"
        :style="{
          left: `${trackX0}px`,
          width: `${trackSpan}px`,
          top: '56px',
          height: `${Math.max(82, svgHeight - 62)}px`,
          touchAction: 'pan-y'
        }"
        @pointerdown="onTrackPointerDown"
        @keydown="onKeyDown"
      />
    </div>

    <!-- Compact Quick Presets Strip -->
    <div
      v-if="presets.length > 0"
      class="mt-2 flex flex-wrap items-center gap-1.5"
    >
      <button
        v-for="preset in presets"
        :key="preset.value"
        type="button"
        :data-testid="presetTestIdPrefix ? `${presetTestIdPrefix}${preset.value}` : undefined"
        class="cb-gravity-preset-chip cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-all active:scale-95"
        :class="isPresetActive(preset.value) ? 'is-active' : ''"
        @click="selectPreset(preset.value)"
      >
        {{ preset.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.cb-gravity-font-root {
  position: relative;
}

.cb-gravity-card-surface {
  fill: #f6f2ea;
  stroke: rgba(255, 255, 255, 0.55);
  stroke-width: 1;
}

:global(html[data-theme-mode='light'] .cb-gravity-card-surface) {
  fill: #f6f1e8;
  stroke: rgba(140, 128, 112, 0.24);
  stroke-width: 1.1;
}

.cb-gravity-track-bg {
  stroke: #ded9cf;
}

.cb-gravity-track-active {
  stroke: #f25525;
}

.cb-gravity-dot-idle {
  fill: #8d877e;
}

.cb-gravity-dot-active {
  fill: #ffffff;
}

.cb-gravity-letter-stroke {
  stroke: #161618;
}

.cb-gravity-header-label {
  color: #7d776f;
}

.cb-gravity-header-tier {
  color: #161618;
}

.cb-gravity-header-value {
  color: #7d776f;
}

.cb-gravity-hit-track {
  background: transparent;
  border-radius: 14px;
}

.cb-gravity-hit-track:focus-visible {
  outline: 2px solid #f25525;
  outline-offset: 2px;
}

.cb-gravity-preset-chip {
  background: var(--bg-surface-muted);
  color: var(--text-secondary);
  border: 1px solid var(--border-subtle);
}

.cb-gravity-preset-chip:hover {
  color: var(--text-primary);
  border-color: color-mix(in srgb, #f25525 45%, var(--border-subtle));
}

.cb-gravity-preset-chip.is-active {
  background: rgba(242, 85, 37, 0.14);
  color: #f25525;
  border-color: rgba(242, 85, 37, 0.52);
  font-weight: 600;
}

:global(html[data-theme-mode='light'] .cb-gravity-preset-chip.is-active) {
  background: rgba(242, 85, 37, 0.12);
  color: #d94114;
  border-color: rgba(217, 65, 20, 0.45);
}
</style>
