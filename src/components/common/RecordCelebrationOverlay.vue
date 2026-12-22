<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Sparkles, Trophy, X } from 'lucide-vue-next'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import { MODE_SHORT_LABELS } from '@/config/cubeModes'
import { useI18n } from '@/i18n'
import { useCelebrationStore } from '@/stores/celebrationStore'
import { useSettingStore } from '@/stores/settingStore'

interface EdgeFlareNode {
  t: number
  speed: number
  tailLen: number
  radius: number
  colorInner: string
  colorOuter: string
  phase: number
}

interface PerimeterSpark {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  alpha: number
  decay: number
  color: string
}

const celebration = useCelebrationStore()
const settings = useSettingStore()
const { isEn } = useI18n()

const cardRef = ref<HTMLDivElement | null>(null)
const auraCanvasRef = ref<HTMLCanvasElement | null>(null)
const waterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)

// Pointer-tracking crystalline specular highlight & subtle 3D tilt (echoes the reference crystal card video!)
const sheenX = ref(50)
const sheenY = ref(28)
const tiltX = ref(0)
const tiltY = ref(0)
const isInteracting = ref(false)
const achievedTimeStr = ref('')

// Solar-Gold & Rose-Amber Starlight Orbital Perimeter Aura Engine
const AURA_PAD = 34
const CARD_RADIUS = 28
let auraRafId: number | null = null
let auraLastTs = 0
let ignitionSurge = 0
let pointerPerimeterT: number | null = null
let sparks: PerimeterSpark[] = []

const FLARE_NODES: EdgeFlareNode[] = [
  { t: 0.06, speed: 0.088, tailLen: 0.13, radius: 28, colorInner: '#FFFDF5', colorOuter: '#FCD34D', phase: 0.0 },
  { t: 0.24, speed: 0.064, tailLen: 0.1, radius: 22, colorInner: '#FFF1F2', colorOuter: '#F472B6', phase: 1.4 },
  { t: 0.48, speed: 0.095, tailLen: 0.14, radius: 26, colorInner: '#FFFBEB', colorOuter: '#FB923C', phase: 2.6 },
  { t: 0.67, speed: -0.052, tailLen: 0.09, radius: 21, colorInner: '#FDF2F8', colorOuter: '#EC4899', phase: 3.9 },
  { t: 0.84, speed: 0.074, tailLen: 0.11, radius: 24, colorInner: '#FEFCE8', colorOuter: '#FBBF24', phase: 5.1 }
]

function pointOnRoundedRect(
  rawT: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): { x: number; y: number; nx: number; ny: number } {
  const t = ((rawT % 1) + 1) % 1
  const rr = Math.min(r, w / 2, h / 2)
  const topLen = Math.max(0, w - 2 * rr)
  const sideLen = Math.max(0, h - 2 * rr)
  const arcLen = (Math.PI / 2) * rr
  const total = 2 * topLen + 2 * sideLen + 4 * arcLen
  let d = t * total

  // 1) Top edge (left -> right)
  if (d <= topLen) {
    return { x: x + rr + d, y, nx: 0, ny: -1 }
  }
  d -= topLen
  // 2) Top-right corner
  if (d <= arcLen) {
    const a = -Math.PI / 2 + (d / arcLen) * (Math.PI / 2)
    return { x: x + w - rr + Math.cos(a) * rr, y: y + rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) }
  }
  d -= arcLen
  // 3) Right edge (top -> bottom)
  if (d <= sideLen) {
    return { x: x + w, y: y + rr + d, nx: 1, ny: 0 }
  }
  d -= sideLen
  // 4) Bottom-right corner
  if (d <= arcLen) {
    const a = (d / arcLen) * (Math.PI / 2)
    return { x: x + w - rr + Math.cos(a) * rr, y: y + h - rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) }
  }
  d -= arcLen
  // 5) Bottom edge (right -> left)
  if (d <= topLen) {
    return { x: x + w - rr - d, y: y + h, nx: 0, ny: 1 }
  }
  d -= topLen
  // 6) Bottom-left corner
  if (d <= arcLen) {
    const a = Math.PI / 2 + (d / arcLen) * (Math.PI / 2)
    return { x: x + rr + Math.cos(a) * rr, y: y + h - rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) }
  }
  d -= arcLen
  // 7) Left edge (bottom -> top)
  if (d <= sideLen) {
    return { x, y: y + h - rr - d, nx: -1, ny: 0 }
  }
  d -= sideLen
  // 8) Top-left corner
  const a = Math.PI + (Math.min(d, arcLen) / Math.max(1e-4, arcLen)) * (Math.PI / 2)
  return { x: x + rr + Math.cos(a) * rr, y: y + rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) }
}

function traceRoundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.lineTo(x + w - rr, y)
  ctx.arcTo(x + w, y, x + w, y + rr, rr)
  ctx.lineTo(x + w, y + h - rr)
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr)
  ctx.lineTo(x + rr, y + h)
  ctx.arcTo(x, y + h, x, y + h - rr, rr)
  ctx.lineTo(x, y + rr)
  ctx.arcTo(x, y, x + rr, y, rr)
  ctx.closePath()
}

function spawnPerimeterBurst(w: number, h: number, count: number): void {
  const colors = ['#FFFBEB', '#FDE68A', '#FB923C', '#F472B6', '#FBCFE8']
  for (let i = 0; i < count; i++) {
    const pt = pointOnRoundedRect(Math.random(), AURA_PAD, AURA_PAD, w, h, CARD_RADIUS)
    const speed = 14 + Math.random() * 34
    const jitter = (Math.random() - 0.5) * 0.9
    const cosJ = Math.cos(jitter)
    const sinJ = Math.sin(jitter)
    const vx = (pt.nx * cosJ - pt.ny * sinJ) * speed
    const vy = (pt.nx * sinJ + pt.ny * cosJ) * speed
    sparks.push({
      x: pt.x + pt.nx * (Math.random() * 4),
      y: pt.y + pt.ny * (Math.random() * 4),
      vx,
      vy,
      size: 1.1 + Math.random() * 1.8,
      alpha: 0.72 + Math.random() * 0.28,
      decay: 0.55 + Math.random() * 0.7,
      color: colors[i % colors.length]
    })
  }
}

