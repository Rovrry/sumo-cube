export interface ThemeRevealOrigin {
  x: number
  y: number
  durationMs?: number
}

interface ViewTransitionLike {
  ready: Promise<void>
  finished: Promise<void>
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

  // Suppress per-element CSS color transitions while View Transition captures crisp old/new snapshots
  root.setAttribute('data-theme-transitioning', 'true')

  const transition = doc.startViewTransition(() => applyThemeChange())

  transition.ready
    .then(() => {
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
      root.removeAttribute('data-theme-transitioning')
    })
}
