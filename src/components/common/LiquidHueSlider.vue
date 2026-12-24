<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, Copy } from 'lucide-vue-next'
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

// Stage SVG coordinate space (responsive viewBox matching anime cel-shaded slider proportions)
const VB_W = 420
const VB_H = 178
const TRACK_X0 = 42
const TRACK_X1 = 378
const TRACK_Y0 = 110
const REST_HALF_H = 6.2
const REST_ORB_R = 11.4

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function hueToNorm(h: number): number {
  const deg = ((h % 360) + 360) % 360
  return clamp(deg / 359, 0, 1)
}

function normToHue(n: number): number {
  return clamp(Math.round(n * 359), 0, 359)
}

function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360
  const ss = clamp(s, 0, 100) / 100
  const ll = clamp(l, 0, 100) / 100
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

const stageRef = ref<HTMLDivElement | null>(null)
const isDragging = ref(false)
const copiedHex = ref(false)

// Live spring physics state (zero idle RAF cost once settled!)
const displayNorm = ref(hueToNorm(props.hue))
const targetNorm = ref(displayNorm.value)
const engage = ref(0) // 0 = flat cel-shaded rest state, 1 = dramatic anime 3D perspective zoom!
const pullY = ref(0) // subtle vertical elastic bow follow [-24..24]
const targetPullY = ref(0)
const dragVel = ref(0) // horizontal drag velocity boost

let normVel = 0
let engageVel = 0
let pullYVel = 0
let rafId: number | null = null
let lastFrameTs = 0

// Pointer & touch-scroll disambiguation state
let activePointerId: number | null = null
let touchAxisLock: 'none' | 'pending' | 'horizontal' = 'none'
let touchDownX = 0
let touchDownY = 0
let lastClientX = 0
let lastClientTs = 0
let touchHoldTimer: ReturnType<typeof setTimeout> | null = null
let lastTickHue = props.hue
let lastTickTs = 0
let copyResetTimer: ReturnType<typeof setTimeout> | null = null

const activeHue = computed(() => normToHue(displayNorm.value))
const activeHex = computed(() => (props.isMono ? '#CBD5E1' : hslToHex(activeHue.value, 88, 58)))
const activeName = computed(() => {
  if (props.isMono) return props.isEn ? 'Minimal Mono' : '极简黑白'
  const nm = hueFamilyName(activeHue.value)
  return props.isEn ? nm.en : nm.zh
})

// Dynamic fill palette matching the anime cel-shaded glowing coral/hue beam in reference video
const beamMainColor = computed(() =>
  props.isMono ? '#cbd5e1' : `hsl(${activeHue.value}, 92%, 64%)`
)
const beamHighlightColor = computed(() =>
  props.isMono ? '#f8fafc' : `hsl(${(activeHue.value + 14) % 360}, 98%, 79%)`
)
const beamDeepColor = computed(() =>
  props.isMono ? '#94a3b8' : `hsl(${(activeHue.value + 350) % 360}, 86%, 52%)`
)
const beamGlowRgba = computed(() =>
  props.isMono ? 'rgba(226, 232, 240, 0.55)' : `hsla(${activeHue.value}, 96%, 64%, 0.68)`
)
const beamSoftAuraRgba = computed(() =>
  props.isMono ? 'rgba(203, 213, 225, 0.32)' : `hsla(${activeHue.value}, 94%, 60%, 0.42)`
)
const orbShadeColor = computed(() =>
  props.isMono ? '#b8bfd0' : `hsl(${(activeHue.value + 25) % 360}, 18%, 79%)`
)
const orbBounceColor = computed(() =>
  props.isMono ? 'rgba(241, 245, 249, 0.42)' : `hsla(${activeHue.value}, 95%, 70%, 0.52)`
)

// Dramatic perspective intensity `p` [0..1.08]:
// Immediately engages on press/drag so even low hues feel responsive, then surges into
// full anime foreshortening close-up as you slide across toward 100% (reference frames 006 -> 007 -> 025 -> 027 -> 009!).
const perspectiveP = computed(() => {
  const e = clamp(engage.value, 0, 1.15)
  if (e <= 0.001) return 0
  const n = clamp(displayNorm.value, 0, 1)
  const velBoost = Math.min(0.14, Math.abs(dragVel.value) * 0.12)
  return clamp(e * (0.34 + 0.66 * Math.pow(n, 0.82) + velBoost), 0, 1.08)
})

