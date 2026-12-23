<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    /** Target water fill ratio 0.12..0.88 */
    fillRatio?: number
    /** Timer state for subtle lively wave mood */
    timerState?: 'idle' | 'ready' | 'running'
    /** Show cute floating pixel rubber duck on high water / milestone */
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

// 4x4 Ordered Bayer matrix normalized to [0..15] for authentic halftone pixel-art water shading
const BAYER4 = new Uint8Array([
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5
])

// Pixel rubber duck sprite (13 wide x 10 tall)
// '.' = transparent, 'y' = yellow body, 'l' = bright highlight, 's' = wing shade, 'o' = orange beak, 'e' = dark eye
const DUCK_SPRITE = [
  '.....yyyy....',
  '....yllyyy...',
  '....yyeyyyo..',
  '....yyyyyyoo.',
  '.y...yyyyy...',
  'yy..yyyyyy...',
  'yyyyyssyyyy..',
  'yyyysssyyyy..',
  '.yyyyyyyyy...',
  '..sssssss....'
] as const

interface Droplet {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
}

const COLS = 84
const colH = new Float32Array(COLS)
const colV = new Float32Array(COLS)
const leftDeltas = new Float32Array(COLS)
const rightDeltas = new Float32Array(COLS)

let rafId = 0
let lastTs = 0
let simTime = 0
let currentFill = props.fillRatio
let pourRemainingMs = 0
let pourProgress = 0 // 0..1 stream vertical reach
let duckVisibleAnim = props.showDuck ? 1 : 0
let duckX = 0.27
let duckDir = 1
let droplets: Droplet[] = []
let lastTrailNx: number | null = null
let ro: ResizeObserver | null = null

// Logical pixel resolution (scaled crisply with image-rendering: pixelated)
let bufW = 180
let bufH = 120
let imgData: ImageData | null = null
let cachedCtx: CanvasRenderingContext2D | null = null

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function splashColumn(nx: number, impulse: number, radiusCols = 3, spawnCount = 4) {
  const center = clamp(Math.round(nx * (COLS - 1)), 1, COLS - 2)
  for (let i = Math.max(0, center - radiusCols); i <= Math.min(COLS - 1, center + radiusCols); i++) {
    const dist = Math.abs(i - center) / (radiusCols + 0.5)
    const falloff = Math.cos(dist * Math.PI * 0.5)
    colV[i] += impulse * falloff
  }
  const surfaceY = (1 - currentFill) * bufH + colH[center]
  const px = (center / (COLS - 1)) * bufW
  for (let k = 0; k < spawnCount; k++) {
    if (droplets.length > 48) break
    const spread = (Math.random() - 0.5) * 34
    droplets.push({
      x: px + (Math.random() - 0.5) * 6,
      y: surfaceY - 1,
      vx: spread,
      vy: -(24 + Math.random() * 34),
      life: 0,
      maxLife: 0.45 + Math.random() * 0.35,
      size: Math.random() > 0.65 ? 2 : 1
    })
  }
}

function triggerRipple(nx = 0.5, _ny = 0.5, strength = 1.0, radius = 4.0) {
  splashColumn(nx, 3.6 * strength, Math.max(2, Math.round(radius)), Math.min(8, Math.round(3 + strength * 4)))
}

function triggerPour(durationMs = 920) {
  pourRemainingMs = Math.max(pourRemainingMs, durationMs)
}

function triggerDrain() {
  // Dramatic center-left vortex dip matching reference frame 019
  splashColumn(0.32, 9.5, 6, 6)
  splashColumn(0.68, 4.2, 4, 3)
}

function handleTrail(clientX: number, _clientY: number, isDown: boolean, isHover: boolean) {
  const canvas = canvasRef.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 2 || rect.height < 2) return
  const nx = clamp((clientX - rect.left) / rect.width, 0.04, 0.96)
  if (isDown) {
    lastTrailNx = nx
    splashColumn(nx, 3.8, 4, 6)
    return
  }
  if (lastTrailNx !== null) {
    const delta = Math.abs(nx - lastTrailNx)
    if (delta > 0.015) {
      splashColumn(nx, isHover ? 1.1 : 2.4, 3, isHover ? 0 : 2)
      lastTrailNx = nx
    }
  } else if (isHover) {
    lastTrailNx = nx
    splashColumn(nx, 0.9, 3, 0)
  }
}

