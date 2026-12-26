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

interface PoolToy {
  kind: 'lifebuoy' | 'duck' | 'ball'
  homeX: number
  homeY: number
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  vAngle: number
  radiusFrac: number
}

const toys: PoolToy[] = [
  {
    kind: 'lifebuoy',
    homeX: 0.13,
    homeY: 0.5,
    x: 0.13,
    y: 0.5,
    vx: 0,
    vy: 0,
    angle: -0.25,
    vAngle: 0,
    radiusFrac: 0.115
  },
  {
    kind: 'duck',
    homeX: 0.84,
    homeY: 0.29,
    x: 0.84,
    y: 0.29,
    vx: 0,
    vy: 0,
    angle: -2.4,
    vAngle: 0,
    radiusFrac: 0.088
  },
  {
    kind: 'ball',
    homeX: 0.87,
    homeY: 0.72,
    x: 0.87,
    y: 0.72,
    vx: 0,
    vy: 0,
    angle: 0.45,
    vAngle: 0,
    radiusFrac: 0.082
  }
]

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

function sampleWaveGrad(nx: number, ny: number): { h: number; gx: number; gy: number } {
  const gxPos = clamp(nx * (GW - 1), 1, GW - 2)
  const gyPos = clamp(ny * (GH - 1), 1, GH - 2)
  const ix = Math.floor(gxPos)
  const iy = Math.floor(gyPos)
  const idx = iy * GW + ix
  const h = hCur[idx]
  const gx = (hCur[idx + 1] - hCur[idx - 1]) * 0.5
  const gy = (hCur[idx + GW] - hCur[idx - GW]) * 0.5
  return { h, gx, gy }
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

  // Update 3 floating pool toys with real wave-gradient buoyancy physics
  for (const toy of toys) {
    const { gx, gy } = sampleWaveGrad(toy.x, toy.y)
    // Wave slope pushes toys away from ripples & gently rotates them
    const wavePush = 0.24
    toy.vx += gx * wavePush * dt * 60
    toy.vy += gy * wavePush * dt * 60
    toy.vAngle += (gx * 1.4 - gy * 1.1) * dt * 2.4

    // Soft spring restoration back toward cozy resting corner
    const bobX = Math.sin(simTime * 0.9 + toy.homeX * 12) * 0.008
    const bobY = Math.cos(simTime * 0.75 + toy.homeY * 14) * 0.012
    toy.vx += (toy.homeX + bobX - toy.x) * 1.9 * dt
    toy.vy += (toy.homeY + bobY - toy.y) * 1.9 * dt

    // Water drag
    const drag = Math.pow(0.88, dt * 60)
    toy.vx *= drag
    toy.vy *= drag
    toy.vAngle *= Math.pow(0.92, dt * 60)

    toy.x = clamp(toy.x + toy.vx * dt, 0.07, 0.93)
    toy.y = clamp(toy.y + toy.vy * dt, 0.14, 0.86)
    toy.angle += toy.vAngle * dt + Math.sin(simTime * 0.7 + toy.homeX * 9) * 0.08 * dt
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

function drawLifebuoy(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, lift: number) {
  const s = 1 + lift * 0.045
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)

  // Soft refracted floor shadow
  ctx.save()
  ctx.translate(5, 8)
  ctx.strokeStyle = 'rgba(7, 56, 86, 0.24)'
  ctx.lineWidth = r * 0.56
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  ctx.rotate(angle)
  const ringR = r * 0.72
  const tubeW = r * 0.54
  const segCount = 8
  for (let i = 0; i < segCount; i++) {
    const a0 = (i / segCount) * Math.PI * 2
    const a1 = ((i + 1) / segCount) * Math.PI * 2
    ctx.beginPath()
    ctx.strokeStyle = i % 2 === 0 ? '#F2553E' : '#F8FAFC'
    ctx.lineWidth = tubeW
    ctx.arc(0, 0, ringR, a0, a1 + 0.02)
    ctx.stroke()
  }

  // Subtle 3D shading inner/outer rims + specular sun highlight
  const outerGrad = ctx.createRadialGradient(-r * 0.22, -r * 0.24, r * 0.2, 0, 0, r * 1.05)
  outerGrad.addColorStop(0, 'rgba(255,255,255,0.28)')
  outerGrad.addColorStop(0.65, 'rgba(255,255,255,0)')
  outerGrad.addColorStop(1, 'rgba(15,23,42,0.24)')
  ctx.beginPath()
  ctx.strokeStyle = outerGrad
  ctx.lineWidth = tubeW
  ctx.arc(0, 0, ringR, 0, Math.PI * 2)
  ctx.stroke()

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)'
  ctx.lineWidth = Math.max(1.2, r * 0.08)
  ctx.beginPath()
  ctx.arc(0, 0, ringR + tubeW * 0.14, -Math.PI * 0.85, -Math.PI * 0.28)
  ctx.stroke()

  ctx.restore()
}

