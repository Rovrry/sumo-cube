import type { AccentTheme, ThemeMode, ThemeTransitionStyle } from '@/types/domain'

export interface ThemeRevealOrigin {
  x: number
  y: number
  durationMs?: number
}

export type LiquidSweepDirection = 'center' | 'top' | 'bottom' | 'left' | 'right'

export interface LiquidThemeSweepOptions {
  /** Clicked control element so the wave originates directly from it. */
  control?: Element | null
  /** Target light/dark mode (selects day/night optical palette). */
  targetMode?: ThemeMode
  /** Target accent theme when switching accent color (used for GPU snapshot cache identity). */
  targetAccent?: AccentTheme
  /** Optional custom 4-stop palette [deep, vivid, light, pale] for accent sweeps. */
  colors?: readonly [string, string, string, string] | null
  /** Transition style: WebGL2 distortion wave, luminous band + lean-in, or classic circular wipe. */
  style?: ThemeTransitionStyle
  /** Direction override ('center' ring by default for wave; 'top' curtain by default for band). */
  from?: LiquidSweepDirection
}

/** Day ↔ Night 4-stop optical palettes [deep, vivid, light, pale] for WebGL2 Distortion Wave. */
export const THEME_SWEEP_PALETTES: Record<ThemeMode, readonly [string, string, string, string]> = {
  dark: ['#312E81', '#6366F1', '#A855F7', '#F59E0B'],
  light: ['#1D4ED8', '#0284C7', '#38BDF8', '#E0F2FE']
}

/** Accent-matched 4-stop palettes when switching accent colors in Settings. */
export const ACCENT_SWEEP_PALETTES: Record<AccentTheme, readonly [string, string, string, string]> = {
  mono: ['#18181B', '#52525B', '#A1A1AA', '#F4F4F5'],
  cobalt: ['#1E3A8A', '#2563EB', '#38BDF8', '#DBEAFE'],
  teal: ['#115E59', '#0D9488', '#2DD4BF', '#CCFBF1'],
  indigo: ['#312E81', '#4F46E5', '#818CF8', '#E0E7FF'],
  amber: ['#92400E', '#D97706', '#FBBF24', '#FEF3C7'],
  custom: ['#312E81', '#6366F1', '#A855F7', '#F59E0B']
}

export function buildHueSweepPalette(hue: number): readonly [string, string, string, string] {
  const h = ((Math.round(hue) % 360) + 360) % 360
  const h2 = (h + 18) % 360
  return [
    `hsl(${h} 78% 28%)`,
    `hsl(${h} 86% 52%)`,
    `hsl(${h2} 90% 68%)`,
    `hsl(${h2} 92% 90%)`
  ]
}

/** Desktop-tuned WebGL2 Distortion Wave timing & optical dispersion (snappy ~1.25s, iGPU-friendly 44 particles). */
const WAVE_OPTICS_TUNE = {
  anticipation: 0.05,
  travel: 1.15,
  rimFade: 0.55,
  hairlineLinger: 0.18,
  hairlineFade: 0.45,
  particleCount: 44,
  particleLife: 0.9,
  aberration: 0.52,
  amplitude: 22,
  strength: 0.72,
  rimStrength: 0.68
}

/** Upstream glimm-tuned luminous band parameters (snappier desktop cadence). */
const BAND_TUNE = {
  look: 'band' as const,
  gather: 380,
  hold: 1,
  strike: 1,
  snap: 280,
  release: 180,
  run: 1650,
  tight: 28,
  curve: 0.12,
  alpha: 1.1,
  brightness: 1.15,
  dim: 1.15,
  swell: 0.15,
  tones: 0,
  soft: 1.2,
  dusk: 0.09
}

const BAND_PALETTES: Record<
  ThemeMode,
  {
    a: [number, number, number]
    b: [number, number, number]
    c: [number, number, number]
    d: [number, number, number]
  }
> = {
  dark: {
    a: [0.6845, 0.4668, 0.5485],
    b: [0.3523, 0.3275, 0.4449],
    c: [0.5, 0.5, 0.5],
    d: [0.8777, 0.2144, 0.525]
  },
  light: {
    a: [0.2145, 0.5587, 0.8347],
    b: [0.258, 0.2285, 0.173],
    c: [0.5, 0.5, 0.5],
    d: [0.3511, 0.9302, 0.6401]
  }
}

type SweepModule = typeof import('@/lib/liquid-glass/glass-sweep')
let sweepModule: SweepModule | null = null
let sweepModulePromise: Promise<SweepModule> | null = null
let warmed = false
let pendingThemeMode: ThemeMode | null = null
let themeOpSeq = 0
let classicSeq = 0
let activeClassicTransition: ViewTransitionLike | null = null

