<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronLeft, Copy, X } from 'lucide-vue-next'
import { playWheelTickSound, unlockAudioContext } from '@/core/petSoundEngine'
import { isAndroidNative, triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

const props = withDefaults(
  defineProps<{
    hue: number
    isMono?: boolean
    isEn?: boolean
  }>(),
  {
    isMono: false,
    isEn: false
  }
)

const emit = defineEmits<{
  'update:hue': [hue: number]
  'commit-hue': [hue: number]
  'toggle-mono': [event?: MouseEvent]
}>()

const { isAndroidTouchMode } = useViewportLayout()

const RECENT_KEY = 'sumo-accent-recent-hues'

interface HexDotDef {
  id: number
  /** Rest hex coordinates relative to center (0, 0) in SVG viewBox space */
  gx: number
  gy: number
  ring: 0 | 1 | 2
}

interface ColorSwatch {
  hue: number
  sat: number
  light: number
  hex: string
  nameZh: string
  nameEn: string
}

// Perfect 19-dot hexagonal flower cluster (3-4-5-4-3 layout matching reference frames 006/011/021!)
const HEX_STEP = 31
const DOT_RADIUS = 11.8
const CX = 130
const CY = 112

const HEX_LAYOUT: ReadonlyArray<HexDotDef> = (() => {
  const dots: HexDotDef[] = []
  let id = 0
  // Center dot
  dots.push({ id: id++, gx: 0, gy: 0, ring: 0 })
  // Inner ring (6 dots)
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2
    dots.push({
      id: id++,
      gx: Math.cos(a) * HEX_STEP,
      gy: Math.sin(a) * HEX_STEP,
      ring: 1
    })
  }
  // Outer ring (12 dots: alternating corner vertices & edge midpoints around the hexagon)
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6 - Math.PI / 2
    const r = i % 2 === 0 ? HEX_STEP * 2 : HEX_STEP * Math.sqrt(3)
    dots.push({
      id: id++,
      gx: Math.cos(a) * r,
      gy: Math.sin(a) * r,
      ring: 2
    })
  }
  return dots
})()

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360
  const ss = Math.max(0, Math.min(100, s)) / 100
  const ll = Math.max(0, Math.min(100, l)) / 100
  const c = (1 - Math.abs(2 * ll - 1)) * ss
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = ll - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (hh < 60) [r, g, b] = [c, x, 0]
  else if (hh < 120) [r, g, b] = [x, c, 0]
  else if (hh < 180) [r, g, b] = [0, c, x]
  else if (hh < 240) [r, g, b] = [0, x, c]
  else if (hh < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0').toUpperCase()
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function hueFamilyName(h: number): { zh: string; en: string } {
  const deg = ((Math.round(h) % 360) + 360) % 360
  if (deg < 16 || deg >= 344) return { zh: '珊瑚红', en: 'Coral Red' }
  if (deg < 40) return { zh: '琥珀橙', en: 'Amber Orange' }
  if (deg < 66) return { zh: '流光金', en: 'Solar Gold' }
  if (deg < 105) return { zh: '青柠绿', en: 'Lime' }
  if (deg < 155) return { zh: '翡翠绿', en: 'Emerald' }
  if (deg < 192) return { zh: '松石青', en: 'Teal' }
  if (deg < 224) return { zh: '天际蓝', en: 'Cobalt Blue' }
  if (deg < 258) return { zh: '深海靛', en: 'Indigo' }
  if (deg < 296) return { zh: '紫罗兰', en: 'Violet' }
  return { zh: '玫粉紫', en: 'Magenta Rose' }
}

// Build the 19-swatch rainbow hex wheel (1 neutral pearl + 6 soft inner hues + 12 vivid outer rainbow hues)
function buildWheelSwatches(): ColorSwatch[] {
  const list: ColorSwatch[] = []
  // 0: Center soft warm pearl-violet
  list.push({
    hue: 268,
    sat: 28,
    light: 78,
    hex: hslToHex(268, 28, 78),
    nameZh: '雾光紫灰',
    nameEn: 'Dusty Violet'
  })
  // 1..6: Inner 6 pastel/mid ring
  const innerHues = [285, 345, 38, 128, 186, 224]
  for (const h of innerHues) {
    const nm = hueFamilyName(h)
    list.push({
      hue: h,
      sat: 76,
      light: 70,
      hex: hslToHex(h, 76, 70),
      nameZh: `浅${nm.zh}`,
      nameEn: `Soft ${nm.en}`
    })
  }
  // 7..18: Outer 12 vivid 360° rainbow ring
  const outerHues = [265, 295, 326, 355, 22, 46, 82, 132, 168, 196, 218, 244]
  for (const h of outerHues) {
    const nm = hueFamilyName(h)
    list.push({
      hue: h,
      sat: 86,
      light: 56,
      hex: hslToHex(h, 86, 56),
      nameZh: nm.zh,
      nameEn: nm.en
    })
  }
  return list
}

// Build 19 rich shades/tints/tones for any chosen base hue (lightest at top -> deepest at bottom, matching frames 011/026!)
function buildShadeSwatches(baseHue: number): ColorSwatch[] {
  const nm = hueFamilyName(baseHue)
  return HEX_LAYOUT.map((dot) => {
    // Map vertical gy [-62..+62] to lightness [86%..24%] and horizontal gx [-62..+62] to slight hue/saturation nuance
    const yNorm = (dot.gy + HEX_STEP * 2) / (HEX_STEP * 4) // 0 top .. 1 bottom
    const xNorm = dot.gx / (HEX_STEP * 2) // -1 left .. +1 right
    const h = ((Math.round(baseHue + xNorm * 14) % 360) + 360) % 360
    const s = Math.round(Math.max(24, Math.min(94, 58 + xNorm * 24 + (1 - Math.abs(yNorm - 0.5) * 1.4) * 18)))
    const l = Math.round(Math.max(22, Math.min(88, 86 - yNorm * 62)))
    const toneZh = l > 72 ? '浅' : l < 38 ? '深' : s < 48 ? '雾' : ''
    const toneEn = l > 72 ? 'Light ' : l < 38 ? 'Deep ' : s < 48 ? 'Dusty ' : ''
    return {
      hue: h,
      sat: s,
      light: l,
      hex: hslToHex(h, s, l),
      nameZh: `${toneZh}${nm.zh}`,
      nameEn: `${toneEn}${nm.en}`
    }
  })
}

const WHEEL_SWATCHES = buildWheelSwatches()

type PickerPhase = 'pill' | 'wheel' | 'shades'
const phase = ref<PickerPhase>('pill')
const shadeBaseHue = ref<number>(props.hue)
const hoveredDotId = ref<number | null>(null)
const copiedHex = ref(false)
const gooActive = ref(false)
const isCollapsing = ref(false)

// Recent picked hues strip (echoes the row of 3–4 colored dots under the pill in reference frames!)
const recentHues = ref<number[]>((() => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_KEY) : null
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, 5)
      }
    }
  } catch {
    // Ignore storage read issues
  }
  return [174, 336, 211, 265]
})())

