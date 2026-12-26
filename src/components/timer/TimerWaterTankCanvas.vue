<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    /** Target fill / activity intensity 0.12..0.88 */
    fillRatio?: number
    /** Timer state: idle, ready (pulsing press rings), running (dive-in splash & lively swim) */
    timerState?: 'idle' | 'ready' | 'running'
    /** Kept for prop compatibility (all 3 pool toys float naturally in the pool) */
    showDuck?: boolean
    isDark?: boolean
  }>(),
  {
    fillRatio: 0.28,
    timerState: 'idle',
    showDuck: false,
    isDark: false
  }
)

const canvasRef = ref<HTMLCanvasElement | null>(null)

// 2D Discrete Wave-Equation Heightfield (compact & blazing fast on both Linux & Android)
const GW = 84
const GH = 54
const GSIZE = GW * GH
let hPrev = new Float32Array(GSIZE)
let hCur = new Float32Array(GSIZE)
let hNext = new Float32Array(GSIZE)

interface WaterDroplet {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
  maxLife: number
}

let droplets: WaterDroplet[] = []
let rafId = 0
let lastTs = 0
let simTime = 0
let waveAccum = 0
let readyPulseAccum = 0
let lastPressNx = 0.5
let lastPressNy = 0.5
let lastTrailNx: number | null = null
let lastTrailNy: number | null = null
let ro: ResizeObserver | null = null

// Offscreen refracted water pixel buffer (smooth upscaled onto full-DPR display canvas)
let waterBufCanvas: HTMLCanvasElement | null = null
let waterBufCtx: CanvasRenderingContext2D | null = null
let waterImgData: ImageData | null = null
let bufW = 216
let bufH = 138
let cssW = 480
let cssH = 280
let dpr = 1

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function disturbWave(nx: number, ny: number, strength: number, radiusCells = 3.2) {
  const cx = clamp(nx, 0.03, 0.97) * (GW - 1)
  const cy = clamp(ny, 0.04, 0.96) * (GH - 1)
  const r = Math.max(1.4, radiusCells)
  const minX = Math.max(1, Math.floor(cx - r))
  const maxX = Math.min(GW - 2, Math.ceil(cx + r))
  const minY = Math.max(1, Math.floor(cy - r))
  const maxY = Math.min(GH - 2, Math.ceil(cy + r))

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy
    const rowOff = y * GW
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx
      const d = Math.hypot(dx, dy)
      if (d <= r) {
        const w = 0.5 * (1 + Math.cos((d / r) * Math.PI))
        hCur[rowOff + x] = clamp(hCur[rowOff + x] - strength * w, -3.5, 3.5)
      }
    }
  }
}

function spawnDroplets(nx: number, ny: number, count: number, speedScale = 1) {
  const ox = clamp(nx, 0.03, 0.97) * cssW
  const oy = clamp(ny, 0.04, 0.96) * cssH
  for (let i = 0; i < count; i++) {
    if (droplets.length > 44) droplets.shift()
    const a = Math.random() * Math.PI * 2
    const spd = (36 + Math.random() * 88) * speedScale
    droplets.push({
      x: ox + (Math.random() - 0.5) * 14,
      y: oy + (Math.random() - 0.5) * 14,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - 14 * speedScale,
      r: 2.2 + Math.random() * 3.4,
      life: 0,
      maxLife: 0.42 + Math.random() * 0.36
    })
  }
}

function triggerRipple(nx = 0.5, ny = 0.5, strength = 1.0, radius = 4.0) {
  lastPressNx = clamp(nx, 0.08, 0.92)
  lastPressNy = clamp(ny, 0.12, 0.88)
  disturbWave(lastPressNx, lastPressNy, 1.35 * strength, clamp(radius * 0.85, 2.4, 6.2))
  spawnDroplets(lastPressNx, lastPressNy, Math.min(10, Math.round(3 + strength * 4)), 0.95)
}

function triggerPour(_durationMs = 920) {
  // Celebratory finish splash across pool center + toys
  disturbWave(0.5, 0.5, 2.2, 5.2)
  disturbWave(0.28, 0.46, 1.2, 3.8)
  disturbWave(0.72, 0.54, 1.2, 3.8)
  spawnDroplets(0.5, 0.5, 12, 1.15)
}

function triggerDrain() {
  disturbWave(0.32, 0.5, 2.4, 5.8)
  disturbWave(0.68, 0.5, -1.8, 5.0)
  spawnDroplets(0.5, 0.5, 8, 1.0)
}

