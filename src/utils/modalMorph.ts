interface CapturedOrigin {
  rect: { left: number; top: number; width: number; height: number }
  radius: number
  tapX: number
  tapY: number
  timestamp: number
  elRef: WeakRef<Element> | null
}

let lastOrigin: CapturedOrigin | null = null
const activeOriginByEl = new WeakMap<Element, CapturedOrigin>()

const MODAL_INTERIOR_SELECTOR =
  '[data-testid$="-modal"], [data-testid="confirm-dialog"], [data-testid="glass-date-reel"], .cb-glass-modal, .cb-about-modal-card, .lg-dialog-pane'

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function readRadius(el: Element, fallback: number): number {
  if (typeof getComputedStyle !== 'function') return fallback
  const raw = parseFloat(getComputedStyle(el).borderRadius)
  return Number.isFinite(raw) ? raw : fallback
}

function recordOriginFromEvent(e: PointerEvent | MouseEvent) {
  if (typeof window === 'undefined') return
  const target = e.target instanceof Element ? e.target : null
  // Do not overwrite trigger origin when interacting inside an already-open modal
  if (target?.closest(MODAL_INTERIOR_SELECTOR)) return

  const trigger = target?.closest('button, [role="button"], a') ?? target
  if (!trigger || typeof trigger.getBoundingClientRect !== 'function') return
  const r = trigger.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return

  const radius = Math.min(Math.min(r.width, r.height) * 0.5, readRadius(trigger, 18) || 18)
  lastOrigin = {
    rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    radius: Math.max(12, radius),
    tapX: e.clientX || r.left + r.width * 0.5,
    tapY: e.clientY || r.top + r.height * 0.5,
    timestamp: performance.now(),
    elRef: typeof WeakRef !== 'undefined' ? new WeakRef(trigger) : null
  }
}

export interface CapturedTriggerOrigin {
  left: number
  top: number
  width: number
  height: number
  radius: number
  tapX: number
  tapY: number
}

/**
 * Returns the live screen rect of the most recently pressed button outside any modal
 * (within `maxAgeMs`), used by LiquidGlassDialog to grow & melt directly out of the trigger.
 */
export function getRecentModalOrigin(maxAgeMs = 1600): CapturedTriggerOrigin | null {
  if (!lastOrigin) return null
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (now - lastOrigin.timestamp > maxAgeMs) return null
  const liveEl = lastOrigin.elRef?.deref()
  if (liveEl && liveEl.isConnected) {
    const liveRect = liveEl.getBoundingClientRect()
    if (liveRect.width > 0 && liveRect.height > 0) {
      return {
        left: liveRect.left,
        top: liveRect.top,
        width: liveRect.width,
        height: liveRect.height,
        radius: lastOrigin.radius,
        tapX: lastOrigin.tapX || liveRect.left + liveRect.width * 0.5,
        tapY: lastOrigin.tapY || liveRect.top + liveRect.height * 0.5
      }
    }
  }
  return {
    ...lastOrigin.rect,
    radius: lastOrigin.radius,
    tapX: lastOrigin.tapX,
    tapY: lastOrigin.tapY
  }
}

export function installModalMorphTracker(): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('pointerdown', recordOriginFromEvent, { passive: true, capture: true })
  return () => {
    window.removeEventListener('pointerdown', recordOriginFromEvent, true)
  }
}