// Procedural cel-shaded tapered & bowed ribbon geometry
const geom = computed(() => {
  const e = clamp(engage.value, 0, 1.15)
  const p = perspectiveP.value
  const n = clamp(displayNorm.value, 0, 1)

  // Left & right endpoints subtly spread & dip slightly during elastic bow
  const lx = TRACK_X0 - e * (8 + p * 18)
  const ly = TRACK_Y0 + e * (5 + p * 4)
  const rx = TRACK_X1 + e * (6 + p * 10)
  const ry = TRACK_Y0 + e * (5 + p * 3)

  // Thumb position with dramatic upward elastic arch + subtle vertical pointer follow
  const tx = TRACK_X0 + n * (TRACK_X1 - TRACK_X0)
  const archBoost = Math.sin(n * Math.PI) * 10 + p * 10
  const ty = TRACK_Y0 - e * (10 + archBoost) + pullY.value * 0.42 * e

  // Conical perspective tapering: narrow at distant ends -> bold megaphone flare at the giant pearl orb
  const hL = Math.max(3.6, REST_HALF_H * (1 - 0.34 * p))
  const hR = Math.max(3.8, REST_HALF_H * (1 - 0.28 * p))
  const hT = REST_HALF_H + p * 18.8 + e * 1.4
  const hTRight = REST_HALF_H + p * 15.2 + e * 1.0

  // Pearl orb radius swells from 11.4 -> ~58 at full anime close-up!
  const orbR = REST_ORB_R + p * 45.5 + e * 3.8

  // Left filled ribbon cubic/quadratic Bezier path (from left rounded tip to giant orb neck)
  const lSpan = Math.max(6, tx - lx)
  const lCx1 = lx + lSpan * 0.46
  const lCx2 = lx + lSpan * 0.82
  const lMidY = ly + (ty - ly) * 0.44
  const leftFillPath = [
    `M ${lx.toFixed(2)} ${(ly - hL).toFixed(2)}`,
    `C ${lCx1.toFixed(2)} ${(lMidY - hL * 1.05).toFixed(2)}, ${lCx2.toFixed(2)} ${(ty - hT * 0.94).toFixed(2)}, ${tx.toFixed(2)} ${(ty - hT).toFixed(2)}`,
    `L ${tx.toFixed(2)} ${(ty + hT).toFixed(2)}`,
    `C ${lCx2.toFixed(2)} ${(ty + hT * 0.94).toFixed(2)}, ${lCx1.toFixed(2)} ${(lMidY + hL * 1.05).toFixed(2)}, ${lx.toFixed(2)} ${(ly + hL).toFixed(2)}`,
    `A ${hL.toFixed(2)} ${hL.toFixed(2)} 0 0 1 ${lx.toFixed(2)} ${(ly - hL).toFixed(2)}`,
    'Z'
  ].join(' ')

  // Crisp anime cel-shaded top inner gloss highlight strip along the filled beam
  const hasLeftGloss = tx - lx > orbR * 0.45 + 10
  const leftGlossPath = hasLeftGloss
    ? [
        `M ${(lx + 2).toFixed(2)} ${(ly - hL * 0.42).toFixed(2)}`,
        `C ${lCx1.toFixed(2)} ${(lMidY - hL * 0.48).toFixed(2)}, ${lCx2.toFixed(2)} ${(ty - hT * 0.56).toFixed(2)}, ${(tx - orbR * 0.35).toFixed(2)} ${(ty - hT * 0.62).toFixed(2)}`
      ].join(' ')
    : ''

  // Right unfilled ribbon path (from orb neck tapering to right rounded tip)
  const rSpan = Math.max(6, rx - tx)
  const rCx1 = tx + rSpan * 0.22
  const rCx2 = tx + rSpan * 0.62
  const rMidY = ry + (ty - ry) * 0.42
  const rightTrackPath = [
    `M ${tx.toFixed(2)} ${(ty - hTRight).toFixed(2)}`,
    `C ${rCx1.toFixed(2)} ${(ty - hTRight * 0.88).toFixed(2)}, ${rCx2.toFixed(2)} ${(rMidY - hR * 1.08).toFixed(2)}, ${rx.toFixed(2)} ${(ry - hR).toFixed(2)}`,
    `A ${hR.toFixed(2)} ${hR.toFixed(2)} 0 0 1 ${rx.toFixed(2)} ${(ry + hR).toFixed(2)}`,
    `C ${rCx2.toFixed(2)} ${(rMidY + hR * 1.08).toFixed(2)}, ${rCx1.toFixed(2)} ${(ty + hTRight * 0.88).toFixed(2)}, ${tx.toFixed(2)} ${(ty + hTRight).toFixed(2)}`,
    'Z'
  ].join(' ')

  // Subtle spectrum hint ribbon running smoothly along bottom inside of the unfilled right track
  const spectrumHintPath = [
    `M ${tx.toFixed(2)} ${(ty + hTRight * 0.42).toFixed(2)}`,
    `C ${rCx1.toFixed(2)} ${(ty + hTRight * 0.36).toFixed(2)}, ${rCx2.toFixed(2)} ${(rMidY + hR * 0.44).toFixed(2)}, ${(rx - 3).toFixed(2)} ${(ry + hR * 0.38).toFixed(2)}`
  ].join(' ')

  // Full combined outer hull path for unified crisp cel-shaded rim & cast shadow silhouette
  const fullTrackPath = [
    `M ${lx.toFixed(2)} ${(ly - hL).toFixed(2)}`,
    `C ${lCx1.toFixed(2)} ${(lMidY - hL * 1.05).toFixed(2)}, ${lCx2.toFixed(2)} ${(ty - hT * 0.94).toFixed(2)}, ${tx.toFixed(2)} ${(ty - hT).toFixed(2)}`,
    `C ${rCx1.toFixed(2)} ${(ty - hTRight * 0.88).toFixed(2)}, ${rCx2.toFixed(2)} ${(rMidY - hR * 1.08).toFixed(2)}, ${rx.toFixed(2)} ${(ry - hR).toFixed(2)}`,
    `A ${hR.toFixed(2)} ${hR.toFixed(2)} 0 0 1 ${rx.toFixed(2)} ${(ry + hR).toFixed(2)}`,
    `C ${rCx2.toFixed(2)} ${(rMidY + hR * 1.08).toFixed(2)}, ${rCx1.toFixed(2)} ${(ty + hTRight * 0.88).toFixed(2)}, ${tx.toFixed(2)} ${(ty + hT).toFixed(2)}`,
    `C ${lCx2.toFixed(2)} ${(ty + hT * 0.94).toFixed(2)}, ${lCx1.toFixed(2)} ${(lMidY + hL * 1.05).toFixed(2)}, ${lx.toFixed(2)} ${(ly + hL).toFixed(2)}`,
    `A ${hL.toFixed(2)} ${hL.toFixed(2)} 0 0 1 ${lx.toFixed(2)} ${(ly - hL).toFixed(2)}`,
    'Z'
  ].join(' ')

  // Dynamic camera zoom & pan (keeps giant pearl orb dramatically framed at high progress just like frames 009-013 & 024-027!)
  const camScale = 1 + p * 0.28
  const focusX = 210 + (tx - 210) * 0.62
  const focusY = 98 + (ty - 98) * 0.35
  const panX = 210 - focusX * camScale - (n - 0.5) * p * 18
  const panY = 98 - focusY * camScale + p * 4
  const cameraTransform =
    e > 0.002
      ? `translate(${panX.toFixed(2)} ${panY.toFixed(2)}) scale(${camScale.toFixed(4)})`
      : ''

  // Tilted anime readout transform behind the giant orb (matches Volume 50 / Volume 100 in frames 009 & 025!)
  const textTiltDeg = -e * (2.5 + p * 4.5 + dragVel.value * 4)
  const textShiftX = (tx - 210) * 0.28 * p - p * 48 * Math.max(0, n - 0.55)
  const textShiftY = 48 + e * 6 + p * 10
  const textScale = 1 + p * 0.14

  // Floating floor drop-shadow offset (matches dark arched shadow underneath in frames 007, 015, 022, 025, 028!)
  const shadowDy = 14 + e * 18 + p * 22
  const shadowDx = -e * (4 + p * 12)
  const shadowOpacity = clamp(e * (0.28 + p * 0.26), 0, 0.56)

  return {
    lx,
    ly,
    rx,
    ry,
    tx,
    ty,
    hL,
    hT,
    orbR,
    leftFillPath,
    leftGlossPath,
    rightTrackPath,
    spectrumHintPath,
    fullTrackPath,
    cameraTransform,
    textTiltDeg,
    textShiftX,
    textShiftY,
    textScale,
    shadowDx,
    shadowDy,
    shadowOpacity
  }
})

