<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { Sparkles, Trophy, X } from 'lucide-vue-next'
import { useCelebrationStore } from '@/stores/celebrationStore'

const WCA_CONFETTI_COLORS = ['#FACC15', '#22C55E', '#F97316', '#EF4444', '#3B82F6', '#F8FAFC']

interface ConfettiPiece {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  h: number
  rot: number
  vRot: number
  color: string
  alpha: number
}

const celebration = useCelebrationStore()
const canvasRef = ref<HTMLCanvasElement | null>(null)

let rafId: number | null = null
let particles: ConfettiPiece[] = []

function stopConfetti(): void {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  particles = []
  const canvas = canvasRef.value
  if (canvas) {
    try {
      const ctx = canvas.getContext('2d')
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
    } catch {
      // Ignore in headless/jsdom environments
    }
  }
}

function launchConfetti(): void {
  if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return
  const canvas = canvasRef.value
  if (!canvas) return
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    return
  }
  if (!ctx) return

  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  canvas.width = Math.round(vw * dpr)
  canvas.height = Math.round(vh * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const count = 96
  particles = Array.from({ length: count }, (_, i) => {
    const fromLeft = i % 2 === 0
    const originX = fromLeft ? vw * (0.18 + Math.random() * 0.25) : vw * (0.57 + Math.random() * 0.25)
    return {
      x: originX,
      y: -12 - Math.random() * 80,
      vx: (Math.random() - 0.5) * 6.4,
      vy: 2.2 + Math.random() * 5.2,
      w: 6 + Math.random() * 6,
      h: 4 + Math.random() * 4,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.26,
      color: WCA_CONFETTI_COLORS[i % WCA_CONFETTI_COLORS.length],
      alpha: 1
    }
  })

  if (rafId !== null) cancelAnimationFrame(rafId)

  const step = () => {
    if (!ctx) return
    ctx.clearRect(0, 0, vw, vh)
    let alive = 0
    for (const p of particles) {
      p.x += p.vx
      p.y += p.vy
      p.vy += 0.11
      p.vx *= 0.992
      p.rot += p.vRot
      if (p.y > vh * 0.72) {
        p.alpha = Math.max(0, p.alpha - 0.025)
      }
      if (p.y <= vh + 24 && p.alpha > 0.02) {
        alive += 1
        ctx.save()
        ctx.globalAlpha = p.alpha
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
        ctx.restore()
      }
    }
    if (alive > 0) {
      rafId = requestAnimationFrame(step)
    } else {
      rafId = null
      particles = []
      ctx.clearRect(0, 0, vw, vh)
    }
  }

  rafId = requestAnimationFrame(step)
}

watch(
  () => celebration.burstCounter,
  (n) => {
    if (n > 0) {
      launchConfetti()
    }
  }
)

onBeforeUnmount(() => {
  stopConfetti()
})
</script>

<template>
  <div class="pointer-events-none fixed inset-0 z-50 overflow-hidden">
    <!-- Lightweight WCA 6-Color Canvas Confetti Shower -->
    <canvas
      ref="canvasRef"
      data-testid="record-confetti-canvas"
      class="pointer-events-none absolute inset-0 h-full w-full"
    />

    <!-- Top-Center Radiant PB / Record Celebration Banner -->
    <Transition name="cb-modal">
      <div
        v-if="celebration.activeCelebration"
        data-testid="record-celebration-banner"
        class="pointer-events-auto absolute left-1/2 top-5 w-[min(92vw,460px)] -translate-x-1/2"
      >
        <div
          class="cb-pb-glow flex items-center gap-3.5 rounded-2xl border-2 px-4 py-3 shadow-2xl"
          style="
            background: var(--bg-surface);
            border-color: #f59e0b;
          "
        >
          <div
            class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-md"
            style="background: linear-gradient(135deg, #f59e0b, #f97316)"
          >
            <Trophy class="h-5 w-5" />
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-950"
                style="background: #facc15"
              >
                <Sparkles class="h-2.5 w-2.5" />
                {{ celebration.activeCelebration.kind === 'wr-demo' ? 'WR DEMO' : 'NEW PB' }}
              </span>
              <span class="truncate text-sm font-bold" style="color: var(--text-primary)">
                {{ celebration.activeCelebration.title }}
              </span>
            </div>

            <div class="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span class="font-mono text-base font-extrabold tabular-nums text-amber-500">
                {{ celebration.activeCelebration.timeText }}
              </span>
              <span
                v-if="celebration.activeCelebration.deltaText"
                data-testid="record-celebration-delta"
                class="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-500"
              >
                {{ celebration.activeCelebration.deltaText }}
              </span>
              <span class="truncate text-[11px]" style="color: var(--text-secondary)">
                {{ celebration.activeCelebration.subtitle }}
              </span>
            </div>
          </div>

          <button
            type="button"
            data-testid="record-celebration-dismiss"
            aria-label="Close celebration banner"
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
            style="color: var(--text-muted)"
            @click="celebration.dismissCelebration()"
          >
            <X class="h-4 w-4" />
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>
