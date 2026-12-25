import { triggerMobileHaptic } from '@/utils/mobileEnv'

export interface PredictiveBackTarget {
  panel: HTMLElement | null
  backdrop?: HTMLElement | null
  baseRadiusPx?: number
  commit: () => void
}

interface SavedInlineStyles {
  transform: string
  transformOrigin: string
  borderRadius: string
  transition: string
  willChange: string
  overflow: string
  boxShadow: string
}

interface SavedBackdropStyles {
  opacity: string
  transition: string
}

interface NativePredictiveBackBridge {
  setCanGoBack: (canGoBack: boolean) => void
}

declare global {
  interface Window {
    SuMoPredictiveBack?: NativePredictiveBackBridge
    __sumoPredictiveBackStart?: (edge: number, touchYRatio: number) => void
    __sumoPredictiveBackProgress?: (progress: number, edge: number, touchYRatio: number) => void
    __sumoPredictiveBackCancel?: () => void
    __sumoPredictiveBackCommit?: () => void
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

export function syncNativePredictiveBackEnabled(canGoBack: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.SuMoPredictiveBack?.setCanGoBack(Boolean(canGoBack))
  } catch {
    // Ignore outside Android WebView bridge
  }
}

export function installPredictiveBackController(resolveTarget: () => PredictiveBackTarget | null): () => void {
  if (typeof window === 'undefined') return () => {}

  let activeTarget: PredictiveBackTarget | null = null
  let savedPanel: SavedInlineStyles | null = null
  let savedBackdrop: SavedBackdropStyles | null = null
  let startEdge = 0
  let startTouchY = 0.5
  let lastProgress = 0
  let cleanupTimer: number | null = null

  const clearCleanupTimer = () => {
    if (cleanupTimer !== null) {
      window.clearTimeout(cleanupTimer)
      cleanupTimer = null
    }
  }

  const restoreStylesImmediately = () => {
    clearCleanupTimer()
    const panel = activeTarget?.panel
    if (panel && savedPanel) {
      panel.style.transform = savedPanel.transform
      panel.style.transformOrigin = savedPanel.transformOrigin
      panel.style.borderRadius = savedPanel.borderRadius
      panel.style.transition = savedPanel.transition
      panel.style.willChange = savedPanel.willChange
      panel.style.overflow = savedPanel.overflow
      panel.style.boxShadow = savedPanel.boxShadow
    }
    const backdrop = activeTarget?.backdrop
    if (backdrop && savedBackdrop) {
      backdrop.style.opacity = savedBackdrop.opacity
      backdrop.style.transition = savedBackdrop.transition
    }
    activeTarget = null
    savedPanel = null
    savedBackdrop = null
    lastProgress = 0
  }

  const captureTarget = (edge: number, touchYRatio: number): PredictiveBackTarget | null => {
    restoreStylesImmediately()
    const next = resolveTarget()
    if (!next) return null
    activeTarget = next
    startEdge = edge === 1 ? 1 : 0
    startTouchY = clamp(Number.isFinite(touchYRatio) ? touchYRatio : 0.5, 0, 1)
    lastProgress = 0

    if (next.panel) {
      const s = next.panel.style
      savedPanel = {
        transform: s.transform,
        transformOrigin: s.transformOrigin,
        borderRadius: s.borderRadius,
        transition: s.transition,
        willChange: s.willChange,
        overflow: s.overflow,
        boxShadow: s.boxShadow
      }
      s.transition = 'none'
      s.willChange = 'transform, border-radius'
      s.transformOrigin = startEdge === 1 ? '38% 50%' : '62% 50%'
      s.overflow = 'hidden'
    }
    if (next.backdrop) {
      const bs = next.backdrop.style
      savedBackdrop = {
        opacity: bs.opacity,
        transition: bs.transition
      }
      bs.transition = 'none'
    }
    return next
  }

  const applyProgress = (rawProgress: number, edge: number, touchYRatio: number) => {
    if (!activeTarget) {
      captureTarget(edge, touchYRatio)
    }
    if (!activeTarget) return
    const p = clamp(Number.isFinite(rawProgress) ? rawProgress : 0, 0, 1)
    lastProgress = p
    // Android Material 3 decelerated predictive back curve
    const eased = 1 - Math.pow(1 - p, 1.85)
    const dir = (edge === 1 ? 1 : 0) === 1 ? -1 : 1
    const scale = 1 - eased * 0.115
    const tx = dir * eased * 28
    const ty = clamp((touchYRatio - startTouchY) * 20, -18, 18) * eased
    const baseRadius = activeTarget.baseRadiusPx ?? 0
    const radius = Math.max(baseRadius, eased * 26)

    if (activeTarget.panel) {
      const s = activeTarget.panel.style
      s.transition = 'none'
      s.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`
      s.borderRadius = `${radius.toFixed(1)}px`
      s.boxShadow = eased > 0.02 ? `0 22px 54px -14px rgba(0, 0, 0, ${(0.36 * eased).toFixed(3)})` : ''
    }
    if (activeTarget.backdrop) {
      activeTarget.backdrop.style.transition = 'none'
      activeTarget.backdrop.style.opacity = String(Number((1 - eased * 0.44).toFixed(3)))
    }
  }

  const handleStart = (edge: number, touchYRatio: number) => {
    captureTarget(edge, touchYRatio)
  }

  const handleProgress = (progress: number, edge: number, touchYRatio: number) => {
    applyProgress(progress, edge, touchYRatio)
  }

  const handleCancel = () => {
    if (!activeTarget) return
    const target = activeTarget
    const prevPanel = savedPanel
    const prevBackdrop = savedBackdrop

    if (target.panel && prevPanel) {
      const s = target.panel.style
      s.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 220ms ease-out, box-shadow 220ms ease-out'
      s.transform = prevPanel.transform || 'translate3d(0, 0, 0) scale(1)'
      s.borderRadius = prevPanel.borderRadius
      s.boxShadow = prevPanel.boxShadow
    }
    if (target.backdrop && prevBackdrop) {
      const bs = target.backdrop.style
      bs.transition = 'opacity 220ms ease-out'
      bs.opacity = prevBackdrop.opacity || '1'
    }
    clearCleanupTimer()
    cleanupTimer = window.setTimeout(() => {
      if (activeTarget === target) {
        restoreStylesImmediately()
      }
    }, 260)
  }

  const handleCommit = () => {
    const target = activeTarget ?? resolveTarget()
    const hadVisualDrag = lastProgress > 0.04
    restoreStylesImmediately()
    if (!target) return
    if (hadVisualDrag) {
      void triggerMobileHaptic('light')
    }
    target.commit()
  }

  window.__sumoPredictiveBackStart = handleStart
  window.__sumoPredictiveBackProgress = handleProgress
  window.__sumoPredictiveBackCancel = handleCancel
  window.__sumoPredictiveBackCommit = handleCommit

  return () => {
    restoreStylesImmediately()
    if (window.__sumoPredictiveBackStart === handleStart) delete window.__sumoPredictiveBackStart
    if (window.__sumoPredictiveBackProgress === handleProgress) delete window.__sumoPredictiveBackProgress
    if (window.__sumoPredictiveBackCancel === handleCancel) delete window.__sumoPredictiveBackCancel
    if (window.__sumoPredictiveBackCommit === handleCommit) delete window.__sumoPredictiveBackCommit
  }
}
