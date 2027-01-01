<script setup lang="ts">
/**
 * GlassLens — Vue 3 port of bilalgursen/liquid-glass's sliding optical glass lens
 * (MIT License, https://github.com/bilalgursen/liquid-glass).
 *
 * Key engineering traits tailored for SuMo (素魔):
 * 1. Zero cold-start WebGL2 memory: lazily imports engine.ts + dom-snapshot.ts on first
 *    pointerenter / pointerdown and shares the singleton WebGL2 context with glass-sweep.ts.
 * 2. Zero idle GPU cost: stops its rAF loop completely once springs settle back into the
 *    native flat `[data-glass-highlight]` pill.
 * 3. Press-and-hold crystal lift, drag-across-options selection, damped spring slide, and
 *    graceful fallback when disabled (`classic`), under `prefers-reduced-motion`, or without WebGL2.
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { GlassView, Rgb, Spring } from '@/lib/liquid-glass/engine'
import { isAndroidNative, triggerMobileHaptic } from '@/utils/mobileEnv'

export interface GlassLensProps {
  /** Currently selected option value; changes slide the optical lens. `null` = none selected. */
  value: string | number | null
  /** Drag/slide axis: horizontal pill strip, vertical list, or 2D card grid. */
  orientation?: 'horizontal' | 'vertical' | 'grid'
  /** Allow press-and-hold dragging the lens across options (disable on draggable/scrollable card grids). */
  dragSelect?: boolean
  /** Optional order/layout signature; changing it silently re-measures target coordinates without sliding. */
  layoutKey?: string | number
  /** Custom touch long-press delay (ms) before glass drag engages in grid/list mode (default 150ms). */
  touchHoldMs?: number
  /** Disables the WebGL2 glass lens cleanly (falls back to native flat pill). */
  disabled?: boolean
}

const props = withDefaults(defineProps<GlassLensProps>(), {
  orientation: undefined,
  dragSelect: true,
  layoutKey: undefined,
  touchHoldMs: undefined,
  disabled: false
})

const canvasRef = ref<HTMLCanvasElement | null>(null)

const OPTION_UNITS = 80
const OPTICS = (OPTION_UNITS * 1.35) / 120
const TRAVEL_W = 0.12
const TRAVEL_H = 0.35
const HOLD_MS = 100
const TOUCH_GRID_HOLD_MS = 150
const GRACE_MS = 80
const MARQUEE_PERIOD_MS = 4200

function currentMarqueePhase(): number {
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  return (now % MARQUEE_PERIOD_MS) / MARQUEE_PERIOD_MS
}

function syncHighlightMarqueePhase(root: HTMLElement) {
  const hl = root.querySelector<HTMLElement>('[data-glass-highlight]')
  if (!hl) return
  const delaySec = -((currentMarqueePhase() * MARQUEE_PERIOD_MS) / 1000)
  hl.style.setProperty('--cb-marquee-delay', `${delaySec.toFixed(3)}s`)
}

type Box = { x: number; y: number; w: number; h: number; r: number | null }

function cornerOf(el: Element, w: number, h: number): number {
  const v = getComputedStyle(el).borderTopLeftRadius
  return v.endsWith('%') ? (Math.min(w, h) * parseFloat(v)) / 100 : parseFloat(v) || 0
}

const svgCache = new WeakMap<Element, Map<string, HTMLImageElement>>()

