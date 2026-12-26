<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isMicroFxEnabled, resolveFxColorToken } from '@/utils/microFx'

const props = withDefaults(
  defineProps<{
    variant: 'cubes' | 'compass'
    /** Subtle ambient wave/orbit when active (e.g. cube playing or BLE scanning) */
    active?: boolean
    disabled?: boolean
  }>(),
  {
    active: false,
    disabled: false
  }
)

const canvasRef = ref<HTMLCanvasElement | null>(null)
let parentEl: HTMLElement | null = null
let resizeObserver: ResizeObserver | null = null
let rafId = 0
let width = 0
let height = 0
let dpr = 1

// Interactive pointer state relative to canvas
let pointerX = -9999
let pointerY = -9999
let pointerInside = false
let pointerAge = 0
let lastTs = 0

// Per-cell energy/angle buffers for smooth decay
let cols = 0
let rows = 0
let cellEnergy: Float32Array = new Float32Array(0)
let cellAngle: Float32Array = new Float32Array(0)

function cellPitch(): number {
  return props.variant === 'cubes' ? 28 : 30
}

function resizeCanvas() {
  const canvas = canvasRef.value
  if (!canvas || !parentEl) return
  const rect = parentEl.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  width = Math.round(rect.width)
  height = Math.round(rect.height)
  dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.max(1, Math.round(width * dpr))
  canvas.height = Math.max(1, Math.round(height * dpr))

  const pitch = cellPitch()
  const nextCols = Math.max(1, Math.ceil(width / pitch) + 1)
  const nextRows = Math.max(1, Math.ceil(height / pitch) + 1)
  if (nextCols !== cols || nextRows !== rows) {
    cols = nextCols
    rows = nextRows
    cellEnergy = new Float32Array(cols * rows)
    cellAngle = new Float32Array(cols * rows)
  }
  drawFrame(performance.now(), true)
}

function startLoop() {
  if (rafId || props.disabled || !isMicroFxEnabled() || typeof requestAnimationFrame !== 'function') return
  lastTs = performance.now()
  rafId = requestAnimationFrame(loop)
}

