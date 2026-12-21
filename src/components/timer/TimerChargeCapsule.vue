<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, Timer } from 'lucide-vue-next'

type TimerChargeState = 'idle' | 'holding' | 'ready' | 'running'

const props = withDefaults(
  defineProps<{
    state: TimerChargeState
    /** 0..100 charge percentage during holding */
    progress: number
    startMode: 'hold' | 'instant'
    abortFlash?: boolean
    isDark?: boolean
    isEn?: boolean
    hintText?: string
  }>(),
  {
    abortFlash: false,
    isDark: false,
    isEn: false,
    hintText: ''
  }
)

// SVG coordinate system: 320 x 98, capsule centered vertically at cy = 56
const W = 320
const CY = 56
const BASE_LEFT = 24
const BASE_RIGHT = 296
const BASE_H = 21 // 42px resting capsule height
const READY_HALF_W = 76 // contracts to ~152px plump emerald pill when charged
const READY_H = 22.5

// Smooth animated morph variables driven by rAF for springy organic transitions
const animProgress = ref(0) // 0..1 position of the traveling bulge
const animBulge = ref(0) // 0..1 intensity of elastic wall swelling
const animFill = ref(0) // 0..1 emerald full-capsule flood
const animContract = ref(0) // 0..1 contraction into compact "✓ Ready" pill
const showBubbles = ref(false)

let rafId = 0
let lastTs = 0
let readyPhaseTimer: ReturnType<typeof setTimeout> | null = null
let readyPhase = ref<'none' | 'flood' | 'pill'>('none')
let contractVel = 0

function clearReadyTimer() {
  if (readyPhaseTimer !== null) {
    clearTimeout(readyPhaseTimer)
    readyPhaseTimer = null
  }
}

function wakeLoop() {
  if (rafId || typeof requestAnimationFrame === 'undefined') return
  lastTs = performance.now()
  rafId = requestAnimationFrame(step)
}

function step(now: number) {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000))
  lastTs = now

  const targetProgress =
    props.state === 'ready'
      ? 1
      : props.state === 'holding'
        ? Math.max(0.02, Math.min(1, props.progress / 100))
        : 0

  const targetBulge =
    props.state === 'holding'
      ? 1
      : props.state === 'ready' && readyPhase.value === 'flood'
        ? 0.72
        : 0

  const targetFill = props.state === 'ready' ? 1 : 0
  const targetContract = props.state === 'ready' && readyPhase.value === 'pill' ? 1 : 0

  const kPos = 1 - Math.exp(-20 * dt)
  const kBulge = 1 - Math.exp(-15 * dt)
  const kFill = 1 - Math.exp(-16 * dt)

  animProgress.value += (targetProgress - animProgress.value) * kPos
  animBulge.value += (targetBulge - animBulge.value) * kBulge
  animFill.value += (targetFill - animFill.value) * kFill

  // Damped spring with crisp ~8% overshoot for the ready pill contraction (matches reference frame 00:04!)
  const stiffness = 260
  const damping = 21
  const force = (targetContract - animContract.value) * stiffness - contractVel * damping
  contractVel += force * dt
  animContract.value += contractVel * dt

  const settled =
    Math.abs(targetProgress - animProgress.value) < 0.002 &&
    Math.abs(targetBulge - animBulge.value) < 0.002 &&
    Math.abs(targetFill - animFill.value) < 0.002 &&
    Math.abs(targetContract - animContract.value) < 0.002 &&
    Math.abs(contractVel) < 0.008

  if (settled) {
    animProgress.value = targetProgress
    animBulge.value = targetBulge
    animFill.value = targetFill
    animContract.value = targetContract
    contractVel = 0
    rafId = 0
  } else {
    rafId = requestAnimationFrame(step)
  }
}

