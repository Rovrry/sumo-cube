import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  installPredictiveBackController,
  syncNativePredictiveBackEnabled
} from '@/utils/predictiveBack'

describe('Android Predictive Back Controller', () => {
  afterEach(() => {
    delete window.SuMoPredictiveBack
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('syncs native OnBackPressedCallback enabled state through SuMoPredictiveBack bridge', () => {
    const setCanGoBack = vi.fn()
    window.SuMoPredictiveBack = { setCanGoBack }

    syncNativePredictiveBackEnabled(true)
    syncNativePredictiveBackEnabled(false)

    expect(setCanGoBack).toHaveBeenNthCalledWith(1, true)
    expect(setCanGoBack).toHaveBeenNthCalledWith(2, false)
  })

  it('applies live scale/translation/radius during back progress and restores cleanly on cancel', () => {
    vi.useFakeTimers()
    const backdrop = document.createElement('div')
    const panel = document.createElement('div')
    document.body.append(backdrop, panel)

    const commit = vi.fn()
    const dispose = installPredictiveBackController(() => ({
      panel,
      backdrop,
      baseRadiusPx: 12,
      commit
    }))

    window.__sumoPredictiveBackStart?.(0, 0.5)
    window.__sumoPredictiveBackProgress?.(0.6, 0, 0.6)

    expect(panel.style.transform).toContain('translate3d(')
    expect(panel.style.transform).toContain('scale(')
    expect(parseFloat(panel.style.borderRadius)).toBeGreaterThan(12)
    expect(parseFloat(backdrop.style.opacity)).toBeLessThan(1)

    window.__sumoPredictiveBackCancel?.()
    expect(panel.style.transition).toContain('transform 240ms')
    expect(commit).not.toHaveBeenCalled()

    vi.advanceTimersByTime(300)
    expect(panel.style.transform).toBe('')
    expect(panel.style.borderRadius).toBe('')
    expect(backdrop.style.opacity).toBe('')

    dispose()
    expect(window.__sumoPredictiveBackProgress).toBeUndefined()
  })

  it('commits dismissal and clears inline styles on back completion', () => {
    const panel = document.createElement('div')
    document.body.append(panel)

    const commit = vi.fn()
    const dispose = installPredictiveBackController(() => ({
      panel,
      commit
    }))

    window.__sumoPredictiveBackStart?.(1, 0.5)
    window.__sumoPredictiveBackProgress?.(0.8, 1, 0.5)
    expect(panel.style.transform).toContain('translate3d(-')

    window.__sumoPredictiveBackCommit?.()
    expect(commit).toHaveBeenCalledTimes(1)
    expect(panel.style.transform).toBe('')

    dispose()
  })
})
