<script setup lang="ts">
/**
 * DockCometOverlay — Ultra-fast, zero-idle-cost 2D Canvas animation for the floating mobile dock:
 * 1. Pre-baked offscreen halftone sprite cache: resting aura & source fade-out cost ONE drawImage().
 * 2. Precomputed lattice + 4-bucket batched Canvas paths: touchdown splash ripple uses 4 fill() calls
 *    instead of 120+ per-dot beginPath/arc/fill calls, with ZERO Math.hypot/Math.pow in the hot loop.
 * 3. Zero getBoundingClientRect() during tab switches (cached on mount & ResizeObserver).
 * 4. 0% CPU/GPU rAF cost at rest — draws once and halts loop until next interaction.
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isAndroidNative, triggerMobileHaptic } from '@/utils/mobileEnv'

export interface DockCometTabMeta {
  id: string
  colorDark: string
  colorLight: string
}

const props = defineProps<{
  activeId: string
  tabs: readonly DockCometTabMeta[]
  isDark: boolean
  isMono: boolean
  /** Live horizontal scrub X (clientX) while finger drags across the dock, or null when not scrubbing. */
  scrubClientX?: number | null
  /** Active hovered tab id while scrubbing, or null. */
  scrubTargetId?: string | null
}>()

const canvasRef = ref<HTMLCanvasElement | null>(null)

// Generous overscan so the parabolic comet arc & radial halftone aura overflow freely outside the capsule
const PAD_TOP = 74
const PAD_BOTTOM = 22
const PAD_X = 24
const DOT_STEP = 7.6
const HALFTONE_RADIUS = 42
const SPRITE_HALF = Math.ceil(HALFTONE_RADIUS + 8)
const SPRITE_SIZE = SPRITE_HALF * 2
const TWO_PI = Math.PI * 2

// Precompute static halftone dot lattice once at module init (zero Math.hypot / Math.pow in rAF!)
interface LatticeDot {
  dx: number
  dy: number
  dist: number
  falloff: number
  baseR: number
  baseAlphaNorm: number
}

const HALFTONE_DOTS: LatticeDot[] = (() => {
  const list: LatticeDot[] = []
  const maxIdx = Math.ceil(HALFTONE_RADIUS / DOT_STEP)
  for (let gy = -maxIdx; gy <= maxIdx; gy++) {
    const dy = gy * DOT_STEP
    for (let gx = -maxIdx; gx <= maxIdx; gx++) {
      const dx = gx * DOT_STEP
      const dist = Math.hypot(dx, dy)
      if (dist > HALFTONE_RADIUS) continue
      const norm = dist / HALFTONE_RADIUS
      const falloff = Math.pow(Math.max(0, 1 - norm), 1.25)
      const baseR = 0.48 + 2.1 * falloff
      if (baseR < 0.35) continue
      list.push({
        dx,
        dy,
        dist,
        falloff,
        baseR,
        baseAlphaNorm: 0.18 + 0.82 * falloff
      })
    }
  }
  return list
})()

// 4 quantized opacity buckets for ultra-fast batched ripple rendering (4 fill() calls/frame instead of 115!)
const BUCKET_ALPHAS = [0.24, 0.46, 0.70, 0.92] as const
const bucketX: number[][] = [[], [], [], []]
const bucketY: number[][] = [[], [], [], []]
const bucketR: number[][] = [[], [], [], []]

type Rgb = [number, number, number]

function parseHex(hex: string): Rgb {
  const clean = hex.replace('#', '')
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ]
}

