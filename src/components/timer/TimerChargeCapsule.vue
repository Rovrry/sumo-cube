<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isAndroidNative } from '@/utils/mobileEnv'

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

interface ClashSpark {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
  color: string
}

const canvasRef = ref<HTMLCanvasElement | null>(null)
const displayPercent = ref<number>(50)
const badgeLeftPct = ref<number>(50)
const isOverdrive = ref<boolean>(false)

let rafId = 0
let lastTs = 0
let clock = 0
let beamPos = 0.5 // 0..1 position of the beam clash node (0.50 idle <-> 0.94 MAX overdrive)
let beamVel = 0
let surgeBoost = 0 // 0..1 sudden energy burst on state transitions
let sparks: ClashSpark[] = []

const CANVAS_W = 340
const CANVAS_H = 104

const statusCallout = computed(() => {
  if (props.state === 'ready') {
    return isOverdrive.value
      ? props.isEn
        ? 'RELEASE!'
        : '满载·松手起表!'
      : props.isEn
        ? 'SURGE!!'
        : '蓄力突进!!'
  }
  if (props.state === 'running') {
    return props.isEn ? 'TIMING · TAP STOP' : '全开计时 · 轻触停表'
  }
  return props.isEn ? 'HOLD TO CLASH' : '按住准备·松手起表'
})

const badgeText = computed(() => {
  if (props.state === 'ready' && isOverdrive.value) {
    return '100% MAX!'
  }
  if (props.state === 'running') {
    return 'MAX LIVE'
  }
  return `${displayPercent.value}%`
})

function spawnSparks(cx: number, cy: number, count: number, overdrive: boolean) {
  const palette = overdrive
    ? ['#FFFFFF', '#67E8F9', '#FDE047', '#FACC15', '#38BDF8']
    : ['#FFFFFF', '#E879F9', '#38BDF8', '#FB923C', '#FDE047']
  for (let i = 0; i < count; i++) {
    if (sparks.length > 44) break
    const ang = Math.random() * Math.PI * 2
    const spd = (overdrive ? 48 : 30) + Math.random() * (overdrive ? 95 : 58)
    sparks.push({
      x: cx + (Math.random() - 0.5) * 6,
      y: cy + (Math.random() - 0.5) * 8,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: 0,
      maxLife: 0.24 + Math.random() * 0.26,
      size: 1.4 + Math.random() * 1.8,
      color: palette[Math.floor(Math.random() * palette.length)]
    })
  }
}

function drawJaggedBeam(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  cy: number,
  halfThickStart: number,
  halfThickEnd: number,
  outerColor: string,
  midColor: string,
  coreColor: string,
  seed: number,
  jitterAmp: number
) {
  const len = Math.abs(x1 - x0)
  if (len < 3) return
  const dir = x1 >= x0 ? 1 : -1
  const segs = Math.max(8, Math.round(len / 9))

  const buildPoly = (scale: number, extraJitter: number) => {
    const topPts: Array<[number, number]> = []
    const botPts: Array<[number, number]> = []
    for (let i = 0; i <= segs; i++) {
      const f = i / segs
      const x = x0 + dir * len * f
      const baseH = (halfThickStart + (halfThickEnd - halfThickStart) * f) * scale
      const wave =
        Math.sin(f * 18 - clock * 26 + seed) * (extraJitter * 0.55) +
        Math.cos(f * 31 + clock * 34 + seed * 1.7) * (extraJitter * 0.45)
      const tipPinch = i === 0 ? 0.18 : 1
      const h = Math.max(0.9, (baseH + wave) * tipPinch)
      topPts.push([x, cy - h])
      botPts.push([x, cy + h])
    }
    ctx.beginPath()
    ctx.moveTo(topPts[0][0], topPts[0][1])
    for (let i = 1; i < topPts.length; i++) ctx.lineTo(topPts[i][0], topPts[i][1])
    for (let i = botPts.length - 1; i >= 0; i--) ctx.lineTo(botPts[i][0], botPts[i][1])
    ctx.closePath()
  }

  // Outer energy glow
  ctx.save()
  ctx.globalAlpha = 0.34
  ctx.fillStyle = outerColor
  buildPoly(1.75, jitterAmp * 1.35)
  ctx.fill()

  // Mid plasma silhouette with crisp cel edge
  ctx.globalAlpha = 0.92
  ctx.fillStyle = midColor
  buildPoly(1.08, jitterAmp)
  ctx.fill()

  // White-hot core beam
  ctx.globalAlpha = 1
  ctx.fillStyle = coreColor
  buildPoly(0.54, jitterAmp * 0.45)
  ctx.fill()
  ctx.restore()
}

