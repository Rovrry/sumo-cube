export type MicroFxEvent =
  | {
      kind: 'spark'
      x: number
      y: number
      color?: string
      count?: number
      radius?: number
      boom?: boolean
    }
  | {
      kind: 'boom'
      x: number
      y: number
      color?: string
      maxRadius?: number
    }
  | {
      kind: 'dust'
      x: number
      y: number
      color?: string
      count?: number
      spread?: number
    }

type MicroFxListener = (ev: MicroFxEvent) => void

const listeners = new Set<MicroFxListener>()

export function isMicroFxEnabled(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false
  if (document.documentElement.dataset.microFx === 'off') return false
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return false
  }
  return true
}

export function subscribeMicroFx(fn: MicroFxListener): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

function emitMicroFx(ev: MicroFxEvent): void {
  if (!isMicroFxEnabled() || listeners.size === 0) return
  for (const fn of listeners) {
    fn(ev)
  }
}

export function resolveFxColorToken(token?: string): string {
  if (!token || token === 'accent') {
    if (typeof document !== 'undefined' && typeof getComputedStyle === 'function') {
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
      if (accent) return accent
    }
    return '#2563EB'
  }
  switch (token) {
    case 'amber':
      return '#F59E0B'
    case 'emerald':
      return '#10B981'
    case 'rose':
    case 'red':
      return '#EF4444'
    case 'cyan':
      return '#06B6D4'
    case 'violet':
      return '#8B5CF6'
    default:
      return token
  }
}

export function triggerClickSpark(
  x: number,
  y: number,
  opts?: { color?: string; count?: number; radius?: number; boom?: boolean }
): void {
  emitMicroFx({
    kind: 'spark',
    x,
    y,
    color: opts?.color,
    count: opts?.count,
    radius: opts?.radius,
    boom: opts?.boom
  })
}

export function triggerSonicBoom(x: number, y: number, opts?: { color?: string; maxRadius?: number }): void {
  emitMicroFx({
    kind: 'boom',
    x,
    y,
    color: opts?.color,
    maxRadius: opts?.maxRadius
  })
}

export function triggerFairyDust(
  x: number,
  y: number,
  opts?: { color?: string; count?: number; spread?: number }
): void {
  emitMicroFx({
    kind: 'dust',
    x,
    y,
    color: opts?.color,
    count: opts?.count,
    spread: opts?.spread
  })
}

/**
 * Installs a single lightweight delegated listener set for:
 * - [data-fx-spark] click/tap sparks & optional sonic boom ("boom", "amber", "boom:emerald", etc.)
 * - [data-fx-glow] desktop radial card spotlight (--fx-glow-x / --fx-glow-y)
 * - [data-fx-magnetic] desktop subtle spring pull on CTA buttons (--fx-mag-x / --fx-mag-y)
 */
