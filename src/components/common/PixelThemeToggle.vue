<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    /** true = dark mode (left Moon), false = light mode (right Sun) */
    isDark: boolean
    size?: 'sm' | 'md' | 'lg'
    ariaLabel?: string
    title?: string
    testId?: string
  }>(),
  {
    size: 'sm',
    ariaLabel: '切换深浅主题',
    title: '',
    testId: undefined
  }
)

const emit = defineEmits<{
  (e: 'toggle', event: MouseEvent): void
  (e: 'warm', el: Element | null): void
}>()

// 32 exact 1:1 paired LED matrix pixels (11x11 grid, indices 0..10):
// Moon (dark, left) = 27-dot crescent + 5-dot twinkling stars
// Sun  (light, right) = 16-dot 4x4 core + 16-dot 8-direction rays
interface PixelPair {
  mx: number
  my: number
  ma: number
  sx: number
  sy: number
  sa: number
  swirlX: number
  swirlY: number
  stagger: number
}

const MOON_COORDS: ReadonlyArray<[number, number, number]> = [
  // Crescent upper arc
  [4, 1, 0.92], [5, 1, 0.98],
  [3, 2, 0.98], [4, 2, 1],
  [2, 3, 0.96], [3, 3, 1], [4, 3, 0.95],
  [2, 4, 1], [3, 4, 1], [4, 4, 0.9],
  [2, 5, 1], [3, 5, 1], [4, 5, 0.95],
  [2, 6, 0.98], [3, 6, 1], [4, 6, 1], [5, 6, 0.95],
  [3, 7, 0.98], [4, 7, 1], [5, 7, 1], [6, 7, 0.98], [7, 7, 0.95], [8, 7, 0.88],
  [4, 8, 0.92], [5, 8, 0.98], [6, 8, 0.98], [7, 8, 0.92],
  // Subtle twinkling LED stars top-right of the crescent (matching reference frames 00:00 & 00:06)
  [8, 2, 0.52], [7, 3, 0.42], [8, 3, 0.68], [9, 3, 0.42], [8, 4, 0.52]
]

const SUN_COORDS: ReadonlyArray<[number, number, number]> = [
  // Crisp 4x4 center core
  [4, 4, 1], [5, 4, 1], [6, 4, 1], [7, 4, 1],
  [4, 5, 1], [5, 5, 1], [6, 5, 1], [7, 5, 1],
  [4, 6, 1], [5, 6, 1], [6, 6, 1], [7, 6, 1],
  [4, 7, 1], [5, 7, 1], [6, 7, 1], [7, 7, 1],
  // 8 radiating 2-dot rays (N, S, W, E, NW, NE, SW, SE)
  [5, 1, 0.82], [6, 2, 0.94],
  [5, 9, 0.94], [6, 10, 0.82],
  [1, 5, 0.82], [2, 6, 0.94],
  [9, 5, 0.94], [10, 6, 0.82],
  [2, 2, 0.86], [3, 3, 0.94],
  [9, 2, 0.86], [8, 3, 0.94],
  [2, 9, 0.86], [3, 8, 0.94],
  [9, 9, 0.86], [8, 8, 0.94]
]

// Deterministic organic particle scatter offsets for mid-transition swirl (Frames 00:03 & 00:05)
const PIXEL_PAIRS: readonly PixelPair[] = MOON_COORDS.map(([mx, my, ma], idx) => {
  const [sx, sy, sa] = SUN_COORDS[idx]
  const angle = ((idx * 137.508) % 360) * (Math.PI / 180)
  const rad = 1.35 + ((idx * 19) % 10) * 0.22
  const stagger = ((idx * 7) % 11) * 0.026
  return {
    mx,
    my,
    ma,
    sx,
    sy,
    sa,
    swirlX: Math.cos(angle) * rad,
    swirlY: Math.sin(angle) * rad,
    stagger
  }
})

// morphT: 0 = Dark (Moon, left), 1 = Light (Sun, right)
const morphT = ref(props.isDark ? 0 : 1)
const thumbPos = ref(props.isDark ? 0 : 1)
let thumbVel = 0
let rafId = 0
let lastTs = 0

function wakeLoop() {
  if (rafId || typeof requestAnimationFrame === 'undefined') return
  lastTs = performance.now()
  rafId = requestAnimationFrame(step)
}

function step(now: number) {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000))
  lastTs = now

  const target = props.isDark ? 0 : 1

  // Smooth tactile damped spring for the sliding squircle thumb
  const stiffness = 310
  const damping = 26
  const force = (target - thumbPos.value) * stiffness - thumbVel * damping
  thumbVel += force * dt
  thumbPos.value += thumbVel * dt

  // Slightly looser exponential ease for the pixel scatter -> reassemble morph so the particle cloud reads clearly
  const speed = 1 - Math.exp(-7.8 * dt)
  morphT.value += (target - morphT.value) * speed

  const done =
    Math.abs(target - morphT.value) < 0.002 &&
    Math.abs(target - thumbPos.value) < 0.002 &&
    Math.abs(thumbVel) < 0.008

  if (done) {
    morphT.value = target
    thumbPos.value = target
    thumbVel = 0
    rafId = 0
  } else {
    rafId = requestAnimationFrame(step)
  }
}

watch(
  () => props.isDark,
  () => {
    wakeLoop()
  }
)

onBeforeUnmount(() => {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
})