function wakeLoop(): void {
  if (rafId !== null || typeof requestAnimationFrame === 'undefined') return
  lastFrameTs = typeof performance !== 'undefined' ? performance.now() : Date.now()
  rafId = requestAnimationFrame(stepPhysics)
}

function stepPhysics(now: number): void {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastFrameTs) / 1000))
  lastFrameTs = now

  let keepRunning = false

  // 1) Norm position spring (1:1 instant while dragging, silky glide on tap/external prop change)
  if (!isDragging.value) {
    const f = (targetNorm.value - displayNorm.value) * 320 - normVel * 26
    normVel += f * dt
    displayNorm.value += normVel * dt
    if (Math.abs(targetNorm.value - displayNorm.value) < 0.0005 && Math.abs(normVel) < 0.002) {
      displayNorm.value = targetNorm.value
      normVel = 0
    } else {
      keepRunning = true
    }
  }

  // 2) Perspective engagement spring (juicy anime pop-in on grab, crisp snap-back on release!)
  const targetE = isDragging.value ? 1 : 0
  const eStiff = isDragging.value ? 260 : 210
  const eDamp = isDragging.value ? 18.5 : 19.5
  const ef = (targetE - engage.value) * eStiff - engageVel * eDamp
  engageVel += ef * dt
  engage.value += engageVel * dt
  if (engage.value < 0 && !isDragging.value) {
    engage.value = Math.max(-0.02, engage.value)
  }
  if (Math.abs(targetE - engage.value) < 0.0015 && Math.abs(engageVel) < 0.004) {
    engage.value = targetE
    engageVel = 0
  } else {
    keepRunning = true
  }

  // 3) Elastic vertical bow follow spring
  const pyTarget = isDragging.value ? targetPullY.value : 0
  const pf = (pyTarget - pullY.value) * 240 - pullYVel * 19
  pullYVel += pf * dt
  pullY.value += pullYVel * dt
  if (Math.abs(pyTarget - pullY.value) < 0.05 && Math.abs(pullYVel) < 0.1) {
    pullY.value = pyTarget
    pullYVel = 0
  } else {
    keepRunning = true
  }

  // 4) Velocity decay
  const vDecay = 1 - Math.exp(-12 * dt)
  dragVel.value += (0 - dragVel.value) * vDecay
  if (Math.abs(dragVel.value) > 0.004) {
    keepRunning = true
  } else {
    dragVel.value = 0
  }

  if (keepRunning || isDragging.value) {
    rafId = requestAnimationFrame(stepPhysics)
  } else {
    rafId = null
  }
}