function drawSpiralTendril(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  cy: number,
  amp: number,
  color: string,
  phase: number,
  width: number
) {
  const len = Math.abs(x1 - x0)
  if (len < 12) return
  const dir = x1 >= x0 ? 1 : -1
  const steps = Math.max(14, Math.round(len / 5))
  ctx.save()
  ctx.beginPath()
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const x = x0 + dir * len * f
    const env = Math.sin(f * Math.PI)
    const y = cy + Math.sin(f * 15 - clock * 14 + phase) * amp * (0.35 + 0.65 * env)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.stroke()
  ctx.restore()
}

function drawLightningArc(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  cy: number,
  spreadY: number,
  color: string,
  phase: number
) {
  const len = Math.abs(x1 - x0)
  if (len < 18) return
  const steps = 10
  ctx.save()
  ctx.beginPath()
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const x = x0 + (x1 - x0) * f
    const jitter =
      i === 0 || i === steps
        ? 0
        : Math.sin(i * 7.3 + Math.floor(clock * 24) * 2.1 + phase) * spreadY
    const y = cy + jitter
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.strokeStyle = color
  ctx.lineWidth = 1.35
  ctx.shadowColor = color
  ctx.shadowBlur = 5
  ctx.stroke()
  ctx.restore()
}

function drawCelCrescent(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  fillColor: string,
  outlineColor: string,
  spanRad = Math.PI * 1.28
) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(angle)

  const segs = 22
  const outerPts: Array<[number, number]> = []
  const innerPts: Array<[number, number]> = []
  const start = -spanRad * 0.5
  for (let i = 0; i <= segs; i++) {
    const f = i / segs
    const a = start + spanRad * f
    const taper = Math.sin(f * Math.PI)
    const thick = (3.4 + 3.2 * taper) * taper
    const ox = Math.cos(a) * (rx + thick * 0.45)
    const oy = Math.sin(a) * (ry + thick * 0.45)
    const ix = Math.cos(a) * Math.max(2, rx - thick * 0.75)
    const iy = Math.sin(a) * Math.max(2, ry - thick * 0.75)
    outerPts.push([ox, oy])
    innerPts.push([ix, iy])
  }

  ctx.beginPath()
  ctx.moveTo(outerPts[0][0], outerPts[0][1])
  for (let i = 1; i < outerPts.length; i++) ctx.lineTo(outerPts[i][0], outerPts[i][1])
  for (let i = innerPts.length - 1; i >= 0; i--) ctx.lineTo(innerPts[i][0], innerPts[i][1])
  ctx.closePath()

  ctx.fillStyle = fillColor
  ctx.fill()
  ctx.strokeStyle = outlineColor
  ctx.lineWidth = 1.35
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
}