function drawStarFlare(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  radius: number,
  innerColor: string,
  outerColor: string,
  intensity: number
): void {
  const r = Math.max(4, radius * (0.85 + intensity * 0.35))
  const grad = ctx.createRadialGradient(px, py, 0, px, py, r)
  grad.addColorStop(0, innerColor)
  grad.addColorStop(0.24, outerColor)
  grad.addColorStop(0.62, `${outerColor}44`)
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.save()
  ctx.globalAlpha = Math.min(1, 0.85 * intensity)
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(px, py, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function stopEdgeAura(): void {
  if (auraRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(auraRafId)
    auraRafId = null
  }
  sparks = []
}

function startEdgeAura(withIgnition = true): void {
  stopEdgeAura()
  if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return
  const canvas = auraCanvasRef.value
  const card = cardRef.value
  if (!canvas || !card) return

  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    return
  }
  if (!ctx) return

  const rect = card.getBoundingClientRect()
  const w = Math.max(240, Math.round(rect.width || 320))
  const h = Math.max(320, Math.round(rect.height || 416))
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cw = w + AURA_PAD * 2
  const ch = h + AURA_PAD * 2
  canvas.width = Math.round(cw * dpr)
  canvas.height = Math.round(ch * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  if (withIgnition) {
    ignitionSurge = 1.0
    spawnPerimeterBurst(w, h, 30)
  }

  auraLastTs = typeof performance !== 'undefined' ? performance.now() : Date.now()

  const tick = (now: number) => {
    if (!ctx || !celebration.activeCelebration) {
      auraRafId = null
      return
    }
    const dt = Math.min(0.04, Math.max(0.001, (now - auraLastTs) / 1000))
    auraLastTs = now

    // Smooth decay of initial launch ignition bloom (Frames #9 -> #12)
    ignitionSurge = Math.max(0, ignitionSurge - dt * 1.05)

    ctx.clearRect(0, 0, cw, ch)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    // Layer 1: Warm Solar-Rose Outer Diffusion Halo
    const haloGrad = ctx.createLinearGradient(AURA_PAD, AURA_PAD, AURA_PAD + w, AURA_PAD + h)
    haloGrad.addColorStop(0, `rgba(253, 224, 71, ${(0.18 + ignitionSurge * 0.42).toFixed(3)})`)
    haloGrad.addColorStop(0.5, `rgba(251, 146, 60, ${(0.22 + ignitionSurge * 0.46).toFixed(3)})`)
    haloGrad.addColorStop(1, `rgba(244, 114, 182, ${(0.2 + ignitionSurge * 0.44).toFixed(3)})`)
    traceRoundedRectPath(ctx, AURA_PAD, AURA_PAD, w, h, CARD_RADIUS)
    ctx.strokeStyle = haloGrad
    ctx.lineWidth = 7 + ignitionSurge * 12
    ctx.stroke()

    // Layer 2: Crisp Luminous Filament Border
    const rimGrad = ctx.createLinearGradient(AURA_PAD, AURA_PAD + h, AURA_PAD + w, AURA_PAD)
    rimGrad.addColorStop(0, `rgba(254, 243, 199, ${(0.42 + ignitionSurge * 0.55).toFixed(3)})`)
    rimGrad.addColorStop(0.45, `rgba(251, 146, 60, ${(0.52 + ignitionSurge * 0.45).toFixed(3)})`)
    rimGrad.addColorStop(1, `rgba(244, 114, 182, ${(0.48 + ignitionSurge * 0.5).toFixed(3)})`)
    traceRoundedRectPath(ctx, AURA_PAD, AURA_PAD, w, h, CARD_RADIUS)
    ctx.strokeStyle = rimGrad
    ctx.lineWidth = 1.6 + ignitionSurge * 1.8
    ctx.stroke()

    // Layer 3: Orbiting Starlight Comets hugging the rounded-rect contour
    const timeSec = now * 0.001
    for (const node of FLARE_NODES) {
      node.t = (((node.t + node.speed * dt) % 1) + 1) % 1
      const twinkle = 0.78 + 0.22 * Math.sin(timeSec * 3.4 + node.phase) + ignitionSurge * 0.45

      // Draw luminous curved arc tail along the exact perimeter
      const steps = 10
      const dir = node.speed >= 0 ? -1 : 1
      for (let s = 0; s < steps; s++) {
        const f0 = s / steps
        const f1 = (s + 1) / steps
        const p0 = pointOnRoundedRect(node.t + dir * node.tailLen * f0, AURA_PAD, AURA_PAD, w, h, CARD_RADIUS)
        const p1 = pointOnRoundedRect(node.t + dir * node.tailLen * f1, AURA_PAD, AURA_PAD, w, h, CARD_RADIUS)
        const segAlpha = Math.pow(1 - f0, 1.8) * (0.82 + ignitionSurge * 0.18)
        ctx.beginPath()
        ctx.moveTo(p0.x, p0.y)
        ctx.lineTo(p1.x, p1.y)
        ctx.strokeStyle = node.colorOuter
        ctx.globalAlpha = Math.min(1, segAlpha)
        ctx.lineWidth = (1 - f0) * (2.8 + ignitionSurge * 1.8) + 0.7
        ctx.lineCap = 'round'
        ctx.stroke()
      }
      ctx.globalAlpha = 1

      // Draw radiant starlight bloom head
      const head = pointOnRoundedRect(node.t, AURA_PAD, AURA_PAD, w, h, CARD_RADIUS)
      drawStarFlare(ctx, head.x, head.y, node.radius, node.colorInner, node.colorOuter, twinkle)

      // Occasional delicate ambient stardust shimmer off comets
      if (sparks.length < 36 && Math.random() < 0.06) {
        sparks.push({
          x: head.x,
          y: head.y,
          vx: head.nx * (8 + Math.random() * 14) + (Math.random() - 0.5) * 6,
          vy: head.ny * (8 + Math.random() * 14) + (Math.random() - 0.5) * 6,
          size: 0.9 + Math.random() * 1.1,
          alpha: 0.65,
          decay: 0.85 + Math.random() * 0.5,
          color: node.colorOuter
        })
      }
    }

    // Layer 4: Interactive Pointer-Tracking Perimeter Glare (Frames #5-#8)
    if (isInteracting.value && pointerPerimeterT !== null) {
      const pPt = pointOnRoundedRect(pointerPerimeterT, AURA_PAD, AURA_PAD, w, h, CARD_RADIUS)
      drawStarFlare(ctx, pPt.x, pPt.y, 34, '#FFFFFF', '#FDE68A', 1.15)
    }

    // Layer 5: Delicate Outward Perimeter Stardust Embers (Frames #10-#11)
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i]
      sp.x += sp.vx * dt
      sp.y += sp.vy * dt
      sp.vx *= 0.96
      sp.vy *= 0.96
      sp.alpha -= sp.decay * dt
      if (sp.alpha <= 0.02) {
        sparks.splice(i, 1)
        continue
      }
      ctx.globalAlpha = Math.max(0, sp.alpha)
      ctx.fillStyle = sp.color
      ctx.beginPath()
      ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.restore()
    auraRafId = requestAnimationFrame(tick)
  }

  auraRafId = requestAnimationFrame(tick)
}

function formatCurrentClock(): string {
  const now = new Date()
  const h = String(now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

const modeBadgeText = computed(() => {
  const m = celebration.activeCelebration?.cubeMode
  return m ? MODE_SHORT_LABELS[m] : '3×3'
})

const cardTransformStyle = computed(() => ({
  '--cb-sheen-x': `${sheenX.value.toFixed(1)}%`,
  '--cb-sheen-y': `${sheenY.value.toFixed(1)}%`,
  transform: `perspective(960px) rotateX(${tiltX.value.toFixed(2)}deg) rotateY(${tiltY.value.toFixed(2)}deg)`
}))

function updatePointerOptics(clientX: number, clientY: number) {
  const el = cardRef.value
  if (!el) return
  const r = el.getBoundingClientRect()
  if (r.width < 10 || r.height < 10) return
  const nx = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  const ny = Math.max(0, Math.min(1, (clientY - r.top) / r.height))
  sheenX.value = nx * 100
  sheenY.value = ny * 100
  tiltY.value = (nx - 0.5) * 9.5
  tiltX.value = (0.5 - ny) * 8.5

  // Map pointer direction to perimeter progress t in [0..1) so solar flare glides toward touch point
  const angle = Math.atan2(ny - 0.5, nx - 0.5) // -pi..pi (0 = right)
  pointerPerimeterT = (((angle + Math.PI / 2) / (Math.PI * 2)) % 1 + 1) % 1
}

function handleCardPointerDown(e: PointerEvent) {
  isInteracting.value = true
  updatePointerOptics(e.clientX, e.clientY)
  waterGlassRef.value?.handleTrail(e.clientX, e.clientY, true, false)
}

function handleCardPointerMove(e: PointerEvent) {
  isInteracting.value = true
  updatePointerOptics(e.clientX, e.clientY)
  const isMouseHover = e.pointerType === 'mouse' && e.buttons === 0
  waterGlassRef.value?.handleTrail(e.clientX, e.clientY, false, isMouseHover)
}

function handleCardTouchMove(e: TouchEvent) {
  if (e.touches.length === 0) return
  const t = e.touches[0]
  isInteracting.value = true
  updatePointerOptics(t.clientX, t.clientY)
  waterGlassRef.value?.handleTrail(t.clientX, t.clientY, false, false)
}

function handleCardPointerReset() {
  isInteracting.value = false
  pointerPerimeterT = null
  tiltX.value = 0
  tiltY.value = 0
  sheenX.value = 50
  sheenY.value = 28
  waterGlassRef.value?.resetTrail()
}

function handleEscKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && celebration.activeCelebration) {
    celebration.dismissCelebration()
  }
}

watch(
  () => celebration.burstCounter,
  (n) => {
    if (n > 0) {
      achievedTimeStr.value = formatCurrentClock()
      handleCardPointerReset()
      void nextTick(() => startEdgeAura(true))
    }
  }
)

watch(
  () => celebration.activeCelebration,
  (active) => {
    if (typeof window === 'undefined') return
    if (active) {
      window.addEventListener('keydown', handleEscKey)
      void nextTick(() => startEdgeAura(true))
    } else {
      window.removeEventListener('keydown', handleEscKey)
      stopEdgeAura()
    }
  }
)

onBeforeUnmount(() => {
  stopEdgeAura()
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleEscKey)
  }
})
</script>

