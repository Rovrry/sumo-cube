<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, Timer } from 'lucide-vue-next'

type TimerCapsuleState = 'idle' | 'ready' | 'running'

const props = withDefaults(
  defineProps<{
    state: TimerCapsuleState
    isDark?: boolean
    isEn?: boolean
    hintText?: string
  }>(),
  {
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
const BASE_H = 21
const READY_HALF_W = 80 // contracts to ~160px plump emerald pill when pressed & armed
const READY_H = 22.5
const RUN_HALF_W = 112 // streamlined glowing pill while timer is running
const RUN_H = 19.5
const SURGE_DURATION_MS = 185

// Smooth rAF spring morph variables
const animProgress = ref(0) // 0..1 rapid peristaltic bulge sweep on press-down
const animBulge = ref(0) // 0..1 elastic wall swelling during rapid arming sweep
const animFill = ref(0) // 0..1 emerald energy flood
const animContract = ref(0) // 0..1 contraction into compact "✓ Release to start" pill
const animRunning = ref(0) // 0..1 streamlined running capsule morph
const showBubbles = ref(false)
const readyPhase = ref<'none' | 'surge' | 'pill'>('none')

let rafId = 0
let lastTs = 0
let surgeStartTs = 0
let contractVel = 0
let runVel = 0

function wakeLoop() {
  if (rafId || typeof requestAnimationFrame === 'undefined') return
  lastTs = performance.now()
  rafId = requestAnimationFrame(step)
}

function step(now: number) {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000))
  lastTs = now

  // Advance rapid press-down peristaltic surge automatically into compact emerald pill
  if (props.state === 'ready' && readyPhase.value === 'surge') {
    const t = Math.min(1, Math.max(0, (now - surgeStartTs) / SURGE_DURATION_MS))
    const eased = 1 - Math.pow(1 - t, 3)
    animProgress.value = eased
    if (t >= 1) {
      readyPhase.value = 'pill'
      showBubbles.value = true
    }
  } else if (props.state !== 'ready') {
    const kReset = 1 - Math.exp(-18 * dt)
    animProgress.value += (0 - animProgress.value) * kReset
  }

  const targetBulge = props.state === 'ready' && readyPhase.value === 'surge' ? 1 : 0
  const targetFill = props.state === 'ready' ? 1 : 0
  const targetContract = props.state === 'ready' && readyPhase.value === 'pill' ? 1 : 0
  const targetRunning = props.state === 'running' ? 1 : 0

  const kBulge = 1 - Math.exp(-22 * dt)
  const kFill = 1 - Math.exp(-20 * dt)

  animBulge.value += (targetBulge - animBulge.value) * kBulge
  animFill.value += (targetFill - animFill.value) * kFill

  // Crisp damped spring with subtle ~7% overshoot for the ready pill pop
  const cForce = (targetContract - animContract.value) * 300 - contractVel * 21
  contractVel += cForce * dt
  animContract.value += contractVel * dt

  // Smooth elastic spring for running streamlined pill
  const rForce = (targetRunning - animRunning.value) * 240 - runVel * 22
  runVel += rForce * dt
  animRunning.value += runVel * dt

  const surging = props.state === 'ready' && readyPhase.value === 'surge'
  const settled =
    !surging &&
    Math.abs(targetBulge - animBulge.value) < 0.002 &&
    Math.abs(targetFill - animFill.value) < 0.002 &&
    Math.abs(targetContract - animContract.value) < 0.002 &&
    Math.abs(contractVel) < 0.008 &&
    Math.abs(targetRunning - animRunning.value) < 0.002 &&
    Math.abs(runVel) < 0.008 &&
    (props.state === 'ready' || animProgress.value < 0.005)

  if (settled) {
    animBulge.value = targetBulge
    animFill.value = targetFill
    animContract.value = targetContract
    animRunning.value = targetRunning
    if (props.state !== 'ready') animProgress.value = 0
    contractVel = 0
    runVel = 0
    rafId = 0
  } else {
    rafId = requestAnimationFrame(step)
  }
}

