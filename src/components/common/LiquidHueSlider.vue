<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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

const trackRef = ref<HTMLDivElement | null>(null)
const isDragging = ref(false)

// Visual orb normalized position [0..1] mapped to [0°..359°]
function hueToNorm(h: number): number {
  return Math.max(0, Math.min(1, (((h % 360) + 360) % 360) / 359))
}

const displayNorm = ref(hueToNorm(props.hue))
const targetNorm = ref(displayNorm.value)

// Viscous liquid droplet & wave spring state (echoes the reference video's undulating liquid mercury rainbow bar!)
const orbScale = ref(1)
const orbSquashX = ref(1)
const orbSquashY = ref(1)
const wavePhase = ref(0)
const dropCenter = ref(displayNorm.value)
const dropAmp = ref(0) // downward viscous droplet belly amplitude (px)
const dragVelNorm = ref(0)

let orbScaleVel = 0
let normVel = 0
let dropVel = 0
let dropAmpVel = 0
let rafId: number | null = null
let lastFrameTs = 0
let activePointerId: number | null = null
let touchAxisLock: 'none' | 'pending' | 'horizontal' = 'none'
let touchDownX = 0
let touchDownY = 0
let lastClientX = 0
let lastPointerTs = 0
let lastTickBucket = Math.round(props.hue / 15)
let lastTickAt = 0

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function wakeLoop(): void {
  if (rafId !== null || typeof requestAnimationFrame === 'undefined') return
  lastFrameTs = typeof performance !== 'undefined' ? performance.now() : Date.now()
  rafId = requestAnimationFrame(stepPhysics)
}

function stepPhysics(now: number): void {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastFrameTs) / 1000))
  lastFrameTs = now

  let keepGoing = false

  // 1) Orb position spring when not actively dragged
  if (!isDragging.value) {
    const f = (targetNorm.value - displayNorm.value) * 280 - normVel * 24
    normVel += f * dt
    displayNorm.value += normVel * dt
    if (Math.abs(targetNorm.value - displayNorm.value) < 0.0005 && Math.abs(normVel) < 0.002) {
      displayNorm.value = targetNorm.value
      normVel = 0
    } else {
      keepGoing = true
    }
  }

  // 2) Orb inflation spring while held
  const desiredScale = isDragging.value ? 1.14 : 1.0
  const sf = (desiredScale - orbScale.value) * 320 - orbScaleVel * 19
  orbScaleVel += sf * dt
  orbScale.value += orbScaleVel * dt
  if (Math.abs(desiredScale - orbScale.value) > 0.001 || Math.abs(orbScaleVel) > 0.003) {
    keepGoing = true
  } else {
    orbScale.value = desiredScale
    orbScaleVel = 0
  }

  // 3) Trailing viscous liquid droplet follows slightly behind the orb with sloshing inertia
  const trailTarget = clamp(displayNorm.value - clamp(dragVelNorm.value * 0.06, -0.14, 0.14), 0.06, 0.94)
  const df = (trailTarget - dropCenter.value) * 95 - dropVel * 12
  dropVel += df * dt
  dropCenter.value = clamp(dropCenter.value + dropVel * dt, 0.04, 0.96)

  // Droplet amplitude swells on motion & press, then gently undulates back to subtle organic contour
  const speedMag = Math.abs(dragVelNorm.value)
  const targetDropAmp = isDragging.value ? clamp(4.8 + speedMag * 4.5, 4.8, 12.5) : 0
  const af = (targetDropAmp - dropAmp.value) * 140 - dropAmpVel * 9.5
  dropAmpVel += af * dt
  dropAmp.value = clamp(dropAmp.value + dropAmpVel * dt, -3.5, 14)

  // Decay drag velocity & squash-stretch
  const decay = 1 - Math.exp(-12 * dt)
  dragVelNorm.value *= Math.exp(-10 * dt)
  orbSquashX.value += (1 - orbSquashX.value) * decay
  orbSquashY.value += (1 - orbSquashY.value) * decay

  // Gentle continuous wave phase while motion is active
  if (isDragging.value || Math.abs(dropAmp.value) > 0.15 || Math.abs(dropAmpVel) > 0.1) {
    wavePhase.value += dt * (4.2 + speedMag * 4)
    keepGoing = true
  } else {
    dropAmp.value = 0
    dropAmpVel = 0
  }

  if (keepGoing || isDragging.value) {
    rafId = requestAnimationFrame(stepPhysics)
  } else {
    rafId = null
  }
}