function drawSvg(
  ctx: CanvasRenderingContext2D,
  el: SVGSVGElement,
  color: string,
  x: number,
  y: number,
  w: number,
  h: number,
  redraw: () => void
) {
  let byColor = svgCache.get(el)
  if (!byColor) {
    byColor = new Map()
    svgCache.set(el, byColor)
  }
  let img = byColor.get(color)
  if (!img) {
    const clone = el.cloneNode(true) as SVGSVGElement
    clone.removeAttribute('class')
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('width', String(w))
    clone.setAttribute('height', String(h))
    clone.style.color = color
    img = new Image()
    img.onload = redraw
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`
    byColor.set(color, img)
  }
  if (img.complete && img.naturalWidth) {
    ctx.drawImage(img, x, y, w, h)
  }
}

const isVisibleColor = (c: string) =>
  !!c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c)

type VisualLineRect = {
  left: number
  top: number
  right: number
  bottom: number
  height: number
}

function applyTextTransform(s: string, transform: string, lang: string | undefined): string {
  if (transform === 'uppercase') return s.toLocaleUpperCase(lang)
  if (transform === 'lowercase') return s.toLocaleLowerCase(lang)
  return s
}

function fitTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  forceEllipsis = false
): string {
  if (maxW <= 1) return ''
  const ellipsis = '…'
  if (!forceEllipsis && ctx.measureText(text).width <= maxW + 0.5) return text
  const ew = ctx.measureText(ellipsis).width
  if (ew >= maxW) return ''
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ctx.measureText(text.slice(0, mid)).width + ew <= maxW + 0.5) lo = mid
    else hi = mid - 1
  }
  return text.slice(0, lo).trimEnd() + ellipsis
}

function extractVisualTextLines(
  node: Text,
  elRect: DOMRect,
  st: CSSStyleDeclaration
): Array<{ text: string; rect: VisualLineRect; ellipsize: boolean; forceEllipsis: boolean }> {
  const full = node.textContent ?? ''
  const leading = /^\s*/.exec(full)?.[0].length ?? 0
  const trailing = /\s*$/.exec(full)?.[0].length ?? 0
  const startIdx = leading
  const endIdx = full.length - trailing
  if (startIdx >= endIdx) return []

  const range = document.createRange()
  range.setStart(node, startIdx)
  range.setEnd(node, endIdx)
  const rawRects = Array.from(range.getClientRects()).filter((rc) => rc.width > 0.5 && rc.height > 0.5)
  if (rawRects.length === 0) {
    const fallback = range.getBoundingClientRect()
    if (fallback.width < 1 || fallback.height < 1) return []
    return [
      {
        text: full.slice(startIdx, endIdx),
        rect: {
          left: fallback.left,
          top: fallback.top,
          right: fallback.right,
          bottom: fallback.bottom,
          height: fallback.height
        },
        ellipsize: st.textOverflow === 'ellipsis' && st.overflowX !== 'visible',
        forceEllipsis: false
      }
    ]
  }

  // Merge inline boxes that share the same visual line
  const merged: VisualLineRect[] = []
  for (const rc of rawRects) {
    const prev = merged[merged.length - 1]
    if (prev && Math.abs(rc.top - prev.top) < Math.min(rc.height, prev.height) * 0.45) {
      prev.left = Math.min(prev.left, rc.left)
      prev.top = Math.min(prev.top, rc.top)
      prev.right = Math.max(prev.right, rc.right)
      prev.bottom = Math.max(prev.bottom, rc.bottom)
      prev.height = prev.bottom - prev.top
    } else {
      merged.push({ left: rc.left, top: rc.top, right: rc.right, bottom: rc.bottom, height: rc.height })
    }
  }

  if (merged.length === 1) {
    return [
      {
        text: full.slice(startIdx, endIdx),
        rect: merged[0],
        ellipsize: st.textOverflow === 'ellipsis' && st.overflowX !== 'visible',
        forceEllipsis: false
      }
    ]
  }

  const lineClamp = parseInt(st.getPropertyValue('-webkit-line-clamp'), 10) || 0
  let visible = merged
  if (st.overflowY !== 'visible') {
    const inBounds = visible.filter((lr) => (lr.top + lr.bottom) / 2 <= elRect.bottom + 1.5)
    if (inBounds.length > 0) visible = inBounds
  }
  if (lineClamp > 0 && visible.length > lineClamp) {
    visible = visible.slice(0, lineClamp)
  }
  const clamped = merged.length > visible.length

  // Binary-search exact character break indices matching the browser's native line layout
  const charRange = document.createRange()
  const charTopAt = (idx: number): number => {
    charRange.setStart(node, idx)
    charRange.setEnd(node, Math.min(endIdx, idx + 1))
    const cr = charRange.getBoundingClientRect()
    return cr.height > 0.5 && cr.width > 0.1 ? cr.top : -Infinity
  }
  const findNextLineStart = (from: number, to: number, thresholdY: number): number => {
    let lo = from
    let hi = to
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const top = charTopAt(mid)
      if (top !== -Infinity && top > thresholdY) hi = mid
      else lo = mid + 1
    }
    return lo
  }

  const lines: Array<{ text: string; rect: VisualLineRect; ellipsize: boolean; forceEllipsis: boolean }> = []
  let cursor = startIdx
  for (let i = 0; i < visible.length; i++) {
    const cur = visible[i]
    const isLastVisible = i === visible.length - 1
    const thresholdY = cur.top + cur.height * 0.45
    const lineEnd =
      isLastVisible && !clamped ? endIdx : findNextLineStart(cursor, endIdx, thresholdY)
    const slice = full.slice(cursor, lineEnd).trim()
    cursor = lineEnd
    if (slice) {
      lines.push({
        text: slice,
        rect: cur,
        ellipsize: isLastVisible && (clamped || lineClamp > 0 || (st.textOverflow === 'ellipsis' && st.overflowX !== 'visible')),
        forceEllipsis: isLastVisible && clamped
      })
    }
  }
  return lines
}

function paintOptions(
  back: CanvasRenderingContext2D,
  front: CanvasRenderingContext2D | null,
  root: HTMLElement,
  selectedColor: string,
  through: (own: string) => string,
  redraw: () => void,
  clipYMin = -Infinity,
  clipYMax = Infinity
) {
  const o = root.getBoundingClientRect()
  let lang: string | undefined
  try {
    lang = Intl.getCanonicalLocales(document.documentElement.lang)[0]
  } catch {
    // Use default locale rules if lang tag is empty or invalid
  }

  const walk = (el: Element) => {
    if (el instanceof HTMLCanvasElement || el.hasAttribute('data-glass-highlight')) return
    if (el.getAttribute('data-open') === 'false') return
    const st = getComputedStyle(el)
    if (st.display === 'none' || st.visibility === 'hidden') return
    if (parseFloat(st.opacity) <= 0.01) return
    const r = el.getBoundingClientRect()
    const x = r.left - o.left
    const y = r.top - o.top

    // Skip collapsed overflow-clipping containers (e.g. CSS `grid-template-rows: 0fr` accordions)
    // completely so their zero-height hidden children never leak into the WebGL2 refraction texture.
    const clipsOverflow = st.overflowX !== 'visible' || st.overflowY !== 'visible'
    if (el !== root && clipsOverflow && (r.width < 1 || r.height < 1)) return

    // Skip subtrees completely outside the clipped viewport slice (crucial for 60fps on 41–57 card grids)
    if (el !== root && (y + r.height < clipYMin || y > clipYMax)) return

    if (el instanceof HTMLImageElement) {
      if (el.complete && el.naturalWidth && r.width > 1 && r.height > 1) {
        try {
          back.drawImage(el, x, y, r.width, r.height)
        } catch {
          // Ignore tainted or unloaded images
        }
      }
      return
    }

    if (el instanceof SVGSVGElement) {
      if (r.width < 1 || r.height < 1) return
      drawSvg(back, el, through(st.color), x, y, r.width, r.height, redraw)
      if (front) drawSvg(front, el, selectedColor, x, y, r.width, r.height, redraw)
      return
    }

    if (st.display !== 'contents' && r.width > 1 && r.height > 1) {
      const radius = Math.min(parseFloat(st.borderTopLeftRadius) || 0, r.width / 2, r.height / 2)
      if (isVisibleColor(st.backgroundColor)) {
        back.beginPath()
        back.roundRect(x, y, r.width, r.height, radius)
        back.fillStyle = st.backgroundColor
        back.fill()
      }
      const bw = parseFloat(st.borderTopWidth) || 0
      if (bw > 0 && st.borderTopStyle !== 'none' && isVisibleColor(st.borderTopColor)) {
        back.beginPath()
        back.roundRect(x + bw / 2, y + bw / 2, r.width - bw, r.height - bw, Math.max(0, radius - bw / 2))
        back.lineWidth = bw
        back.strokeStyle = st.borderTopColor
        back.stroke()
      }
    }

    const needsClip =
      el !== root &&
      r.width > 1 &&
      r.height > 1 &&
      (st.overflowX !== 'visible' || st.overflowY !== 'visible')
    if (needsClip) {
      back.save()
      back.beginPath()
      back.rect(x, y, r.width, r.height)
      back.clip()
      if (front) {
        front.save()
        front.beginPath()
        front.rect(x, y, r.width, r.height)
        front.clip()
      }
    }

    const padRight = parseFloat(st.paddingRight) || 0
    for (const n of el.childNodes) {
      if (n instanceof Element) {
        walk(n)
      } else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) {
        const visualLines = extractVisualTextLines(n as Text, r, st)
        if (visualLines.length === 0) continue
        const targets: Array<readonly [CanvasRenderingContext2D, string]> = front
          ? [
              [back, through(st.color)],
              [front, selectedColor]
            ]
          : [[back, through(st.color)]]
        const fontSizePx = parseFloat(st.fontSize) || 12
        for (const [ctx, color] of targets) {
          ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`
          ctx.letterSpacing = st.letterSpacing === 'normal' ? '0px' : st.letterSpacing
          ctx.textAlign = 'left'
          ctx.textBaseline = 'alphabetic'
          ctx.fillStyle = color
          for (const line of visualLines) {
            let text = applyTextTransform(line.text, st.textTransform, lang)
            if (line.ellipsize) {
              const availW = Math.max(0, r.right - padRight - line.rect.left)
              text = fitTextWithEllipsis(ctx, text, availW, line.forceEllipsis)
            }
            if (!text) continue
            const mt = ctx.measureText(text)
            const ascent = mt.fontBoundingBoxAscent ?? fontSizePx * 0.82
            const descent = mt.fontBoundingBoxDescent ?? fontSizePx * 0.22
            ctx.fillText(
              text,
              line.rect.left - o.left,
              line.rect.top - o.top + (line.rect.height - ascent - descent) / 2 + ascent
            )
          }
        }
      }
    }

    if (needsClip) {
      back.restore()
      if (front) front.restore()
    }
  }

  walk(root)
}

type GlassRuntimeModules = {
  engineMod: typeof import('@/lib/liquid-glass/engine')
  snapshotMod: typeof import('@/lib/liquid-glass/dom-snapshot')
}

let sharedModulesPromise: Promise<GlassRuntimeModules> | null = null

function loadGlassModules(): Promise<GlassRuntimeModules> {
  if (!sharedModulesPromise) {
    sharedModulesPromise = Promise.all([
      import('@/lib/liquid-glass/engine'),
      import('@/lib/liquid-glass/dom-snapshot')
    ]).then(([engineMod, snapshotMod]) => ({ engineMod, snapshotMod }))
  }
  return sharedModulesPromise
}

let mounted = false
let lifecycleGen = 0
let runtimeCleanup: (() => void) | null = null
let triggerCleanup: (() => void) | null = null
let syncFn: ((slide: boolean) => void) | null = null
let invalidateLayoutFn: (() => void) | null = null
let isBooting = false
let isRuntimeReady = false
let pendingDownEvent: PointerEvent | null = null
let pendingDownStillActive = false

function teardownRuntime() {
  lifecycleGen++
  isBooting = false
  isRuntimeReady = false
  syncFn = null
  invalidateLayoutFn = null
  if (runtimeCleanup) {
    runtimeCleanup()
    runtimeCleanup = null
  }
}

function teardownTriggers() {
  if (triggerCleanup) {
    triggerCleanup()
    triggerCleanup = null
  }
}