watch(
  () => props.state,
  (nextState, prevState) => {
    if (nextState === 'ready' && prevState !== 'ready') {
      readyPhase.value = 'surge'
      surgeStartTs = typeof performance !== 'undefined' ? performance.now() : Date.now()
      animProgress.value = 0.04
      showBubbles.value = false
    } else if (nextState !== 'ready') {
      readyPhase.value = 'none'
      showBubbles.value = false
    }
    wakeLoop()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
})

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

const capsuleGeom = computed(() => {
  const c = Math.max(-0.08, Math.min(1.12, animContract.value))
  const r = Math.max(-0.06, Math.min(1.08, animRunning.value))

  // Blend resting full width -> ready compact pill -> running streamlined pill
  const readyLeft = W / 2 - READY_HALF_W
  const readyRight = W / 2 + READY_HALF_W
  const runLeft = W / 2 - RUN_HALF_W
  const runRight = W / 2 + RUN_HALF_W

  let left = lerp(BASE_LEFT, readyLeft, c)
  let right = lerp(BASE_RIGHT, readyRight, c)
  let halfH = lerp(BASE_H, READY_H, Math.max(0, Math.min(1, c)))

  if (Math.abs(r) > 0.001) {
    left = lerp(left, runLeft, r)
    right = lerp(right, runRight, r)
    halfH = lerp(halfH, RUN_H, Math.max(0, Math.min(1, r)))
  }

  const capR = halfH
  const segLeft = left + capR
  const segRight = right - capR
  const span = Math.max(8, segRight - segLeft)

  const bulgeAmp = 11.5 * animBulge.value * (1 - Math.max(0, Math.min(1, c)))
  const sigma = 24
  const bulgeX = lerp(segLeft + 6, segRight - 6, animProgress.value)

  const swellAt = (x: number): number => {
    if (bulgeAmp < 0.05) return 0
    const d = x - bulgeX
    return bulgeAmp * Math.exp(-(d * d) / (2 * sigma * sigma))
  }

  const samples = 40
  const topPts: Array<[number, number]> = []
  const botPts: Array<[number, number]> = []

  for (let i = 0; i <= samples; i++) {
    const x = segLeft + (span * i) / samples
    const sw = swellAt(x)
    topPts.push([x, CY - (halfH + sw)])
    botPts.push([x, CY + (halfH + sw)])
  }

  const rRight = halfH + swellAt(segRight)
  const rLeft = halfH + swellAt(segLeft)

  let d = `M ${topPts[0][0].toFixed(2)} ${topPts[0][1].toFixed(2)}`
  for (let i = 1; i < topPts.length; i++) {
    d += ` L ${topPts[i][0].toFixed(2)} ${topPts[i][1].toFixed(2)}`
  }
  d += ` A ${rRight.toFixed(2)} ${rRight.toFixed(2)} 0 0 1 ${botPts[botPts.length - 1][0].toFixed(2)} ${botPts[botPts.length - 1][1].toFixed(2)}`
  for (let i = botPts.length - 2; i >= 0; i--) {
    d += ` L ${botPts[i][0].toFixed(2)} ${botPts[i][1].toFixed(2)}`
  }
  d += ` A ${rLeft.toFixed(2)} ${rLeft.toFixed(2)} 0 0 1 ${topPts[0][0].toFixed(2)} ${topPts[0][1].toFixed(2)} Z`

  const dashInset = 4.5
  return {
    path: d,
    bulgeX,
    left,
    right,
    halfH,
    dLeft: left + dashInset,
    dRight: right - dashInset,
    dH: halfH - dashInset
  }
})

const showTravelingBadge = computed(
  () => props.state === 'ready' && readyPhase.value === 'surge' && animBulge.value > 0.14
)