function renderBeamClash(ctx: CanvasRenderingContext2D, dt: number) {
  const w = CANVAS_W
  const h = CANVAS_H
  const cy = 60
  const leftTip = 20
  const rightTip = w - 20
  const span = rightTip - leftTip

  ctx.clearRect(0, 0, w, h)

  // Target clash node position:
  // idle: gently oscillating ~46%..54% balanced beam clash
  // ready: rapid powerful push to ~87% (100% MAX overdrive with generous right margin so halos never clip!)
  // running: sustained pulsing 84%..88% full-power cyan overdrive!
  const idleTug = 0.5 + Math.sin(clock * 2.3) * 0.045 + Math.cos(clock * 5.1) * 0.018
  const runPulse = 0.855 + Math.sin(clock * 7.5) * 0.02
  const targetPos = props.state === 'idle' ? idleTug : props.state === 'ready' ? 0.87 : runPulse

  const stiffness = props.state === 'idle' ? 38 : 115
  const damping = props.state === 'idle' ? 9 : 14.5
  const force = (targetPos - beamPos) * stiffness - beamVel * damping
  beamVel += force * dt
  beamPos = Math.max(0.14, Math.min(0.89, beamPos + beamVel * dt))
  surgeBoost = Math.max(0, surgeBoost - dt * 2.2)

  // Map beamPos [0.14..0.87] -> display percentage [15..100]
  const rawPct = props.state === 'idle'
    ? Math.round(beamPos * 100)
    : Math.min(100, Math.round(50 + ((beamPos - 0.5) / 0.35) * 50))
  displayPercent.value = Math.max(10, Math.min(100, rawPct))
  const overdrive = (props.state === 'ready' && beamPos > 0.78) || props.state === 'running'
  isOverdrive.value = overdrive

  const clashX = leftTip + span * beamPos
  badgeLeftPct.value = Math.max(20, Math.min(76, (clashX / w) * 100))

  // Tightly-contained elliptical cyan plasma glow along the overdrive beam (fades to 0 strictly inside canvas bounds — zero rectangular clipping!)
  if (overdrive) {
    ctx.save()
    const beamMidX = (leftTip + clashX) * 0.52
    const beamRx = Math.max(40, (clashX - leftTip) * 0.48)
    const beamRy = 22
    ctx.translate(beamMidX, cy)
    ctx.scale(1, beamRy / beamRx)
    const plasmaGlow = ctx.createRadialGradient(0, 0, 4, 0, 0, beamRx)
    plasmaGlow.addColorStop(0, 'rgba(56, 189, 248, 0.24)')
    plasmaGlow.addColorStop(0.55, 'rgba(14, 165, 233, 0.10)')
    plasmaGlow.addColorStop(1, 'rgba(14, 165, 233, 0)')
    ctx.fillStyle = plasmaGlow
    ctx.beginPath()
    ctx.arc(0, 0, beamRx, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  // 1) Left Electric Ice-Cyan Plasma Beam (thickens dramatically when pushing into overdrive!)
  const cyanThick = overdrive ? 9.5 + surgeBoost * 2.8 : 4.8 + beamPos * 2.8
  drawJaggedBeam(
    ctx,
    leftTip,
    clashX,
    cy,
    overdrive ? 3.2 : 1.4,
    cyanThick,
    '#0284C7',
    '#38BDF8',
    '#F0FDFF',
    0.4,
    overdrive ? 2.4 : 1.35
  )
  drawSpiralTendril(ctx, leftTip + 6, clashX - 4, cy, overdrive ? 11.5 : 6.2, 'rgba(125, 211, 252, 0.88)', 0, 1.35)
  drawSpiralTendril(ctx, leftTip + 12, clashX - 2, cy, overdrive ? 8.5 : 4.5, 'rgba(14, 165, 233, 0.72)', Math.PI, 1.1)

  // Crackling cyan anime lightning along full-power beam (frames 034..046!)
  if (overdrive) {
    drawLightningArc(ctx, leftTip + 18, clashX - 6, cy - 5, 8.5, '#7DD3FC', 0.5)
    drawLightningArc(ctx, leftTip + 30, clashX - 4, cy + 5, 8.0, '#BAE6FD', 2.7)
  }

  // 2) Right Solar-Flame Orange/Gold Beam (shrinks as cyan beam overpowers it!)
  if (rightTip - clashX > 8) {
    const flameThick = 4.6 + (1 - beamPos) * 3.0
    drawJaggedBeam(
      ctx,
      rightTip,
      clashX,
      cy,
      1.3,
      flameThick,
      '#EA580C',
      '#FB923C',
      '#FFFBEB',
      4.2,
      1.4
    )
    drawSpiralTendril(ctx, rightTip - 4, clashX + 4, cy, 5.8, 'rgba(251, 146, 60, 0.84)', 1.2, 1.25)
  }

  // 3) Central Clashing Impact Core & Whirling Cel-Shaded Shockwave Crescents
  const spinSpeed = overdrive ? 7.6 : 4.4
  const ink = '#1A0F28'

  if (overdrive) {
    // Blazing Golden MAX Overdrive Impact Halo (exact frames 034..046!)
    const sunGrad = ctx.createRadialGradient(clashX, cy, 2, clashX, cy, 32)
    sunGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)')
    sunGrad.addColorStop(0.35, 'rgba(253, 224, 71, 0.75)')
    sunGrad.addColorStop(0.7, 'rgba(56, 189, 248, 0.28)')
    sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = sunGrad
    ctx.beginPath()
    ctx.arc(clashX, cy, 32, 0, Math.PI * 2)
    ctx.fill()

    drawCelCrescent(ctx, clashX, cy, 24, 17, clock * spinSpeed, '#FDE047', '#92400E', Math.PI * 1.42)
    drawCelCrescent(ctx, clashX, cy, 18, 12, -clock * (spinSpeed * 0.85) + 1.4, '#38BDF8', ink, Math.PI * 1.15)
  } else {
    // Classic Magenta-Purple / Electric-Cyan Cel-Shaded Clash Vortex (frames 000..031!)
    const useCyanArc = beamPos > 0.62
    const primaryArc = useCyanArc ? '#22D3EE' : '#E879F9'
    const secondaryArc = useCyanArc ? '#A5F3FC' : '#F472B6'

    const coreHalo = ctx.createRadialGradient(clashX, cy, 2, clashX, cy, 26)
    coreHalo.addColorStop(0, 'rgba(255, 255, 255, 0.9)')
    coreHalo.addColorStop(0.42, useCyanArc ? 'rgba(34, 211, 238, 0.5)' : 'rgba(232, 121, 249, 0.48)')
    coreHalo.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = coreHalo
    ctx.beginPath()
    ctx.arc(clashX, cy, 26, 0, Math.PI * 2)
    ctx.fill()

    drawCelCrescent(ctx, clashX, cy, 22, 15.5, clock * spinSpeed, primaryArc, ink, Math.PI * 1.32)
    drawCelCrescent(ctx, clashX, cy, 15, 10.5, -clock * (spinSpeed * 1.1) + 2.1, secondaryArc, ink, Math.PI * 0.95)
  }

  // Crisp Vertical Impact Core Capsule at exact clash point (signature dark-indigo vertical core from frames 000..031!)
  ctx.save()
  ctx.fillStyle = '#1E1B4B'
  ctx.strokeStyle = overdrive ? '#FEF08A' : '#FFFFFF'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(clashX - 3.6, cy - 8.5, 7.2, 17, 3.6)
  } else {
    ctx.rect(clashX - 3.6, cy - 8.5, 7.2, 17)
  }
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  // 4) Ambient & Burst Impact Sparks
  if (Math.random() < (overdrive ? 0.55 : 0.24)) {
    spawnSparks(clashX, cy, overdrive ? 2 : 1, overdrive)
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const sp = sparks[i]
    sp.life += dt
    sp.x += sp.vx * dt
    sp.y += sp.vy * dt
    sp.vx *= 0.94
    sp.vy *= 0.94
    if (sp.life >= sp.maxLife) {
      sparks.splice(i, 1)
      continue
    }
    const edgeMargin = Math.min(sp.x, w - sp.x, sp.y, h - sp.y)
    const edgeFade = Math.max(0, Math.min(1, edgeMargin / 14))
    const alpha = (1 - sp.life / sp.maxLife) * edgeFade
    if (alpha <= 0.01) continue
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = sp.color
    ctx.lineWidth = sp.size * 0.85
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(sp.x, sp.y)
    ctx.lineTo(sp.x - sp.vx * 0.032, sp.y - sp.vy * 0.032)
    ctx.stroke()
    ctx.restore()
  }
}

