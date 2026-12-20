/**
 * Shared touch physics, analytical damped springs, and GPU-composited FLIP layout transitions.
 * Rubber-banding, velocity-sampled drag inertia, and time-sampled analytical spring concepts
 * adapted from guanmo-ai/ui-moments (MIT) and motiondivision/motion (MIT).
 */

export function clampNum(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Soft iOS-style rubber-band resistance beyond [min, max].
 * Within [min, max] returns `value` unchanged; outside stretches asymptotically up to `limit` px.
 */
export function rubberBand(value: number, min: number, max: number, limit = 32): number {
  const edge = clampNum(value, min, max)
  if (value === edge) return value
  const excess = (value - edge) * 0.38
  return edge + excess / (1 + Math.abs(excess) / Math.max(1, limit))
}

export interface VelocitySample {
  x: number
  y: number
  t: number
}

export interface VelocityTracker {
  push: (x: number, y: number, now?: number) => void
  velocity: (now?: number) => { vx: number; vy: number }
  reset: () => void
}

/**
 * Rolling-window touch/pointer velocity sampler (px/s) with recency decay
 * so pausing a finger briefly before lifting naturally drops velocity to 0.
 */
export function createVelocityTracker(windowMs = 100): VelocityTracker {
  let samples: VelocitySample[] = []

  function push(x: number, y: number, now = performance.now()) {
    samples.push({ x, y, t: now })
    const cutoff = now - windowMs
    while (samples.length > 2 && samples[0].t < cutoff) {
      samples.shift()
    }
    if (samples.length > 10) {
      samples = samples.slice(-10)
    }
  }

  function velocity(now = performance.now()): { vx: number; vy: number } {
    if (samples.length < 2) return { vx: 0, vy: 0 }
    const last = samples[samples.length - 1]
    const first = samples[0]
    const spanMs = last.t - first.t
    // Require genuine gesture duration (>= 12ms or >= 3 samples) so single synthetic jumps do not fling
    if (samples.length < 3 && spanMs < 12) return { vx: 0, vy: 0 }
    const ageMs = Math.max(0, now - last.t)
    const decay = Math.max(0, 1 - ageMs / windowMs)
    if (decay <= 0.02) return { vx: 0, vy: 0 }
    const dtSec = Math.max(0.012, spanMs / 1000)
    return {
      vx: clampNum(((last.x - first.x) / dtSec) * decay, -2200, 2200),
      vy: clampNum(((last.y - first.y) / dtSec) * decay, -2200, 2200)
    }
  }

  function reset() {
    samples = []
  }

  return { push, velocity, reset }
}

export interface Spring2DOptions {
  fromX: number
  fromY: number
  toX: number
  toY: number
  vx?: number
  vy?: number
  /** Decay rate (larger = faster settle). Default 12. */
  decay?: number
  /** Angular frequency (rad/s). Default 11. */
  freq?: number
  /** Max duration in seconds before snapping cleanly to target. Default 0.56. */
  maxDurationSec?: number
  onUpdate: (x: number, y: number) => void
  onComplete?: (x: number, y: number) => void
}

/**
 * Frame-rate-independent analytical damped spring (60Hz / 90Hz / 120Hz identical curve).
 * Returns a `cancel()` handle so grabbing mid-flight interrupts cleanly with zero jump.
 */
export function runAnalyticalSpring2D(opts: Spring2DOptions): () => void {
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (prefersReduced || typeof requestAnimationFrame === 'undefined') {
    opts.onUpdate(opts.toX, opts.toY)
    opts.onComplete?.(opts.toX, opts.toY)
    return () => {}
  }

  const decayRate = opts.decay ?? 12
  const freq = opts.freq ?? 11
  const maxDur = opts.maxDurationSec ?? 0.56
  const dx0 = opts.fromX - opts.toX
  const dy0 = opts.fromY - opts.toY
  const vx0 = clampNum(opts.vx ?? 0, -1600, 1600)
  const vy0 = clampNum(opts.vy ?? 0, -1600, 1600)
  const start = performance.now()
  let rafId = 0
  let cancelled = false

  const step = (now: number) => {
    if (cancelled) return
    const t = Math.max(0, (now - start) / 1000)
    if (t >= maxDur) {
      opts.onUpdate(opts.toX, opts.toY)
      opts.onComplete?.(opts.toX, opts.toY)
      return
    }
    const env = Math.exp(-decayRate * t)
    const cos = Math.cos(freq * t)
    const sin = Math.sin(freq * t)
    const x = opts.toX + env * (dx0 * cos + ((vx0 + decayRate * dx0) / freq) * sin)
    const y = opts.toY + env * (dy0 * cos + ((vy0 + decayRate * dy0) / freq) * sin)
    opts.onUpdate(x, y)

    if (Math.hypot(x - opts.toX, y - opts.toY) < 0.35 && t > 0.14) {
      opts.onUpdate(opts.toX, opts.toY)
      opts.onComplete?.(opts.toX, opts.toY)
      return
    }
    rafId = requestAnimationFrame(step)
  }

  rafId = requestAnimationFrame(step)

  return () => {
    cancelled = true
    if (rafId && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
  }
}

export interface FlipRect {
  left: number
  top: number
}

/**
 * Snapshot visible keyed elements before a list/grid reorder (Motion FLIP First step).
 */
export function captureFlipRects(container: HTMLElement | null, keyAttr = 'data-flip-id'): Map<string, FlipRect> {
  const map = new Map<string, FlipRect>()
  if (!container) return map
  const nodes = container.querySelectorAll<HTMLElement>(`[${keyAttr}]`)
  const vh = typeof window !== 'undefined' ? window.innerHeight || 1000 : 1000
  for (const el of nodes) {
    const id = el.getAttribute(keyAttr)
    if (!id) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue
    // Only snapshot elements near the viewport to keep 40-60 card grids effortless on mobile
    if (r.bottom < -320 || r.top > vh + 320) continue
    map.set(id, { left: r.left, top: r.top })
  }
  return map
}

const activeFlipAnimations = new WeakMap<HTMLElement, Animation>()

/**
 * Play GPU-composited WAAPI FLIP transitions for elements whose positions moved (Motion FLIP Invert + Play).
 */
export function playFlipTransitions(
  container: HTMLElement | null,
  prevRects: Map<string, FlipRect>,
  options: { keyAttr?: string; durationMs?: number } = {}
): void {
  if (!container || prevRects.size === 0) return
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return
  }

  const keyAttr = options.keyAttr ?? 'data-flip-id'
  const durationMs = options.durationMs ?? 340
  const nodes = container.querySelectorAll<HTMLElement>(`[${keyAttr}]`)
  const vh = typeof window !== 'undefined' ? window.innerHeight || 1000 : 1000

  for (const el of nodes) {
    if (typeof el.animate !== 'function') continue
    const id = el.getAttribute(keyAttr)
    if (!id) continue
    const prev = prevRects.get(id)
    if (!prev) continue

    const next = el.getBoundingClientRect()
    if (next.width < 1 || next.height < 1) continue
    if (next.bottom < -320 || next.top > vh + 320) continue

    const dx = prev.left - next.left
    const dy = prev.top - next.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue

    activeFlipAnimations.get(el)?.cancel()
    const anim = el.animate(
      [
        { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' }
      ],
      {
        duration: durationMs,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
      }
    )
    activeFlipAnimations.set(el, anim)
    anim.onfinish = () => {
      if (activeFlipAnimations.get(el) === anim) {
        activeFlipAnimations.delete(el)
      }
    }
  }
}