export function installGlobalMicroFxListeners(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {}
  }

  let activeGlowEl: HTMLElement | null = null
  let activeMagEl: HTMLElement | null = null
  let pendingMoveEvent: PointerEvent | null = null
  let moveRafId = 0

  function clearGlow(el: HTMLElement | null) {
    if (!el) return
    el.removeAttribute('data-fx-glow-active')
  }

  function clearMag(el: HTMLElement | null) {
    if (!el) return
    el.style.setProperty('--fx-mag-x', '0px')
    el.style.setProperty('--fx-mag-y', '0px')
    el.removeAttribute('data-fx-mag-active')
  }

  function processPointerMove() {
    moveRafId = 0
    const e = pendingMoveEvent
    pendingMoveEvent = null
    if (!e || e.pointerType === 'touch' || !isMicroFxEnabled()) {
      clearGlow(activeGlowEl)
      clearMag(activeMagEl)
      activeGlowEl = null
      activeMagEl = null
      return
    }

    const target = e.target instanceof Element ? e.target : null

    // 1) #29 Glow: Card radial spotlight
    const glowEl = target?.closest<HTMLElement>('[data-fx-glow]') ?? null
    if (activeGlowEl && activeGlowEl !== glowEl) {
      clearGlow(activeGlowEl)
    }
    activeGlowEl = glowEl
    if (glowEl) {
      const rect = glowEl.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const lx = Math.round(e.clientX - rect.left)
        const ly = Math.round(e.clientY - rect.top)
        glowEl.style.setProperty('--fx-glow-x', `${lx}px`)
        glowEl.style.setProperty('--fx-glow-y', `${ly}px`)
        glowEl.setAttribute('data-fx-glow-active', 'true')
      }
    }

    // 2) #20 Magnetic: Subtle button pull toward cursor
    const magEl = target?.closest<HTMLElement>('[data-fx-magnetic]') ?? null
    if (activeMagEl && activeMagEl !== magEl) {
      clearMag(activeMagEl)
    }
    activeMagEl = magEl
    if (magEl && !(magEl as HTMLButtonElement).disabled) {
      const rect = magEl.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)
        const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)
        const maxPull = Number(magEl.dataset.fxMagnetic) || 4.2
        const mx = Math.max(-maxPull, Math.min(maxPull, relX * maxPull))
        const my = Math.max(-maxPull, Math.min(maxPull, relY * maxPull))
        magEl.style.setProperty('--fx-mag-x', `${mx.toFixed(2)}px`)
        magEl.style.setProperty('--fx-mag-y', `${my.toFixed(2)}px`)
        magEl.setAttribute('data-fx-mag-active', 'true')
      }
    } else if (magEl) {
      clearMag(magEl)
    }
  }

  function handlePointerMove(e: PointerEvent) {
    if (e.pointerType === 'touch') return
    pendingMoveEvent = e
    if (!moveRafId && typeof requestAnimationFrame === 'function') {
      moveRafId = requestAnimationFrame(processPointerMove)
    }
  }

  function handlePointerLeaveWindow() {
    if (moveRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(moveRafId)
      moveRafId = 0
    }
    pendingMoveEvent = null
    clearGlow(activeGlowEl)
    clearMag(activeMagEl)
    activeGlowEl = null
    activeMagEl = null
  }

  function handleClick(e: MouseEvent) {
    if (!isMicroFxEnabled()) return
    const target = e.target instanceof Element ? e.target : null
    const sparkHost = target?.closest<HTMLElement>('[data-fx-spark]') ?? null
    if (!sparkHost || (sparkHost as HTMLButtonElement).disabled) return

    const spec = (sparkHost.dataset.fxSpark || '').trim()
    const parts = spec ? spec.split(':').map((s) => s.trim()).filter(Boolean) : []
    const boom = parts.includes('boom')
    const colorToken = parts.find((p) => p !== 'boom')

    let x = e.clientX
    let y = e.clientY
    if ((!x && !y) || (e.detail === 0 && sparkHost.getBoundingClientRect)) {
      const rect = sparkHost.getBoundingClientRect()
      x = rect.left + rect.width / 2
      y = rect.top + rect.height / 2
    }

    triggerClickSpark(x, y, {
      color: colorToken,
      boom
    })
  }

  function handlePointerOut(e: PointerEvent) {
    if (!e.relatedTarget) handlePointerLeaveWindow()
  }

  window.addEventListener('pointermove', handlePointerMove, { passive: true })
  window.addEventListener('pointerout', handlePointerOut)
  window.addEventListener('blur', handlePointerLeaveWindow)
  document.addEventListener('click', handleClick, { passive: true, capture: true })

  return () => {
    handlePointerLeaveWindow()
    window.removeEventListener('pointermove', handlePointerMove)
    window.removeEventListener('pointerout', handlePointerOut)
    window.removeEventListener('blur', handlePointerLeaveWindow)
    document.removeEventListener('click', handleClick, true)
  }
}