function pushRecentHue(h: number) {
  const clean = ((Math.round(h) % 360) + 360) % 360
  const filtered = recentHues.value.filter((x) => Math.abs(x - clean) > 6)
  recentHues.value = [clean, ...filtered].slice(0, 5)
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentHues.value))
    }
  } catch {
    // Ignore storage quota
  }
}

const activeSwatches = computed<ColorSwatch[]>(() =>
  phase.value === 'shades' ? buildShadeSwatches(shadeBaseHue.value) : WHEEL_SWATCHES
)

const currentHex = computed(() => (props.isMono ? '#71717A' : hslToHex(props.hue, 84, 48)))

const activePillFg = computed(() => {
  if (props.isMono) return '#FFFFFF'
  const h = ((props.hue % 360) + 360) % 360
  return h >= 44 && h <= 165 ? '#0B111C' : '#FFFFFF'
})

const headerTitle = computed(() => {
  if (hoveredDotId.value !== null) {
    const sw = activeSwatches.value[hoveredDotId.value]
    if (sw) return props.isEn ? sw.nameEn : sw.nameZh
  }
  if (phase.value === 'shades') {
    const nm = hueFamilyName(shadeBaseHue.value)
    return props.isEn ? `Shades of ${nm.en}` : `${nm.zh} · 色阶微调`
  }
  return props.isEn ? 'Pick an accent colour' : '选择强调色'
})

