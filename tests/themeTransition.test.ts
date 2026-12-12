import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ACCENT_SWEEP_PALETTES,
  THEME_SWEEP_PALETTES,
  computeRevealRadius,
  runLiquidThemeSweep,
  runThemeRevealTransition
} from '@/utils/themeTransition'

describe('themeTransition top-left reveal animation', () => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'startViewTransition')
    document.documentElement.removeAttribute('data-theme-transitioning')
    vi.restoreAllMocks()
  })

  it('computes diagonal viewport radius from top-left (0, 0)', () => {
    expect(computeRevealRadius(0, 0, 1280, 820)).toBe(Math.ceil(Math.hypot(1280, 820)))
    expect(computeRevealRadius(100, 50, 1000, 600)).toBe(Math.ceil(Math.hypot(900, 550)))
  })

  it('falls back gracefully when View Transitions API is unavailable', async () => {
    const apply = vi.fn()
    await runThemeRevealTransition(apply)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(document.documentElement.hasAttribute('data-theme-transitioning')).toBe(false)
  })

  it('animates ::view-transition-new(root) clipPath from top-left (0, 0) and cleans transitioning attribute', async () => {
    const animateSpy = vi.fn()
    Object.defineProperty(document.documentElement, 'animate', {
      value: animateSpy,
      configurable: true
    })

    let resolveFinished!: () => void
    const finishedPromise = new Promise<void>((resolve) => {
      resolveFinished = resolve
    })

    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb()
      return {
        ready: Promise.resolve(),
        finished: finishedPromise
      }
    })
    Object.defineProperty(document, 'startViewTransition', {
      value: startViewTransition,
      configurable: true
    })

    const apply = vi.fn()
    const runPromise = runThemeRevealTransition(apply, { x: 0, y: 0 })

    expect(startViewTransition).toHaveBeenCalledTimes(1)
    expect(apply).toHaveBeenCalledTimes(1)
    expect(document.documentElement.getAttribute('data-theme-transitioning')).toBe('true')

    await Promise.resolve()
    expect(animateSpy).toHaveBeenCalledTimes(1)
    const [keyframes, timing] = animateSpy.mock.calls[0]
    expect(keyframes.clipPath[0]).toBe('circle(0px at 0px 0px)')
    expect(keyframes.clipPath[1]).toMatch(/^circle\(\d+px at 0px 0px\)$/)
    expect(timing.duration).toBeGreaterThanOrEqual(850)
    expect(timing).toMatchObject({
      pseudoElement: '::view-transition-new(root)'
    })

    resolveFinished()
    await runPromise
    expect(document.documentElement.hasAttribute('data-theme-transitioning')).toBe(false)
  })

  it('exposes 4-stop palettes for light/dark themes and all accent themes', () => {
    expect(THEME_SWEEP_PALETTES.light).toHaveLength(4)
    expect(THEME_SWEEP_PALETTES.dark).toHaveLength(4)
    expect(Object.keys(ACCENT_SWEEP_PALETTES).sort()).toEqual(['amber', 'cobalt', 'indigo', 'mono', 'teal'])
    for (const stops of Object.values(ACCENT_SWEEP_PALETTES)) {
      expect(stops).toHaveLength(4)
    }
  })

  it('falls back cleanly to applyThemeChange in jsdom when WebGL2 / View Transitions are unavailable', async () => {
    const apply = vi.fn()
    await runLiquidThemeSweep(apply, { targetMode: 'dark', style: 'wave' })
    expect(apply).toHaveBeenCalledTimes(1)

    const applyClassic = vi.fn()
    await runLiquidThemeSweep(applyClassic, { targetMode: 'light', style: 'classic' })
    expect(applyClassic).toHaveBeenCalledTimes(1)
  })
})