async function bootRuntime(initialDownEvent?: PointerEvent) {
  if (isRuntimeReady || props.disabled || !mounted) return
  if (isBooting) {
    if (initialDownEvent) {
      pendingDownEvent = initialDownEvent
      pendingDownStillActive = true
    }
    return
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const canvas = canvasRef.value
  const root = canvas?.parentElement
  if (!canvas || !root) return

  const reduced =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : ({ matches: false } as MediaQueryList)
  if (reduced.matches) return

  isBooting = true
  const gen = ++lifecycleGen
  pendingDownEvent = initialDownEvent ?? null
  pendingDownStillActive = Boolean(initialDownEvent)
  const onEarlyUp = () => {
    pendingDownStillActive = false
  }
  window.addEventListener('pointerup', onEarlyUp)
  window.addEventListener('touchend', onEarlyUp)
  window.addEventListener('touchcancel', onEarlyUp)

  let modules: GlassRuntimeModules
  try {
    modules = await loadGlassModules()
  } catch {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', onEarlyUp)
      window.removeEventListener('touchend', onEarlyUp)
      window.removeEventListener('touchcancel', onEarlyUp)
    }
    pendingDownEvent = null
    pendingDownStillActive = false
    if (gen === lifecycleGen) isBooting = false
    return
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('pointerup', onEarlyUp)
    window.removeEventListener('touchend', onEarlyUp)
    window.removeEventListener('touchcancel', onEarlyUp)
  }

  if (gen !== lifecycleGen || !mounted || props.disabled || !canvas.isConnected || !root.isConnected) {
    pendingDownEvent = null
    pendingDownStillActive = false
    return
  }

  const ctx = canvas.getContext('2d')
  const { SPRINGS, clamp, getGlassEngine, lerp, stepSpring, surfaceColorOf } = modules.engineMod
  const engine = getGlassEngine()
  if (!ctx || !engine) {
    isBooting = false
    return
  }

  isBooting = false
  isRuntimeReady = true
  teardownTriggers()

  let contextDied = false
  const isAndroidFastPath = isAndroidNative()
  let target: Box | null = null
  let active = false
  let vertical = false
  let isGrid = false
  let pressed = false
  let finger = -1
  let activeTouchId: number | null = null
  let downOptionEl: HTMLElement | null = null
  let isTouchFinger = false
  let touchScrollLocked = false
  let byKey = false
  let dragX: number | null = null
  let dragY: number | null = null
  let lastClientX = 0
  let lastClientY = 0
  let activeScrollHost: HTMLElement | null = null
  let activeHStrip: HTMLElement | null = null

  const findVerticalScrollHost = (startEl: HTMLElement): HTMLElement | null => {
    let cur: HTMLElement | null = startEl.parentElement
    while (cur && cur !== document.documentElement) {
      const st = getComputedStyle(cur)
      if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 4) {
        return cur
      }
      cur = cur.parentElement
    }
    return null
  }
  let apart = false
  let leaving = false
  let holdTimer = 0
  let graceTimer = 0
  let fade: Animation | null = null
  let color: Rgb = [0, 0, 0]
  let surface: Rgb = [1, 1, 1]
  let selectedColor = 'white'
  let track: Rgb = [1, 1, 1]
  let wasTraveling = false
  let cachedOptions: ReturnType<typeof options> | null = null
  let lockedSlice: { top: number; height: number } | null = null
  let snapshotDirty = true
  let paintedSliceKey = ''
  let paintedThemeSig = ''
  let cachedRootRect = { left: 0, top: 0, width: 0, height: 0, scaleX: 1, scaleY: 1 }
  let cachedGlassStyle = 'wave'
  let cachedEdgeMode = 'accent'
  let cachedIsDark = true
  let cachedAccentRgb: [number, number, number] = [37, 99, 235]

  const refreshRootRect = () => {
    const r = root.getBoundingClientRect()
    const layoutW = root.offsetWidth || r.width
    const layoutH = root.offsetHeight || r.height
    cachedRootRect = {
      left: r.left,
      top: r.top,
      width: layoutW,
      height: layoutH,
      scaleX: r.width > 1 && layoutW > 1 ? layoutW / r.width : 1,
      scaleY: r.height > 1 && layoutH > 1 ? layoutH / r.height : 1
    }
  }

  const refreshOpticalThemeCache = () => {
    const rootDoc = document.documentElement
    cachedGlassStyle = rootDoc.getAttribute('data-glass-style') || 'wave'
    cachedEdgeMode = rootDoc.getAttribute('data-glass-edge') || 'accent'
    cachedIsDark = rootDoc.getAttribute('data-theme-mode') !== 'light'
    const cssAccent = getComputedStyle(rootDoc).getPropertyValue('--accent').trim() || '#2563EB'
    const [ar, ag, ab] = engine.resolveColor(cssAccent)
    cachedAccentRgb = [Math.round(ar * 255), Math.round(ag * 255), Math.round(ab * 255)]
    const nextThemeSig = `${cachedIsDark ? 1 : 0}|${cssAccent}|${cachedEdgeMode}`
    if (paintedThemeSig && paintedThemeSig !== nextThemeSig) {
      snapshotDirty = true
    }
  }

  let lastFrameGeom: {
    cssW: number
    cssH: number
    cx: number
    cy: number
    hx: number
    hy: number
    radius: number
    pc: number
    s: number
  } | null = null

  const drawGlassEdgeOptics = () => {
    if (!active || !lastFrameGeom || canvas.width < 2 || canvas.height < 2) return
    if (cachedGlassStyle === 'classic') return
    const edgeMode = cachedEdgeMode
    const { cssW, cssH, cx, cy, hx, hy, radius, pc, s } = lastFrameGeom
    if (cssW < 2 || cssH < 2 || hx < 2 || hy < 2 || s < 0.05) return

    const dprX = canvas.width / cssW
    const dprY = canvas.height / cssH
    const isDark = cachedIsDark
    const x = cx - hx
    const y = cy - hy
    const w = hx * 2
    const h = hy * 2
    const r = Math.min(radius, hx, hy)
    const alphaScale = Math.min(1, s)
    const glowBoost = 0.58 + 0.42 * pc

    ctx.save()
    ctx.setTransform(dprX, 0, 0, dprY, 0, 0)

    const traceRect = (inset: number) => {
      const rx = x + inset
      const ry = y + inset
      const rw = Math.max(1, w - inset * 2)
      const rh = Math.max(1, h - inset * 2)
      const rr = Math.max(0, Math.min(r - inset, rw / 2, rh / 2))
      ctx.beginPath()
      if (typeof ctx.roundRect === 'function') ctx.roundRect(rx, ry, rw, rh, rr)
      else ctx.rect(rx, ry, rw, rh)
    }

    // Specular liquid-glass rim catchlight (shared across all 3 optical edge presets)
    const rimSpec = ctx.createLinearGradient(x, y, x + w, y + h)
    if (isDark) {
      rimSpec.addColorStop(0.0, 'rgba(255, 255, 255, 0.68)')
      rimSpec.addColorStop(0.28, 'rgba(186, 230, 253, 0.16)')
      rimSpec.addColorStop(0.55, 'rgba(255, 255, 255, 0.0)')
      rimSpec.addColorStop(1.0, 'rgba(255, 255, 255, 0.36)')
    } else {
      rimSpec.addColorStop(0.0, 'rgba(255, 255, 255, 0.94)')
      rimSpec.addColorStop(0.32, 'rgba(224, 242, 254, 0.24)')
      rimSpec.addColorStop(0.58, 'rgba(255, 255, 255, 0.0)')
      rimSpec.addColorStop(1.0, 'rgba(255, 255, 255, 0.62)')
    }

    if (edgeMode === 'clean') {
      ctx.save()
      ctx.globalAlpha = 0.92 * alphaScale
      ctx.lineWidth = 1.25
      ctx.strokeStyle = rimSpec
      traceRect(0.6)
      ctx.stroke()
      ctx.restore()
      ctx.restore()
      return
    }

    if (edgeMode === 'accent') {
      // Static fixed luminous accent edge glow (no marquee spin — steady diagonal crystal glow synced to --accent)
      const [r255, g255, b255] = cachedAccentRgb
      const hiR = Math.min(255, Math.round(r255 + (255 - r255) * 0.58))
      const hiG = Math.min(255, Math.round(g255 + (255 - g255) * 0.58))
      const hiB = Math.min(255, Math.round(b255 + (255 - b255) * 0.58))

      const staticGrad = ctx.createLinearGradient(x, y, x + w, y + h)
      staticGrad.addColorStop(0.0, `rgba(${hiR}, ${hiG}, ${hiB}, 0.96)`)
      staticGrad.addColorStop(0.36, `rgba(${r255}, ${g255}, ${b255}, 0.92)`)
      staticGrad.addColorStop(0.66, `rgba(${r255}, ${g255}, ${b255}, 0.52)`)
      staticGrad.addColorStop(1.0, `rgba(${hiR}, ${hiG}, ${hiB}, 0.86)`)

      ctx.save()
      ctx.globalCompositeOperation = !isAndroidFastPath && isDark ? 'screen' : 'source-over'
      ctx.globalAlpha = (isDark ? 0.44 : 0.32) * glowBoost * alphaScale
      ctx.lineWidth = isAndroidFastPath ? 4.4 : 4.2
      ctx.strokeStyle = staticGrad
      if (!isAndroidFastPath) {
        ctx.shadowBlur = isDark ? 10 : 5
        ctx.shadowColor = `rgba(${r255}, ${g255}, ${b255}, 0.5)`
      }
      traceRect(-0.5)
      ctx.stroke()
      ctx.restore()

      ctx.save()
      ctx.globalAlpha = (isDark ? 0.96 : 0.9) * alphaScale
      ctx.lineWidth = 1.65
      ctx.strokeStyle = staticGrad
      traceRect(0.25)
      ctx.stroke()
      ctx.restore()
    }

    // Top-left ice specular highlight & bottom-right echo on top (skip extra pass on Android fast path)
    if (!isAndroidFastPath) {
      ctx.save()
      ctx.globalAlpha = 0.85 * alphaScale
      ctx.lineWidth = 1
      ctx.strokeStyle = rimSpec
      traceRect(1.2)
      ctx.stroke()
      ctx.restore()
    }

    ctx.restore()
  }

  const computeGridSlice = (fromY: number, toY: number, tall: number, forDrag: boolean) => {
    const totalH = root.offsetHeight
    if (!isGrid && totalH <= 820) {
      lockedSlice = null
      return
    }
    const box = root.getBoundingClientRect()
    const scrollHost = root.closest('.cb-scroll')
    const winH = window.innerHeight || 900
    const hostRect = scrollHost ? scrollHost.getBoundingClientRect() : null
    // Always intersect with the actual physical viewport so tall mobile containers never pin top=0
    const clipTop = hostRect ? Math.max(0, hostRect.top) : 0
    const clipBottom = hostRect ? Math.min(winH, hostRect.bottom) : winH
    const visTop = Math.max(0, Math.floor(clipTop - box.top) - 24)
    const visBottom = Math.min(totalH, Math.ceil(clipBottom - box.top) + 24)
    const padHalf = Math.ceil(tall * 0.75) + 18

    const maxSliceH = isAndroidFastPath ? 720 : 960
    const minSliceH = Math.min(totalH, 140)
    if (forDrag) {
      let top = Math.max(0, Math.min(visTop, Math.floor(fromY - padHalf)))
      let bottom = Math.min(totalH, Math.max(visBottom, Math.ceil(fromY + padHalf)))
      if (bottom - top > maxSliceH) {
        // Center slice symmetrically around the active drag row so the lens is NEVER clipped at top/bottom!
        top = Math.max(0, Math.min(totalH - maxSliceH, Math.round(fromY - maxSliceH / 2)))
        bottom = Math.min(totalH, top + maxSliceH)
      }
      const clampedH = Math.min(totalH - top, Math.max(minSliceH, bottom - top))
      lockedSlice = { top, height: Math.max(1, clampedH) }
      return
    }

    // Tight vertical bounding slice covering ONLY the start and destination cards (cuts pixel count ~60-80%)
    const minY = Math.max(0, Math.floor(Math.min(fromY, toY) - padHalf))
    const maxY = Math.min(totalH, Math.ceil(Math.max(fromY, toY) + padHalf))
    let top = Math.max(0, Math.min(minY, Math.max(0, totalH - minSliceH)))
    let height = Math.min(totalH - top, Math.max(minSliceH, maxY - top))
    if (height > maxSliceH) {
      top = Math.max(0, Math.min(totalH - maxSliceH, Math.round(toY - maxSliceH / 2)))
      height = Math.min(maxSliceH, totalH - top)
    }
    lockedSlice = { top, height: Math.max(1, height) }
  }

  const luminance = (c: readonly number[]) => {
    const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }

  const reads = (css: string) => {
    const c = engine.resolveColor(css)
    const a = luminance([0, 1, 2].map((i) => lerp(track[i], c[i], c[3])))
    const b = luminance(track)
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  }

  const through = (own: string) => (reads(selectedColor) >= reads(own) ? selectedColor : own)

  const mx: Spring = { x: 0, v: 0 }
  const my: Spring = { x: 0, v: 0 }
  const mw: Spring = { x: 0, v: 0 }
  const mh: Spring = { x: 0, v: 0 }
  const mr: Spring = { x: 0, v: 0 }
  const press: Spring = { x: 0, v: 0 }
  const bud: Spring = { x: 1, v: 0 }

  const place = (b: Box) => {
    mx.x = b.x
    my.x = b.y
    mw.x = b.w
    mh.x = b.h
    mr.x = b.r ?? Math.min(b.w, b.h) / 2
    mx.v = my.v = mw.v = mh.v = mr.v = 0
  }

  const options = () => {
    const a = root.getBoundingClientRect()
    const sx = a.width > 1 && root.offsetWidth > 1 ? root.offsetWidth / a.width : 1
    const sy = a.height > 1 && root.offsetHeight > 1 ? root.offsetHeight / a.height : 1
    return [...root.querySelectorAll<HTMLElement>('[role="radio"], [role="tab"]')]
      .filter((el) => !el.closest('[data-open="false"]'))
      .map((el) => {
        const b = el.getBoundingClientRect()
        return {
          el,
          x: (b.left - a.left + b.width / 2) * sx,
          y: (b.top - a.top + b.height / 2) * sy,
          w: b.width * sx,
          h: b.height * sy
        }
      })
      .filter((o) => o.w > 2 && o.h > 2)
  }

  const isColumn = (list: ReturnType<typeof options>) =>
    list.length >= 2 &&
    Math.min(...list.map((o) => o.x + o.w / 2)) > Math.max(...list.map((o) => o.x - o.w / 2)) &&
    Math.max(...list.map((o) => o.y)) - Math.min(...list.map((o) => o.y)) > 0.5

  const syncOrientation = () => {
    if (props.orientation === 'grid') {
      isGrid = true
      vertical = false
    } else if (props.orientation === 'vertical' || props.orientation === 'horizontal') {
      isGrid = false
      vertical = props.orientation === 'vertical'
    } else {
      isGrid = false
      const attr = root.getAttribute('aria-orientation') ?? root.getAttribute('data-orientation')
      vertical = attr === 'vertical' || attr === 'horizontal' ? attr === 'vertical' : isColumn(options())
    }
    if (!isGrid && props.dragSelect) {
      // Horizontal scroll strips keep pan-x so quick swipes scroll smoothly while long-press locks liquid glass drag;
      // fixed horizontal pill bars keep pan-y so vertical page scrolling passes through cleanly.
      const inHStrip = Boolean(root.closest('.cb-hstrip-scroll'))
      root.style.touchAction = vertical ? 'pan-x' : inHStrip ? 'pan-x' : 'pan-y'
    }
  }

  const clampGoal = (
    x: number,
    y: number,
    all: ReturnType<typeof options>,
    near: ReturnType<typeof options>[number],
    r: number | null
  ): Box => {
    if (isGrid) {
      const xs = all.map((o) => o.x)
      const ys = all.map((o) => o.y)
      return {
        x: clamp(x, Math.min(...xs), Math.max(...xs)),
        y: clamp(y, Math.min(...ys), Math.max(...ys)),
        w: near.w,
        h: near.h,
        r
      }
    }
    if (vertical) {
      const ys = all.map((o) => o.y)
      return { x: near.x, y: clamp(y, Math.min(...ys), Math.max(...ys)), w: near.w, h: near.h, r }
    }
    const xs = all.map((o) => o.x)
    return { x: clamp(x, Math.min(...xs), Math.max(...xs)), y: near.y, w: near.w, h: near.h, r }
  }

  const nearest = (x: number, y: number, list = options()) => {
    const col = vertical && isColumn(list)
    let best: ReturnType<typeof options>[number] | null = null
    let d = Infinity
    for (const o of list) {
      const dd = isGrid
        ? Math.hypot(o.x - x, o.y - y)
        : vertical
          ? Math.abs(o.y - y) + (col ? 0 : Math.max(0, Math.abs(o.x - x) - o.w / 2) * 4)
          : Math.abs(o.x - x) + Math.abs(o.y - y) * 4
      if (dd < d) {
        d = dd
        best = o
      }
    }
    return best
  }

  const stop = () => {
    active = false
    press.x = press.v = 0
    apart = leaving = false
    bud.x = 1
    bud.v = 0
    fade?.cancel()
    fade = null
    cachedOptions = null
    activeScrollHost = null
    activeHStrip = null
    lockedSlice = null
    lastFrameGeom = null
    canvas.style.visibility = 'hidden'
    // Only collapse canvas geometry inside mobile horizontal scroll strips to prevent vertical scroll inflation;
    // on desktop toolbars/sidebars, keeping box dimensions steady avoids style/layout churn on rapid switches.
    if (root.closest('.cb-hstrip-scroll')) {
      canvas.style.width = '0px'
      canvas.style.height = '0px'
      canvas.style.top = '0px'
      canvas.style.left = '0px'
    }
    if (target) place(target)
    // Align resting CSS marquee phase to the exact live clock before revealing [data-glass-highlight] (0ms / 0deg seamless handoff)
    syncHighlightMarqueePhase(root)
    delete root.dataset.glassMoving
    delete root.dataset.glassTraveling
    view.dirty = true
    window.setTimeout(() => {
      const el = root.querySelector('[data-glass-highlight]')?.parentElement
      if (!active && el) selectedColor = getComputedStyle(el).color
    }, 400)
  }

  const start = () => {
    if (active || !target) return
    refreshRootRect()
    refreshOpticalThemeCache()
    place(target)
    active = true
  }

  const initRect = root.getBoundingClientRect()
  const initiallyVisible =
    initRect.width > 0 &&
    initRect.height > 0 &&
    initRect.bottom > 0 &&
    initRect.top < (window.innerHeight || 1000)

  const view: GlassView = {
    canvas,
    ctx,
    dirty: false,
    visible: initiallyVisible,
    step: (dt, still) => {
      if (!active || !target) return false
      if (still) {
        stop()
        return false
      }
      // Edge auto-scroll when dragging the liquid glass lens near top/bottom of a scrollable grid or list
      // ONLY engage when the grid itself actually extends beyond the scroll viewport edge (never on compact fully-visible grids)
      if (pressed && active && isGrid && (touchScrollLocked || !isTouchFinger)) {
        const scroller = activeScrollHost ?? (activeScrollHost = findVerticalScrollHost(root))
        if (scroller) {
          const sRect = scroller.getBoundingClientRect()
          const rootRect = root.getBoundingClientRect()
          const winH = window.innerHeight || 900
          const topEdge = Math.max(0, sRect.top)
          const dockClearance = isAndroidFastPath && sRect.bottom > winH - 40 ? 78 : 0
          const botEdge = Math.min(winH - dockClearance, sRect.bottom)
          const edgeZone = Math.min(108, Math.max(64, (botEdge - topEdge) * 0.22))

          let scrollVel = 0
          const distTop = lastClientY - topEdge
          const distBot = botEdge - lastClientY
          const hasOverflowBelow = rootRect.bottom > botEdge + 4
          const hasOverflowAbove = rootRect.top < topEdge - 4
          if (
            hasOverflowBelow &&
            distBot < edgeZone &&
            scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1
          ) {
            const ratio = clamp(1 - Math.max(0, distBot) / edgeZone, 0, 1)
            scrollVel = 130 + 460 * ratio * ratio
          } else if (hasOverflowAbove && distTop < edgeZone && scroller.scrollTop > 0) {
            const ratio = clamp(1 - Math.max(0, distTop) / edgeZone, 0, 1)
            scrollVel = -(130 + 460 * ratio * ratio)
          }

          if (scrollVel !== 0) {
            const prevTop = scroller.scrollTop
            scroller.scrollTop = Math.max(
              0,
              Math.min(scroller.scrollHeight - scroller.clientHeight, prevTop + scrollVel * dt)
            )
            if (scroller.scrollTop !== prevTop) {
              refreshRootRect()
              dragX = (lastClientX - cachedRootRect.left) * cachedRootRect.scaleX
              dragY = (lastClientY - cachedRootRect.top) * cachedRootRect.scaleY
              if (root.closest('.lg-dialog-pane')) snapshotDirty = true
              view.dirty = true
            }
          }
        }
      } else if (pressed && active && activeHStrip && (touchScrollLocked || !isTouchFinger)) {
        const sRect = activeHStrip.getBoundingClientRect()
        const edgeZone = Math.min(54, Math.max(32, sRect.width * 0.16))
        let scrollVelX = 0
        const distLeft = lastClientX - sRect.left
        const distRight = sRect.right - lastClientX
        if (distRight < edgeZone && activeHStrip.scrollLeft + activeHStrip.clientWidth < activeHStrip.scrollWidth - 1) {
          const ratio = clamp(1 - Math.max(0, distRight) / edgeZone, 0, 1)
          scrollVelX = 140 + 380 * ratio * ratio
        } else if (distLeft < edgeZone && activeHStrip.scrollLeft > 0) {
          const ratio = clamp(1 - Math.max(0, distLeft) / edgeZone, 0, 1)
          scrollVelX = -(140 + 380 * ratio * ratio)
        }
        if (scrollVelX !== 0) {
          const prevLeft = activeHStrip.scrollLeft
          activeHStrip.scrollLeft = Math.max(
            0,
            Math.min(activeHStrip.scrollWidth - activeHStrip.clientWidth, prevLeft + scrollVelX * dt)
          )
          if (activeHStrip.scrollLeft !== prevLeft) {
            refreshRootRect()
            dragX = (lastClientX - cachedRootRect.left) * cachedRootRect.scaleX
            view.dirty = true
          }
        }
      }
      let goal: Box = target
      const dragging = dragX !== null || dragY !== null
      if (dragging) {
        const all = cachedOptions ?? options()
        const px = dragX ?? mx.x
        const py = dragY ?? my.x
        const near = nearest(px, py, all)
        if (near && all.length) goal = clampGoal(px, py, all, near, target.r)
      } else if (apart) {
        goal = { x: mx.x, y: my.x, w: mw.x, h: mh.x, r: target.r }
      }
      const spring = dragging
        ? isTouchFinger
          ? { omega: 62, zeta: 0.98 }
          : SPRINGS.drag
        : SPRINGS.slide
      const a = stepSpring(mx, goal.x, spring, dt)
      const b = stepSpring(my, goal.y, spring, dt)
      const c = stepSpring(mw, goal.w, spring, dt)
      const d = stepSpring(mh, goal.h, spring, dt)
      const f = goal.r !== null && stepSpring(mr, goal.r, spring, dt)
      const traveling = !dragging && Math.hypot(mx.x - goal.x, my.x - goal.y) > (vertical ? target.h : target.w) * 0.06
      if (wasTraveling && !traveling && !pressed && !apart && !leaving && !isGrid && !isAndroidFastPath) {
        engine.light(view, { brief: true })
      }
      wasTraveling = traveling
      const open = pressed || traveling || apart
      if (!open || leaving) delete root.dataset.glassTraveling
      else if ('glassMoving' in root.dataset) root.dataset.glassTraveling = ''
      const e = stepSpring(press, open ? 1 : 0, SPRINGS.press, dt)
      const g = stepSpring(bud, leaving ? 0 : 1, SPRINGS.press, dt)
      if (leaving && bud.x < 0.02) {
        stop()
        return false
      }
      const moving = a || b || c || d || e || f || g
      const arrivedClose =
        !pressed &&
        !apart &&
        !leaving &&
        !traveling &&
        Math.hypot(mx.x - target.x, my.x - target.y) < 1.1 &&
        Math.abs(mw.x - target.w) < 1.2 &&
        Math.abs(mh.x - target.h) < 1.2 &&
        Math.abs(mx.v) < 14 &&
        Math.abs(my.v) < 14 &&
        press.x < 0.08
      if ((arrivedClose || !moving) && !pressed && !apart && !engine.lit(view)) {
        stop()
        return false
      }
      return moving || pressed || apart
    },
    lens: (refresh) => {
      if (!active || !target) return null
      if (refresh) snapshotDirty = true
      const s = clamp(bud.x, 0, 1.15)
      if (s < 0.02) return null
      const p = clamp(press.x, -0.12, 1.15)
      const pc = clamp(press.x)
      const padX = isGrid ? 12 : vertical ? 10 : 16
      const tall = Math.max(target.h, mh.x)
      const inHStrip = Boolean(root.closest('.cb-hstrip-scroll'))
      if (cachedRootRect.width < 1 || cachedRootRect.height < 1) {
        refreshRootRect()
      }
      const box = cachedRootRect
      const totalH = box.height
      const compactGrid = isGrid && totalH <= 180
      const padTop = inHStrip ? 5 : compactGrid ? 10 : isGrid ? 18 : Math.round(tall * 0.3 + 6)
      const padBottom = inHStrip ? 5 : compactGrid ? 10 : isGrid ? 26 : Math.round(tall * 1.1 + 8)

      // Use the locked compact slice so canvas dimensions stay stable across every frame of a slide/drag;
      // if an extended drag approaches the slice boundary, re-center cleanly so the lens is never clipped.
      if (!lockedSlice && (isGrid || totalH > 820)) {
        computeGridSlice(my.x, target.y, tall, pressed)
      } else if (
        lockedSlice &&
        (isGrid || totalH > 820) &&
        ((lockedSlice.top > 0 && my.x - tall * 0.65 < lockedSlice.top + 8) ||
          (lockedSlice.top + lockedSlice.height < totalH &&
            my.x + tall * 0.65 > lockedSlice.top + lockedSlice.height - 8))
      ) {
        computeGridSlice(my.x, my.x, tall, true)
        snapshotDirty = true
      }
      const sliceTop = lockedSlice ? lockedSlice.top : 0
      const sliceHeight = lockedSlice ? lockedSlice.height : totalH
      const curSliceKey = lockedSlice ? `${lockedSlice.top}:${lockedSlice.height}` : 'full'

      const unit = (Math.min(mh.x, isGrid ? 72 : mh.x) / OPTION_UNITS) * s
      const swellW = isGrid ? 0.025 : vertical ? 0.04 : TRAVEL_W
      const swellH = isGrid ? 0.06 : vertical ? 0.16 : TRAVEL_H
      const swell = 1 + swellH * p
      const hx = (mw.x / 2) * (1 + swellW * p) * s
      const hy = (mh.x / 2) * swell * s
      const bevel = isGrid
        ? lerp(9, 18 * OPTICS, pc)
        : lerp(OPTION_UNITS * 0.34, 44 * OPTICS, pc)
      const pill = target.r === null
      const radius = pill ? 999 : Math.min(mr.x * swell * s, hx, hy)
      const cssW = box.width + 2 * padX
      const cssH = sliceHeight + padTop + padBottom
      const cx = padX + mx.x
      const cy = padTop + (my.x - sliceTop)
      const nativeDpr = window.devicePixelRatio || 1
      const isTallGrid = isGrid && sliceHeight > 440
      const maxDpr = isTallGrid
        ? isAndroidFastPath
          ? Math.min(nativeDpr, 2)
          : Math.min(nativeDpr, 2.25)
        : Math.min(nativeDpr, 3)
      const effectiveDpr = Math.min(nativeDpr, maxDpr)
      const blurShift = Math.log2(Math.max((unit * effectiveDpr) / 2.27, 1e-3))
      const centerBlurCompensation = Math.max(0, blurShift)
      lastFrameGeom = { cssW, cssH, cx, cy, hx, hy, radius, pc, s }
      return {
        left: -padX,
        top: sliceTop - padTop,
        width: cssW,
        height: cssH,
        maxDpr,
        unit,
        cx,
        cy,
        hx,
        hy,
        radius,
        bodyX: 0,
        bevel: pill ? bevel : Math.min(bevel, (radius / unit) * 1.2),
        band: pill ? undefined : bevel * 0.35,
        shadow: (isGrid ? 0.09 : 0.12) * lerp(0.55, 1, pc),
        shadowSoftness: (isAndroidFastPath ? (isGrid ? 16 : 22) : isGrid ? 24 : 34) * OPTICS * lerp(0.6, 1, pc),
        shadowOffset: (isAndroidFastPath ? (isGrid ? 9 : 14) : isGrid ? 14 : 22) * OPTICS * lerp(0.5, 1, pc),
        strength: pc,
        color,
        surface,
        edgeClear: 0,
        refraction: {
          shouldPaint: () => snapshotDirty || paintedSliceKey !== curSliceKey,
          paint: (back, front) => {
            snapshotDirty = false
            paintedSliceKey = curSliceKey
            const rootDoc = document.documentElement
            const cssAccent = getComputedStyle(rootDoc).getPropertyValue('--accent').trim() || '#2563EB'
            paintedThemeSig = `${cachedIsDark ? 1 : 0}|${cssAccent}|${cachedEdgeMode}`
            back.translate(padX, padTop - sliceTop)
            if (!isGrid) front.translate(padX, padTop - sliceTop)
            // If this GlassLens lives inside a LiquidGlassDialog, seed `back` with the dialog's real rendered
            // frosted glass canvas so dragging/sliding the pill refracts the actual glass instead of black void!
            const parentDialogPane = root.closest<HTMLElement>('.lg-dialog-pane')
            const parentDialogCanvas = parentDialogPane?.querySelector<HTMLCanvasElement>('canvas[data-lg-dialog-canvas]')
            if (parentDialogCanvas && parentDialogCanvas.width > 0 && parentDialogCanvas.height > 0) {
              const dRect = parentDialogCanvas.getBoundingClientRect()
              const rRect = root.getBoundingClientRect()
              if (dRect.width > 1 && dRect.height > 1) {
                try {
                  back.drawImage(
                    parentDialogCanvas,
                    dRect.left - rRect.left,
                    dRect.top - rRect.top,
                    dRect.width,
                    dRect.height
                  )
                } catch {
                  // Ignore cross-origin/tainted canvas errors and fall back to --cb-glass-surface
                }
              }
            }
            paintOptions(
              back,
              isGrid ? null : front,
              root,
              selectedColor,
              through,
              () => {
                snapshotDirty = true
                view.dirty = true
                engine.wake()
              },
              sliceTop - padTop - 24,
              sliceTop + sliceHeight + padBottom + 24
            )
          },
          refract: isGrid
            ? lerp(0, 6.2, pc) * OPTICS
            : lerp(5, 30, pc) * OPTICS * lerp(0.06, 1, pc),
          magnify: (isGrid ? 0.02 : 0.085) * pc,
          dispersion: (isGrid ? 0.035 : 0.09) * pc,
          blurCenter: -centerBlurCompensation,
          blurEdge: (isGrid ? 0.14 : 0.36) * pc - centerBlurCompensation * 0.65,
          frost: 0
        },
        cursorLight: true,
        pointerLight: false,
        // Skip synchronous document.body drawAround DOM traversal on desktop switches:
        // drawGlassEdgeOptics() already renders crisp optical rims with zero Frame-0 main-thread stall.
        reflection: undefined,
        screenX: box.left + mx.x,
        screenY: box.top + my.x
      }
    },
    drawn: () => {
      if (!active) return
      if (canvas.style.visibility !== 'visible') {
        canvas.style.visibility = 'visible'
      }
      drawGlassEdgeOptics()
      if ('glassMoving' in root.dataset) return
      root.dataset.glassMoving = ''
      root.dataset.glassTraveling = ''
    },
    lost: () => {
      contextDied = true
      clearTimeout(holdTimer)
      clearTimeout(graceTimer)
      pressed = false
      finger = -1
      isTouchFinger = false
      touchScrollLocked = false
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      dragX = dragY = null
      activeScrollHost = null
      activeHStrip = null
      stop()
    }
  }

  const measure = (): Box | null => {
    const hl = root.querySelector<HTMLElement>('[data-glass-highlight]')
    const el = hl?.parentElement
    if (!hl || !el || el.closest('[data-open="false"]')) return null
    const a = root.getBoundingClientRect()
    const b = el.getBoundingClientRect()
    if (b.width < 2 || b.height < 2) return null
    const sx = a.width > 1 && root.offsetWidth > 1 ? root.offsetWidth / a.width : 1
    const sy = a.height > 1 && root.offsetHeight > 1 ? root.offsetHeight / a.height : 1
    const s = engine.resolveColor(surfaceColorOf(root.parentElement))
    surface = [s[0], s[1], s[2]]
    const t = engine.resolveColor(getComputedStyle(root).backgroundColor)
    track = [lerp(s[0], t[0], t[3]), lerp(s[1], t[1], t[3]), lerp(s[2], t[2], t[3])]
    const c = engine.resolveColor(getComputedStyle(hl).backgroundColor)
    color = [lerp(track[0], c[0], c[3]), lerp(track[1], c[1], c[3]), lerp(track[2], c[2], c[3])]
    const st = getComputedStyle(el)
    if (!active) selectedColor = st.color
    const w = b.width * sx
    const h = b.height * sy
    let r = cornerOf(hl, w, h)
    if (st.overflowX !== 'visible' || st.overflowY !== 'visible') {
      r = Math.max(r, cornerOf(el, w, h))
    }
    return {
      x: (b.left - a.left + b.width / 2) * sx,
      y: (b.top - a.top + b.height / 2) * sy,
      w,
      h,
      r: r >= Math.min(w, h) / 2 - 0.5 ? null : r
    }
  }

  const sync = (slide: boolean) => {
    const hostRect = root.getBoundingClientRect()
    if (hostRect.width > 1 && hostRect.height > 1) {
      view.visible = true
    }
    const keepColor = selectedColor
    const old = target
    const next = measure()
    const same =
      !!next &&
      !!old &&
      Math.abs(next.x - old.x) < 0.5 &&
      Math.abs(next.y - old.y) < 0.5 &&
      Math.abs(next.w - old.w) < 0.5 &&
      Math.abs(next.h - old.h) < 0.5 &&
      next.r === old.r
    if (same) return
    if (apart) {
      apart = leaving = false
      clearTimeout(graceTimer)
      fade?.cancel()
      fade = null
    }
    if (!slide || byKey || !next || !old || !view.visible || reduced.matches || (isGrid && Math.abs(next.y - old.y) > 950)) {
      target = next
      syncHighlightMarqueePhase(root)
      if (active && !pressed) stop()
      return
    }
    selectedColor = keepColor
    refreshRootRect()
    refreshOpticalThemeCache()
    if (!paintedSliceKey || root.closest('.lg-dialog-pane')) snapshotDirty = true
    start()
    target = next
    computeGridSlice(old.y, next.y, Math.max(old.h, next.h), false)
    view.dirty = true
    engine.wake()
  }

  syncFn = sync
  invalidateLayoutFn = () => {
    refreshRootRect()
    snapshotDirty = true
    if (active) {
      const fresh = measure()
      if (!fresh) {
        target = null
        if (!pressed) stop()
      } else {
        target = fresh
        if (!pressed) place(fresh)
        view.dirty = true
        engine.wake()
      }
    }
  }
  sync(false)

  let downX = 0
  let downY = 0
  let moved = false
  const localXYFromClient = (clientX: number, clientY: number) => ({
    x: (clientX - cachedRootRect.left) * cachedRootRect.scaleX,
    y: (clientY - cachedRootRect.top) * cachedRootRect.scaleY
  })
  const localX = (e: PointerEvent) => (e.clientX - cachedRootRect.left) * cachedRootRect.scaleX
  const localY = (e: PointerEvent) => (e.clientY - cachedRootRect.top) * cachedRootRect.scaleY

  const engageTouchGridLock = () => {
    if (isTouchFinger && (isGrid || activeHStrip)) {
      touchScrollLocked = true
      void triggerMobileHaptic('light')
    }
  }

  const appear = () => {
    holdTimer = 0
    if (!pressed || active || !target || !view.visible) return
    const all = cachedOptions ?? options()
    if (!all.length) return
    const x = dragX ?? downX
    const y = dragY ?? downY
    const near = nearest(x, y, all)
    if (!near) return
    engageTouchGridLock()
    refreshRootRect()
    refreshOpticalThemeCache()
    snapshotDirty = true
    const goalBox = clampGoal(x, y, all, near, target.r)
    place(goalBox)
    computeGridSlice(goalBox.y, goalBox.y, goalBox.h, true)
    bud.x = bud.v = 0
    press.x = 1
    press.v = 0
    apart = active = true
    dragX = x
    dragY = y
    const hl = root.querySelector('[data-glass-highlight]')
    fade =
      hl && typeof hl.animate === 'function'
        ? hl.animate([{ opacity: getComputedStyle(hl).opacity }, { opacity: 0 }], {
            duration: 140,
            easing: 'ease-out',
            fill: 'both'
          })
        : null
    view.dirty = true
    engine.wake()
  }

  const activateSelectedTouchGrid = () => {
    holdTimer = 0
    if (!pressed || !target || !view.visible) return
    engageTouchGridLock()
    snapshotDirty = true
    start()
    computeGridSlice(target.y, target.y, target.h, true)
    dragX = downX
    dragY = downY
    view.dirty = true
    engine.wake()
  }

  const leave = () => {
    graceTimer = 0
    if (!apart || pressed) return
    leaving = true
    fade?.reverse()
    engine.wake()
  }

  const abortTouchForScroll = () => {
    clearTimeout(holdTimer)
    holdTimer = 0
    finger = -1
    activeTouchId = null
    downOptionEl = null
    isTouchFinger = false
    touchScrollLocked = false
    pressed = false
    dragX = dragY = null
    activeScrollHost = null
    activeHStrip = null
    cachedOptions = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('touchend', onTouchEnd)
    window.removeEventListener('touchcancel', onTouchEnd)
  }

  const findTrackedTouch = (list: TouchList): Touch | null => {
    if (list.length === 0) return null
    if (activeTouchId !== null) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === activeTouchId) return list[i]
      }
      return null
    }
    let best = list[0]
    let bestDist = Infinity
    for (let i = 0; i < list.length; i++) {
      const pt = localXYFromClient(list[i].clientX, list[i].clientY)
      const d = Math.hypot(pt.x - downX, pt.y - downY)
      if (d < bestDist) {
        bestDist = d
        best = list[i]
      }
    }
    activeTouchId = best.identifier
    return best
  }

  const applyDragCoords = (x: number, y: number) => {
    // On touch in a 2D scrollable grid or horizontal scroll strip, quick swipe before long-press activates lets native scrolling win
    if (isTouchFinger && (isGrid || activeHStrip) && !touchScrollLocked) {
      if (Math.hypot(x - downX, y - downY) > 12) {
        abortTouchForScroll()
      }
      return
    }
    const distMoved = isGrid ? Math.hypot(x - downX, y - downY) : Math.abs(vertical ? y - downY : x - downX)
    if (!moved && distMoved < (isTouchFinger ? 2 : 5)) return
    moved = true
    if (isGrid) {
      dragX = x
      dragY = y
    } else if (vertical) {
      dragY = y
    } else {
      dragX = x
    }
    if (holdTimer && !(isTouchFinger && (isGrid || activeHStrip))) {
      clearTimeout(holdTimer)
      appear()
    }
    engine.wake()
  }

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== finger || isTouchFinger) return
    lastClientX = e.clientX
    lastClientY = e.clientY
    applyDragCoords(localX(e), localY(e))
  }

  const onTouchMove = (e: TouchEvent) => {
    if (!isTouchFinger || finger === -1) return
    const touch = findTrackedTouch(e.touches)
    if (!touch) return
    lastClientX = touch.clientX
    lastClientY = touch.clientY
    const { x, y } = localXYFromClient(touch.clientX, touch.clientY)

    if (isGrid || activeHStrip) {
      if (touchScrollLocked) {
        if (e.cancelable) e.preventDefault()
        applyDragCoords(x, y)
      } else if (Math.hypot(x - downX, y - downY) > 12) {
        abortTouchForScroll()
      }
      return
    }

    // Fixed horizontal / vertical pill bar: yield to vertical scroll if swiping steeply vertically,
    // otherwise lock immediately onto the liquid glass lens so dragging tracks the finger 1:1.
    const dx = Math.abs(x - downX)
    const dy = Math.abs(y - downY)
    if (!vertical) {
      if (!touchScrollLocked) {
        if (dy > 14 && dy > dx * 1.55 && !apart) {
          abortTouchForScroll()
          if (active) stop()
          return
        }
        if (apart || (dx > 4 && dx >= dy * 0.7)) {
          touchScrollLocked = true
        } else {
          return
        }
      }
      if (e.cancelable) e.preventDefault()
      applyDragCoords(x, y)
      return
    }

    const alongAxis = dy >= dx
    if ((active || alongAxis) && e.cancelable) {
      e.preventDefault()
    }
    applyDragCoords(x, y)
  }

  const finishInteraction = (
    commit: boolean,
    endCoords?: { x: number; y: number } | null,
    sourceTouchEvent?: TouchEvent
  ) => {
    const startOption = downOptionEl
    const wasTouch = isTouchFinger
    const inScrollableSurface = isGrid || Boolean(activeHStrip)
    let wasMoved = moved
    if (endCoords && commit) {
      const dist = isGrid
        ? Math.hypot(endCoords.x - downX, endCoords.y - downY)
        : Math.abs(vertical ? endCoords.y - downY : endCoords.x - downX)
      if (dist >= (wasTouch ? 6 : 5)) {
        wasMoved = true
      }
      if (wasMoved) {
        if (isGrid) {
          dragX = endCoords.x
          dragY = endCoords.y
        } else if (vertical) {
          dragY = endCoords.y
        } else {
          dragX = endCoords.x
        }
      }
    }

    const releaseX = endCoords?.x ?? dragX ?? mx.x
    const releaseY = endCoords?.y ?? dragY ?? my.x
    const opts = cachedOptions ?? options()
    const near = nearest(releaseX, releaseY, opts)
    const landedOnDifferentOption = Boolean(near && startOption && near.el !== startOption)

    const wasTouchLocked = touchScrollLocked
    finger = -1
    activeTouchId = null
    downOptionEl = null
    isTouchFinger = false
    touchScrollLocked = false
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('touchend', onTouchEnd)
    window.removeEventListener('touchcancel', onTouchEnd)
    clearTimeout(holdTimer)
    holdTimer = 0
    pressed = false
    const fixedBarTouchTap = wasTouch && !inScrollableSurface && commit
    if (fixedBarTouchTap) {
      const targetEl = wasMoved || landedOnDifferentOption ? near?.el ?? null : startOption ?? near?.el ?? null
      if (targetEl && !targetEl.querySelector('[data-glass-highlight]')) {
        if (sourceTouchEvent?.cancelable) {
          sourceTouchEvent.preventDefault()
        }
        targetEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
        targetEl.click()
      } else if (wasMoved || landedOnDifferentOption || (wasTouchLocked && apart)) {
        if (sourceTouchEvent?.cancelable) {
          sourceTouchEvent.preventDefault()
        }
        apart = false
      }
    } else if ((wasMoved || landedOnDifferentOption || (wasTouchLocked && apart)) && commit) {
      // Suppress browser's delayed compatibility click on the original start button after a touch scrub
      if (sourceTouchEvent?.cancelable) {
        sourceTouchEvent.preventDefault()
      }
      if (near && !near.el.querySelector('[data-glass-highlight]')) {
        near.el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
        near.el.click()
      } else {
        apart = false
      }
    }
    cachedOptions = null
    activeScrollHost = null
    activeHStrip = null
    if (apart) {
      if (!commit) leave()
      else graceTimer = window.setTimeout(leave, GRACE_MS)
    }
    dragX = dragY = null
    engine.wake()
  }

  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== finger || isTouchFinger) return
    finishInteraction(e.type === 'pointerup', { x: localX(e), y: localY(e) })
  }

  const onTouchEnd = (e: TouchEvent) => {
    if (!isTouchFinger || finger === -1) return
    const ended = findTrackedTouch(e.changedTouches)
    if (!ended && e.touches.length > 0) return
    const endCoords = ended ? localXYFromClient(ended.clientX, ended.clientY) : null
    finishInteraction(e.type === 'touchend', endCoords, e)
  }

  const onContextMenu = (e: MouseEvent) => {
    if (finger !== -1 || touchScrollLocked) {
      e.preventDefault()
    }
  }

  const onDown = (e: PointerEvent) => {
    byKey = false
    refreshRootRect()
    refreshOpticalThemeCache()
    if (cachedRootRect.width > 1 && cachedRootRect.height > 1) {
      view.visible = true
    }
    // Refresh live theme/accent colors before opening the lens
    if (!active) {
      const fresh = measure()
      if (fresh) target = fresh
    }
    if (!props.dragSelect) return
    if (e.button !== 0 || finger !== -1 || reduced.matches || !target || !view.visible) return
    if (e.target instanceof Element && e.target.closest('[data-glass-no-drag]')) return
    syncOrientation()
    const opts = options()
    let option: HTMLElement | null =
      e.target instanceof Element ? e.target.closest<HTMLElement>('[role="radio"], [role="tab"]') : null
    if (!option && !isGrid && opts.length > 0) {
      option = nearest(localX(e), localY(e), opts)?.el ?? null
    }
    if (!option || option.closest('[data-open="false"]')) return
    clearTimeout(holdTimer)
    clearTimeout(graceTimer)
    if (leaving) stop()
    pressed = true
    finger = e.pointerId
    activeTouchId = null
    downOptionEl = option
    isTouchFinger = e.pointerType === 'touch'
    touchScrollLocked = false
    moved = false
    lastClientX = e.clientX
    lastClientY = e.clientY
    activeScrollHost = isGrid ? findVerticalScrollHost(root) : null
    activeHStrip = !isGrid ? root.closest<HTMLElement>('.cb-hstrip-scroll') : null
    downX = localX(e)
    downY = localY(e)
    cachedOptions = opts
    const other =
      !active &&
      !option.querySelector('[data-glass-highlight]') &&
      !option.matches(':disabled, [aria-disabled="true"], [data-disabled]')
    if (isTouchFinger && (isGrid || activeHStrip)) {
      // On touch in scrollable grids or horizontal strips: wait for intentional long-press
      // before locking liquid glass drag so quick native scrolling is never obstructed.
      const holdDelay = props.touchHoldMs ?? (activeHStrip ? 140 : TOUCH_GRID_HOLD_MS)
      holdTimer = window.setTimeout(other ? appear : activateSelectedTouchGrid, holdDelay)
    } else if (other) {
      holdTimer = window.setTimeout(appear, HOLD_MS)
    } else {
      start()
      computeGridSlice(target.y, target.y, target.h, true)
    }
    if (isTouchFinger) {
      // Touch uses touchmove/touchend/touchcancel exclusively so Android WebView pointercancel never aborts an active scrub
      window.addEventListener('touchmove', onTouchMove, { passive: false })
      window.addEventListener('touchend', onTouchEnd, { passive: false })
      window.addEventListener('touchcancel', onTouchEnd)
    } else {
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
    if (!(isTouchFinger && (isGrid || activeHStrip))) {
      view.dirty = true
      engine.wake()
    }
  }

  const onKey = () => {
    byKey = true
  }

  const onDragStart = (e: DragEvent) => {
    if (finger !== -1) e.preventDefault()
  }

  const onVisibilityOrBlur = () => {
    if (document.visibilityState === 'hidden' || finger !== -1) {
      abortTouchForScroll()
      if (active) stop()
    }
  }

  const onAppResume = () => {
    abortTouchForScroll()
    if (contextDied && mounted && !props.disabled) {
      teardownRuntime()
      attachLazyTriggers()
      return
    }
    const r = root.getBoundingClientRect()
    if (r.width > 1 && r.height > 1) {
      view.visible = true
      sync(false)
    }
  }

  const syncAfterLayoutChange = () => {
    refreshRootRect()
    snapshotDirty = true
    syncOrientation()
    if (!active) {
      sync(false)
      return
    }
    const fresh = measure()
    if (!fresh) {
      target = null
      if (!pressed) stop()
    } else {
      target = fresh
      if (!pressed) place(fresh)
      view.dirty = true
      engine.wake()
    }
  }

  const onTransitionEnd = (e: TransitionEvent) => {
    if (
      e.propertyName === 'grid-template-rows' ||
      e.propertyName === 'height' ||
      e.propertyName === 'max-height' ||
      e.propertyName === 'opacity'
    ) {
      syncAfterLayoutChange()
    }
  }

  root.addEventListener('pointerdown', onDown)
  root.addEventListener('keydown', onKey, { capture: true })
  root.addEventListener('dragstart', onDragStart)
  root.addEventListener('contextmenu', onContextMenu)
  root.addEventListener('transitionend', onTransitionEnd)
  document.addEventListener('visibilitychange', onVisibilityOrBlur)
  window.addEventListener('blur', onVisibilityOrBlur)
  window.addEventListener('sumo:app-resume', onAppResume)
  const prevTouchAction = root.style.touchAction
  syncOrientation()

  const mo =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => syncOrientation())
      : null
  mo?.observe(root, { attributes: true, attributeFilter: ['aria-orientation', 'data-orientation'] })

  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          view.visible = entry.isIntersecting
        })
      : null
  io?.observe(root)

  const ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          syncAfterLayoutChange()
        })
      : null
  ro?.observe(root)

  engine.add(view)

  runtimeCleanup = () => {
    engine.remove(view)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    io?.disconnect()
    ro?.disconnect()
    mo?.disconnect()
    root.removeEventListener('pointerdown', onDown)
    root.removeEventListener('keydown', onKey, { capture: true })
    root.removeEventListener('dragstart', onDragStart)
    root.removeEventListener('contextmenu', onContextMenu)
    root.removeEventListener('transitionend', onTransitionEnd)
    document.removeEventListener('visibilitychange', onVisibilityOrBlur)
    window.removeEventListener('blur', onVisibilityOrBlur)
    window.removeEventListener('sumo:app-resume', onAppResume)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('touchend', onTouchEnd)
    window.removeEventListener('touchcancel', onTouchEnd)
    clearTimeout(holdTimer)
    clearTimeout(graceTimer)
    fade?.cancel()
    root.style.touchAction = prevTouchAction
    delete root.dataset.glassMoving
    delete root.dataset.glassTraveling
  }

  const replayDown = pendingDownEvent
  const replayStillActive = pendingDownStillActive
  pendingDownEvent = null
  pendingDownStillActive = false
  if (replayDown && replayStillActive) {
    onDown(replayDown)
  }
}