const headerSubtitle = computed(() => {
  if (hoveredDotId.value !== null) {
    const sw = activeSwatches.value[hoveredDotId.value]
    if (sw) return `${sw.hex} · ${sw.hue}°`
  }
  return props.isEn ? 'Drag two droplets together to mix' : '拖拽两颗色球靠近可液态融合调色'
})

// === Spring Physics State for 19 Liquid Metaball Droplets ===
interface DotPhysics {
  x: number
  y: number
  vx: number
  vy: number
  tx: number
  ty: number
  r: number
  vr: number
  tr: number
}

const dotsState = ref<DotPhysics[]>(
  HEX_LAYOUT.map((d) => ({
    x: CX + d.gx,
    y: CY + d.gy,
    vx: 0,
    vy: 0,
    tx: CX + d.gx,
    ty: CY + d.gy,
    r: DOT_RADIUS,
    vr: 0,
    tr: DOT_RADIUS
  }))
)

const svgRef = ref<SVGSVGElement | null>(null)
const dragDotId = ref<number | null>(null)
const mixTargetId = ref<number | null>(null)
let dragPointerId: number | null = null
let dragStartClientX = 0
let dragStartClientY = 0
let dragMoved = false
let rafId = 0
let lastTs = 0
let gooReleaseTimer: ReturnType<typeof setTimeout> | null = null
let collapseDoneTimer: ReturnType<typeof setTimeout> | null = null

function clearTimers() {
  if (gooReleaseTimer !== null) {
    clearTimeout(gooReleaseTimer)
    gooReleaseTimer = null
  }
  if (collapseDoneTimer !== null) {
    clearTimeout(collapseDoneTimer)
    collapseDoneTimer = null
  }
}

function hapticTick() {
  if (isAndroidNative() || isAndroidTouchMode.value) {
    void triggerMobileHaptic('light')
    playWheelTickSound()
  }
}

function wakeSpringLoop() {
  if (rafId || typeof requestAnimationFrame === 'undefined') return
  lastTs = performance.now()
  rafId = requestAnimationFrame(stepSprings)
}

function stepSprings(now: number) {
  const dt = Math.min(0.032, Math.max(0.004, (now - lastTs) / 1000))
  lastTs = now

  const stiffness = isCollapsing.value ? 185 : 220
  const damping = isCollapsing.value ? 19 : 16.5
  let moving = false

  const list = dotsState.value
  for (let i = 0; i < list.length; i++) {
    const d = list[i]
    if (dragDotId.value === i) {
      moving = true
      continue
    }
    const fx = (d.tx - d.x) * stiffness - d.vx * damping
    const fy = (d.ty - d.y) * stiffness - d.vy * damping
    const fr = (d.tr - d.r) * 240 - d.vr * 18
    d.vx += fx * dt
    d.vy += fy * dt
    d.vr += fr * dt
    d.x += d.vx * dt
    d.y += d.vy * dt
    d.r = Math.max(2, d.r + d.vr * dt)

    if (
      Math.abs(d.tx - d.x) > 0.25 ||
      Math.abs(d.ty - d.y) > 0.25 ||
      Math.abs(d.vx) > 1.2 ||
      Math.abs(d.vy) > 1.2 ||
      Math.abs(d.tr - d.r) > 0.08
    ) {
      moving = true
    } else {
      d.x = d.tx
      d.y = d.ty
      d.r = d.tr
      d.vx = d.vy = d.vr = 0
    }
  }

  if (moving) {
    rafId = requestAnimationFrame(stepSprings)
  } else {
    rafId = 0
    if (dragDotId.value === null && !isCollapsing.value) {
      gooActive.value = false
    }
  }
}