function handleTrail(clientX: number, clientY: number, isDown: boolean, isHover: boolean) {
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return
  const nx = clamp((clientX - rect.left) / rect.width, 0.03, 0.97)
  const ny = clamp((clientY - rect.top) / rect.height, 0.04, 0.96)

  if (isDown) {
    lastPressNx = nx
    lastPressNy = ny
    lastTrailNx = nx
    lastTrailNy = ny
    disturbWave(nx, ny, 1.85, 4.2)
    spawnDroplets(nx, ny, 7, 0.9)
    return
  }

  if (lastTrailNx !== null && lastTrailNy !== null) {
    const dist = Math.hypot(nx - lastTrailNx, ny - lastTrailNy)
    if (dist > 0.012) {
      const steps = Math.min(4, Math.max(1, Math.ceil(dist / 0.035)))
      for (let s = 1; s <= steps; s++) {
        const t = s / steps
        const ix = lastTrailNx + (nx - lastTrailNx) * t
        const iy = lastTrailNy + (ny - lastTrailNy) * t
        disturbWave(ix, iy, isHover ? 0.58 : 1.15, isHover ? 2.8 : 3.4)
      }
      if (!isHover && Math.random() < 0.42) {
        spawnDroplets(nx, ny, 2, 0.72)
      }
      lastTrailNx = nx
      lastTrailNy = ny
      if (!isHover) {
        lastPressNx = nx
        lastPressNy = ny
      }
    }
  } else if (isHover) {
    lastTrailNx = nx
    lastTrailNy = ny
    disturbWave(nx, ny, 0.5, 2.8)
  }
}

function resetTrail() {
  if (lastTrailNx !== null && lastTrailNy !== null) {
    // Edge exit glistening splash droplets matching video exit drip
    spawnDroplets(lastTrailNx, lastTrailNy, 5, 0.8)
  }
  lastTrailNx = null
  lastTrailNy = null
}

defineExpose({
  triggerRipple,
  triggerPour,
  triggerDrain,
  handleTrail,
  resetTrail
})

watch(
  () => props.timerState,
  (next, prev) => {
    if (next === 'ready') {
      readyPulseAccum = 0
      disturbWave(lastPressNx, lastPressNy, 1.7, 4.2)
    } else if (next === 'running' && prev === 'ready') {
      // Dive-in release splash!
      disturbWave(lastPressNx, lastPressNy, 2.35, 5.2)
      spawnDroplets(lastPressNx, lastPressNy, 10, 1.1)
    }
  }
)

watch(
  () => props.fillRatio,
  (next, prev) => {
    if (prev !== undefined && next > prev + 0.01) {
      triggerPour()
    } else if (prev !== undefined && next < prev - 0.05) {
      triggerDrain()
    }
  }
)

function syncCanvasSize(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect()
  const w = Math.max(160, Math.round(rect.width || 420))
  const h = Math.max(120, Math.round(rect.height || 260))
  const nextDpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
  const targetPxW = Math.round(w * nextDpr)
  const targetPxH = Math.round(h * nextDpr)

  if (canvas.width !== targetPxW || canvas.height !== targetPxH) {
    canvas.width = targetPxW
    canvas.height = targetPxH
  }
  cssW = w
  cssH = h
  dpr = nextDpr

  // Offscreen smooth water shader buffer (~220px wide keeps 60fps effortless on Android)
  const targetBufW = clamp(Math.round(w * 0.48), 168, 256)
  const targetBufH = clamp(Math.round((targetBufW * h) / w), 104, 180)
  if (!waterBufCanvas) {
    waterBufCanvas = document.createElement('canvas')
  }
  if (waterBufCanvas.width !== targetBufW || waterBufCanvas.height !== targetBufH || !waterImgData) {
    bufW = targetBufW
    bufH = targetBufH
    waterBufCanvas.width = bufW
    waterBufCanvas.height = bufH
    waterBufCtx = waterBufCanvas.getContext('2d')
    waterImgData = waterBufCtx ? waterBufCtx.createImageData(bufW, bufH) : null
  }
}

function stepWaveSubstep() {
  const damping = props.timerState === 'ready' ? 0.978 : 0.971
  for (let y = 1; y < GH - 1; y++) {
    const row = y * GW
    const up = row - GW
    const dn = row + GW
    for (let x = 1; x < GW - 1; x++) {
      const i = row + x
      const val = ((hCur[i - 1] + hCur[i + 1] + hCur[up + x] + hCur[dn + x]) * 0.5 - hPrev[i]) * damping
      hNext[i] = val
    }
  }

  // Soft reflective boundary so ripples bounce gently off pool walls
  for (let x = 0; x < GW; x++) {
    hNext[x] = hNext[GW + x] * 0.72
    hNext[(GH - 1) * GW + x] = hNext[(GH - 2) * GW + x] * 0.72
  }
  for (let y = 0; y < GH; y++) {
    hNext[y * GW] = hNext[y * GW + 1] * 0.72
    hNext[y * GW + (GW - 1)] = hNext[y * GW + (GW - 2)] * 0.72
  }

  const tmp = hPrev
  hPrev = hCur
  hCur = hNext
  hNext = tmp
}