watch(
  () => [props.state, props.progress] as const,
  ([nextState], prev) => {
    const prevState = prev?.[0]
    if (nextState === 'ready' && prevState !== 'ready') {
      clearReadyTimer()
      readyPhase.value = 'flood'
      showBubbles.value = false
      // Phase 1 (170ms): full-width emerald flood with right-end swell -> Phase 2: elastic snap into compact pill + micro-bubbles!
      readyPhaseTimer = setTimeout(() => {
        readyPhaseTimer = null
        if (props.state === 'ready') {
          readyPhase.value = 'pill'
          showBubbles.value = true
          wakeLoop()
        }
      }, 170)
    } else if (nextState !== 'ready') {
      clearReadyTimer()
      readyPhase.value = 'none'
      showBubbles.value = false
    }
    wakeLoop()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearReadyTimer()
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
})

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

// Compute organic peristaltic capsule SVG path:
// Smooth top wall + semicircular right cap + smooth bottom wall + semicircular left cap
const capsuleGeom = computed(() => {
  const c = Math.max(-0.08, Math.min(1.12, animContract.value))
  const left = lerp(BASE_LEFT, W / 2 - READY_HALF_W, c)
  const right = lerp(BASE_RIGHT, W / 2 + READY_HALF_W, c)
  const halfH = lerp(BASE_H, READY_H, Math.max(0, Math.min(1, c)))

  const capR = halfH
  const segLeft = left + capR
  const segRight = right - capR
  const span = Math.max(8, segRight - segLeft)

  const bulgeAmp = 12.5 * animBulge.value * (1 - Math.max(0, Math.min(1, c)))
  const sigma = 25
  const bulgeX = lerp(segLeft + 6, segRight - 6, animProgress.value)

  const swellAt = (x: number): number => {
    if (bulgeAmp < 0.05) return 0
    const d = x - bulgeX
    return bulgeAmp * Math.exp(-(d * d) / (2 * sigma * sigma))
  }

  const samples = 44
  const topPts: Array<[number, number]> = []
  const botPts: Array<[number, number]> = []

  for (let i = 0; i <= samples; i++) {
    const x = segLeft + (span * i) / samples
    const sw = swellAt(x)
    topPts.push([x, CY - (halfH + sw)])
    botPts.push([x, CY + (halfH + sw)])
  }

  // Right cap radius adapts smoothly when the bulge reaches the right end (just like frames 00:02 & 00:09!)
  const rRight = halfH + swellAt(segRight)
  const rLeft = halfH + swellAt(segLeft)

  let d = `M ${topPts[0][0].toFixed(2)} ${topPts[0][1].toFixed(2)}`
  for (let i = 1; i < topPts.length; i++) {
    d += ` L ${topPts[i][0].toFixed(2)} ${topPts[i][1].toFixed(2)}`
  }
  // Semicircular right endcap
  d += ` A ${rRight.toFixed(2)} ${rRight.toFixed(2)} 0 0 1 ${botPts[botPts.length - 1][0].toFixed(2)} ${botPts[botPts.length - 1][1].toFixed(2)}`
  for (let i = botPts.length - 2; i >= 0; i--) {
    d += ` L ${botPts[i][0].toFixed(2)} ${botPts[i][1].toFixed(2)}`
  }
  // Semicircular left endcap
  d += ` A ${rLeft.toFixed(2)} ${rLeft.toFixed(2)} 0 0 1 ${topPts[0][0].toFixed(2)} ${topPts[0][1].toFixed(2)} Z`

  // Inner dashed outline path (visible in idle resting state like frame 00:05)
  const dashInset = 4.5
  const dLeft = left + dashInset
  const dRight = right - dashInset
  const dH = halfH - dashInset

  return {
    path: d,
    bulgeX,
    bulgeTopY: CY - (halfH + bulgeAmp),
    left,
    right,
    halfH,
    dLeft,
    dRight,
    dH
  }
})

const displayPercent = computed(() => {
  if (props.state === 'ready') return 100
  return Math.max(1, Math.min(99, Math.round(props.progress)))
})

const showFloatingPercent = computed(
  () => props.state === 'holding' || (props.state === 'ready' && readyPhase.value === 'flood')
)

const percentColor = computed(() => {
  if (props.state === 'ready') return '#10B981'
  if (props.progress >= 72) return '#D97706'
  return props.isDark ? '#CBD5E1' : '#64748B'
})

