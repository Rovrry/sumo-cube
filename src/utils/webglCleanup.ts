/**
 * Defers WebGL resource/context destruction until a <canvas> is actually detached from DOM.
 *
 * In Vue 3, `<Transition>` unmounts child component instances at t=0ms when leaving while
 * keeping the root DOM tree alive for the leave animation (~390ms). Calling
 * `WEBGL_lose_context.loseContext()` or deleting textures/buffers synchronously inside
 * `onBeforeUnmount` blanks the still-visible canvas mid-contraction on both Android and Linux.
 */
export function releaseWebGLAfterDetach(
  canvas: HTMLCanvasElement | null,
  cleanup: () => void,
  maxWaitMs = 1200
): void {
  if (!canvas || !canvas.isConnected || typeof window === 'undefined') {
    cleanup()
    return
  }

  let finished = false
  const startedAt = Date.now()

  const finish = () => {
    if (finished) return
    finished = true
    cleanup()
  }

  const poll = () => {
    if (finished) return
    if (!canvas.isConnected || Date.now() - startedAt >= maxWaitMs) {
      finish()
      return
    }
    window.setTimeout(poll, 60)
  }

  window.setTimeout(poll, 60)
}