function rgba(c: Rgb, a: number): string {
  return `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function colorForTab(id: string): Rgb {
  if (props.isMono) {
    return props.isDark ? [244, 244, 245] : [24, 24, 27]
  }
  const found = props.tabs.find((t) => t.id === id) ?? props.tabs[0]
  return parseHex(props.isDark ? found.colorDark : found.colorLight)
}

// Pre-baked offscreen halftone sprite cache: 1 drawImage() stamps the entire resting/fading dot-matrix!
const halftoneSpriteCache = new Map<string, HTMLCanvasElement>()

function getHalftoneSprite(color: Rgb, isDark: boolean, scaleDpr: number): HTMLCanvasElement {
  const key = `${color[0]},${color[1]},${color[2]}|${isDark ? 1 : 0}|${scaleDpr.toFixed(2)}`
  const hit = halftoneSpriteCache.get(key)
  if (hit) return hit

  if (halftoneSpriteCache.size > 24) {
    halftoneSpriteCache.clear()
  }

  const c = document.createElement('canvas')
  const pxSize = Math.max(2, Math.round(SPRITE_SIZE * scaleDpr))
  c.width = pxSize
  c.height = pxSize
  const sctx = c.getContext('2d')
  if (sctx) {
    sctx.setTransform(scaleDpr, 0, 0, scaleDpr, 0, 0)
    const cx = SPRITE_HALF
    const cy = SPRITE_HALF

    const glow = sctx.createRadialGradient(cx, cy, 2, cx, cy, HALFTONE_RADIUS * 0.92)
    const baseGlow = isDark ? 0.24 : 0.16
    glow.addColorStop(0, rgba(color, baseGlow))
    glow.addColorStop(0.55, rgba(color, baseGlow * 0.35))
    glow.addColorStop(1, rgba(color, 0))
    sctx.fillStyle = glow
    sctx.beginPath()
    sctx.arc(cx, cy, HALFTONE_RADIUS * 0.92, 0, TWO_PI)
    sctx.fill()

    const maxA = isDark ? 0.88 : 0.76
    sctx.fillStyle = rgba(color, 1)
    for (let i = 0; i < HALFTONE_DOTS.length; i++) {
      const d = HALFTONE_DOTS[i]
      sctx.globalAlpha = clamp(maxA * d.baseAlphaNorm, 0, 0.94)
      sctx.beginPath()
      sctx.arc(cx + d.dx, cy + d.dy, d.baseR, 0, TWO_PI)
      sctx.fill()
    }
    sctx.globalAlpha = 1
  }
  halftoneSpriteCache.set(key, c)
  return c
}

function stampHalftoneSprite(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: Rgb,
  alpha: number,
  scale = 1
) {
  if (alpha <= 0.015) return
  const sprite = getHalftoneSprite(color, props.isDark, dpr)
  const size = SPRITE_SIZE * scale
  const half = size * 0.5
  ctx.globalAlpha = clamp(alpha, 0, 1)
  ctx.drawImage(sprite, PAD_X + cx - half, PAD_TOP + cy - half, size, size)
  ctx.globalAlpha = 1
}

/**
 * Draws the animated impact ripple dot-matrix in just 4 batched Canvas fill() calls!
 */
function drawHalftoneRippleBatched(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: Rgb,
  intensity: number,
  rippleProgress: number
) {
  if (intensity <= 0.01) return
  const ox = PAD_X + cx
  const oy = PAD_TOP + cy

  // Stamp pre-baked soft glow/base lightly underneath for lush continuity
  stampHalftoneSprite(ctx, cx, cy, color, intensity * 0.36, 1 + 0.08 * Math.sin(rippleProgress * Math.PI))

  const waveRadius = rippleProgress * (HALFTONE_RADIUS * 1.18)
  const waveWidth = 14.5
  const waveDecay = 1 - rippleProgress * 0.72
  const maxAlpha = props.isDark ? 0.9 : 0.78
  const rScale = Math.min(1.15, intensity)

  bucketX[0].length = bucketX[1].length = bucketX[2].length = bucketX[3].length = 0
  bucketY[0].length = bucketY[1].length = bucketY[2].length = bucketY[3].length = 0
  bucketR[0].length = bucketR[1].length = bucketR[2].length = bucketR[3].length = 0

  for (let i = 0; i < HALFTONE_DOTS.length; i++) {
    const d = HALFTONE_DOTS[i]
    const dWave = Math.abs(d.dist - waveRadius)
    let rippleBoost = 0
    if (dWave < waveWidth) {
      const crest = 1 - dWave / waveWidth
      rippleBoost = crest * crest * waveDecay
    }
    const dotR = (d.baseR + 1.2 * rippleBoost) * rScale
    const aNorm = clamp((d.baseAlphaNorm + 0.45 * rippleBoost) * intensity, 0, 1)
    const bIdx = aNorm < 0.34 ? 0 : aNorm < 0.58 ? 1 : aNorm < 0.8 ? 2 : 3
    bucketX[bIdx].push(ox + d.dx)
    bucketY[bIdx].push(oy + d.dy)
    bucketR[bIdx].push(dotR)
  }

  ctx.fillStyle = rgba(color, 1)
  for (let b = 0; b < 4; b++) {
    const xs = bucketX[b]
    const len = xs.length
    if (!len) continue
    const ys = bucketY[b]
    const rs = bucketR[b]
    ctx.globalAlpha = clamp(BUCKET_ALPHAS[b] * maxAlpha, 0, 0.95)
    ctx.beginPath()
    for (let j = 0; j < len; j++) {
      const x = xs[j]
      const y = ys[j]
      const r = rs[j]
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, TWO_PI)
    }
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

/**
 * Draws the glowing velocity-aligned liquid teardrop comet cleanly with minimal Canvas state changes.
 */
function drawLiquidComet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  speedNorm: number,
  color: Rgb,
  alpha: number
) {
  if (alpha <= 0.02) return
  const ox = PAD_X + x
  const oy = PAD_TOP + y
  const stretch = 1 + clamp(speedNorm, 0, 1.3) * 0.55
  const rHead = 6.2
  const tailLen = 14.5 * stretch

  ctx.save()
  ctx.translate(ox, oy)
  ctx.rotate(angle)

  // Soft outer luminous halo (simple concentric alpha circle — avoids per-frame gradient allocation!)
  ctx.globalAlpha = alpha * 0.24
  ctx.fillStyle = rgba(color, 1)
  ctx.beginPath()
  ctx.arc(0, 0, rHead * 2.05, 0, TWO_PI)
  ctx.fill()

  // Sleek teardrop body pointing along +X (direction of travel)
  ctx.globalAlpha = alpha * 0.98
  ctx.beginPath()
  ctx.moveTo(rHead * 1.1, 0)
  ctx.bezierCurveTo(rHead * 1.1, rHead * 0.92, -rHead * 0.35, rHead * 0.82, -tailLen, 0)
  ctx.bezierCurveTo(-rHead * 0.35, -rHead * 0.82, rHead * 1.1, -rHead * 0.92, rHead * 1.1, 0)
  ctx.closePath()
  ctx.fill()

  // Bright glossy core inside droplet head
  ctx.globalAlpha = alpha * 0.75
  ctx.fillStyle = '#FFFFFF'
  ctx.beginPath()
  ctx.ellipse(rHead * 0.18, -rHead * 0.14, rHead * 0.42, rHead * 0.24, -0.15, 0, TWO_PI)
  ctx.fill()

  ctx.restore()
}

interface TabCenter {
  id: string
  x: number
  y: number
}

interface FlightAnim {
  startTs: number
  flightMs: number
  splashMs: number
  fromX: number
  fromY: number
  toX: number
  toY: number
  arcH: number
  fromColor: Rgb
  toColor: Rgb
  landedFired: boolean
}

let hostW = 0
let hostH = 0
let hostLeft = 0
let dpr = 1
let centers: TabCenter[] = []
let anim: FlightAnim | null = null
let rafId = 0
let mounted = false
let ro: ResizeObserver | null = null

let curX = 0
let curY = 0
let curColor: Rgb = [56, 189, 248]

let scrubX = 0
let scrubVel = 0
let scrubActive = false
let scrubColor: Rgb = [56, 189, 248]
let lastScrubTs = 0

function measureHost(): boolean {
  const canvas = canvasRef.value
  const host = canvas?.parentElement
  if (!canvas || !host) return false
  const rect = host.getBoundingClientRect()
  if (rect.width < 20 || rect.height < 20) return false
  hostW = rect.width
  hostH = rect.height
  hostLeft = rect.left

  const buttons = host.querySelectorAll<HTMLElement>('[role="radio"]')
  const nextCenters: TabCenter[] = []
  buttons.forEach((btn, idx) => {
    const tab = props.tabs[idx]
    if (!tab) return
    const br = btn.getBoundingClientRect()
    nextCenters.push({
      id: tab.id,
      x: br.left - rect.left + br.width / 2,
      y: br.top - rect.top + br.height / 2
    })
  })
  if (nextCenters.length) {
    centers = nextCenters
  }

  const maxDpr = isAndroidNative() ? 1.25 : 2
  dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
  const cssW = Math.ceil(hostW + PAD_X * 2)
  const cssH = Math.ceil(hostH + PAD_TOP + PAD_BOTTOM)
  const devW = Math.max(2, Math.round(cssW * dpr))
  const devH = Math.max(2, Math.round(cssH * dpr))
  if (canvas.width !== devW || canvas.height !== devH) {
    canvas.width = devW
    canvas.height = devH
    canvas.style.width = `${cssW}px`
    canvas.style.height = `${cssH}px`
  }
  return centers.length > 0
}

function centerOf(id: string): TabCenter | null {
  return centers.find((c) => c.id === id) ?? centers[0] ?? null
}

function evalParabola(a: FlightAnim, t: number): { x: number; y: number } {
  const et = easeInOutCubic(clamp(t, 0, 1))
  const x = a.fromX + (a.toX - a.fromX) * et
  const yBase = a.fromY + (a.toY - a.fromY) * et
  const lift = 4 * t * (1 - t) * a.arcH
  return { x, y: yBase - lift }
}

function renderResting(remeasure = false) {
  const canvas = canvasRef.value
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  if (remeasure || centers.length === 0) {
    if (!measureHost()) return
  }
  const target = centerOf(props.activeId)
  if (!target) return

  curX = target.x
  curY = target.y
  curColor = colorForTab(props.activeId)

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  stampHalftoneSprite(ctx, target.x, target.y, curColor, 0.84, 1)
}

function stepFrame(now: number) {
  rafId = 0
  if (!mounted) return
  const canvas = canvasRef.value
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  // Mode A: Interactive Finger Scrub Follow (uses 1 single drawImage() sprite stamp — 120fps locked!)
  if (scrubActive && props.scrubClientX !== null && props.scrubClientX !== undefined) {
    const dt = lastScrubTs ? Math.min(0.05, (now - lastScrubTs) / 1000) : 1 / 60
    lastScrubTs = now
    const minX = centers[0]?.x ?? 24
    const maxX = centers[centers.length - 1]?.x ?? hostW - 24
    const targetX = clamp(props.scrubClientX - hostLeft, minX, maxX)
    const targetCol = colorForTab(props.scrubTargetId ?? props.activeId)

    const force = (targetX - scrubX) * 420
    scrubVel = (scrubVel + force * dt) * Math.exp(-26 * dt)
    scrubX += scrubVel * dt
    scrubColor = mixRgb(scrubColor, targetCol, Math.min(1, dt * 18))
    curX = scrubX
    curY = centers[0]?.y ?? hostH / 2
    curColor = scrubColor

    // Use nearest discrete tab sprite during scrub so we never regenerate sprite cache per frame
    const drawCol = colorForTab(props.scrubTargetId ?? props.activeId)
    stampHalftoneSprite(ctx, curX, curY, drawCol, 0.96, 1.06)
    scheduleFrame()
    return
  }

  // Mode B: Parabolic Comet Flight + Impact Halftone Ripple
  if (anim) {
    const elapsed = now - anim.startTs
    const flightT = clamp(elapsed / anim.flightMs, 0, 1)

    // 1. Source halftone shrinks cleanly via ONE drawImage() call!
    if (flightT < 0.4) {
      const fadeOut = 1 - flightT / 0.4
      stampHalftoneSprite(ctx, anim.fromX, anim.fromY, anim.fromColor, fadeOut * 0.78, 0.85 + 0.15 * fadeOut)
    }

    // 2. In-flight parabolic liquid teardrop + dotted comet trail
    if (flightT < 1.0) {
      const pos = evalParabola(anim, flightT)
      const prevPos = evalParabola(anim, Math.max(0, flightT - 0.022))
      const vx = pos.x - prevPos.x
      const vy = pos.y - prevPos.y
      const angle = Math.atan2(vy, vx)
      const speedNorm = Math.hypot(vx, vy) / 6.5
      const col = mixRgb(anim.fromColor, anim.toColor, easeInOutCubic(flightT))

      curX = pos.x
      curY = pos.y
      curColor = col

      // Dotted luminous comet tail (7 fading circles along the parabolic arc)
      ctx.fillStyle = rgba(col, 1)
      for (let i = 1; i <= 7; i++) {
        const tt = flightT - i * 0.042
        if (tt <= 0.02) break
        const tp = evalParabola(anim, tt)
        const trailFrac = 1 - i / 8
        const tr = 1.05 + trailFrac * 2.45
        ctx.globalAlpha = trailFrac * 0.78
        ctx.beginPath()
        ctx.arc(PAD_X + tp.x, PAD_TOP + tp.y, tr, 0, TWO_PI)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      const cometAlpha = flightT > 0.86 ? 1 - (flightT - 0.86) / 0.14 : 1
      drawLiquidComet(ctx, pos.x, pos.y, angle, speedNorm, col, cometAlpha)
    }

    // 3. Touchdown halftone dot-matrix radial splash burst (4 batched fills!)
    const impactStart = anim.flightMs * 0.82
    if (elapsed >= impactStart) {
      if (!anim.landedFired) {
        anim.landedFired = true
        void triggerMobileHaptic('light')
      }
      const splashT = clamp((elapsed - impactStart) / anim.splashMs, 0, 1)
      const intensity = splashT < 0.25 ? (splashT / 0.25) * 1.1 : 1.1 - ((splashT - 0.25) / 0.75) * 0.26
      drawHalftoneRippleBatched(ctx, anim.toX, anim.toY, anim.toColor, intensity, splashT)

      if (splashT >= 1) {
        curX = anim.toX
        curY = anim.toY
        curColor = anim.toColor
        anim = null
        // Draw final crisp resting sprite and halt rAF completely (0 idle cost!)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        stampHalftoneSprite(ctx, curX, curY, curColor, 0.84, 1)
        return
      }
    }

    scheduleFrame()
    return
  }

  renderResting(false)
}

function scheduleFrame() {
  if (!mounted || rafId) return
  rafId = requestAnimationFrame(stepFrame)
}

function launchFlight(prevId: string | undefined, nextId: string) {
  if (centers.length === 0 && !measureHost()) return
  const target = centerOf(nextId)
  if (!target) return

  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const prev = prevId ? centerOf(prevId) : null
  if (reduced || !prev || prev.id === target.id) {
    anim = null
    renderResting(false)
    return
  }

  const fromX = anim || scrubActive ? curX : prev.x
  const fromY = anim || scrubActive ? curY : prev.y
  const fromColor = anim || scrubActive ? curColor : colorForTab(prev.id)
  const dist = Math.abs(target.x - fromX)
  if (dist < 4) {
    anim = null
    renderResting(false)
    return
  }

  const arcH = clamp(34 + dist * 0.19, 38, 62)
  const flightMs = Math.round(clamp(225 + dist * 0.22, 230, 295))
  anim = {
    startTs: performance.now(),
    flightMs,
    splashMs: 280,
    fromX,
    fromY,
    toX: target.x,
    toY: target.y,
    arcH,
    fromColor,
    toColor: colorForTab(nextId),
    landedFired: false
  }
  scheduleFrame()
}

watch(
  () => props.activeId,
  (nextId, prevId) => {
    if (!mounted) return
    if (scrubActive) {
      scrubActive = false
      const target = centerOf(nextId)
      if (target) {
        anim = {
          startTs: performance.now() - 180,
          flightMs: 215,
          splashMs: 260,
          fromX: curX,
          fromY: curY,
          toX: target.x,
          toY: target.y,
          arcH: 0,
          fromColor: curColor,
          toColor: colorForTab(nextId),
          landedFired: false
        }
        scheduleFrame()
        return
      }
    }
    launchFlight(prevId, nextId)
  }
)

watch(
  () => [props.isDark, props.isMono],
  () => {
    if (!mounted) return
    if (anim) {
      anim.toColor = colorForTab(props.activeId)
    } else {
      renderResting(false)
    }
  }
)

watch(
  () => props.scrubClientX,
  (val) => {
    if (!mounted) return
    if (val !== null && val !== undefined) {
      if (!scrubActive) {
        if (centers.length === 0) measureHost()
        const cur = centerOf(props.activeId)
        scrubX = cur ? cur.x : hostW / 2
        scrubVel = 0
        scrubColor = colorForTab(props.activeId)
        lastScrubTs = performance.now()
        anim = null
      }
      scrubActive = true
      scheduleFrame()
    } else if (scrubActive) {
      scrubActive = false
      const target = centerOf(props.activeId)
      if (target && Math.abs(curX - target.x) > 4) {
        launchFlight(undefined, props.activeId)
      } else {
        renderResting(false)
      }
    }
  }
)

function handleResume() {
  if (!mounted) return
  if (!anim && !scrubActive) {
    renderResting(true)
  }
}

onMounted(() => {
  mounted = true
  requestAnimationFrame(() => {
    if (!mounted) return
    renderResting(true)
    // Pre-warm all 4 tab halftone sprites once right after mount so first tap has 0ms sprite build cost
    for (const tab of props.tabs) {
      getHalftoneSprite(colorForTab(tab.id), props.isDark, dpr)
    }
  })
  const host = canvasRef.value?.parentElement
  if (host && typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => {
      if (!anim && !scrubActive) renderResting(true)
      else measureHost()
    })
    ro.observe(host)
  }
  window.addEventListener('sumo:app-resume', handleResume)
})

onBeforeUnmount(() => {
  mounted = false
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  ro?.disconnect()
  ro = null
  window.removeEventListener('sumo:app-resume', handleResume)
})
</script>

<template>
  <canvas
    ref="canvasRef"
    aria-hidden="true"
    data-testid="dock-comet-canvas"
    class="pointer-events-none absolute z-10 max-w-none"
    :style="{
      left: `${-PAD_X}px`,
      top: `${-PAD_TOP}px`
    }"
  />
</template>