function openPicker() {
  if (isAndroidNative() || isAndroidTouchMode.value) {
    unlockAudioContext()
  }
  clearTimers()
  isCollapsing.value = false
  phase.value = 'wheel'
  hoveredDotId.value = null
  gooActive.value = true
  hapticTick()

  // Launch all 19 droplets from the central pill blob with staggered organic burst velocities (frame 004!)
  dotsState.value.forEach((d, idx) => {
    const def = HEX_LAYOUT[idx]
    const ang = Math.atan2(def.gy, def.gx)
    d.x = CX + (Math.random() - 0.5) * 14
    d.y = CY + (Math.random() - 0.5) * 8
    d.r = def.ring === 0 ? 15 : 8.5
    d.vx = Math.cos(ang) * (40 + def.ring * 45)
    d.vy = Math.sin(ang) * (40 + def.ring * 45)
    d.vr = 18
    d.tx = CX + def.gx
    d.ty = CY + def.gy
    d.tr = DOT_RADIUS
  })

  if (typeof requestAnimationFrame === 'undefined') {
    dotsState.value.forEach((d, idx) => {
      d.x = CX + HEX_LAYOUT[idx].gx
      d.y = CY + HEX_LAYOUT[idx].gy
      d.r = DOT_RADIUS
    })
    gooActive.value = false
    return
  }

  wakeSpringLoop()
  gooReleaseTimer = setTimeout(() => {
    if (dragDotId.value === null && !isCollapsing.value) {
      gooActive.value = false
    }
  }, 620)
}

function triggerSplashMorph(originDotIdx: number, nextPhase: 'wheel' | 'shades') {
  clearTimers()
  isCollapsing.value = false
  gooActive.value = true
  phase.value = nextPhase
  hoveredDotId.value = null

  const origin = HEX_LAYOUT[originDotIdx] ?? HEX_LAYOUT[0]
  const ox = CX + origin.gx
  const oy = CY + origin.gy

  // Pull droplets slightly toward the clicked dot then fling them outward into the new palette (frame 009!)
  dotsState.value.forEach((d, idx) => {
    const def = HEX_LAYOUT[idx]
    const tx = CX + def.gx
    const ty = CY + def.gy
    d.x = ox + (tx - ox) * 0.28
    d.y = oy + (ty - oy) * 0.28
    d.vx = (tx - ox) * 2.4
    d.vy = (ty - oy) * 2.4
    d.r = idx === originDotIdx ? 16 : 9
    d.tx = tx
    d.ty = ty
    d.tr = DOT_RADIUS
  })

  if (typeof requestAnimationFrame === 'undefined') {
    dotsState.value.forEach((d, idx) => {
      d.x = CX + HEX_LAYOUT[idx].gx
      d.y = CY + HEX_LAYOUT[idx].gy
      d.r = DOT_RADIUS
    })
    gooActive.value = false
    return
  }

  wakeSpringLoop()
  gooReleaseTimer = setTimeout(() => {
    if (dragDotId.value === null && !isCollapsing.value) {
      gooActive.value = false
    }
  }, 560)
}

function collapseToPill(focusHue?: number) {
  clearTimers()
  if (focusHue !== undefined) {
    pushRecentHue(focusHue)
  }
  if (typeof requestAnimationFrame === 'undefined') {
    phase.value = 'pill'
    isCollapsing.value = false
    gooActive.value = false
    return
  }

  // Melt all 19 droplets inward into a single liquid paint splash before settling as the pill (frames 015/028!)
  isCollapsing.value = true
  gooActive.value = true
  dotsState.value.forEach((d, idx) => {
    const def = HEX_LAYOUT[idx]
    d.tx = CX + def.gx * 0.08
    d.ty = CY + def.gy * 0.06
    d.tr = idx === 0 ? 18 : 6.5
    d.vx = -def.gx * 2.1
    d.vy = -def.gy * 2.1
  })
  wakeSpringLoop()

  collapseDoneTimer = setTimeout(() => {
    collapseDoneTimer = null
    isCollapsing.value = false
    gooActive.value = false
    phase.value = 'pill'
    hoveredDotId.value = null
  }, 240)
}

function selectDotClick(dotIdx: number) {
  const sw = activeSwatches.value[dotIdx]
  if (!sw) return
  hapticTick()
  emit('update:hue', sw.hue)
  emit('commit-hue', sw.hue)

  if (phase.value === 'wheel') {
    shadeBaseHue.value = sw.hue
    triggerSplashMorph(dotIdx, 'shades')
  } else {
    collapseToPill(sw.hue)
  }
}

function selectRecentHue(h: number) {
  hapticTick()
  emit('update:hue', h)
  emit('commit-hue', h)
  pushRecentHue(h)
}