watch(
  () => props.hue,
  (h) => {
    const n = hueToNorm(h)
    targetNorm.value = n
    if (!isDragging.value) {
      if (typeof requestAnimationFrame === 'undefined') {
        displayNorm.value = n
        dropCenter.value = n
      } else {
        // Trigger a gentle liquid slosh ripple when hue jumps programmatically
        dropAmpVel = 46
        wakeLoop()
      }
    }
  }
)

function maybeHueFeedback(hue: number, force = false): void {
  const bucket = Math.round(hue / 15)
  if (!force && bucket === lastTickBucket) return
  lastTickBucket = bucket

  if (!isAndroidNative() && !isAndroidTouchMode.value) return
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (!force && now - lastTickAt < 38) return
  lastTickAt = now

  void triggerMobileHaptic('light')
  playWheelTickSound()
}

function updateFromPointer(clientX: number, trackVelocity: boolean): void {
  const el = trackRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const w = Math.max(80, rect.width)
  const pad = 20
  const usable = Math.max(20, w - pad * 2)
  const norm = clamp((clientX - rect.left - pad) / usable, 0, 1)

  if (trackVelocity) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const dt = Math.max(8, now - lastPointerTs)
    const vxNorm = ((clientX - lastClientX) / usable) / (dt / 1000)
    lastClientX = clientX
    lastPointerTs = now
    dragVelNorm.value = clamp(vxNorm, -4, 4)
    const stretch = clamp(Math.abs(vxNorm) * 0.045, 0, 0.11)
    orbSquashX.value = 1 + stretch
    orbSquashY.value = 1 - stretch * 0.6
  }

  displayNorm.value = norm
  targetNorm.value = norm

  const nextHue = Math.round(norm * 359)
  if (nextHue !== props.hue || props.isMono) {
    emit('update:hue', nextHue)
    maybeHueFeedback(nextHue)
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
  if (isAndroidNative() || isAndroidTouchMode.value) {
    unlockAudioContext()
  }
  cleanupListeners()
  activePointerId = typeof e.pointerId === 'number' ? e.pointerId : null
  touchDownX = e.clientX
  touchDownY = e.clientY
  lastClientX = e.clientX
  lastPointerTs = typeof performance !== 'undefined' ? performance.now() : Date.now()

  if (e.pointerType === 'touch') {
    // Wait for directional intent on touch so vertical page scrolling over the hue slider never alters accent color
    touchAxisLock = 'pending'
    isDragging.value = false
  } else {
    e.preventDefault()
    touchAxisLock = 'horizontal'
    isDragging.value = true
    dropAmpVel = 52
    updateFromPointer(e.clientX, false)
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
      // User is vertically scrolling the Settings page -> cancel cleanly without modifying hue
      touchAxisLock = 'none'
      activePointerId = null
      cleanupListeners()
      return
    }
    if (dx > 8 && dx >= dy) {
      touchAxisLock = 'horizontal'
      isDragging.value = true
      dropAmpVel = 52
      if (isAndroidNative() || isAndroidTouchMode.value) {
        void triggerMobileHaptic('light')
      }
      updateFromPointer(e.clientX, false)
      wakeLoop()
    }
    return
  }

  if (!isDragging.value) return
  if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
    finishDrag()
    return
  }
  updateFromPointer(e.clientX, true)
}