<template>
  <div class="pointer-events-none fixed inset-0 z-[130] overflow-hidden">
    <!-- Centered Vertical Crystal Liquid-Glass Secondary Modal (Inspired by VisionOS / Frosted Glass Card) -->
    <Transition name="cb-pb-crystal">
      <div
        v-if="celebration.activeCelebration"
        data-testid="record-celebration-banner"
        class="pointer-events-auto fixed inset-0 z-10 flex items-center justify-center bg-black/38 px-5"
        @click.self="celebration.dismissCelebration()"
      >
        <div
          class="cb-pb-crystal-shell relative w-[min(86vw,328px)] will-change-transform"
          :class="isInteracting ? 'transition-transform duration-75 ease-out' : 'transition-transform duration-500 ease-out'"
          :style="cardTransformStyle"
        >
          <!-- Solar-Gold & Rose-Amber Starlight Orbital Perimeter Aura Canvas (unclipped outer bloom) -->
          <canvas
            ref="auraCanvasRef"
            data-testid="record-edge-aura-canvas"
            aria-hidden="true"
            class="pointer-events-none absolute -inset-[34px] z-20 h-[calc(100%+68px)] w-[calc(100%+68px)]"
          />

          <div
            ref="cardRef"
            data-water-glass-modal="true"
            class="cb-pb-crystal-card relative flex min-h-[416px] w-full flex-col justify-between overflow-hidden rounded-[28px] select-none"
            @pointerdown="handleCardPointerDown"
            @pointermove="handleCardPointerMove"
            @pointerup="handleCardPointerReset"
            @pointercancel="handleCardPointerReset"
            @pointerleave="handleCardPointerReset"
            @touchmove.passive="handleCardTouchMove"
            @touchend="handleCardPointerReset"
          >
          <!-- Layer 0: Live Shallow-Water Glass Refraction Backdrop -->
          <ModalWaterGlass
            ref="waterGlassRef"
            :source-el="null"
            :is-dark="settings.themeMode === 'dark'"
          />

          <!-- Layer 1: Upper Airy Frost -> Lower Smoked Telemetry Gradient Veil -->
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-[1]"
            :style="{
              background:
                settings.themeMode === 'dark'
                  ? 'linear-gradient(180deg, rgba(15, 23, 42, 0.36) 0%, rgba(15, 23, 42, 0.18) 42%, rgba(8, 12, 22, 0.72) 72%, rgba(6, 9, 18, 0.88) 100%)'
                  : 'linear-gradient(180deg, rgba(30, 41, 59, 0.34) 0%, rgba(30, 41, 59, 0.18) 42%, rgba(15, 23, 42, 0.72) 72%, rgba(9, 14, 26, 0.88) 100%)'
            }"
          />

          <!-- Layer 2: Dynamic Pointer-Tracking Specular Crystal Sheen -->
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-[2]"
            style="
              background: radial-gradient(
                240px circle at var(--cb-sheen-x, 50%) var(--cb-sheen-y, 28%),
                rgba(255, 255, 255, 0.28) 0%,
                rgba(255, 255, 255, 0.08) 38%,
                transparent 72%
              );
            "
          />

          <!-- Layer 3: Upper Editorial Record Hero -->
          <div class="relative z-10 px-6 pt-6">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div
                  class="font-mono text-[48px] font-light leading-none tracking-tight text-white tabular-nums drop-shadow-[0_2px_12px_rgba(0,0,0,0.28)]"
                >
                  {{ celebration.activeCelebration.timeText }}
                </div>
                <div class="mt-2.5 text-[16px] font-semibold leading-snug text-white/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.3)]">
                  {{ celebration.activeCelebration.title }}
                </div>
              </div>

              <button
                type="button"
                data-testid="record-celebration-dismiss"
                aria-label="Close celebration modal"
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/12 text-white/85 transition-colors hover:bg-white/22 active:scale-95"
                @click.stop="celebration.dismissCelebration()"
              >
                <X class="h-4 w-4" />
              </button>
            </div>

            <!-- Two Delicate Editorial Metadata Rows (Mirroring reference card's upper micro-specs) -->
            <div class="mt-3.5 space-y-1.5 text-[12px] text-white/82">
              <div class="flex items-center gap-2">
                <Sparkles class="h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span class="opacity-85">
                  {{ celebration.activeCelebration.kind === 'wr-demo' ? 'WR DEMO' : isEn ? 'New Personal Best' : '突破新纪录' }}
                </span>
                <span
                  v-if="celebration.activeCelebration.deltaText"
                  data-testid="record-celebration-delta"
                  class="rounded-full border border-emerald-300/35 bg-emerald-400/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-200 tabular-nums"
                >
                  {{ celebration.activeCelebration.deltaText }}
                </span>
              </div>

              <div class="flex items-center gap-2">
                <Trophy class="h-3.5 w-3.5 shrink-0 text-sky-200/90" />
                <span class="truncate opacity-85">{{ celebration.activeCelebration.subtitle }}</span>
              </div>
            </div>
          </div>

          <!-- Open Luminous Crystal Breathing Center -->
          <div class="relative z-10 min-h-[76px] flex-1" />

          <!-- Layer 4: Lower Smoked Telemetry Chamber with Glowing Breakthrough Curve -->
          <div class="relative z-10 border-t border-white/12 px-6 pb-5 pt-4">
            <div class="flex items-center justify-between text-[9.5px] font-semibold uppercase tracking-[0.14em] text-white/55">
              <span>{{ isEn ? 'RECORD BREAKTHROUGH' : '个人纪录突破曲线' }}</span>
              <span class="font-mono text-white/75">{{ modeBadgeText }}</span>
            </div>

            <!-- Luminous Record-Break Trend Curve SVG (Echoes the video's glowing white curve + milestone dot) -->
            <div class="mt-2.5">
              <svg viewBox="0 0 280 56" class="h-[54px] w-full overflow-visible" aria-hidden="true">
                <defs>
                  <linearGradient id="cb-pb-curve-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="rgba(255, 255, 255, 0.24)" />
                    <stop offset="55%" stop-color="rgba(255, 255, 255, 0.78)" />
                    <stop offset="100%" stop-color="#6EE7B7" />
                  </linearGradient>
                  <linearGradient id="cb-pb-area-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="rgba(110, 231, 183, 0.22)" />
                    <stop offset="100%" stop-color="rgba(110, 231, 183, 0)" />
                  </linearGradient>
                  <filter id="cb-pb-dot-glow" x="-80%" y="-80%" width="260%" height="260%">
                    <feGaussianBlur stdDeviation="3.2" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                <!-- Subtle dashed baseline -->
                <line
                  x1="0"
                  y1="38"
                  x2="280"
                  y2="38"
                  stroke="rgba(255, 255, 255, 0.14)"
                  stroke-width="1"
                  stroke-dasharray="3 4"
                />

                <!-- Soft translucent area under curve -->
                <path
                  d="M 4 38 C 68 38, 108 35, 148 24 C 184 14, 224 12, 272 11 L 272 48 L 4 48 Z"
                  fill="url(#cb-pb-area-grad)"
                />

                <!-- Smooth glowing breakthrough trajectory -->
                <path
                  d="M 4 38 C 68 38, 108 35, 148 24 C 184 14, 224 12, 272 11"
                  fill="none"
                  stroke="url(#cb-pb-curve-grad)"
                  stroke-width="2.2"
                  stroke-linecap="round"
                />

                <!-- Milestone PB Glowing Dot -->
                <circle cx="212" cy="13.5" r="4.2" fill="#FFFFFF" filter="url(#cb-pb-dot-glow)" />
                <circle cx="212" cy="13.5" r="9" fill="rgba(255, 255, 255, 0.16)" />

                <!-- X-axis subtle milestone labels -->
                <text x="4" y="54" fill="rgba(255,255,255,0.45)" font-size="8.5" font-family="ui-monospace, monospace">
                  PREV
                </text>
                <text x="128" y="54" fill="rgba(255,255,255,0.45)" font-size="8.5" font-family="ui-monospace, monospace">
                  SOLVE
                </text>
                <text x="200" y="54" fill="rgba(167,243,208,0.9)" font-size="8.5" font-weight="600" font-family="ui-monospace, monospace">
                  NEW PB
                </text>
              </svg>
            </div>

            <!-- Bottom Timestamp & Dismiss Hint (Echoes "9:20 AM" footer of reference video) -->
            <div class="mt-2 flex items-end justify-between gap-2">
              <div>
                <div class="font-mono text-[19px] font-medium leading-tight tracking-tight text-white/95 tabular-nums">
                  {{ achievedTimeStr || 'NOW' }}
                </div>
                <div class="mt-1 flex items-center gap-1.5 text-[11px] text-white/65">
                  <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34D399]" />
                  <span>{{ isEn ? 'Saved to records · Tap outside to continue' : '已归档至成绩记录 · 点击空白处继续' }}</span>
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.cb-pb-crystal-card {
  border: 1px solid rgba(254, 215, 170, 0.44);
  box-shadow:
    0 28px 64px -16px rgba(0, 0, 0, 0.56),
    0 0 36px -8px rgba(251, 146, 60, 0.34),
    0 0 24px -6px rgba(244, 114, 182, 0.24),
    inset 0 1px 0 rgba(255, 251, 235, 0.58),
    inset 1px 0 0 rgba(254, 215, 170, 0.22),
    inset 0 -1px 0 rgba(244, 114, 182, 0.18);
}

.cb-pb-crystal-enter-active,
.cb-pb-crystal-leave-active {
  transition: opacity 280ms ease;
}

.cb-pb-crystal-enter-active .cb-pb-crystal-shell,
.cb-pb-crystal-leave-active .cb-pb-crystal-shell {
  transition:
    transform 420ms cubic-bezier(0.22, 1.12, 0.36, 1),
    opacity 260ms ease;
}

.cb-pb-crystal-enter-from,
.cb-pb-crystal-leave-to {
  opacity: 0;
}

.cb-pb-crystal-enter-from .cb-pb-crystal-shell {
  opacity: 0;
  transform: perspective(960px) translate3d(0, 22px, 0) scale(0.88);
}

.cb-pb-crystal-leave-to .cb-pb-crystal-shell {
  opacity: 0;
  transform: perspective(960px) translate3d(0, 12px, 0) scale(0.94);
}
</style>