function mixCircularHue(h1: number, h2: number): number {
  let diff = ((h2 - h1 + 540) % 360) - 180
  if (Math.abs(diff) > 175) diff = 90
  return ((Math.round(h1 + diff * 0.5) % 360) + 360) % 360
}

function clientToSvg(clientX: number, clientY: number): { x: number; y: number } {
  const svg = svgRef.value
  if (!svg) return { x: CX, y: CY }
  const rect = svg.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return { x: CX, y: CY }
  return {
    x: ((clientX - rect.left) / rect.width) * 260,
    y: ((clientY - rect.top) / rect.height) * 224
  }
}

function onDotPointerDown(dotIdx: number, e: PointerEvent) {
  if (e.button !== 0 || isCollapsing.value) return
  e.preventDefault()
  dragDotId.value = dotIdx
  mixTargetId.value = null
  dragPointerId = typeof e.pointerId === 'number' ? e.pointerId : null
  dragStartClientX = e.clientX
  dragStartClientY = e.clientY
  dragMoved = false
  hoveredDotId.value = dotIdx

  window.addEventListener('pointermove', onWindowPointerMove, true)
  window.addEventListener('pointerup', onWindowPointerUp, true)
  window.addEventListener('pointercancel', onWindowPointerUp, true)
}

function onWindowPointerMove(e: PointerEvent) {
  if (dragDotId.value === null) return
  if (dragPointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== dragPointerId) return

  const distPx = Math.hypot(e.clientX - dragStartClientX, e.clientY - dragStartClientY)
  if (!dragMoved && distPx > 6) {
    dragMoved = true
    gooActive.value = true
    wakeSpringLoop()
  }
  if (!dragMoved) return

  const pt = clientToSvg(e.clientX, e.clientY)
  const d = dotsState.value[dragDotId.value]
  d.x = Math.max(24, Math.min(236, pt.x))
  d.y = Math.max(22, Math.min(202, pt.y))
  d.r = DOT_RADIUS * 1.18

  // Find closest neighbor droplet within liquid fusion distance (34 SVG units)
  let bestNeighbor: number | null = null
  let bestDist = 34
  for (let i = 0; i < dotsState.value.length; i++) {
    if (i === dragDotId.value) continue
    const n = dotsState.value[i]
    const dd = Math.hypot(n.x - d.x, n.y - d.y)
    if (dd < bestDist) {
      bestDist = dd
      bestNeighbor = i
    }
  }
  if (bestNeighbor !== mixTargetId.value) {
    mixTargetId.value = bestNeighbor
    if (bestNeighbor !== null) {
      hapticTick()
    }
  }
}

function cleanupDragListeners() {
  window.removeEventListener('pointermove', onWindowPointerMove, true)
  window.removeEventListener('pointerup', onWindowPointerUp, true)
  window.removeEventListener('pointercancel', onWindowPointerUp, true)
}

function onWindowPointerUp(e: PointerEvent) {
  if (dragDotId.value === null) return
  if (dragPointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== dragPointerId) return
  cleanupDragListeners()

  const idx = dragDotId.value
  const partner = mixTargetId.value
  const wasDrag = dragMoved
  dragDotId.value = null
  mixTargetId.value = null
  dragPointerId = null
  dragMoved = false

  if (!wasDrag) {
    selectDotClick(idx)
    return
  }

  if (partner !== null) {
    // Fuse the two droplets' hues cleanly and morph into shades of the mixed colour!
    const swA = activeSwatches.value[idx]
    const swB = activeSwatches.value[partner]
    if (swA && swB) {
      const mixedHue = mixCircularHue(swA.hue, swB.hue)
      hapticTick()
      emit('update:hue', mixedHue)
      emit('commit-hue', mixedHue)
      pushRecentHue(mixedHue)
      shadeBaseHue.value = mixedHue
      triggerSplashMorph(partner, 'shades')
      return
    }
  }

  // Spring dropped droplet back into its hex home slot
  const home = HEX_LAYOUT[idx]
  const d = dotsState.value[idx]
  d.tx = CX + home.gx
  d.ty = CY + home.gy
  d.tr = DOT_RADIUS
  wakeSpringLoop()
  gooReleaseTimer = setTimeout(() => {
    if (dragDotId.value === null && !isCollapsing.value) {
      gooActive.value = false
    }
  }, 420)
}