function resetTrail() {
  lastTrailNx = null
}

defineExpose({
  triggerRipple,
  triggerPour,
  triggerDrain,
  handleTrail,
  resetTrail
})

watch(
  () => props.fillRatio,
  (next, prev) => {
    if (prev !== undefined && next > prev + 0.01) {
      triggerPour(920)
    } else if (prev !== undefined && next < prev - 0.05) {
      triggerDrain()
    }
  }
)

watch(
  () => props.showDuck,
  (val, oldVal) => {
    if (val && !oldVal) {
      splashColumn(duckX, 2.8, 3, 5)
    }
  }
)

function syncBufferSize(canvas: HTMLCanvasElement) {
  const cssW = canvas.clientWidth || canvas.parentElement?.clientWidth || 340
  const cssH = canvas.clientHeight || canvas.parentElement?.clientHeight || 240
  if (cssW < 4 || cssH < 4) return
  // ~3px crisp retro pixel block size (keeps pixel count ~16k..26k for effortless 60fps on Android & Linux)
  const pixelScale = cssW > 520 ? 3.5 : 2.8
  const nextW = clamp(Math.round(cssW / pixelScale), 96, 220)
  const nextH = clamp(Math.round(cssH / pixelScale), 72, 160)
  if (nextW !== bufW || nextH !== bufH || canvas.width !== nextW || canvas.height !== nextH) {
    bufW = nextW
    bufH = nextH
    canvas.width = bufW
    canvas.height = bufH
    cachedCtx = canvas.getContext('2d', { alpha: false })
    if (cachedCtx) {
      cachedCtx.imageSmoothingEnabled = false
      imgData = cachedCtx.createImageData(bufW, bufH)
    }
  }
}

function stepPhysics(dt: number) {
  simTime += dt

  // Smoothly ease water fill level toward target
  const targetFill = clamp(props.fillRatio, 0.14, 0.86)
  const fillSpeed = pourRemainingMs > 0 ? 4.2 : 3.2
  currentFill += (targetFill - currentFill) * (1 - Math.exp(-fillSpeed * dt))

  // Smooth duck pop-in and gentle horizontal bobbing drift
  const targetDuck = props.showDuck ? 1 : 0
  duckVisibleAnim += (targetDuck - duckVisibleAnim) * (1 - Math.exp(-6.5 * dt))
  if (duckVisibleAnim > 0.02) {
    duckX += duckDir * 0.018 * dt
    if (duckX > 0.36) duckDir = -1
    if (duckX < 0.17) duckDir = 1
  }

  // Faucet pour timer & continuous splash crater under nozzle (nozzle at ~84% width)
  const nozzleNx = 0.84
  if (pourRemainingMs > 0) {
    pourRemainingMs = Math.max(0, pourRemainingMs - dt * 1000)
    pourProgress = Math.min(1, pourProgress + dt * 6.5)
    if (pourProgress > 0.72) {
      const nozzleCol = Math.round(nozzleNx * (COLS - 1))
      colV[nozzleCol] += 2.35 * (dt * 60)
      if (nozzleCol > 0) colV[nozzleCol - 1] += 1.05 * (dt * 60)
      if (nozzleCol < COLS - 1) colV[nozzleCol + 1] += 1.05 * (dt * 60)
      if (Math.random() < 0.55) {
        splashColumn(nozzleNx, 0.45, 2, 1)
      }
    }
  } else {
    pourProgress = Math.max(0, pourProgress - dt * 5.2)
  }

  // Subtle ambient ocean breeze oscillation (slightly livelier when running/ready)
  const breezeAmp = props.timerState === 'running' ? 0.12 : props.timerState === 'ready' ? 0.15 : 0.065
  const stepScale = dt * 60
  const tension = 0.028 * stepScale
  const damping = Math.pow(0.955, stepScale)

  for (let i = 0; i < COLS; i++) {
    const nx = i / (COLS - 1)
    const breeze =
      Math.sin(nx * 9.5 + simTime * 2.15) * breezeAmp +
      Math.cos(nx * 15.0 - simTime * 1.65) * (breezeAmp * 0.55)
    const accel = -tension * colH[i] + breeze * 0.14 * stepScale
    colV[i] = (colV[i] + accel) * damping
    colH[i] += colV[i] * stepScale
    colH[i] = clamp(colH[i], -bufH * 0.24, bufH * 0.26)
  }

  // 3-pass lateral wave propagation for authentic traveling crests & V-craters
  const spread = 0.26 * Math.min(1.25, stepScale)
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < COLS; i++) {
      if (i > 0) {
        leftDeltas[i] = spread * (colH[i] - colH[i - 1])
        colV[i - 1] += leftDeltas[i]
      }
      if (i < COLS - 1) {
        rightDeltas[i] = spread * (colH[i] - colH[i + 1])
        colV[i + 1] += rightDeltas[i]
      }
    }
    for (let i = 0; i < COLS; i++) {
      if (i > 0) colH[i - 1] += leftDeltas[i]
      if (i < COLS - 1) colH[i + 1] += rightDeltas[i]
    }
  }

  // Update splash droplets
  for (let i = droplets.length - 1; i >= 0; i--) {
    const p = droplets[i]
    p.life += dt
    p.vy += 125 * dt
    p.x += p.vx * dt
    p.y += p.vy * dt
    const col = clamp(Math.round((p.x / bufW) * (COLS - 1)), 0, COLS - 1)
    const surfY = (1 - currentFill) * bufH + colH[col]
    if (p.life >= p.maxLife || (p.vy > 0 && p.y > surfY + 2)) {
      droplets.splice(i, 1)
    }
  }
}