const SIZE_METRICS = {
  sm: { trackW: 48, trackH: 26, pad: 2, radius: 9, thumbRadius: 7 },
  md: { trackW: 54, trackH: 30, pad: 2.5, radius: 10.5, thumbRadius: 8 },
  lg: { trackW: 66, trackH: 36, pad: 3, radius: 13, thumbRadius: 10 }
} as const

const dims = computed(() => SIZE_METRICS[props.size])
const thumbSize = computed(() => dims.value.trackH - dims.value.pad * 2)
const travelDist = computed(() => dims.value.trackW - dims.value.pad * 2 - thumbSize.value)

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

const renderedPixels = computed(() => {
  const t = morphT.value
  const cell = 1.65 // 11 * 1.65 = 18.15 inside 22x22 viewBox
  const offset = 1.92
  return PIXEL_PAIRS.map((p) => {
    const u = smoothstep(p.stagger, Math.min(1, p.stagger + 0.72), t)
    const scatter = Math.sin(Math.PI * u)
    const gx = p.mx + (p.sx - p.mx) * u + p.swirlX * scatter
    const gy = p.my + (p.sy - p.my) * u + p.swirlY * scatter
    const alpha = p.ma + (p.sa - p.ma) * u
    const scale = 1 - 0.16 * scatter
    const size = 1.24 * scale
    return {
      x: offset + gx * cell + (cell - size) * 0.5,
      y: offset + gy * cell + (cell - size) * 0.5,
      size,
      opacity: Number(alpha.toFixed(2))
    }
  })
})

const pixelFillColor = computed(() => {
  const t = clamp01(morphT.value)
  // Interpolate crisp glowing moon-white (#F8FAFC) -> deep charcoal sun (#18181B)
  const r = Math.round(248 + (24 - 248) * t)
  const g = Math.round(250 + (24 - 250) * t)
  const b = Math.round(252 + (27 - 252) * t)
  return `rgb(${r}, ${g}, ${b})`
})

const trackStyle = computed(() => {
  const t = clamp01(thumbPos.value)
  const isLightVisual = t > 0.5
  return {
    width: `${dims.value.trackW}px`,
    height: `${dims.value.trackH}px`,
    borderRadius: `${dims.value.radius}px`,
    background: isLightVisual
      ? 'linear-gradient(180deg, #C7C9CE 0%, #DBDDDF 100%)'
      : 'linear-gradient(180deg, #06080D 0%, #0D111A 100%)',
    boxShadow: isLightVisual
      ? 'inset 0 2px 5px rgba(15, 23, 42, 0.22), inset 0 0 0 1px rgba(15, 23, 42, 0.08), 0 1px 0 rgba(255, 255, 255, 0.85)'
      : 'inset 0 2px 6px rgba(0, 0, 0, 0.86), inset 0 0 0 1px rgba(255, 255, 255, 0.08)'
  }
})

const thumbStyle = computed(() => {
  const t = thumbPos.value
  const clampedT = clamp01(t)
  const isLightVisual = clampedT > 0.5
  const tx = dims.value.pad + t * travelDist.value
  return {
    width: `${thumbSize.value}px`,
    height: `${thumbSize.value}px`,
    top: `${dims.value.pad}px`,
    left: '0px',
    borderRadius: `${dims.value.thumbRadius}px`,
    transform: `translate3d(${tx.toFixed(2)}px, 0, 0)`,
    background: isLightVisual
      ? 'linear-gradient(155deg, #FFFFFF 0%, #F1F2F4 68%, #E4E6EA 100%)'
      : 'linear-gradient(155deg, #525C6E 0%, #2C3341 62%, #222834 100%)',
    boxShadow: isLightVisual
      ? '0 -2px 10px -1px rgba(251, 191, 36, 0.55), 0 3px 8px rgba(15, 23, 42, 0.16), inset 0 1.5px 2px rgba(253, 224, 71, 0.88), inset 0 -1px 1px rgba(15, 23, 42, 0.08)'
      : '0 3px 11px -1px rgba(56, 189, 248, 0.56), 0 2px 6px rgba(0, 0, 0, 0.48), inset 0 -1.5px 2px rgba(125, 211, 252, 0.92), inset 0 1px 1px rgba(255, 255, 255, 0.24)'
  }
})
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="!isDark"
    :data-testid="testId"
    data-sweep-interrupt
    :aria-label="ariaLabel"
    :title="title || ariaLabel"
    class="relative inline-flex shrink-0 cursor-pointer select-none items-center overflow-visible p-0 outline-none transition-[background,box-shadow] duration-300 active:scale-[0.97]"
    :style="trackStyle"
    @pointerenter="(e) => emit('warm', e.currentTarget as Element | null)"
    @pointerdown="(e) => emit('warm', e.currentTarget as Element | null)"
    @click="(e) => emit('toggle', e)"
  >
    <!-- Sliding Squircle Hardware Knob with LED Pixel-Matrix Particle Morph -->
    <span
      class="pointer-events-none absolute flex items-center justify-center will-change-transform"
      :style="thumbStyle"
    >
      <svg viewBox="0 0 22 22" class="h-[82%] w-[82%] overflow-visible" aria-hidden="true">
        <rect
          v-for="(px, i) in renderedPixels"
          :key="i"
          :x="px.x.toFixed(2)"
          :y="px.y.toFixed(2)"
          :width="px.size.toFixed(2)"
          :height="px.size.toFixed(2)"
          rx="0.28"
          :fill="pixelFillColor"
          :fill-opacity="px.opacity"
        />
      </svg>
    </span>
  </button>
</template>