function stepSimulation(dt: number) {
  simTime += dt

  // Concentric press-hold ripples while timerState === 'ready' (matching video 00:04.667 -> 00:05.333)
  if (props.timerState === 'ready') {
    readyPulseAccum += dt
    if (readyPulseAccum >= 0.24) {
      readyPulseAccum = 0
      disturbWave(lastPressNx, lastPressNy, 1.32, 3.6)
    }
  } else if (props.timerState === 'running') {
    // Gentle lively swimming ripples while running
    if (Math.random() < dt * 2.1) {
      disturbWave(0.18 + Math.random() * 0.64, 0.2 + Math.random() * 0.6, 0.36, 3.0)
    }
  } else {
    // Very subtle tranquil ambient breeze ripple so pool feels alive at rest
    if (Math.random() < dt * 0.85) {
      disturbWave(0.15 + Math.random() * 0.7, 0.2 + Math.random() * 0.6, 0.2, 3.2)
    }
  }

  // Fixed-timestep wave integration (60Hz equivalent)
  waveAccum += dt
  const stepDt = 1 / 60
  let guard = 0
  while (waveAccum >= stepDt && guard < 3) {
    stepWaveSubstep()
    waveAccum -= stepDt
    guard++
  }

  // Update splash water droplets
  for (let i = droplets.length - 1; i >= 0; i--) {
    const p = droplets[i]
    p.life += dt
    if (p.life >= p.maxLife) {
      droplets.splice(i, 1)
      continue
    }
    p.vy += 170 * dt
    p.vx *= 0.97
    p.x += p.vx * dt
    p.y += p.vy * dt
  }
}