function stopLoop() {
  if (rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

function drawFrame(now: number, forceSingle = false): boolean {
  const canvas = canvasRef.value
  if (!canvas || width <= 0 || height <= 0) return false
  const ctx = canvas.getContext('2d')
  if (!ctx) return false

  const dt = Math.min(40, Math.max(8, now - lastTs))
  lastTs = now

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  if (props.disabled || !isMicroFxEnabled()) {
    return false
  }

  const isDark = document.documentElement.dataset.themeMode === 'dark'
  const accent = resolveFxColorToken('accent')
  const baseStroke = isDark ? 'rgba(255,255,255,0.065)' : 'rgba(15,23,42,0.065)'
  const pitch = cellPitch()
  const offsetX = (width - (cols - 1) * pitch) * 0.5
  const offsetY = (height - (rows - 1) * pitch) * 0.5

  // Effective focal point (cursor when inside; subtle orbital focus when active)
  let fx = pointerX
  let fy = pointerY
  let hasFocus = pointerInside
  if (!hasFocus && props.active) {
    const t = now * 0.0012
    fx = width * (0.5 + Math.cos(t) * 0.28)
    fy = height * (0.5 + Math.sin(t * 0.85) * 0.22)
    hasFocus = true
  }

  let anyActive = false

  if (props.variant === 'cubes') {
    const influenceRadius = 96
    const tileHalf = 7.5
    const decay = Math.exp(-dt * 0.0055)

    for (let r = 0; r < rows; r++) {
      const cy = offsetY + r * pitch
      for (let c = 0; c < cols; c++) {
        const cx = offsetX + c * pitch
        const idx = r * cols + c
        let e = cellEnergy[idx] * decay

        if (hasFocus) {
          const dist = Math.hypot(cx - fx, cy - fy)
          if (dist < influenceRadius) {
            const targetE = Math.pow(1 - dist / influenceRadius, 1.45) * (pointerInside ? 1 : 0.45)
            if (targetE > e) e = targetE
          }
        }
        if (e < 0.004) e = 0
        cellEnergy[idx] = e
        if (e > 0) anyActive = true

        // Subtle resting micro-square + 3D flip/scale/glow when energized
        const flipScaleX = Math.max(0.24, Math.abs(Math.cos(e * Math.PI * 0.65)))
        const liftY = -e * 2.6
        const half = tileHalf * (0.86 + e * 0.24)

        ctx.save()
        ctx.translate(cx, cy + liftY)
        ctx.scale(flipScaleX, 1)

        if (e > 0.02) {
          ctx.fillStyle = accent
          ctx.globalAlpha = (isDark ? 0.22 : 0.16) * e
          ctx.beginPath()
          ctx.roundRect(-half, -half, half * 2, half * 2, 3)
          ctx.fill()

          ctx.strokeStyle = accent
          ctx.globalAlpha = (isDark ? 0.42 : 0.34) * e
          ctx.lineWidth = 1.15
          ctx.stroke()
        } else {
          ctx.strokeStyle = baseStroke
          ctx.globalAlpha = 1
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.roundRect(-half, -half, half * 2, half * 2, 2.5)
          ctx.stroke()
        }
        ctx.restore()
      }
    }
  } else {
    // #16 Compass: Minimal magnetic needle array pivoting toward cursor or cube center
    const influenceRadius = 155
    const needleHalf = 5.5
    const restingAngle = -Math.PI * 0.25
    const lerp = Math.min(1, dt * 0.014)

    for (let r = 0; r < rows; r++) {
      const cy = offsetY + r * pitch
      for (let c = 0; c < cols; c++) {
        const cx = offsetX + c * pitch
        const idx = r * cols + c
        const targetAngle = hasFocus ? Math.atan2(fy - cy, fx - cx) : restingAngle
        let cur = cellAngle[idx] || restingAngle
        // Shortest angular delta
        let diff = targetAngle - cur
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        cur += diff * lerp
        cellAngle[idx] = cur
        if (Math.abs(diff) > 0.015) anyActive = true

        let prox = 0
        if (hasFocus) {
          const dist = Math.hypot(cx - fx, cy - fy)
          if (dist < influenceRadius) {
            prox = Math.pow(1 - dist / influenceRadius, 1.35) * (pointerInside ? 1 : 0.55)
          }
        }

        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(cur)
        ctx.strokeStyle = prox > 0.08 ? accent : baseStroke
        ctx.globalAlpha = prox > 0.08 ? (isDark ? 0.14 + prox * 0.48 : 0.14 + prox * 0.4) : 1
        ctx.lineWidth = prox > 0.08 ? 1.1 + prox * 0.6 : 1
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(-needleHalf * 0.65, 0)
        ctx.lineTo(needleHalf, 0)
        ctx.stroke()

        // Tiny tip dot on energized needles
        if (prox > 0.25) {
          ctx.fillStyle = accent
          ctx.globalAlpha = prox * 0.65
          ctx.beginPath()
          ctx.arc(needleHalf, 0, 1.3, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }
    }
  }

  if (forceSingle) return false
  if (pointerInside) {
    pointerAge += dt
    // Keep animating briefly after pointer stops until cells settle
    return anyActive || pointerAge < 160
  }
  return anyActive || props.active
}

function loop(now: number) {
  rafId = 0
  const keepGoing = drawFrame(now, false)
  if (keepGoing && !props.disabled && isMicroFxEnabled()) {
    rafId = requestAnimationFrame(loop)
  }
}

function handlePointerMove(e: PointerEvent) {
  if (!parentEl || props.disabled || !isMicroFxEnabled()) return
  const rect = parentEl.getBoundingClientRect()
  pointerX = e.clientX - rect.left
  pointerY = e.clientY - rect.top
  pointerInside = true
  pointerAge = 0
  startLoop()
}

function handlePointerLeave() {
  pointerInside = false
  startLoop()
}

watch(
  () => [props.active, props.disabled, props.variant],
  () => {
    if (props.disabled) {
      stopLoop()
      drawFrame(performance.now(), true)
      return
    }
    if (props.active) {
      startLoop()
    } else {
      drawFrame(performance.now(), true)
    }
  }
)

onMounted(() => {
  parentEl = canvasRef.value?.parentElement ?? null
  if (!parentEl) return
  parentEl.addEventListener('pointermove', handlePointerMove, { passive: true })
  parentEl.addEventListener('pointerdown', handlePointerMove, { passive: true })
  parentEl.addEventListener('pointerleave', handlePointerLeave, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => resizeCanvas())
    resizeObserver.observe(parentEl)
  }
  resizeCanvas()
  if (props.active) startLoop()
})

onBeforeUnmount(() => {
  stopLoop()
  if (parentEl) {
    parentEl.removeEventListener('pointermove', handlePointerMove)
    parentEl.removeEventListener('pointerdown', handlePointerMove)
    parentEl.removeEventListener('pointerleave', handlePointerLeave)
  }
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <canvas
    ref="canvasRef"
    :data-testid="`fx-backdrop-${variant}`"
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 z-0 h-full w-full"
  />
</template>