watch(
  () => props.hue,
  (next) => {
    const n = hueToNorm(next)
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

function maybeFeedback(nextHue: number, force = false): void {
  if (!force && Math.abs(nextHue - lastTickHue) < 8) return
  lastTickHue = nextHue

  if (!isAndroidNative() && !isAndroidTouchMode.value) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (!force && now - lastTickTs < 38) return
  lastTickTs = now
  void triggerMobileHaptic('light')
  playWheelTickSound()
}

function updateFromPointer(clientX: number, clientY: number, trackVelocity = true): void {
  const el = stageRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const w = Math.max(80, rect.width)
  const h = Math.max(60, rect.height)

  // Map screen clientX cleanly to [TRACK_X0 .. TRACK_X1] ratio inside stage
  const leftFrac = TRACK_X0 / VB_W
  const rightFrac = TRACK_X1 / VB_W
  const leftPx = rect.left + w * leftFrac
  const usablePx = Math.max(24, w * (rightFrac - leftFrac))
  const norm = clamp((clientX - leftPx) / usablePx, 0, 1)

  // Subtle elastic vertical bow follow relative to resting track centerline
  const restCenterY = rect.top + h * (TRACK_Y0 / VB_H)
  targetPullY.value = clamp(((clientY - restCenterY) / h) * 44, -22, 22)

  if (trackVelocity) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = Math.max(8, now - lastClientTs)
    const speed = (clientX - lastClientX) / (dt / 1000)
    lastClientX = clientX
    lastClientTs = now
    dragVel.value = clamp(speed / 1200, -1, 1)
  }

  displayNorm.value = norm
  targetNorm.value = norm

  const nextHue = normToHue(norm)
  if (nextHue !== props.hue || props.isMono) {
    emit('update:hue', nextHue)
    maybeFeedback(nextHue)
  }
}

function clearHoldTimer(): void {
  if (touchHoldTimer !== null) {
    clearTimeout(touchHoldTimer)
    touchHoldTimer = null
  }
}

function cleanupListeners(): void {
  clearHoldTimer()
  window.removeEventListener('pointermove', onWindowPointerMove, true)
  window.removeEventListener('pointerup', onWindowPointerUp, true)
  window.removeEventListener('pointercancel', onWindowPointerUp, true)
  window.removeEventListener('blur', finishDrag)
}

function onStagePointerDown(e: PointerEvent): void {
  if (e.button !== 0) return
  if (isAndroidNative() || isAndroidTouchMode.value) {
    unlockAudioContext()
  }
  cleanupListeners()
  activePointerId = typeof e.pointerId === 'number' ? e.pointerId : null
  touchDownX = e.clientX
  touchDownY = e.clientY
  lastClientX = e.clientX
  lastClientTs = typeof performance !== 'undefined' ? performance.now() : Date.now()

  if (e.pointerType === 'touch') {
    // Disambiguate vertical Settings scroll vs horizontal slider drag on Android touch screens
    touchAxisLock = 'pending'
    isDragging.value = false
    touchHoldTimer = setTimeout(() => {
      touchHoldTimer = null
      if (touchAxisLock === 'pending') {
        touchAxisLock = 'horizontal'
        isDragging.value = true
        updateFromPointer(touchDownX, touchDownY, false)
        maybeFeedback(normToHue(displayNorm.value), true)
        wakeLoop()
      }
    }, 115)
  } else {
    e.preventDefault()
    touchAxisLock = 'horizontal'
    isDragging.value = true
    updateFromPointer(e.clientX, e.clientY, false)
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
      // User is vertically scrolling the Settings page -> yield immediately without altering hue!
      touchAxisLock = 'none'
      activePointerId = null
      cleanupListeners()
      return
    }
    if (dx > 5 && dx >= dy * 0.9) {
      clearHoldTimer()
      touchAxisLock = 'horizontal'
      isDragging.value = true
      wakeLoop()
    } else {
      return
    }
  }

  if (touchAxisLock !== 'horizontal') return
  e.preventDefault()
  updateFromPointer(e.clientX, e.clientY, true)
}

