import { onBeforeUnmount, onMounted, type Ref } from 'vue'

export interface CylinderScrollOptions {
  /** CSS selector matching card elements inside the scroll container. */
  itemSelector: string
  /** Maximum 3D pitch angle in degrees (default 40). */
  maxDeg?: number
  /** Perspective distance in px (default 740). */
  perspectivePx?: number
}

function getLayoutTopInContainer(el: HTMLElement, container: HTMLElement): number {
  let top = 0
  let cur: HTMLElement | null = el
  while (cur && cur !== container) {
    top += cur.offsetTop
    cur = cur.offsetParent as HTMLElement | null
  }
  return top
}

function clearCardTransform(el: HTMLElement): void {
  if (el.dataset.cylActive !== '1') return
  el.style.transformOrigin = ''
  el.style.transform = ''
  el.style.opacity = ''
  el.style.filter = ''
  delete el.dataset.cylActive
}

/**
 * Transform-invariant 3D Vertical Cylinder Perspective Scroll (Rolodex Drum).
 * Computes geometry exclusively from `offsetTop - scrollTop` and `offsetHeight`
 * so applied CSS `rotateX` / `translate3d` transforms never feed back into measurements.
 */
export function useCylinderScroll(
  containerRef: Ref<HTMLElement | null>,
  options: CylinderScrollOptions
) {
  const maxDeg = options.maxDeg ?? 40
  const perspectivePx = options.perspectivePx ?? 740

  let rafId: number | null = null
  let lastScrollTop = 0
  let lastScrollTs = 0
  let smoothScrollVel = 0
  let pausedUntil = 0

  function pauseFor(durationMs: number): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    pausedUntil = Math.max(pausedUntil, now + durationMs)
    const container = containerRef.value
    if (container) {
      container.querySelectorAll<HTMLElement>(options.itemSelector).forEach(clearCardTransform)
    }
  }

  function updateNow(): void {
    const container = containerRef.value
    if (!container) return

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (now < pausedUntil) return

    const cards = container.querySelectorAll<HTMLElement>(options.itemSelector)
    if (cards.length === 0) return

    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reduced) {
      cards.forEach(clearCardTransform)
      return
    }

    const vh = container.clientHeight
    if (vh < 80) return

    const scrollTop = container.scrollTop
    const maxScrollTop = Math.max(0, container.scrollHeight - vh)
    const remainingScroll = Math.max(0, maxScrollTop - scrollTop)
    const releaseDist = Math.max(180, vh * 0.42)
    const rawBotPresence = maxScrollTop <= 4 ? 0 : Math.min(1, remainingScroll / releaseDist)
    const botPresence = rawBotPresence * rawBotPresence * (3 - 2 * rawBotPresence)

    const dt = Math.max(8, now - lastScrollTs)
    const rawVel = (scrollTop - lastScrollTop) / dt // px/ms
    lastScrollTop = scrollTop
    lastScrollTs = now
    smoothScrollVel = smoothScrollVel * 0.7 + Math.max(-2.6, Math.min(2.6, rawVel)) * 0.3

    const velTilt = Math.max(-8, Math.min(8, smoothScrollVel * 4.2))
    const botZoneStart = vh >= 680 ? vh * 0.64 : vh * 0.54
    const botSpan = Math.max(120, vh - botZoneStart)

    cards.forEach((el) => {
      const cardH = el.offsetHeight
      if (cardH < 10) return

      const layoutTop = getLayoutTopInContainer(el, container) - scrollTop
      const layoutBottom = layoutTop + cardH

      // Fast cull for far off-screen cards in long lists (e.g. 57 OLL cases)
      if (layoutBottom < -vh * 0.45 || layoutTop > vh * 1.45) {
        clearCardTransform(el)
        return
      }

      // 1) Top cylindrical exit: starts strictly once untransformed layoutTop crosses above viewport top
      let topCurve = 0
      if (layoutTop < 2) {
        const overTop = 2 - layoutTop
        const isTallCard = cardH > vh * 0.68
        const effectiveOver = isTallCard ? Math.max(0, vh * 0.62 - layoutBottom) : overTop
        const span = Math.max(110, Math.min(cardH * 0.92, vh * 0.46))
        topCurve = Math.max(0, Math.min(1, effectiveOver / span))
      }

      // 2) Bottom cylindrical entry: cards entering from lower zone roll up onto the cylinder face,
      //    and smoothly unfold completely flat as the user reaches the end of the scroll list
      let botCurve = 0
      if (botPresence > 0.004 && layoutTop > botZoneStart) {
        botCurve = Math.max(0, Math.min(1, (layoutTop - botZoneStart) / botSpan)) * botPresence
      }

      if (topCurve > 0.006) {
        const e = topCurve * topCurve * (3 - 2 * topCurve)
        const deg = e * maxDeg + Math.max(0, velTilt) * e
        const scale = 1 - e * 0.14
        const ty = e * 18
        const op = 1 - e * 0.56
        const bright = 1 - e * 0.24
        el.dataset.cylActive = '1'
        el.style.transformOrigin = '50% 100%'
        el.style.transform = `perspective(${perspectivePx}px) translate3d(0, ${ty.toFixed(1)}px, 0) rotateX(${deg.toFixed(2)}deg) scale(${scale.toFixed(4)})`
        el.style.opacity = op.toFixed(3)
        el.style.filter = `brightness(${bright.toFixed(3)})`
      } else if (botCurve > 0.006) {
        const e = botCurve * botCurve * (3 - 2 * botCurve)
        const deg = -(e * maxDeg) + Math.min(0, velTilt) * e
        const scale = 1 - e * 0.14
        const ty = -(e * 18)
        const op = 1 - e * 0.56
        const bright = 1 - e * 0.24
        el.dataset.cylActive = '1'
        el.style.transformOrigin = '50% 0%'
        el.style.transform = `perspective(${perspectivePx}px) translate3d(0, ${ty.toFixed(1)}px, 0) rotateX(${deg.toFixed(2)}deg) scale(${scale.toFixed(4)})`
        el.style.opacity = op.toFixed(3)
        el.style.filter = `brightness(${bright.toFixed(3)})`
      } else {
        clearCardTransform(el)
      }
    })

    // Smoothly settle velocity lean back to zero once scrolling decelerates
    if (Math.abs(smoothScrollVel) > 0.04 && typeof requestAnimationFrame !== 'undefined') {
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null
          smoothScrollVel *= 0.68
          updateNow()
        })
      }
    } else {
      smoothScrollVel = 0
    }
  }

  function scheduleUpdate(): void {
    if (typeof requestAnimationFrame === 'undefined') {
      updateNow()
      return
    }
    if (rafId !== null) return
    rafId = requestAnimationFrame(() => {
      rafId = null
      updateNow()
    })
  }

  onMounted(() => {
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleUpdate, { passive: true })
    }
  })

  onBeforeUnmount(() => {
    if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', scheduleUpdate)
    }
  })

  return {
    updateNow,
    scheduleUpdate,
    pauseFor
  }
}