function attachLazyTriggers() {
  teardownTriggers()
  if (props.disabled || isRuntimeReady || !mounted) return
  const root = canvasRef.value?.parentElement
  if (!root) return

  if (props.dragSelect && props.orientation && props.orientation !== 'grid') {
    const inHStrip = Boolean(root.closest('.cb-hstrip-scroll'))
    root.style.touchAction = props.orientation === 'vertical' ? 'pan-x' : inHStrip ? 'pan-x' : 'pan-y'
  }

  // Once glass modules are already loaded in memory, boot immediately so re-mounted segmented pills never miss a first drag
  if (sharedModulesPromise) {
    void bootRuntime()
    return
  }

  const onEnter = () => {
    void bootRuntime()
  }
  const onDown = (e: PointerEvent) => {
    void bootRuntime(e)
  }

  const warmTimer = window.setTimeout(() => {
    if (mounted && !props.disabled && !isRuntimeReady && !isBooting) {
      void bootRuntime()
    }
  }, 60)

  root.addEventListener('pointerenter', onEnter, { passive: true })
  root.addEventListener('pointerdown', onDown, { passive: true })
  triggerCleanup = () => {
    window.clearTimeout(warmTimer)
    root.removeEventListener('pointerenter', onEnter)
    root.removeEventListener('pointerdown', onDown)
  }
}

onMounted(() => {
  mounted = true
  if (!props.disabled) {
    attachLazyTriggers()
  }
})

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) {
      teardownTriggers()
      teardownRuntime()
    } else if (mounted && !isRuntimeReady) {
      attachLazyTriggers()
    }
  }
)

watch(
  () => props.orientation,
  () => {
    if (isRuntimeReady) {
      teardownRuntime()
      attachLazyTriggers()
    }
  }
)

watch(
  () => props.value,
  () => {
    syncFn?.(true)
  },
  { flush: 'post' }
)

watch(
  () => props.layoutKey,
  () => {
    invalidateLayoutFn?.()
    syncFn?.(false)
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  mounted = false
  teardownTriggers()
  teardownRuntime()
})
</script>

<template>
  <canvas
    ref="canvasRef"
    aria-hidden="true"
    data-glass-lens-canvas=""
    :style="{
      position: 'absolute',
      zIndex: 30,
      maxWidth: 'none',
      pointerEvents: 'none',
      visibility: 'hidden',
      width: '0px',
      height: '0px'
    }"
  />
</template>