function loadSweepModule(): Promise<SweepModule> {
  if (!sweepModulePromise) {
    sweepModulePromise = import('@/lib/liquid-glass/glass-sweep').then((mod) => {
      sweepModule = mod
      return mod
    })
  }
  return sweepModulePromise
}

/**
 * Resolves the next Light/Dark target mode even if a rapid second click lands before the
 * prior View Transition callback has committed the store update.
 */
export function resolveNextThemeMode(currentMode: ThemeMode): ThemeMode {
  const effective = pendingThemeMode ?? currentMode
  return effective === 'dark' ? 'light' : 'dark'
}

/**
 * Cancels any in-flight theme transition and cleans stuck root attributes after OS sleep/freeze.
 */
export function cancelActiveThemeSweep(): void {
  pendingThemeMode = null
  themeOpSeq++
  classicSeq++
  try {
    activeClassicTransition?.skipTransition?.()
  } catch {
    // Ignore transition abort error
  }
  activeClassicTransition = null
  try {
    sweepModule?.cancelSweep()
  } catch {
    // Ignore sweep cleanup error
  }
  if (typeof document !== 'undefined') {
    document.documentElement.removeAttribute('data-sweep')
    document.documentElement.removeAttribute('data-theme-transitioning')
  }
}

/**
 * Lazily preloads the WebGL2 liquid-glass sweep chunk and precompiles shaders during idle time
 * (e.g., on pointer hover over the theme button) so the first theme toggle has zero stutter.
 */
export function warmLiquidThemeSweep(control?: Element | null): void {
  if (typeof window === 'undefined' || warmed) return
  warmed = true
  void loadSweepModule()
    .then(({ warmSweep }) => {
      warmSweep(control && control.isConnected ? control : undefined, 'center')
    })
    .catch(() => {
      warmed = false
    })
}

interface ViewTransitionLike {
  ready: Promise<void>
  finished: Promise<void>
  skipTransition?: () => void
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike
}

/**
 * Computes the circular reveal radius needed to cover the full viewport from (originX, originY).
 */
export function computeRevealRadius(
  originX: number,
  originY: number,
  viewportWidth: number,
  viewportHeight: number
): number {
  const dx = Math.max(originX, viewportWidth - originX)
  const dy = Math.max(originY, viewportHeight - originY)
  return Math.ceil(Math.hypot(dx, dy))
}

/**
 * Runs a GPU-composited View Transition circular wipe expanding from the top-left corner (0, 0)
 * across the entire window when switching between dark and light themes.
 * Gracefully falls back to instant switching if unsupported or if prefers-reduced-motion is active.
 */