function resolveOriginRect(origin: CapturedOrigin | null, cardRect: DOMRect) {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  if (origin && now - origin.timestamp < 60_000) {
    const liveEl = origin.elRef?.deref()
    if (liveEl && liveEl.isConnected) {
      const liveRect = liveEl.getBoundingClientRect()
      if (liveRect.width > 0 && liveRect.height > 0) {
        return {
          left: liveRect.left,
          top: liveRect.top,
          width: liveRect.width,
          height: liveRect.height,
          radius: origin.radius,
          tapX: liveRect.left + liveRect.width * 0.5,
          tapY: liveRect.top + liveRect.height * 0.5
        }
      }
    }
    return {
      ...origin.rect,
      radius: origin.radius,
      tapX: origin.tapX,
      tapY: origin.tapY
    }
  }

  // Fallback for keyboard-triggered modals: compact pill centered on the modal itself
  const fallbackW = Math.min(84, Math.max(54, cardRect.width * 0.24))
  const fallbackH = Math.min(48, Math.max(36, cardRect.height * 0.16))
  const cx = cardRect.left + cardRect.width * 0.5
  const cy = cardRect.top + cardRect.height * 0.5
  return {
    left: cx - fallbackW * 0.5,
    top: cy - fallbackH * 0.5,
    width: fallbackW,
    height: fallbackH,
    radius: Math.round(fallbackH * 0.5),
    tapX: cx,
    tapY: cy
  }
}

function computeMorphGeometry(card: HTMLElement, origin: CapturedOrigin | null) {
  const end = card.getBoundingClientRect()
  const src = resolveOriginRect(origin, end)

  // If the trigger is a very wide bar (e.g. full-width summary strip), morph from a crisp compact pill around the tap point
  const pillW = Math.min(src.width, Math.max(64, end.width * 0.44))
  const pillH = Math.min(src.height, Math.max(36, end.height * 0.24))

  const startCx = src.width > pillW + 24 ? Math.max(src.left + pillW * 0.5, Math.min(src.left + src.width - pillW * 0.5, src.tapX)) : src.left + src.width * 0.5
  const startCy = src.top + src.height * 0.5
  const endCx = end.left + end.width * 0.5
  const endCy = end.top + end.height * 0.5

  const tx = Math.round((startCx - endCx) * 10) / 10
  const ty = Math.round((startCy - endCy) * 10) / 10

  const insetX = Math.max(0, Math.round(((end.width - pillW) * 0.5) * 10) / 10)
  const insetY = Math.max(0, Math.round(((end.height - pillH) * 0.5) * 10) / 10)
  const startRadius = Math.min(Math.round(Math.min(pillW, pillH) * 0.5), Math.max(16, Math.round(src.radius)))
  const endRadius = Math.max(14, Math.round(readRadius(card, 22)))

  return {
    tx,
    ty,
    startClip: `inset(${insetY}px ${insetX}px ${insetY}px ${insetX}px round ${startRadius}px)`,
    endClip: `inset(0px 0px 0px 0px round ${endRadius}px)`
  }
}

function getContentChildren(card: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = []
  for (let i = 0; i < card.children.length; i++) {
    const child = card.children[i]
    if (
      child instanceof HTMLElement &&
      child.tagName !== 'CANVAS' &&
      !child.hasAttribute('data-modal-bg-layer')
    ) {
      out.push(child)
    }
  }
  return out
}