function surfaceYAtPx(px: number): number {
  const f = (px / Math.max(1, bufW - 1)) * (COLS - 1)
  const i0 = clamp(Math.floor(f), 0, COLS - 1)
  const i1 = Math.min(COLS - 1, i0 + 1)
  const frac = f - i0
  const disp = colH[i0] + (colH[i1] - colH[i0]) * frac
  return (1 - currentFill) * bufH + disp
}

function renderTank() {
  if (!cachedCtx || !imgData) return
  const data = imgData.data
  const w = bufW
  const h = bufH
  const dark = props.isDark

  // Palette stops (RGB)
  // Light: warm coral sky (#FA8163) -> Bayer-dithered turquoise water (#4EE8CF -> #22CBB3 -> #118E88 -> #09444B)
  // Dark: moody warm twilight coral-slate (#3E2228 -> #2B1820) -> luminous teal Bayer water (#34DEC3 -> #19AD9C -> #0E6E72 -> #072832)
  const skyTop: [number, number, number] = dark ? [62, 34, 41] : [253, 138, 110]
  const skyBot: [number, number, number] = dark ? [44, 24, 33] : [245, 116, 86]

  const waterPalette: ReadonlyArray<[number, number, number]> = dark
    ? [
        [52, 224, 196], // foam-kissed bright turquoise
        [26, 178, 160], // shallow cyan-teal
        [15, 120, 122], // mid teal
        [9, 72, 82], // deep ocean
        [6, 36, 46] // abyssal base
      ]
    : [
        [76, 232, 206], // bright mint turquoise
        [33, 204, 180], // vivid seafoam teal
        [17, 152, 143], // medium teal
        [11, 102, 106], // deep teal
        [7, 56, 65] // dark lagoon base
      ]

  const foamCol: [number, number, number] =
    props.timerState === 'ready'
      ? [225, 255, 244]
      : dark
        ? [226, 252, 247]
        : [248, 255, 253]

  // Precompute per-column pixel waterline Y
  const surfYs = new Float32Array(w)
  for (let x = 0; x < w; x++) {
    surfYs[x] = surfaceYAtPx(x)
  }

  // Render sky + Bayer-dithered pixel water with caustic light bands
  for (let y = 0; y < h; y++) {
    const skyT = y / Math.max(1, h - 1)
    const sr = Math.round(skyTop[0] + (skyBot[0] - skyTop[0]) * skyT)
    const sg = Math.round(skyTop[1] + (skyBot[1] - skyTop[1]) * skyT)
    const sb = Math.round(skyTop[2] + (skyBot[2] - skyTop[2]) * skyT)
    const rowOff = y * w * 4
    const by = (y & 3) * 4

    for (let x = 0; x < w; x++) {
      const idx = rowOff + x * 4
      const sy = surfYs[x]
      const depth = y - sy

      if (depth < 0) {
        data[idx] = sr
        data[idx + 1] = sg
        data[idx + 2] = sb
        data[idx + 3] = 255
      } else if (depth < 2.0) {
        // Crisp 2px pixelated white foam crest along the live wave
        data[idx] = foamCol[0]
        data[idx + 1] = foamCol[1]
        data[idx + 2] = foamCol[2]
        data[idx + 3] = 255
      } else {
        // Depth ratio below surface + animated diagonal underwater caustic shimmer
        const maxDepth = Math.max(24, h - sy)
        const rawT = clamp(depth / maxDepth, 0, 1)
        const caustic =
          Math.sin(x * 0.11 + y * 0.055 - simTime * 1.45) * 0.075 +
          Math.cos(x * 0.065 - y * 0.04 + simTime * 0.95) * 0.055
        const t = clamp(rawT - caustic * (1 - rawT * 0.45), 0, 0.999)

        const bands = waterPalette.length - 1
        const scaled = t * bands
        const bIdx = Math.min(bands - 1, Math.floor(scaled))
        const frac = scaled - bIdx
        const threshold = (BAYER4[by + (x & 3)] + 0.5) / 16
        const pick = frac > threshold ? waterPalette[bIdx + 1] : waterPalette[bIdx]

        data[idx] = pick[0]
        data[idx + 1] = pick[1]
        data[idx + 2] = pick[2]
        data[idx + 3] = 255
      }
    }
  }

  cachedCtx.putImageData(imgData, 0, 0)

  // Draw Left-Edge Graduated Ruler Ticks (8 crisp ticks inverting dark <-> white at waterline)
  const tickCount = 8
  const tickStartY = Math.round(h * 0.24)
  const tickEndY = Math.round(h * 0.88)
  const tickX = 4
  for (let i = 0; i < tickCount; i++) {
    const ty = Math.round(tickStartY + ((tickEndY - tickStartY) * i) / (tickCount - 1))
    const submerged = ty >= surfYs[tickX] + 1
    cachedCtx.fillStyle = submerged
      ? 'rgba(255, 255, 255, 0.82)'
      : dark
        ? 'rgba(255, 210, 198, 0.38)'
        : 'rgba(92, 34, 24, 0.45)'
    // Cute bracket-tick shape matching reference left gauge
    cachedCtx.fillRect(tickX, ty, 4, 1)
    cachedCtx.fillRect(tickX, ty, 1, 3)
    cachedCtx.fillRect(tickX, ty + 3, 4, 1)
  }

  // Draw Top-Right Pixel Faucet (Right wall mount -> horizontal pipe -> downward nozzle + top handle)
  const nozzleX = Math.round(w * 0.84)
  const pipeY = Math.round(h * 0.14)
  const pipeRight = w
  const outlineCol = dark ? '#120D14' : '#26181A'
  const metalCol = dark ? '#E2D8D5' : '#FAF1EB'
  const shadeCol = dark ? '#B8A8A5' : '#E2CFC7'

  // Faucet top valve handle
  cachedCtx.fillStyle = outlineCol
  cachedCtx.fillRect(nozzleX + 4, pipeY - 5, 7, 2)
  cachedCtx.fillRect(nozzleX + 7, pipeY - 4, 2, 4)
  cachedCtx.fillStyle = metalCol
  cachedCtx.fillRect(nozzleX + 5, pipeY - 4, 5, 1)

  // Horizontal pipe body with crisp pixel outline
  cachedCtx.fillStyle = outlineCol
  cachedCtx.fillRect(nozzleX, pipeY, pipeRight - nozzleX, 6)
  cachedCtx.fillStyle = metalCol
  cachedCtx.fillRect(nozzleX + 1, pipeY + 1, pipeRight - nozzleX - 1, 3)
  cachedCtx.fillStyle = shadeCol
  cachedCtx.fillRect(nozzleX + 1, pipeY + 4, pipeRight - nozzleX - 1, 1)

  // Downward spout nozzle
  cachedCtx.fillStyle = outlineCol
  cachedCtx.fillRect(nozzleX, pipeY + 5, 5, 4)
  cachedCtx.fillStyle = metalCol
  cachedCtx.fillRect(nozzleX + 1, pipeY + 5, 3, 3)

  // Draw Sparkling Pixel Pouring Water Stream when faucet is active
  if (pourProgress > 0.02) {
    const streamTop = pipeY + 9
    const impactY = surfYs[clamp(nozzleX + 2, 0, w - 1)] + 2
    const streamBottom = streamTop + (impactY - streamTop) * pourProgress
    for (let y = Math.round(streamTop); y <= Math.round(streamBottom); y++) {
      const shimmer = ((y + Math.floor(simTime * 36)) & 3)
      const wobbleX = shimmer === 0 ? -1 : shimmer === 2 ? 1 : 0
      cachedCtx.fillStyle = shimmer === 1 ? '#FFFFFF' : '#7BF2DE'
      cachedCtx.fillRect(nozzleX + 1, y, 3, 1)
      if (shimmer === 0 || shimmer === 2) {
        cachedCtx.fillStyle = 'rgba(255, 255, 255, 0.78)'
        cachedCtx.fillRect(nozzleX + 2 + wobbleX, y, 1, 1)
      }
    }
  }

  // Draw Buoyant Pixel Rubber Duck riding the live wave surface
  if (duckVisibleAnim > 0.04) {
    const dxCenter = Math.round(duckX * w)
    const dSurfY = surfYs[clamp(dxCenter, 0, w - 1)]
    const leftY = surfYs[clamp(dxCenter - 4, 0, w - 1)]
    const rightY = surfYs[clamp(dxCenter + 4, 0, w - 1)]
    const slope = clamp((rightY - leftY) / 14, -0.35, 0.35)
    const popOffset = (1 - duckVisibleAnim) * 10
    const drawX = dxCenter - 6
    const drawY = Math.round(dSurfY - 8 + popOffset)

    cachedCtx.save()
    cachedCtx.translate(drawX + 6, drawY + 6)
    cachedCtx.rotate(slope)
    if (duckDir < 0) cachedCtx.scale(-1, 1)
    cachedCtx.globalAlpha = clamp(duckVisibleAnim, 0, 1)

    for (let r = 0; r < DUCK_SPRITE.length; r++) {
      const row = DUCK_SPRITE[r]
      for (let c = 0; c < row.length; c++) {
        const ch = row[c]
        if (ch === '.') continue
        cachedCtx.fillStyle =
          ch === 'y'
            ? '#FACC15'
            : ch === 'l'
              ? '#FEF08A'
              : ch === 's'
                ? '#EAB308'
                : ch === 'o'
                  ? '#F97316'
                  : '#1E1B18'
        cachedCtx.fillRect(c - 6, r - 6, 1, 1)
      }
    }
    cachedCtx.restore()
  }

  // Draw Pixel Splash Droplets
  cachedCtx.fillStyle = 'rgba(255, 255, 255, 0.92)'
  for (const p of droplets) {
    cachedCtx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size)
  }
}

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas || typeof window === 'undefined') return
  syncBufferSize(canvas)

  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => syncBufferSize(canvas))
    ro.observe(canvas)
  }

  // Gentle welcoming splash on mount so the water immediately comes alive
  splashColumn(0.5, 2.0, 5, 3)

  const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (reduced) {
    renderTank()
    return
  }

  lastTs = performance.now()
  const loop = (now: number) => {
    const c = canvasRef.value
    if (!c) return
    syncBufferSize(c)
    const dt = Math.min(0.035, Math.max(0.004, (now - lastTs) / 1000))
    lastTs = now
    stepPhysics(dt)
    renderTank()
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
  cachedCtx = null
  imgData = null
})
</script>

<template>
  <canvas
    ref="canvasRef"
    data-testid="timer-water-tank-canvas"
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 h-full w-full"
    style="image-rendering: pixelated; image-rendering: crisp-edges"
  />
</template>