function onWindowPointerUp(e: PointerEvent): void {
  if (activePointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== activePointerId) return
  if (touchAxisLock === 'pending') {
    // Clean stationary tap on the rainbow bar -> jump smoothly to tapped hue
    touchAxisLock = 'none'
    activePointerId = null
    cleanupListeners()
    if (e.type === 'pointerup') {
      if (isAndroidNative() || isAndroidTouchMode.value) {
        void triggerMobileHaptic('light')
      }
      updateFromPointer(touchDownX, false)
      emit('commit-hue', Math.round(displayNorm.value * 359))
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
  // Gentle release slosh wave along the liquid tube
  dropAmpVel = -34
  emit('commit-hue', Math.round(displayNorm.value * 359))
  wakeLoop()
}

function onKeydown(e: KeyboardEvent): void {
  let delta = 0
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = 5
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -5
  if (delta !== 0) {
    e.preventDefault()
    const next = ((props.hue + delta) % 360 + 360) % 360
    emit('update:hue', next)
    emit('commit-hue', next)
    maybeHueFeedback(next, true)
  }
}

// Dynamic SVG viscous liquid rainbow tube path (viewBox 0 0 360 72, center line y = 36)
const tubeGeometry = computed(() => {
  const CY = 36
  const LEFT = 20
  const RIGHT = 340
  const R = 9.5 // base half-thickness (~19px glossy tube)
  const orbX = LEFT + displayNorm.value * (RIGHT - LEFT)
  const dropX = LEFT + dropCenter.value * (RIGHT - LEFT)
  const amp = dropAmp.value
  const phase = wavePhase.value

  const samples = 36
  const topPts: Array<[number, number]> = []
  const botPts: Array<[number, number]> = []

  for (let i = 0; i <= samples; i++) {
    const u = i / samples
    const x = LEFT + u * (RIGHT - LEFT)
    const endTaper = Math.sin(u * Math.PI) // 0 at tips so rounded ends stay pure circular

    // Gaussian liquid droplet bulge trailing behind the orb (mostly drooping gracefully on bottom edge like frame_mid.png!)
    const distDrop = (x - dropX) / 26
    const dropGaussian = Math.exp(-distDrop * distDrop)
    const botDroop = amp * dropGaussian * endTaper

    // Subtle upper metaball swell near the crystal orb + gentle travelling ripple
    const distOrb = (x - orbX) / 28
    const orbSwell = (isDragging.value ? 2.4 : 0.6) * Math.exp(-distOrb * distOrb) * endTaper
    const ripple = Math.sin(u * Math.PI * 5 - phase) * Math.min(1.6, Math.abs(amp) * 0.16) * endTaper

    const topY = CY - R - orbSwell * 0.9 - ripple * 0.45
    const botY = CY + R + orbSwell * 0.6 + botDroop + ripple * 0.55

    topPts.push([x, topY])
    botPts.push([x, botY])
  }

  const fmt = (n: number) => n.toFixed(1)
  let d = `M ${fmt(topPts[0][0])} ${fmt(topPts[0][1])}`
  for (let i = 1; i < topPts.length; i++) {
    d += ` L ${fmt(topPts[i][0])} ${fmt(topPts[i][1])}`
  }
  // Smooth right semicircular cap
  const rightTop = topPts[topPts.length - 1]
  const rightBot = botPts[botPts.length - 1]
  d += ` C ${fmt(RIGHT + R * 1.15)} ${fmt(rightTop[1])}, ${fmt(RIGHT + R * 1.15)} ${fmt(rightBot[1])}, ${fmt(rightBot[0])} ${fmt(rightBot[1])}`

  for (let i = botPts.length - 2; i >= 0; i--) {
    d += ` L ${fmt(botPts[i][0])} ${fmt(botPts[i][1])}`
  }
  // Smooth left semicircular cap
  const leftBot = botPts[0]
  const leftTop = topPts[0]
  d += ` C ${fmt(LEFT - R * 1.15)} ${fmt(leftBot[1])}, ${fmt(LEFT - R * 1.15)} ${fmt(leftTop[1])}, ${fmt(leftTop[0])} ${fmt(leftTop[1])} Z`

  // Upper glossy specular highlight ribbon following the liquid top contour
  let sheen = `M ${fmt(topPts[1][0])} ${fmt(topPts[1][1] + 3.2)}`
  for (let i = 2; i < topPts.length - 1; i++) {
    sheen += ` L ${fmt(topPts[i][0])} ${fmt(topPts[i][1] + 3.2)}`
  }

  return { path: d, sheenPath: sheen }
})

const activeHueColor = computed(() => (props.isMono ? '#71717a' : `hsl(${props.hue} 90% 54%)`))

const stageAmbientStyle = computed(() => {
  const pct = (displayNorm.value * 100).toFixed(1)
  if (props.isMono) {
    return {
      background: `radial-gradient(ellipse 68% 85% at ${pct}% 46%, rgba(148, 163, 184, 0.14) 0%, transparent 74%)`
    }
  }
  return {
    background: `radial-gradient(ellipse 68% 85% at ${pct}% 46%, hsla(${props.hue}, 92%, 62%, 0.22) 0%, hsla(${(props.hue + 28) % 360}, 86%, 68%, 0.08) 45%, transparent 76%)`
  }
})

const orbStyle = computed(() => {
  const p = clamp(displayNorm.value, 0, 1)
  const s = orbScale.value
  const sx = s * orbSquashX.value
  const sy = s * orbSquashY.value
  return {
    left: `calc(20px + (100% - 40px) * ${p.toFixed(5)})`,
    transform: `translate3d(-50%, -50%, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`,
    '--cb-orb-hue': props.isMono ? 'rgba(148, 163, 184, 0.72)' : `hsl(${props.hue} 92% 58%)`,
    '--cb-orb-glow': props.isMono ? 'rgba(148, 163, 184, 0.25)' : `hsla(${props.hue}, 92%, 58%, 0.42)`
  }
})

onMounted(() => {
  displayNorm.value = hueToNorm(props.hue)
  targetNorm.value = displayNorm.value
  dropCenter.value = displayNorm.value
})

onBeforeUnmount(() => {
  cleanupListeners()
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
})
</script>

<template>
  <div
    data-testid="liquid-hue-slider"
    class="cb-hue-stage relative overflow-hidden rounded-2xl border px-3.5 pb-3 pt-2.5 transition-colors"
    style="border-color: var(--border-subtle); background: var(--bg-surface-muted)"
  >
    <!-- Soft Ambient Hue Wash Backdrop (echoes the video's soft tinted studio glow) -->
    <div aria-hidden="true" class="pointer-events-none absolute inset-0 transition-[background] duration-150" :style="stageAmbientStyle" />

    <!-- Interactive Viscous Liquid Rainbow Tube + Crystal Orb Handle -->
    <div
      ref="trackRef"
      role="slider"
      tabindex="0"
      data-testid="liquid-hue-slider-track"
      :aria-label="isEn ? 'Accent Hue' : '强调色色相'"
      :aria-valuemin="0"
      :aria-valuemax="359"
      :aria-valuenow="hue"
      :data-dragging="isDragging ? 'true' : 'false'"
      class="relative z-10 mx-auto flex h-[72px] w-full max-w-[440px] touch-pan-y select-none items-center outline-none"
      :class="isDragging ? 'cursor-grabbing' : 'cursor-grab'"
      @pointerdown="onTrackPointerDown"
      @keydown="onKeydown"
    >
      <!-- Dynamic Viscous Liquid-Glass Rainbow Tube SVG -->
      <svg
        viewBox="0 0 360 72"
        class="pointer-events-none h-[72px] w-full overflow-visible"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <!-- Full 360° Vivid Iridescent Hue Spectrum -->
          <linearGradient id="cb-liquid-hue-spectrum" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#FF3B30" />
            <stop offset="17%" stop-color="#FFCC00" />
            <stop offset="33%" stop-color="#34C759" />
            <stop offset="50%" stop-color="#00C7BE" />
            <stop offset="67%" stop-color="#3B82F6" />
            <stop offset="83%" stop-color="#AF52DE" />
            <stop offset="100%" stop-color="#FF2D55" />
          </linearGradient>

          <!-- Vertical 3D Cylindrical Glass Refraction Shading over Spectrum -->
          <linearGradient id="cb-liquid-tube-depth" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="rgba(255, 255, 255, 0.56)" />
            <stop offset="28%" stop-color="rgba(255, 255, 255, 0.08)" />
            <stop offset="72%" stop-color="rgba(0, 0, 0, 0.08)" />
            <stop offset="100%" stop-color="rgba(0, 0, 0, 0.28)" />
          </linearGradient>

          <!-- Soft Luminous Drop Shadow under Liquid Tube -->
          <filter id="cb-liquid-tube-shadow" x="-10%" y="-40%" width="120%" height="200%">
            <feDropShadow dx="0" dy="5" stdDeviation="4.5" flood-color="rgba(0,0,0,0.22)" />
          </filter>
        </defs>

        <!-- Layer 1: Viscous Rainbow Core -->
        <path
          :d="tubeGeometry.path"
          fill="url(#cb-liquid-hue-spectrum)"
          filter="url(#cb-liquid-tube-shadow)"
          :opacity="isMono ? 0.45 : 0.96"
        />

        <!-- Layer 2: Cylindrical Glass Volume Shading & Crisp Refracted Rim -->
        <path
          :d="tubeGeometry.path"
          fill="url(#cb-liquid-tube-depth)"
          stroke="rgba(255, 255, 255, 0.52)"
          stroke-width="1.15"
        />

        <!-- Layer 3: Glossy Specular Highlight Ribbon following the liquid wave -->
        <path
          :d="tubeGeometry.sheenPath"
          fill="none"
          stroke="rgba(255, 255, 255, 0.72)"
          stroke-width="2.4"
          stroke-linecap="round"
        />
      </svg>

      <!-- Crystal Magnifier Orb Handle with < > Chevrons -->
      <div
        data-testid="liquid-hue-orb"
        class="cb-hue-orb pointer-events-none absolute top-1/2 flex h-[40px] w-[40px] items-center justify-center rounded-full will-change-transform"
        :class="{ 'is-dragging': isDragging }"
        :style="orbStyle"
      >
        <!-- Inner Luminous Glass Core -->
        <span aria-hidden="true" class="cb-hue-orb-core absolute inset-[2px] rounded-full" />
        <!-- Crisp Minimal < > Horizontal Drag Chevrons -->
        <svg viewBox="0 0 24 24" class="relative z-10 h-[17px] w-[17px] text-zinc-800" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9.5 8L5.5 12L9.5 16" />
          <path d="M14.5 8L18.5 12L14.5 16" />
        </svg>
      </div>
    </div>

    <!-- Bottom Centered Hue Degree Readout + Subtle Minimal Mono Toggle -->
    <div class="relative z-10 mt-1 flex items-center justify-center gap-3">
      <div
        data-testid="liquid-hue-readout"
        class="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums"
        style="color: var(--text-primary)"
      >
        <span
          class="h-2.5 w-2.5 rounded-full border border-white/50 shadow-sm"
          :style="{ backgroundColor: activeHueColor }"
        />
        <span>{{ isMono ? (isEn ? 'Mono' : '极简黑白') : `${hue}°` }}</span>
      </div>

      <button
        type="button"
        data-testid="accent-mono-toggle"
        class="cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all active:scale-95"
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
.cb-hue-orb {
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.96) 0%, var(--cb-orb-hue, #3b82f6) 52%, rgba(255, 255, 255, 0.92) 100%);
  box-shadow:
    0 8px 20px -4px var(--cb-orb-glow, rgba(59, 130, 246, 0.42)),
    0 3px 10px -2px rgba(0, 0, 0, 0.24),
    inset 0 1.5px 1.5px rgba(255, 255, 255, 0.95);
  transition: box-shadow 180ms ease;
}

.cb-hue-orb.is-dragging {
  box-shadow:
    0 12px 26px -4px var(--cb-orb-glow, rgba(59, 130, 246, 0.56)),
    0 4px 12px -2px rgba(0, 0, 0, 0.28),
    inset 0 2px 2px rgba(255, 255, 255, 0.98);
}

.cb-hue-orb-core {
  background: radial-gradient(
    115% 115% at 32% 24%,
    rgba(255, 255, 255, 0.98) 0%,
    rgba(248, 250, 252, 0.92) 60%,
    rgba(232, 238, 248, 0.88) 100%
  );
  box-shadow:
    inset 0 1.5px 2px rgba(255, 255, 255, 0.96),
    inset 0 -2px 4px color-mix(in srgb, var(--cb-orb-hue, #3b82f6) 24%, transparent);
}
</style>