async function copyHexColor() {
  try {
    await navigator.clipboard.writeText(currentHex.value)
    copiedHex.value = true
    setTimeout(() => {
      copiedHex.value = false
    }, 1500)
  } catch {
    // Clipboard unavailable in non-secure / jsdom environments
  }
}

watch(
  () => props.hue,
  (nextHue) => {
    if (phase.value === 'pill') {
      shadeBaseHue.value = nextHue
    }
  }
)

onMounted(() => {
  shadeBaseHue.value = props.hue
})

onBeforeUnmount(() => {
  cleanupDragListeners()
  clearTimers()
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
})
</script>

<template>
  <div
    data-testid="liquid-hue-slider"
    class="cb-goo-picker-card relative overflow-hidden rounded-2xl border px-4 py-4 transition-all duration-300"
    style="border-color: var(--border-subtle); background: var(--bg-surface-muted)"
  >
    <!-- Soft Ambient Tint Wash Synced with Current Accent -->
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 transition-[background] duration-300"
      :style="{
        background: isMono
          ? 'radial-gradient(ellipse 68% 72% at 50% 48%, rgba(148, 163, 184, 0.12) 0%, transparent 74%)'
          : `radial-gradient(ellipse 68% 72% at 50% 48%, hsla(${hue}, 88%, 58%, 0.14) 0%, transparent 74%)`
      }"
    />

    <!-- STATE 1: Compact Signature Pill + Recent Colour Dots (Reference Frames 000 / 017 / 030) -->
    <div v-if="phase === 'pill'" class="relative z-10 flex flex-col items-center py-2">
      <div class="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          data-testid="liquid-hue-pill"
          class="inline-flex h-9 min-w-[116px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 font-mono text-xs font-bold tracking-wider shadow-md transition-transform hover:scale-[1.03] active:scale-95"
          :style="{
            backgroundColor: currentHex,
            color: activePillFg,
            boxShadow: isMono ? '0 6px 18px -6px rgba(0,0,0,0.35)' : `0 8px 22px -6px hsla(${hue}, 90%, 50%, 0.55)`
          }"
          :title="isEn ? 'Click to open Liquid Hex Colour Picker' : '点击展开液态蜂巢调色盘'"
          @click="openPicker"
        >
          <span data-testid="liquid-hue-readout">{{ isMono ? (isEn ? 'MONO' : '极简黑白') : `${currentHex} · ${hue}°` }}</span>
        </button>

        <button
          type="button"
          data-testid="liquid-hue-copy-btn"
          :aria-label="isEn ? 'Copy hex colour' : '复制十六进制色值'"
          class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full shadow-md transition-transform hover:scale-105 active:scale-90"
          :style="{
            backgroundColor: currentHex,
            color: activePillFg
          }"
          @click="copyHexColor"
        >
          <Check v-if="copiedHex" class="h-3.5 w-3.5 stroke-[2.8]" />
          <Copy v-else class="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          data-testid="accent-mono-toggle"
          class="h-9 cursor-pointer rounded-full border px-3 text-xs font-medium transition-all active:scale-95"
          :style="
            isMono
              ? {
                  background: 'var(--accent)',
                  color: 'var(--accent-fg)',
                  borderColor: 'var(--accent)'
                }
              : {
                  background: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  borderColor: 'var(--border-subtle)'
                }
          "
          @click="emit('toggle-mono', $event)"
        >
          {{ isEn ? 'Minimal Mono' : '极简黑白' }}
        </button>
      </div>

      <!-- Recent Colour History Dots -->
      <div class="mt-3.5 flex items-center justify-center gap-2.5">
        <button
          v-for="rh in recentHues"
          :key="`recent-${rh}`"
          type="button"
          :data-testid="`liquid-hue-recent-${rh}`"
          :aria-label="`Recent hue ${rh}`"
          class="h-3.5 w-3.5 cursor-pointer rounded-full transition-transform hover:scale-125 active:scale-90"
          :style="{
            backgroundColor: hslToHex(rh, 86, 54),
            boxShadow: !isMono && Math.abs(hue - rh) <= 4 ? '0 0 0 2px var(--bg-surface), 0 0 0 3.5px var(--text-primary)' : 'none'
          }"
          @click="selectRecentHue(rh)"
        />
      </div>
    </div>

    <!-- STATE 2 & 3: Expanded Gooey Metaball 19-Dot Hexagonal Flower Cluster (Rainbow Wheel & Shades View) -->
    <div v-else data-testid="liquid-hue-hex-stage" class="relative z-10 flex flex-col items-center">
      <!-- Top Minimal Header Bar: Close/Back + Dynamic Colour Title + Mono Toggle -->
      <div class="flex w-full items-center justify-between gap-2">
        <button
          type="button"
          data-testid="liquid-hue-back-btn"
          class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-transform hover:scale-105 active:scale-90"
          style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-secondary)"
          :aria-label="phase === 'shades' ? 'Back to rainbow wheel' : 'Close colour picker'"
          @click="phase === 'shades' ? triggerSplashMorph(0, 'wheel') : collapseToPill()"
        >
          <ChevronLeft v-if="phase === 'shades'" class="h-4 w-4" />
          <X v-else class="h-3.5 w-3.5" />
        </button>

        <div class="min-w-0 text-center">
          <div class="truncate text-xs font-semibold" style="color: var(--text-primary)">
            {{ headerTitle }}
          </div>
          <div data-testid="liquid-hue-readout" class="mt-0.5 truncate font-mono text-[10.5px] tabular-nums" style="color: var(--text-muted)">
            {{ headerSubtitle }}
          </div>
        </div>

        <button
          type="button"
          data-testid="accent-mono-toggle"
          class="cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all active:scale-95"
          :style="
            isMono
              ? { background: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--accent)' }
              : { background: 'var(--bg-surface)', color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }
          "
          @click="emit('toggle-mono', $event)"
        >
          {{ isEn ? 'Mono' : '黑白' }}
        </button>
      </div>

      <!-- Interactive 19-Droplet Gooey Metaball Hex SVG -->
      <svg
        ref="svgRef"
        viewBox="0 0 260 224"
        class="mt-1 h-[218px] w-[254px] max-w-full touch-none select-none overflow-visible"
      >
        <defs>
          <!-- Authentic Liquid Paint Metaball Gooey Filter (Active during bloom, splash, collapse & drag-mixing!) -->
          <filter id="cb-hue-goo" x="-28%" y="-28%" width="156%" height="156%" color-interpolation-filters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6.2" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>

        <!-- Gooey Liquid Droplet Layer -->
        <g :filter="gooActive ? 'url(#cb-hue-goo)' : undefined">
          <circle
            v-for="(dot, idx) in dotsState"
            :key="`hex-dot-${idx}`"
            :data-testid="`liquid-hue-dot-${idx}`"
            :cx="dot.x"
            :cy="dot.y"
            :r="mixTargetId === idx ? dot.r * 1.15 : hoveredDotId === idx ? dot.r * 1.08 : dot.r"
            :fill="activeSwatches[idx]?.hex || '#3B82F6'"
            class="cursor-grab transition-[fill] duration-200 active:cursor-grabbing"
            @pointerenter="hoveredDotId = idx"
            @pointerleave="hoveredDotId === idx ? (hoveredDotId = null) : undefined"
            @pointerdown="onDotPointerDown(idx, $event)"
          />
        </g>

        <!-- Crisp White Center Pip on Hovered / Active Matching Droplet (Rendered above goo filter for razor sharpness) -->
        <circle
          v-if="hoveredDotId !== null && !isCollapsing"
          :cx="dotsState[hoveredDotId]?.x"
          :cy="dotsState[hoveredDotId]?.y"
          r="2.4"
          fill="rgba(255, 255, 255, 0.92)"
          class="pointer-events-none"
        />
      </svg>

      <!-- Bottom Recent Colour Dots Strip -->
      <div class="mt-1 flex items-center justify-center gap-2.5">
        <button
          v-for="rh in recentHues"
          :key="`recent-exp-${rh}`"
          type="button"
          class="h-3 w-3 cursor-pointer rounded-full transition-transform hover:scale-125 active:scale-90"
          :style="{ backgroundColor: hslToHex(rh, 86, 54) }"
          @click="selectRecentHue(rh); collapseToPill(rh)"
        />
      </div>
    </div>
  </div>
</template>
