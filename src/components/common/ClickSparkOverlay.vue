<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  installGlobalMicroFxListeners,
  resolveFxColorToken,
  subscribeMicroFx,
  type MicroFxEvent
} from '@/utils/microFx'

interface SparkRay {
  x: number
  y: number
  angle: number
  dist: number
  len: number
  color: string
  age: number
  life: number
}

interface SonicRing {
  x: number
  y: number
  maxRadius: number
  color: string
  age: number
  life: number
}

interface DustMote {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  phase: number
  age: number
  life: number
}

const canvasRef = ref<HTMLCanvasElement | null>(null)
const sparks: SparkRay[] = []
const rings: SonicRing[] = []
const dusts: DustMote[] = []

let rafId = 0
let lastTs = 0
let width = 0
let height = 0
let dpr = 1
let unsubscribeBus: (() => void) | null = null
let removeGlobalListeners: (() => void) | null = null

function syncCanvasSize() {
  const canvas = canvasRef.value
  if (!canvas || typeof window === 'undefined') return
  width = window.innerWidth
  height = window.innerHeight
  dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))
}

function ensureLoop() {
  if (rafId || typeof requestAnimationFrame !== 'function') return
  lastTs = performance.now()
  rafId = requestAnimationFrame(tick)
}

function spawnEvent(ev: MicroFxEvent) {
  const color = resolveFxColorToken(ev.color)

  if (ev.kind === 'spark') {
    const count = Math.min(12, Math.max(5, ev.count ?? 8))
    const baseRadius = ev.radius ?? 22
    const offset = Math.random() * Math.PI * 2
    for (let i = 0; i < count; i++) {
      const jitter = (Math.random() - 0.5) * 0.24
      sparks.push({
        x: ev.x,
        y: ev.y,
        angle: offset + (i / count) * Math.PI * 2 + jitter,
        dist: baseRadius * (0.85 + Math.random() * 0.35),
        len: 7 + Math.random() * 4.5,
        color,
        age: 0,
        life: 240 + Math.random() * 70
      })
    }
    if (ev.boom) {
      rings.push({
        x: ev.x,
        y: ev.y,
        maxRadius: baseRadius * 1.45,
        color,
        age: 0,
        life: 340
      })
    }
    ensureLoop()
    return
  }

  if (ev.kind === 'boom') {
    rings.push({
      x: ev.x,
      y: ev.y,
      maxRadius: ev.maxRadius ?? 38,
      color,
      age: 0,
      life: 360
    })
    ensureLoop()
    return
  }

  if (ev.kind === 'dust') {
    const count = Math.min(14, Math.max(2, ev.count ?? 6))
    const spread = ev.spread ?? 28
    const palette = [color, '#FBBF24', '#F472B6', '#38BDF8']
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const speed = 0.028 + Math.random() * 0.048
      dusts.push({
        x: ev.x + (Math.random() - 0.5) * spread,
        y: ev.y + (Math.random() - 0.5) * spread * 0.65,
        vx: Math.cos(a) * speed,
        vy: -0.042 - Math.random() * 0.055,
        size: 1.9 + Math.random() * 2.2,
        color: palette[i % palette.length],
        phase: Math.random() * Math.PI * 2,
        age: 0,
        life: 480 + Math.random() * 260
      })
    }
    ensureLoop()
  }
}

function tick(now: number) {
  rafId = 0
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const dt = Math.min(40, Math.max(8, now - lastTs))
  lastTs = now

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  // 1) Draw #25 Sonic Boom rings
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]
    r.age += dt
    if (r.age >= r.life) {
      rings.splice(i, 1)
      continue
    }
    const p = r.age / r.life
    const ease = 1 - Math.pow(1 - p, 3)
    const radius = 5 + r.maxRadius * ease
    const alpha = (1 - p) * 0.55

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = r.color
    ctx.lineWidth = Math.max(0.8, 2.2 * (1 - p))
    ctx.beginPath()
    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // 2) Draw #01 Click Spark rays
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i]
    s.age += dt
    if (s.age >= s.life) {
      sparks.splice(i, 1)
      continue
    }
    const p = s.age / s.life
    const ease = 1 - Math.pow(1 - p, 3)
    const outer = 4 + s.dist * ease
    const tailLen = s.len * (1 - p * 0.85)
    const inner = Math.max(2, outer - tailLen)
    const cos = Math.cos(s.angle)
    const sin = Math.sin(s.angle)

    ctx.save()
    ctx.globalAlpha = (1 - p) * 0.92
    ctx.strokeStyle = s.color
    ctx.lineWidth = Math.max(1, 2.1 * (1 - p * 0.6))
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(s.x + cos * inner, s.y + sin * inner)
    ctx.lineTo(s.x + cos * outer, s.y + sin * outer)
    ctx.stroke()
    ctx.restore()
  }

  // 3) Draw #02 Fairy Dust motes
  for (let i = dusts.length - 1; i >= 0; i--) {
    const d = dusts[i]
    d.age += dt
    if (d.age >= d.life) {
      dusts.splice(i, 1)
      continue
    }
    d.x += d.vx * dt + Math.sin(d.age * 0.014 + d.phase) * 0.22
    d.y += d.vy * dt
    d.vx *= 0.985

    const p = d.age / d.life
    const twinkle = 0.65 + 0.35 * Math.sin(d.age * 0.025 + d.phase)
    const alpha = Math.sin(p * Math.PI) * twinkle * 0.9
    const r = d.size * (1 - p * 0.35)

    ctx.save()
    ctx.globalAlpha = Math.max(0, alpha)
    ctx.fillStyle = d.color
    ctx.translate(d.x, d.y)
    // 4-point crisp sparkle diamond
    ctx.beginPath()
    ctx.moveTo(0, -r * 1.45)
    ctx.lineTo(r * 0.42, -r * 0.42)
    ctx.lineTo(r * 1.45, 0)
    ctx.lineTo(r * 0.42, r * 0.42)
    ctx.lineTo(0, r * 1.45)
    ctx.lineTo(-r * 0.42, r * 0.42)
    ctx.lineTo(-r * 1.45, 0)
    ctx.lineTo(-r * 0.42, -r * 0.42)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  if (sparks.length > 0 || rings.length > 0 || dusts.length > 0) {
    rafId = requestAnimationFrame(tick)
  }
}

onMounted(() => {
  syncCanvasSize()
  window.addEventListener('resize', syncCanvasSize, { passive: true })
  unsubscribeBus = subscribeMicroFx(spawnEvent)
  removeGlobalListeners = installGlobalMicroFxListeners()
})

onBeforeUnmount(() => {
  if (rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  window.removeEventListener('resize', syncCanvasSize)
  unsubscribeBus?.()
  unsubscribeBus = null
  removeGlobalListeners?.()
  removeGlobalListeners = null
})
</script>

<template>
  <Teleport to="body">
    <canvas
      ref="canvasRef"
      data-testid="click-spark-overlay"
      aria-hidden="true"
      class="pointer-events-none fixed inset-0 z-[180] h-full w-full"
    />
  </Teleport>
</template>