function onWindowPointerUp(e: PointerEvent): void {
  if (activePointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== activePointerId) return

  if (touchAxisLock === 'pending') {
    // Clean single tap on touch slider without scrolling -> jump hue smoothly with brief anime pulse
    const dist = Math.hypot(e.clientX - touchDownX, e.clientY - touchDownY)
    if (dist < 10) {
      updateFromPointer(e.clientX, e.clientY, false)
      engageVel = 5.4
      emit('commit-hue', normToHue(displayNorm.value))
      maybeFeedback(normToHue(displayNorm.value), true)
      wakeLoop()
    }
    touchAxisLock = 'none'
    activePointerId = null
    cleanupListeners()
    return
  }

  finishDrag()
}

function finishDrag(): void {
  const wasDragging = isDragging.value
  touchAxisLock = 'none'
  activePointerId = null
  isDragging.value = false
  targetPullY.value = 0
  cleanupListeners()
  if (wasDragging) {
    emit('commit-hue', normToHue(displayNorm.value))
    wakeLoop()
  }
}

function onKeyDown(e: KeyboardEvent): void {
  const step = e.shiftKey ? 15 : 5
  let delta = 0
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = step
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -step
  if (delta === 0) return
  e.preventDefault()
  const next = ((props.hue + delta) % 360 + 360) % 360
  targetNorm.value = hueToNorm(next)
  engageVel = 4.6
  emit('update:hue', next)
  emit('commit-hue', next)
  wakeLoop()
}

async function copyHex(): Promise<void> {
  try {
    await navigator.clipboard?.writeText(activeHex.value)
  } catch {
    // Ignore clipboard rejection in offline/webview contexts
  }
  copiedHex.value = true
  if (copyResetTimer) clearTimeout(copyResetTimer)
  copyResetTimer = setTimeout(() => {
    copiedHex.value = false
    copyResetTimer = null
  }, 1300)
}

onMounted(() => {
  displayNorm.value = hueToNorm(props.hue)
  targetNorm.value = displayNorm.value
})

onBeforeUnmount(() => {
  cleanupListeners()
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  if (copyResetTimer) {
    clearTimeout(copyResetTimer)
    copyResetTimer = null
  }
})
</script>