function handleModalEnter(el: Element, done: () => void) {
  const backdrop = el as HTMLElement
  const card = backdrop.firstElementChild as HTMLElement | null
  if (!card || typeof card.animate !== 'function' || prefersReducedMotion()) {
    done()
    return
  }

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const origin = lastOrigin && now - lastOrigin.timestamp < 1400 ? lastOrigin : null
  if (origin) {
    activeOriginByEl.set(backdrop, origin)
  }

  const geom = computeMorphGeometry(card, origin)
  const targetBg = typeof getComputedStyle === 'function' ? getComputedStyle(backdrop).backgroundColor : 'rgba(0, 0, 0, 0.52)'
  const children = getContentChildren(card)

  const anims: Animation[] = []

  // 1) Fade ONLY backdrop backgroundColor so the pill shell is 100% crisp & solid from t=0ms
  anims.push(
    backdrop.animate(
      [{ backgroundColor: 'rgba(0, 0, 0, 0)' }, { backgroundColor: targetBg }],
      {
        duration: 280,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both'
      }
    )
  )

  // 2) True shared-element pill-to-card morph from exact trigger rect -> modal card (100% GPU compositor)
  const cardAnim = card.animate(
    [
      {
        clipPath: geom.startClip,
        transform: `translate3d(${geom.tx}px, ${geom.ty}px, 0) scale(0.96)`,
        opacity: 0.92
      },
      {
        clipPath: geom.endClip,
        transform: 'translate3d(0px, 0px, 0) scale(1)',
        opacity: 1
      }
    ],
    {
      duration: 390,
      easing: 'cubic-bezier(0.2, 0.98, 0.24, 1)',
      fill: 'both'
    }
  )
  anims.push(cardAnim)

  // 3) Staggered content materialization after shell expands past ~35% (matches video 00:01.000 -> 00:01.500)
  for (const child of children) {
    anims.push(
      child.animate(
        [
          { opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.975)', offset: 0 },
          { opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.975)', offset: 0.36 },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)', offset: 1 }
        ],
        {
          duration: 390,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'both'
        }
      )
    )
  }

  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    for (const a of anims) {
      try {
        a.cancel()
      } catch {
        // Ignore
      }
    }
    done()
  }

  cardAnim.onfinish = finish
  cardAnim.oncancel = finish
}

function handleModalLeave(el: Element, done: () => void) {
  const backdrop = el as HTMLElement
  const card = backdrop.firstElementChild as HTMLElement | null
  if (!card || typeof card.animate !== 'function' || prefersReducedMotion()) {
    done()
    return
  }

  const origin = activeOriginByEl.get(backdrop) ?? null
  const geom = computeMorphGeometry(card, origin)
  const currentBg = typeof getComputedStyle === 'function' ? getComputedStyle(backdrop).backgroundColor : 'rgba(0, 0, 0, 0.52)'
  const children = getContentChildren(card)

  const anims: Animation[] = []

  // 1) Inner content vanishes FIRST (0-95ms), leaving a pure clean solid pill shell (matches video 00:02.000 -> 00:02.250)
  for (const child of children) {
    anims.push(
      child.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(0.97)' }
        ],
        {
          duration: 95,
          easing: 'ease-out',
          fill: 'forwards'
        }
      )
    )
  }

  // 2) Clean blank shell smoothly contracts right back into the exact trigger button rect (pure 2-keyframe unbroken curve!)
  const cardAnim = card.animate(
    [
      {
        clipPath: geom.endClip,
        transform: 'translate3d(0px, 0px, 0) scale(1)'
      },
      {
        clipPath: geom.startClip,
        transform: `translate3d(${geom.tx}px, ${geom.ty}px, 0) scale(0.95)`
      }
    ],
    {
      duration: 310,
      delay: 50,
      easing: 'cubic-bezier(0.32, 0.04, 0.18, 1)',
      fill: 'forwards'
    }
  )
  anims.push(cardAnim)

  // Soft 65ms opacity handoff right as the shrinking pill lands back on the trigger button
  anims.push(
    card.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 65,
      delay: 295,
      easing: 'ease-in',
      fill: 'forwards'
    })
  )

  // 3) Backdrop scrim clears softly in sync with contraction
  anims.push(
    backdrop.animate(
      [{ backgroundColor: currentBg }, { backgroundColor: 'rgba(0, 0, 0, 0)' }],
      {
        duration: 270,
        delay: 75,
        easing: 'ease-in',
        fill: 'forwards'
      }
    )
  )

  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    for (const a of anims) {
      try {
        a.cancel()
      } catch {
        // Ignore
      }
    }
    done()
  }

  cardAnim.onfinish = finish
  cardAnim.oncancel = finish
}

/**
 * Vue <Transition> props binding for true shared-element pill-to-card modal morphing.
 * Usage: <Transition :css="false" v-bind="modalMorphHooks">
 */
export const modalMorphHooks = {
  onEnter: handleModalEnter,
  onLeave: handleModalLeave
}