function renderRefractedPoolBuffer() {
  if (!waterBufCtx || !waterImgData) return
  const data = waterImgData.data
  const dark = props.isDark

  // Sunlit azure ceramic pool (Light) vs Luminous twilight turquoise pool (Dark)
  const tileR0 = dark ? 16 : 64
  const tileG0 = dark ? 104 : 196
  const tileB0 = dark ? 142 : 240

  const tileR1 = dark ? 11 : 45
  const tileG1 = dark ? 84 : 176
  const tileB1 = dark ? 118 : 228

  const groutR = dark ? 76 : 216
  const groutG = dark ? 186 : 246
  const groutB = dark ? 222 : 255
  const groutMix = dark ? 0.42 : 0.72

  const tilePitch = Math.max(12, bufW / 14.5)
  const invPitch = 1 / tilePitch
  const groutThresh = 0.095
  const t1 = simTime * 1.35
  const t2 = simTime * 0.92

  const scaleX = (GW - 3) / Math.max(1, bufW - 1)
  const scaleY = (GH - 3) / Math.max(1, bufH - 1)

  for (let y = 0; y < bufH; y++) {
    const fy = 1 + y * scaleY
    const gy0 = Math.floor(fy)
    const wy = fy - gy0
    const rowA = gy0 * GW
    const rowB = (gy0 + 1) * GW
    const ny = y / bufH
    // Subtle sunlit vertical depth gradient
    const depthTint = 1.05 - ny * 0.14

    for (let x = 0; x < bufW; x++) {
      const fx = 1 + x * scaleX
      const gx0 = Math.floor(fx)
      const wx = fx - gx0

      // Bilinear height + gradient from 2D wave field
      const i00 = rowA + gx0
      const i10 = i00 + 1
      const i01 = rowB + gx0
      const i11 = i01 + 1

      const hTop = hCur[i00] + (hCur[i10] - hCur[i00]) * wx
      const hBot = hCur[i01] + (hCur[i11] - hCur[i01]) * wx
      const hL = hCur[i00 - 1] + (hCur[i01 - 1] - hCur[i00 - 1]) * wy
      const hR = hCur[i10] + (hCur[i11] - hCur[i10]) * wy
      const gradX = (hR - hL) * 0.5
      const gradY = hBot - hTop

      // Refracted pool floor UV coordinates (tiles warp visibly beneath every wave!)
      const u = x + gradX * 14.5
      const v = y + gradY * 14.5

      const tu = u * invPitch
      const tv = v * invPitch
      const cellX = Math.floor(tu)
      const cellY = Math.floor(tv)
      const fracX = tu - cellX
      const fracY = tv - cellY

      // Soft ceramic tile color variation
      const hash = ((cellX * 37 + cellY * 73) & 7) / 7
      let r = tileR1 + (tileR0 - tileR1) * (0.4 + 0.6 * hash)
      let g = tileG1 + (tileG0 - tileG1) * (0.4 + 0.6 * hash)
      let b = tileB1 + (tileB0 - tileB1) * (0.4 + 0.6 * hash)

      // Crisp white pool tile grout lines
      const onGrout =
        fracX < groutThresh || fracX > 1 - groutThresh || fracY < groutThresh || fracY > 1 - groutThresh
      if (onGrout) {
        r += (groutR - r) * groutMix
        g += (groutG - g) * groutMix
        b += (groutB - b) * groutMix
      }

      // Ambient drifting sunlit pool caustics + dynamic wave crest specular sheen
      const causticWave =
        Math.sin(u * 0.13 + t1 + Math.sin(v * 0.11 - t2) * 1.4) +
        Math.cos(v * 0.15 - t1 * 0.8 + Math.cos(u * 0.1 + t2) * 1.2)
      const ambientCaustic = causticWave > 1.28 ? (causticWave - 1.28) * (dark ? 28 : 42) : 0

      // Directional sunlight hitting tilted water surface normal
      const sunDot = gradX * 0.72 + gradY * 0.85
      const spec = sunDot > 0 ? Math.min(1.6, sunDot * 2.8) : Math.max(-0.9, sunDot * 1.8)
      const sharpCrest = sunDot > 0.22 ? Math.pow(sunDot - 0.22, 1.5) * (dark ? 115 : 155) : 0

      // Subtle inner rim vignette so pool edges feel recessed
      const nx = x / bufW
      const edgeDist = Math.min(nx, 1 - nx, ny, 1 - ny)
      const rimShade = edgeDist < 0.08 ? 0.91 + (edgeDist / 0.08) * 0.09 : 1.0

      const lightBoost = spec * (dark ? 32 : 44) + ambientCaustic + sharpCrest
      const pIdx = (y * bufW + x) * 4
      data[pIdx] = clamp(Math.round(r * depthTint * rimShade + lightBoost), 0, 255)
      data[pIdx + 1] = clamp(Math.round(g * depthTint * rimShade + lightBoost * 0.96), 0, 255)
      data[pIdx + 2] = clamp(Math.round(b * depthTint * rimShade + lightBoost * 0.85), 0, 255)
      data[pIdx + 3] = 255
    }
  }

  waterBufCtx.putImageData(waterImgData, 0, 0)
}

function renderFrame() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  renderRefractedPoolBuffer()

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  if (waterBufCanvas) {
    ctx.drawImage(waterBufCanvas, 0, 0, cssW, cssH)
  }

  // Draw glistening splash water droplets
  for (const p of droplets) {
    const t = p.life / p.maxLife
    const alpha = Math.sin(t * Math.PI) * 0.88
    ctx.save()
    ctx.globalAlpha = Math.max(0, alpha)
    ctx.fillStyle = props.isDark ? 'rgba(186, 236, 255, 0.9)' : 'rgba(255, 255, 255, 0.92)'
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.r * (1 - t * 0.35), 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)'
    ctx.lineWidth = 0.8
    ctx.stroke()
    ctx.restore()
  }
}

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas || typeof window === 'undefined') return
  syncCanvasSize(canvas)

  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => syncCanvasSize(canvas))
    ro.observe(canvas)
  }

  // Gentle initial ripple on mount so the sunlit pool shimmers immediately
  disturbWave(0.5, 0.5, 1.0, 4.2)

  const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (reduced) {
    renderFrame()
    return
  }

  lastTs = performance.now()
  const loop = (now: number) => {
    const c = canvasRef.value
    if (!c) return
    syncCanvasSize(c)
    const dt = Math.min(0.035, Math.max(0.004, (now - lastTs) / 1000))
    lastTs = now
    stepSimulation(dt)
    renderFrame()
    rafId = requestAnimationFrame(loop)
  }
  rafId = requestAnimationFrame(loop)
})

onBeforeUnmount(() => {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  ro?.disconnect()
  ro = null
  waterBufCanvas = null
  waterBufCtx = null
  waterImgData = null
})
</script>

<template>
  <canvas
    ref="canvasRef"
    data-testid="timer-water-tank-canvas"
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 h-full w-full"
  />
</template>