<template>
  <div data-testid="liquid-hue-slider" class="cb-anime-hue-wrap flex flex-col gap-2.5 select-none">
    <!-- Anime Cel-Shaded 3D Perspective Elastic Slider Stage -->
    <div
      ref="stageRef"
      data-testid="liquid-hue-track"
      role="slider"
      tabindex="0"
      aria-label="Font color hue slider"
      :aria-valuemin="0"
      :aria-valuemax="359"
      :aria-valuenow="activeHue"
      class="cb-anime-hue-stage relative h-[168px] w-full cursor-grab overflow-hidden rounded-2xl border transition-shadow active:cursor-grabbing sm:h-[178px]"
      :class="isDragging ? 'ring-1' : ''"
      :style="{
        touchAction: 'pan-y',
        borderColor: isDragging ? beamGlowRgba : 'var(--border-subtle)',
        boxShadow: isDragging
          ? `0 14px 36px -14px ${beamGlowRgba}, inset 0 1px 0 rgba(255,255,255,0.12)`
          : 'inset 0 1px 0 rgba(255,255,255,0.06)'
      }"
      @pointerdown="onStagePointerDown"
      @keydown="onKeyDown"
    >
      <!-- Live Ambient Radial Spotlight Glow Tracking the Giant Pearl Orb -->
      <div
        class="pointer-events-none absolute inset-0 transition-opacity duration-200"
        :style="{
          background: `radial-gradient(circle at ${((geom.tx / VB_W) * 100).toFixed(1)}% ${((geom.ty / VB_H) * 100).toFixed(1)}%, ${beamSoftAuraRgba} 0%, transparent ${52 + perspectiveP * 22}%)`,
          opacity: 0.34 + engage * 0.66
        }"
      />

      <!-- Horizontal Anamorphic Light Streak Through Orb Center When Engaged -->
      <div
        v-if="engage > 0.04"
        class="pointer-events-none absolute inset-x-0 h-[2px]"
        :style="{
          top: `${((geom.ty / VB_H) * 100).toFixed(1)}%`,
          background: `linear-gradient(90deg, transparent 4%, ${beamGlowRgba} ${((geom.tx / VB_W) * 100).toFixed(1)}%, transparent 96%)`,
          opacity: Math.min(0.65, engage * 0.55),
          filter: 'blur(1.5px)'
        }"
      />

      <!-- Procedural Cel-Shaded SVG Stage -->
      <svg
        :viewBox="`0 0 ${VB_W} ${VB_H}`"
        preserveAspectRatio="xMidYMid meet"
        class="relative z-10 h-full w-full overflow-visible"
      >
        <defs>
          <!-- Filled Beam Luminous Gradient -->
          <linearGradient id="cb-anime-hue-beam-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" :stop-color="beamDeepColor" />
            <stop offset="55%" :stop-color="beamMainColor" />
            <stop offset="100%" :stop-color="beamHighlightColor" />
          </linearGradient>

          <!-- Subtle Spectrum Cue Hairline inside the Unfilled Right Track -->
          <linearGradient id="cb-anime-hue-spec-hint" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#ff5e5e" />
            <stop offset="17%" stop-color="#ffb830" />
            <stop offset="34%" stop-color="#38d975" />
            <stop offset="52%" stop-color="#22c8e5" />
            <stop offset="70%" stop-color="#4f7dff" />
            <stop offset="86%" stop-color="#b25cff" />
            <stop offset="100%" stop-color="#ff4fa3" />
          </linearGradient>

          <!-- Anime 3D Pearl Sphere Radial Fill -->
          <radialGradient id="cb-anime-pearl-fill" cx="34%" cy="28%" r="72%">
            <stop offset="0%" stop-color="#ffffff" />
            <stop offset="58%" stop-color="#f4f2fc" />
            <stop offset="100%" stop-color="#e5e1f4" />
          </radialGradient>

          <!-- Soft Luminous Outer Bloom for the Active Hue Beam -->
          <filter id="cb-anime-beam-glow" x="-30%" y="-60%" width="160%" height="220%">
            <feGaussianBlur stdDeviation="5.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <!-- Soft Blurred Floor Cast Shadow -->
          <filter id="cb-anime-floor-shadow" x="-30%" y="-40%" width="160%" height="200%">
            <feGaussianBlur stdDeviation="5" />
          </filter>

          <!-- Clip Path Inside Pearl Orb for Clean Cel-Shaded Crescent Shadow & Bounce Light -->
          <clipPath id="cb-anime-orb-clip">
            <circle :cx="geom.tx" :cy="geom.ty" :r="Math.max(1, geom.orbR - 0.8)" />
          </clipPath>
        </defs>

        <!-- Dynamic Camera Zoom & Tracking Group -->
        <g :transform="geom.cameraTransform">
          <!-- 1) Floating Cast Drop Shadow Projected Beneath Bowed Track & Giant Orb (Frames 007 / 015 / 022 / 025 / 028) -->
          <g
            v-if="geom.shadowOpacity > 0.02"
            :transform="`translate(${geom.shadowDx.toFixed(2)} ${geom.shadowDy.toFixed(2)})`"
            :opacity="geom.shadowOpacity"
            filter="url(#cb-anime-floor-shadow)"
          >
            <path :d="geom.fullTrackPath" fill="#090714" />
            <circle :cx="geom.tx" :cy="geom.ty + 2" :r="geom.orbR * 0.92" fill="#070511" />
          </g>

          <!-- 2) Perspective-Tilted Readout Label Rendered BEHIND the Giant Orb (Just like `Volume 50` in Frame 025!) -->
          <g
            :transform="`translate(${(VB_W / 2 + geom.textShiftX).toFixed(2)} ${geom.textShiftY.toFixed(2)}) rotate(${geom.textTiltDeg.toFixed(2)}) scale(${geom.textScale.toFixed(3)})`"
          >
            <text
              data-testid="liquid-hue-readout"
              text-anchor="middle"
              dominant-baseline="middle"
              class="cb-anime-hue-label font-mono tabular-nums"
              font-size="17"
              font-weight="600"
              letter-spacing="0.03em"
            >
              {{ isMono ? (isEn ? 'Mono' : '极简黑白') : `${isEn ? 'Hue' : '色相'} ${activeHue}°` }}
            </text>
          </g>

          <!-- 3) Unfilled Right Tapered Track Segment -->
          <path
            :d="geom.rightTrackPath"
            class="cb-anime-track-unfilled"
            stroke-linejoin="round"
          />

          <!-- Subtle Hue Spectrum Orientation Guide Along Unfilled Track (Hidden in Mono) -->
          <path
            v-if="!isMono"
            :d="geom.spectrumHintPath"
            fill="none"
            stroke="url(#cb-anime-hue-spec-hint)"
            stroke-width="2"
            stroke-linecap="round"
            :opacity="0.28 + (1 - engage) * 0.14"
          />

          <!-- 4) Vibrant Luminous Filled Left Perspective Cone / Beam -->
          <path
            :d="geom.leftFillPath"
            fill="url(#cb-anime-hue-beam-grad)"
            :filter="engage > 0.05 || !isMono ? 'url(#cb-anime-beam-glow)' : undefined"
          />

          <!-- Cel-Shaded Top Inner Specular Highlight Streak Inside Beam -->
          <path
            v-if="geom.leftGlossPath"
            :d="geom.leftGlossPath"
            fill="none"
            stroke="rgba(255, 255, 255, 0.52)"
            :stroke-width="(1.4 + perspectiveP * 1.6).toFixed(2)"
            stroke-linecap="round"
          />

          <!-- Unified Crisp Anime White + Dark-Ink Outer Cel Outline Around Whole Tapered Track -->
          <path
            :d="geom.fullTrackPath"
            fill="none"
            class="cb-anime-track-rim"
            :stroke-width="(2.1 + perspectiveP * 0.7).toFixed(2)"
            stroke-linejoin="round"
          />
          <path
            :d="geom.fullTrackPath"
            fill="none"
            stroke="rgba(20, 16, 36, 0.72)"
            :stroke-width="(0.95 + perspectiveP * 0.35).toFixed(2)"
            stroke-linejoin="round"
          />

          <!-- 5) Hero Foreground 3D Cel-Shaded Pearl Orb (Overlaps Track Neck & Readout!) -->
          <g>
            <!-- Soft Colored Glow Halo Behind Orb -->
            <circle
              :cx="geom.tx"
              :cy="geom.ty"
              :r="geom.orbR * (1.16 + perspectiveP * 0.22)"
              :fill="beamSoftAuraRgba"
              :opacity="0.22 + engage * 0.58"
              filter="url(#cb-anime-floor-shadow)"
            />

            <!-- Pearl Sphere Shadow Base Body (Exposes Crisp Bottom-Right Anime Cel Crescent) -->
            <circle
              :cx="geom.tx"
              :cy="geom.ty"
              :r="geom.orbR"
              :fill="orbShadeColor"
            />

            <!-- Clipped Two-Tone Anime Cel-Shading Inside the Pearl Orb -->
            <g clip-path="url(#cb-anime-orb-clip)">
              <!-- Upper-Left Lit Pearl Body Leaving a Razor-Sharp Bottom-Right Cel Crescent Shadow -->
              <circle
                :cx="geom.tx - geom.orbR * 0.14"
                :cy="geom.ty - geom.orbR * 0.15"
                :r="geom.orbR * 0.96"
                fill="url(#cb-anime-pearl-fill)"
              />

              <!-- Warm/Hue Bounced Rim Light on Lower-Left Edge Facing the Glowing Beam -->
              <circle
                :cx="geom.tx - geom.orbR * 0.68"
                :cy="geom.ty + geom.orbR * 0.18"
                :r="geom.orbR * 0.62"
                :fill="orbBounceColor"
                :opacity="0.16 + engage * 0.42"
                filter="url(#cb-anime-floor-shadow)"
              />

              <!-- Crisp Upper-Left Anime Specular Gloss Crescent -->
              <ellipse
                :cx="geom.tx - geom.orbR * 0.34"
                :cy="geom.ty - geom.orbR * 0.38"
                :rx="geom.orbR * 0.26"
                :ry="geom.orbR * 0.12"
                :transform="`rotate(-36 ${(geom.tx - geom.orbR * 0.34).toFixed(2)} ${(geom.ty - geom.orbR * 0.38).toFixed(2)})`"
                fill="rgba(255, 255, 255, 0.96)"
              />
              <!-- Tiny Secondary Specular Sparkle Dot -->
              <circle
                :cx="geom.tx - geom.orbR * 0.56"
                :cy="geom.ty - geom.orbR * 0.12"
                :r="Math.max(1.2, geom.orbR * 0.065)"
                fill="rgba(255, 255, 255, 0.85)"
              />
            </g>

            <!-- Razor-Sharp Anime Charcoal Ink Outline Around Pearl Orb -->
            <circle
              :cx="geom.tx"
              :cy="geom.ty"
              :r="geom.orbR"
              fill="none"
              stroke="#1b172c"
              :stroke-width="(1.75 + perspectiveP * 0.75).toFixed(2)"
            />
          </g>
        </g>
      </svg>
    </div>

    <!-- Clean Minimal Bottom Strip: Live Swatch + Copy HEX + Minimal Mono Toggle -->
    <div class="flex flex-wrap items-center justify-between gap-2 px-0.5">
      <button
        type="button"
        data-testid="liquid-hue-copy-btn"
        class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition-transform active:scale-95"
        style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-secondary)"
        :title="isEn ? 'Copy font color HEX' : '点击复制字体色值'"
        @click="copyHex"
      >
        <span
          class="h-3 w-3 rounded-full border border-black/15 shadow-sm"
          :style="{
            backgroundColor: activeHex,
            boxShadow: isMono ? 'none' : `0 0 8px ${beamGlowRgba}`
          }"
        />
        <span class="font-mono text-[11px] font-semibold tracking-wide" style="color: var(--text-primary)">
          {{ isMono ? 'MONO' : activeHex }}
        </span>
        <span class="text-[11px]" style="color: var(--text-muted)">{{ activeName }}</span>
        <Check v-if="copiedHex" class="h-3 w-3 text-emerald-500" />
        <Copy v-else class="h-3 w-3 opacity-55" />
      </button>

      <button
        type="button"
        data-testid="accent-mono-toggle"
        class="cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-all active:scale-95"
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
  </div>
</template>

<style scoped>
.cb-anime-hue-stage {
  background: radial-gradient(ellipse 90% 80% at 50% 42%, #2c2745 0%, #201c34 62%, #181529 100%);
}

.cb-anime-hue-label {
  fill: rgba(242, 240, 255, 0.92);
  text-shadow: 0 2px 10px rgba(10, 8, 22, 0.55);
}

.cb-anime-track-unfilled {
  fill: #2c2940;
}

.cb-anime-track-rim {
  stroke: rgba(245, 244, 255, 0.95);
}

:global(html:not(.dark)) .cb-anime-hue-stage {
  background: radial-gradient(ellipse 92% 84% at 50% 42%, #2e2948 0%, #231f3a 62%, #1b182e 100%);
}
</style>