watch(
  () => props.state,
  (next, prev) => {
    if (next !== prev) {
      surgeBoost = 1.0
      const clashX = 20 + (CANVAS_W - 40) * beamPos
      spawnSparks(clashX, 60, next === 'ready' || next === 'running' ? 14 : 6, next !== 'idle')
    }
  }
)

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas || typeof window === 'undefined') return
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    return
  }
  if (!ctx) return

  const dpr = Math.min(isAndroidNative() ? 1.5 : 2, window.devicePixelRatio || 1)
  canvas.width = Math.round(CANVAS_W * dpr)
  canvas.height = Math.round(CANVAS_H * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) {
    renderBeamClash(ctx, 0.016)
    return
  }

  lastTs = performance.now()
  const loop = (now: number) => {
    if (!ctx || !canvasRef.value) {
      rafId = 0
      return
    }
    const dt = Math.min(0.036, Math.max(0.004, (now - lastTs) / 1000))
    lastTs = now
    clock += dt
    renderBeamClash(ctx, dt)
    rafId = requestAnimationFrame(loop)
  }
  rafId = requestAnimationFrame(loop)
})

onBeforeUnmount(() => {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  sparks = []
})
</script>

<template>
  <div
    data-testid="timer-hold-progress"
    class="relative z-10 mt-2 flex w-[300px] max-w-full flex-col items-center select-none sm:w-[336px]"
  >
    <div class="relative w-full" style="aspect-ratio: 340 / 104">
      <!-- Real-Time Anime Beam-Clash Canvas -->
      <canvas
        ref="canvasRef"
        data-testid="timer-beam-clash-canvas"
        aria-hidden="true"
        class="pointer-events-none h-full w-full"
      />

      <!-- Skewed Anime Callout Label (Echoes "押せッ!!" / "完全撃破!!" beside the clash!) -->
      <div
        class="pointer-events-none absolute top-[6%] left-[6%] -skew-x-12 text-[11px] font-black tracking-wide transition-all duration-150"
        :style="{
          color: isOverdrive ? '#FEF08A' : isDark ? '#BAE6FD' : '#0F172A',
          textShadow: isOverdrive
            ? '0 1px 0 #1E1B4B, 0 0 10px rgba(56, 189, 248, 0.95)'
            : isDark
              ? '0 1px 3px rgba(0, 0, 0, 0.78), 0 0 8px rgba(56, 189, 248, 0.5)'
              : '0 1px 0 rgba(255, 255, 255, 0.85), 0 0 8px rgba(56, 189, 248, 0.4)'
        }"
      >
        {{ statusCallout }}
      </div>

      <!-- Floating Skewed Dark-Violet Percentage / MAX Badge Tracking the Clash Point -->
      <div
        class="pointer-events-none absolute top-[11%] -translate-x-1/2 -skew-x-12 rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-extrabold tracking-wide tabular-nums shadow-lg transition-colors duration-150"
        :style="{
          left: `${badgeLeftPct.toFixed(1)}%`,
          background: isOverdrive ? 'rgba(15, 23, 42, 0.92)' : 'rgba(30, 18, 56, 0.9)',
          borderColor: isOverdrive ? 'rgba(253, 224, 71, 0.85)' : 'rgba(232, 121, 249, 0.78)',
          color: isOverdrive ? '#FEF08A' : '#FFFFFF',
          boxShadow: isOverdrive
            ? '0 0 12px rgba(250, 204, 21, 0.55)'
            : '0 0 10px rgba(232, 121, 249, 0.45)'
        }"
      >
        {{ badgeText }}
      </div>
    </div>
  </div>
</template>