const showTravelingBadge = computed(
  () => props.state === 'holding' && animBulge.value > 0.12
)

const showReadyPillLabel = computed(
  () => props.state === 'ready' && readyPhase.value === 'pill'
)

const BUBBLES = [
  { x: 224, y: 26, r: 3.6, dx: '12px', dy: '-14px', delay: '0ms' },
  { x: 234, y: 34, r: 2.3, dx: '18px', dy: '-9px', delay: '50ms' },
  { x: 214, y: 21, r: 2.0, dx: '5px', dy: '-16px', delay: '90ms' },
  { x: 242, y: 44, r: 2.8, dx: '16px', dy: '-4px', delay: '40ms' },
  { x: 96, y: 27, r: 2.4, dx: '-12px', dy: '-13px', delay: '70ms' },
  { x: 108, y: 22, r: 1.8, dx: '-6px', dy: '-15px', delay: '120ms' }
] as const
</script>

<template>
  <div
    data-testid="timer-hold-progress"
    class="relative z-10 mt-3 flex w-[284px] max-w-full flex-col items-center select-none sm:w-[316px]"
    :class="[
      abortFlash && state === 'idle' ? 'cb-timer-hold-abort' : '',
      state === 'holding' && progress >= 80 ? 'cb-timer-tremble' : ''
    ]"
  >
    <div class="relative w-full" style="aspect-ratio: 320 / 98">
      <svg
        viewBox="0 0 320 98"
        class="h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <!-- Sculpted Frosted Silicone Shell Gradient (Light & Dark tuned) -->
          <linearGradient id="cb-charge-shell-light" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="rgba(255, 255, 255, 0.88)" />
            <stop offset="55%" stop-color="rgba(241, 245, 249, 0.72)" />
            <stop offset="100%" stop-color="rgba(226, 232, 240, 0.78)" />
          </linearGradient>
          <linearGradient id="cb-charge-shell-dark" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="rgba(51, 65, 85, 0.68)" />
            <stop offset="55%" stop-color="rgba(30, 41, 59, 0.76)" />
            <stop offset="100%" stop-color="rgba(15, 23, 42, 0.82)" />
          </linearGradient>

          <!-- Travelling Luminous Charge Sweep -->
          <linearGradient id="cb-charge-trail" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="rgba(245, 158, 11, 0.14)" />
            <stop offset="68%" stop-color="rgba(245, 158, 11, 0.34)" />
            <stop offset="100%" stop-color="rgba(16, 185, 129, 0.42)" />
          </linearGradient>

          <!-- Lush Emerald Charged Fill (Frames 00:03, 00:04, 00:10) -->
          <linearGradient id="cb-charge-emerald" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#34D399" />
            <stop offset="48%" stop-color="#10B981" />
            <stop offset="100%" stop-color="#059669" />
          </linearGradient>

          <clipPath id="cb-charge-capsule-clip">
            <path :d="capsuleGeom.path" />
          </clipPath>

          <filter id="cb-charge-soft-shadow" x="-16%" y="-24%" width="132%" height="156%">
            <feDropShadow
              dx="0"
              dy="4"
              stdDeviation="5"
              :flood-color="state === 'ready' ? 'rgba(16, 185, 129, 0.36)' : isDark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(15, 23, 42, 0.14)'"
            />
          </filter>
        </defs>

        <!-- Outer Frosted Glass Cushion Halo (gives the tactile silicone lip from the video) -->
        <path
          :d="capsuleGeom.path"
          fill="none"
          :stroke="
            state === 'ready'
              ? 'rgba(16, 185, 129, 0.24)'
              : isDark
                ? 'rgba(255, 255, 255, 0.08)'
                : 'rgba(148, 163, 184, 0.22)'
          "
          stroke-width="6.5"
          stroke-linejoin="round"
        />

        <!-- Main Elastic Capsule Body -->
        <path
          :d="capsuleGeom.path"
          :fill="isDark ? 'url(#cb-charge-shell-dark)' : 'url(#cb-charge-shell-light)'"
          :stroke="isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.95)'"
          stroke-width="1.35"
          filter="url(#cb-charge-soft-shadow)"
        />

        <!-- Clipped Interior: Sweeping Trail + Travelling Mini Cube Badge + Emerald Flood -->
        <g clip-path="url(#cb-charge-capsule-clip)">
          <!-- Progressive warm trail behind the traveling bulge while holding -->
          <rect
            v-if="state === 'holding'"
            :x="capsuleGeom.left"
            :y="CY - 40"
            :width="Math.max(0, capsuleGeom.bulgeX - capsuleGeom.left + 12)"
            height="80"
            fill="url(#cb-charge-trail)"
          />

          <!-- Travelling Glossy Mini 3x3 Rubik's Cube Emblem inside the Elastic Bulge -->
          <g
            v-if="showTravelingBadge"
            :transform="`translate(${capsuleGeom.bulgeX.toFixed(1)}, ${CY})`"
          >
            <rect
              x="-14"
              y="-15"
              width="28"
              height="30"
              rx="7"
              :fill="isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.94)'"
              :stroke="progress >= 72 ? 'rgba(16, 185, 129, 0.65)' : 'rgba(245, 158, 11, 0.5)'"
              stroke-width="1.2"
            />
            <!-- Tiny crisp 3x3 WCA colored stickers -->
            <rect x="-8.5" y="-9.5" width="4.8" height="4.8" rx="1" fill="#F8FAFC" stroke="rgba(15,23,42,0.22)" stroke-width="0.4" />
            <rect x="-2.4" y="-9.5" width="4.8" height="4.8" rx="1" fill="#FACC15" />
            <rect x="3.7" y="-9.5" width="4.8" height="4.8" rx="1" fill="#22C55E" />
            <rect x="-8.5" y="-3.4" width="4.8" height="4.8" rx="1" fill="#2563EB" />
            <rect x="-2.4" y="-3.4" width="4.8" height="4.8" rx="1" fill="#EF4444" />
            <rect x="3.7" y="-3.4" width="4.8" height="4.8" rx="1" fill="#F97316" />
            <rect x="-8.5" y="2.7" width="4.8" height="4.8" rx="1" fill="#22C55E" />
            <rect x="-2.4" y="2.7" width="4.8" height="4.8" rx="1" fill="#F8FAFC" stroke="rgba(15,23,42,0.22)" stroke-width="0.4" />
            <rect x="3.7" y="2.7" width="4.8" height="4.8" rx="1" fill="#2563EB" />
          </g>

          <!-- Emerald Green Flood on 100% Ready -->
          <path
            v-if="animFill > 0.01"
            :d="capsuleGeom.path"
            fill="url(#cb-charge-emerald)"
            :opacity="animFill.toFixed(3)"
          />

          <!-- Top Specular Gloss Highlight -->
          <path
            :d="`M ${(capsuleGeom.left + 20).toFixed(1)} ${(CY - capsuleGeom.halfH + 4).toFixed(1)} L ${(capsuleGeom.right - 20).toFixed(1)} ${(CY - capsuleGeom.halfH + 4).toFixed(1)}`"
            stroke="rgba(255, 255, 255, 0.36)"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </g>

        <!-- Dashed Inner Resting Border (Idle in Hold Mode, like reference frame 00:05) -->
        <rect
          v-if="state === 'idle' && startMode === 'hold'"
          :x="capsuleGeom.dLeft"
          :y="CY - capsuleGeom.dH"
          :width="Math.max(16, capsuleGeom.dRight - capsuleGeom.dLeft)"
          :height="capsuleGeom.dH * 2"
          :rx="capsuleGeom.dH"
          fill="none"
          :stroke="abortFlash ? 'rgba(245, 158, 11, 0.7)' : isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(100, 116, 139, 0.32)'"
          stroke-width="1.25"
          stroke-dasharray="4 3.5"
        />

        <!-- Delicate Floating Micro-Bubbles on Elastic Ready Pop (Frame 00:04) -->
        <g v-if="showBubbles">
          <circle
            v-for="(b, idx) in BUBBLES"
            :key="idx"
            :cx="b.x"
            :cy="b.y"
            :r="b.r"
            class="cb-charge-bubble"
            :style="{
              '--bx': b.dx,
              '--by': b.dy,
              animationDelay: b.delay
            }"
            fill="rgba(52, 211, 153, 0.55)"
            stroke="rgba(255, 255, 255, 0.8)"
            stroke-width="0.9"
          />
        </g>
      </svg>

      <!-- Floating Percentage Riding Directly Above the Moving Bulge Peak -->
      <div
        v-if="showFloatingPercent"
        class="pointer-events-none absolute font-mono text-[11.5px] font-bold tabular-nums transition-colors duration-150"
        :style="{
          left: `${(capsuleGeom.bulgeX / W) * 100}%`,
          top: `${Math.max(2, ((capsuleGeom.bulgeTopY - 19) / 98) * 100)}%`,
          transform: 'translateX(-50%)',
          color: percentColor
        }"
      >
        {{ displayPercent }}%
      </div>

      <!-- Centered Interactive Capsule Copy Overlay -->
      <div
        class="pointer-events-none absolute inset-x-0 flex items-center justify-center"
        :style="{ top: `${((CY - 16) / 98) * 100}%`, height: `${(32 / 98) * 100}%` }"
      >
        <!-- Ready Compact Pill Label -->
        <div
          v-if="showReadyPillLabel"
          class="inline-flex items-center gap-1.5 text-[12.5px] font-bold tracking-wide text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
        >
          <Check class="h-4 w-4 stroke-[3]" />
          <span>{{ isEn ? 'Release!' : '松手起表' }}</span>
        </div>

        <!-- Charging Center Label (subtle translucent contrast over bulge) -->
        <div
          v-else-if="state === 'holding'"
          class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
          :style="{
            color: isDark ? 'rgba(248, 250, 252, 0.92)' : 'rgba(15, 23, 42, 0.85)',
            textShadow: isDark ? '0 1px 4px rgba(0,0,0,0.5)' : '0 1px 4px rgba(255,255,255,0.85)'
          }"
        >
          <span>{{ isEn ? 'Charging...' : '长按蓄力中' }}</span>
        </div>

        <!-- Idle Resting Pill Label -->
        <div
          v-else-if="state === 'idle' && startMode === 'hold'"
          class="inline-flex items-center gap-1.5 text-[11.5px] font-semibold"
          :style="{ color: abortFlash ? '#D97706' : 'var(--text-secondary)' }"
        >
          <Timer class="h-3.5 w-3.5 opacity-75" />
          <span>
            {{
              abortFlash
                ? isEn
                  ? 'Hold full 1.0s!'
                  : '需长按满 1.0 秒'
                : hintText || (isEn ? 'Hold 1.0s to charge' : '长按此处 1.0s 蓄力起表')
            }}
          </span>
        </div>

        <!-- Instant Mode or Running subtle status -->
        <div
          v-else-if="state === 'running'"
          class="inline-flex items-center gap-1.5 text-[11.5px] font-semibold"
          style="color: var(--accent)"
        >
          <span>{{ isEn ? 'Timing · Tap to stop' : '计时中 · 轻触任意处停表' }}</span>
        </div>

        <div
          v-else
          class="inline-flex items-center gap-1.5 text-[11.5px] font-semibold"
          style="color: var(--text-secondary)"
        >
          <Timer class="h-3.5 w-3.5 opacity-75" />
          <span>{{ hintText || (isEn ? 'Tap to start / stop' : '轻触此处立即起停') }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes cb-charge-bubble-pop {
  0% {
    opacity: 0;
    transform: translate3d(0, 4px, 0) scale(0.35);
  }
  30% {
    opacity: 0.95;
    transform: translate3d(calc(var(--bx) * 0.45), calc(var(--by) * 0.45), 0) scale(1.08);
  }
  100% {
    opacity: 0;
    transform: translate3d(var(--bx), var(--by), 0) scale(0.55);
  }
}

.cb-charge-bubble {
  transform-box: fill-box;
  transform-origin: center;
  animation: cb-charge-bubble-pop 820ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
</style>