const BUBBLES = [
  { x: 228, y: 26, r: 3.5, dx: '12px', dy: '-14px', delay: '0ms' },
  { x: 238, y: 34, r: 2.3, dx: '18px', dy: '-9px', delay: '45ms' },
  { x: 216, y: 21, r: 2.0, dx: '5px', dy: '-16px', delay: '85ms' },
  { x: 244, y: 44, r: 2.7, dx: '15px', dy: '-4px', delay: '35ms' },
  { x: 92, y: 27, r: 2.4, dx: '-12px', dy: '-13px', delay: '65ms' },
  { x: 106, y: 22, r: 1.8, dx: '-6px', dy: '-15px', delay: '110ms' }
] as const
</script>

<template>
  <div
    data-testid="timer-hold-progress"
    class="relative z-10 mt-3 flex w-[284px] max-w-full flex-col items-center select-none sm:w-[316px]"
  >
    <div class="relative w-full" style="aspect-ratio: 320 / 98">
      <svg
        viewBox="0 0 320 98"
        class="h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cb-charge-shell-light" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="rgba(255, 255, 255, 0.9)" />
            <stop offset="55%" stop-color="rgba(241, 245, 249, 0.74)" />
            <stop offset="100%" stop-color="rgba(226, 232, 240, 0.8)" />
          </linearGradient>
          <linearGradient id="cb-charge-shell-dark" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="rgba(51, 65, 85, 0.7)" />
            <stop offset="55%" stop-color="rgba(30, 41, 59, 0.78)" />
            <stop offset="100%" stop-color="rgba(15, 23, 42, 0.84)" />
          </linearGradient>

          <linearGradient id="cb-charge-trail" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="rgba(16, 185, 129, 0.16)" />
            <stop offset="65%" stop-color="rgba(52, 211, 153, 0.48)" />
            <stop offset="100%" stop-color="rgba(16, 185, 129, 0.78)" />
          </linearGradient>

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
              :flood-color="
                state === 'ready'
                  ? 'rgba(16, 185, 129, 0.42)'
                  : state === 'running'
                    ? 'rgba(59, 130, 246, 0.24)'
                    : isDark
                      ? 'rgba(0, 0, 0, 0.48)'
                      : 'rgba(15, 23, 42, 0.14)'
              "
            />
          </filter>
        </defs>

        <!-- Alive Breathing Outer Emerald Aura Ring while holding -->
        <path
          v-if="state === 'ready' && readyPhase === 'pill'"
          :d="capsuleGeom.path"
          fill="none"
          stroke="rgba(16, 185, 129, 0.42)"
          stroke-width="2.2"
          class="cb-ready-halo-pulse"
        />

        <!-- Outer Frosted Cushion Halo -->
        <path
          :d="capsuleGeom.path"
          fill="none"
          :stroke="
            state === 'ready'
              ? 'rgba(16, 185, 129, 0.28)'
              : state === 'running'
                ? 'rgba(59, 130, 246, 0.18)'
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
          :stroke="
            state === 'running'
              ? 'var(--accent)'
              : isDark
                ? 'rgba(255, 255, 255, 0.2)'
                : 'rgba(255, 255, 255, 0.95)'
          "
          :stroke-width="state === 'running' ? '1.5' : '1.35'"
          filter="url(#cb-charge-soft-shadow)"
        />

        <!-- Clipped Interior: Rapid Emerald Sweep + Mini Cube + Full Emerald Pill Fill -->
        <g clip-path="url(#cb-charge-capsule-clip)">
          <rect
            v-if="state === 'ready' && readyPhase === 'surge'"
            :x="capsuleGeom.left"
            :y="CY - 40"
            :width="Math.max(0, capsuleGeom.bulgeX - capsuleGeom.left + 14)"
            height="80"
            fill="url(#cb-charge-trail)"
          />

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
              :fill="isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.95)'"
              stroke="rgba(16, 185, 129, 0.72)"
              stroke-width="1.25"
            />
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

          <!-- Lush Emerald Armed Fill -->
          <path
            v-if="animFill > 0.01"
            :d="capsuleGeom.path"
            fill="url(#cb-charge-emerald)"
            :opacity="(readyPhase === 'surge' ? animFill * 0.45 : animFill).toFixed(3)"
          />

          <!-- Top Specular Gloss Highlight -->
          <path
            :d="`M ${(capsuleGeom.left + 20).toFixed(1)} ${(CY - capsuleGeom.halfH + 4).toFixed(1)} L ${(capsuleGeom.right - 20).toFixed(1)} ${(CY - capsuleGeom.halfH + 4).toFixed(1)}`"
            stroke="rgba(255, 255, 255, 0.38)"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </g>

        <!-- Dashed Inner Resting Border (Idle) -->
        <rect
          v-if="state === 'idle'"
          :x="capsuleGeom.dLeft"
          :y="CY - capsuleGeom.dH"
          :width="Math.max(16, capsuleGeom.dRight - capsuleGeom.dLeft)"
          :height="capsuleGeom.dH * 2"
          :rx="capsuleGeom.dH"
          fill="none"
          :stroke="isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(100, 116, 139, 0.32)'"
          stroke-width="1.25"
          stroke-dasharray="4 3.5"
        />

        <!-- Delicate Floating Micro-Bubbles on Ready Pill Pop -->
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
            fill="rgba(52, 211, 153, 0.58)"
            stroke="rgba(255, 255, 255, 0.85)"
            stroke-width="0.9"
          />
        </g>
      </svg>

      <!-- Centered Interactive Capsule Copy Overlay -->
      <div
        class="pointer-events-none absolute inset-x-0 flex items-center justify-center"
        :style="{ top: `${((CY - 16) / 98) * 100}%`, height: `${(32 / 98) * 100}%` }"
      >
        <!-- Armed Ready Pill Label -->
        <div
          v-if="state === 'ready'"
          class="inline-flex items-center gap-1.5 text-[12.5px] font-bold tracking-wide transition-transform duration-150"
          :style="
            readyPhase === 'pill'
              ? { color: '#ffffff', textShadow: '0 1px 2px rgba(0,0,0,0.22)' }
              : { color: '#059669', textShadow: isDark ? '0 1px 4px rgba(0,0,0,0.45)' : '0 1px 4px rgba(255,255,255,0.85)' }
          "
        >
          <Check class="h-4 w-4 stroke-[3]" />
          <span>{{ isEn ? 'Release to Start!' : '松手开始计时' }}</span>
        </div>

        <!-- Running Live Status -->
        <div
          v-else-if="state === 'running'"
          class="inline-flex items-center gap-2 text-[11.5px] font-semibold"
          style="color: var(--accent)"
        >
          <span class="cb-live-dot h-2 w-2 rounded-full" style="background: var(--accent)" />
          <span>{{ isEn ? 'Timing · Tap to stop' : '计时中 · 轻触任意处停表' }}</span>
        </div>

        <!-- Idle Resting Prompt -->
        <div
          v-else
          class="inline-flex items-center gap-1.5 text-[11.5px] font-semibold"
          style="color: var(--text-secondary)"
        >
          <Timer class="h-3.5 w-3.5 opacity-75" />
          <span>{{ hintText || (isEn ? 'Hold to ready, release to start' : '按住准备，松手开始计时') }}</span>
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

@keyframes cb-ready-halo-breathe {
  0% {
    opacity: 0.65;
    transform: scale(1);
  }
  70% {
    opacity: 0;
    transform: scale(1.13, 1.38);
  }
  100% {
    opacity: 0;
    transform: scale(1.13, 1.38);
  }
}

@keyframes cb-live-dot-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.42;
    transform: scale(0.76);
  }
}

.cb-charge-bubble {
  transform-box: fill-box;
  transform-origin: center;
  animation: cb-charge-bubble-pop 760ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.cb-ready-halo-pulse {
  transform-box: fill-box;
  transform-origin: center;
  animation: cb-ready-halo-breathe 1.35s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

.cb-live-dot {
  animation: cb-live-dot-pulse 1.05s ease-in-out infinite;
}
</style>
