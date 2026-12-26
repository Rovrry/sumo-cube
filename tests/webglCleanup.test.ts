import { afterEach, describe, expect, it, vi } from 'vitest'
import { releaseWebGLAfterDetach } from '@/utils/webglCleanup'

describe('releaseWebGLAfterDetach', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('defers WebGL cleanup while canvas remains connected during Vue Transition leave, then cleans up after detach', () => {
    vi.useFakeTimers()
    const canvas = document.createElement('canvas')
    document.body.appendChild(canvas)
    const cleanup = vi.fn()

    releaseWebGLAfterDetach(canvas, cleanup, 1200)

    // Still connected during modal leave contraction -> must NOT destroy WebGL context yet
    vi.advanceTimersByTime(300)
    expect(cleanup).not.toHaveBeenCalled()

    // Detach after Transition finishes -> cleanup runs on next poll
    canvas.remove()
    vi.advanceTimersByTime(60)
    expect(cleanup).toHaveBeenCalledTimes(1)
  })

  it('runs cleanup synchronously when canvas is already detached', () => {
    const canvas = document.createElement('canvas')
    const cleanup = vi.fn()
    releaseWebGLAfterDetach(canvas, cleanup)
    expect(cleanup).toHaveBeenCalledTimes(1)
  })
})