export function runThemeRevealTransition(
  applyThemeChange: () => void | Promise<void>,
  origin: ThemeRevealOrigin = { x: 0, y: 0, durationMs: 920 }
): Promise<void> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.resolve(applyThemeChange())
  }

  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const doc = document as DocumentWithViewTransition
  if (prefersReducedMotion || typeof doc.startViewTransition !== 'function') {
    return Promise.resolve(applyThemeChange())
  }

  const root = document.documentElement
  const x = Math.max(0, origin.x)
  const y = Math.max(0, origin.y)
  const duration = origin.durationMs ?? 920
  const endRadius = computeRevealRadius(x, y, window.innerWidth || 1280, window.innerHeight || 820)

  const myClassicSeq = ++classicSeq
  activeClassicTransition?.skipTransition?.()

  // Suppress per-element CSS color transitions while View Transition captures crisp old/new snapshots
  root.setAttribute('data-theme-transitioning', 'true')

  const transition = doc.startViewTransition(() => applyThemeChange())
  activeClassicTransition = transition

  transition.ready
    .then(() => {
      if (myClassicSeq !== classicSeq) return
      if (typeof root.animate === 'function') {
        root.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`
            ]
          },
          {
            duration,
            easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)',
            pseudoElement: '::view-transition-new(root)'
          }
        )
      }
    })
    .catch(() => {
      // Ignore abort errors on rapid consecutive theme toggles
    })

  return transition.finished
    .catch(() => {
      // Ignore abort errors on rapid consecutive theme toggles
    })
    .finally(() => {
      if (myClassicSeq === classicSeq) {
        activeClassicTransition = null
        root.removeAttribute('data-theme-transitioning')
      }
    })
}

function resolveControlOrigin(control?: Element | null): { x: number; y: number } {
  if (control && control.isConnected) {
    const rect = control.getBoundingClientRect()
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2)
      }
    }
  }
  return { x: 0, y: 0 }
}

function buildSweepCacheKey(options: LiquidThemeSweepOptions): { before: string; after: string } | undefined {
  if (typeof document === 'undefined' || typeof window === 'undefined') return undefined
  const root = document.documentElement
  const curMode = root.getAttribute('data-theme-mode') || 'light'
  const curAccent = root.getAttribute('data-accent') || 'cobalt'
  const curLocale = root.getAttribute('data-locale') || 'zh-CN'
  const route = window.location?.hash || ''
  const mainEl = document.querySelector('main')
  const scrollPos = Math.round(mainEl ? mainEl.scrollTop : window.scrollY || 0)
  const nextMode = options.targetMode ?? curMode
  const nextAccent = options.targetAccent ?? curAccent
  const scope = `${curLocale}|${route}|${scrollPos}`
  return {
    before: `${curMode}|${curAccent}|${scope}`,
    after: `${nextMode}|${nextAccent}|${scope}`
  }
}

/**
 * Runs a WebGL2 Liquid Glass wave/band page transition when switching light/dark theme or accent colors.
 * Supports seamless mid-flight interruption on rapid consecutive clicks with O(1) GPU screen reuse.
 * Falls back gracefully to the classic GPU circular reveal (or instant switch) if WebGL2, View Transitions,
 * or motion preferences disallow the liquid wave.
 */
export function runLiquidThemeSweep(
  applyThemeChange: () => void | Promise<void>,
  options: LiquidThemeSweepOptions = {}
): Promise<void> {
  const style = options.style ?? 'wave'
  const fallbackOrigin = resolveControlOrigin(options.control)
  const myOpSeq = ++themeOpSeq
  if (options.targetMode) {
    pendingThemeMode = options.targetMode
  }

  const runApply = async () => {
    if (myOpSeq !== themeOpSeq) return
    try {
      await applyThemeChange()
    } finally {
      if (myOpSeq === themeOpSeq) {
        pendingThemeMode = null
      }
    }
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return runThemeRevealTransition(runApply, { ...fallbackOrigin, durationMs: 920 })
  }

  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const doc = document as DocumentWithViewTransition
  if (prefersReducedMotion || typeof doc.startViewTransition !== 'function') {
    return runApply()
  }

  const launchWithModule = (mod: SweepModule): boolean => {
    if (myOpSeq !== themeOpSeq) return true
    const { cancelSweep, sweepFrom, sweepPage } = mod
    // Preempt any still-fading wave/band synchronously so rapid consecutive clicks always interrupt cleanly
    cancelSweep()
    const targetMode: ThemeMode = options.targetMode ?? 'dark'
    const control = options.control && options.control.isConnected ? options.control : null
    const cacheKey = buildSweepCacheKey(options)

    if (style === 'band') {
      const from: LiquidSweepDirection = options.from ?? 'top'
      const anchor = control ? sweepFrom(control, 'center') : { at: fallbackOrigin }
      return sweepPage({
        at: anchor.at,
        keep: 'keep' in anchor ? anchor.keep : undefined,
        above: 'above' in anchor ? anchor.above : undefined,
        from,
        colors: options.colors ?? null,
        interruptible: true,
        skipUnname: true,
        tune: {
          ...BAND_TUNE,
          palette: BAND_PALETTES[targetMode]
        },
        work: Promise.resolve(),
        change: runApply
      })
    }

    const from: LiquidSweepDirection = options.from ?? 'center'
    const anchor = control ? sweepFrom(control, from) : { at: fallbackOrigin, from }
    const colors = options.colors !== undefined ? options.colors : THEME_SWEEP_PALETTES[targetMode]
    return sweepPage({
      ...anchor,
      from,
      colors,
      interruptible: true,
      immediate: true,
      skipUnname: true,
      cacheKey,
      tune: { look: 'wave', wave: WAVE_OPTICS_TUNE },
      work: Promise.resolve(),
      change: runApply
    })
  }

  // Hot path: once warmed or loaded once, launch synchronously with zero microtask delay
  if (sweepModule) {
    try {
      if (launchWithModule(sweepModule)) return Promise.resolve()
    } catch {
      // Fall through to classic reveal
    }
    return runThemeRevealTransition(runApply, { ...fallbackOrigin, durationMs: 920 })
  }

  return loadSweepModule()
    .then((mod) => {
      try {
        if (launchWithModule(mod)) return
      } catch {
        // Fall through to classic reveal
      }
      return runThemeRevealTransition(runApply, { ...fallbackOrigin, durationMs: 920 })
    })
    .catch(() => runThemeRevealTransition(runApply, { ...fallbackOrigin, durationMs: 920 }))
}