function drawRubberDuck(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, lift: number) {
  const s = 1 + lift * 0.05
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)

  // Underwater floor shadow
  ctx.save()
  ctx.translate(4, 7)
  ctx.rotate(angle)
  ctx.fillStyle = 'rgba(7, 56, 86, 0.24)'
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 1.15, r * 0.82, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.rotate(angle)

  // Orange beak protruding forward (+x)
  ctx.fillStyle = '#FB8500'
  ctx.beginPath()
  ctx.ellipse(r * 1.08, 0, r * 0.42, r * 0.28, 0, 0, Math.PI * 2)
  ctx.fill()

  // Plump golden rubber body
  const bodyGrad = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.1, 0, 0, r * 1.2)
  bodyGrad.addColorStop(0, '#FFF176')
  bodyGrad.addColorStop(0.55, '#FFD43B')
  bodyGrad.addColorStop(1, '#EAB308')
  ctx.fillStyle = bodyGrad
  ctx.beginPath()
  ctx.ellipse(-r * 0.12, 0, r * 1.02, r * 0.78, 0, 0, Math.PI * 2)
  ctx.fill()

  // Little tucked side wings
  ctx.fillStyle = 'rgba(234, 179, 8, 0.52)'
  ctx.beginPath()
  ctx.ellipse(-r * 0.2, -r * 0.62, r * 0.5, r * 0.2, 0.2, 0, Math.PI * 2)
  ctx.ellipse(-r * 0.2, r * 0.62, r * 0.5, r * 0.2, -0.2, 0, Math.PI * 2)
  ctx.fill()

  // Tail tuft
  ctx.fillStyle = '#FACC15'
  ctx.beginPath()
  ctx.moveTo(-r * 0.95, -r * 0.26)
  ctx.lineTo(-r * 1.28, 0)
  ctx.lineTo(-r * 0.95, r * 0.26)
  ctx.closePath()
  ctx.fill()

  // Round head
  const headGrad = ctx.createRadialGradient(r * 0.35, -r * 0.15, r * 0.08, r * 0.48, 0, r * 0.62)
  headGrad.addColorStop(0, '#FFF59D')
  headGrad.addColorStop(0.6, '#FFD43B')
  headGrad.addColorStop(1, '#EAB308')
  ctx.fillStyle = headGrad
  ctx.beginPath()
  ctx.arc(r * 0.52, 0, r * 0.56, 0, Math.PI * 2)
  ctx.fill()

  // Tiny glossy dark eyes
  ctx.fillStyle = '#1E293B'
  ctx.beginPath()
  ctx.arc(r * 0.76, -r * 0.22, Math.max(1.3, r * 0.1), 0, Math.PI * 2)
  ctx.arc(r * 0.76, r * 0.22, Math.max(1.3, r * 0.1), 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

function drawBeachBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, lift: number) {
  const s = 1 + lift * 0.045
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)

  // Underwater shadow
  ctx.fillStyle = 'rgba(7, 56, 86, 0.25)'
  ctx.beginPath()
  ctx.arc(4, 7, r * 0.96, 0, Math.PI * 2)
  ctx.fill()

  // Clip to ball circle
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.clip()

  ctx.rotate(angle)
  const colors = ['#3B82F6', '#FFFFFF', '#FACC15', '#FFFFFF', '#EF4444', '#FFFFFF']
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2
    const a1 = ((i + 1) / 6) * Math.PI * 2
    ctx.fillStyle = colors[i]
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, r * 1.1, a0, a1)
    ctx.closePath()
    ctx.fill()
  }

  // Center white cap
  ctx.fillStyle = '#F8FAFC'
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2)
  ctx.fill()

  // Spherical shading & glossy sun reflection
  const shade = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.1, 0, 0, r * 1.05)
  shade.addColorStop(0, 'rgba(255,255,255,0.45)')
  shade.addColorStop(0.55, 'rgba(255,255,255,0)')
  shade.addColorStop(1, 'rgba(15,23,42,0.32)')
  ctx.fillStyle = shade
  ctx.fillRect(-r, -r, r * 2, r * 2)
  ctx.restore()

  ctx.restore()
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

  // Draw the 3 razor-sharp floating pool toys on top of the refracted water
  const minDim = Math.min(cssW, cssH)
  for (const toy of toys) {
    const px = toy.x * cssW
    const py = toy.y * cssH
    const r = clamp(minDim * toy.radiusFrac, 15, 34)
    const { h } = sampleWaveGrad(toy.x, toy.y)
    if (toy.kind === 'lifebuoy') {
      drawLifebuoy(ctx, px, py, r, toy.angle, h)
    } else if (toy.kind === 'duck') {
      drawRubberDuck(ctx, px, py, r, toy.angle, h)
    } else {
      drawBeachBall(ctx, px, py, r, toy.angle, h)
    }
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
