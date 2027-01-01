<script setup lang="ts">
/**
 * LiquidGlassDialog (Plan 2 — True Trigger-Anchored Liquid Glass Gooey & Morph Engine).
 *
 * Powered directly by the shared singleton WebGL2 engine (`src/lib/liquid-glass/engine.ts`)
 * and `dom-snapshot.ts` (MIT — bilalgursen/liquid-glass):
 * - Captures the exact clicked trigger button rect & border-radius automatically (`getRecentModalOrigin`)
 * - Drives 3 asynchronous physical springs (`openSpring`, `crossSpring`, `calmSpring`) in the GPU RAF loop:
 *   horizontal/vertical axes expand at different frequencies with organic liquid overshoot & settle
 * - Forms a REAL WebGL2 gooey viscous bridge (`GlassLens.blob` + `neck` + `material` melting) between
 *   nearby trigger buttons and the growing dialog, stretching, thinning, and snapping cleanly
 * - Transitions continuously from glossy clear liquid glass -> 10.25px GPU Gaussian frosted dialog
 *   while content comes smoothly into focus (`blur 5.5px -> 0px`)
 * - Reverses smoothly on close (content fades first, glass collapses back into a droplet toward the button)
 * - Zero GPU frames at rest, single shared WebGL2 context, instant unmount in unit test environments
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useSettingStore } from '@/stores/settingStore'
import { isAndroidNative } from '@/utils/mobileEnv'
import { getRecentModalOrigin, type CapturedTriggerOrigin } from '@/utils/modalMorph'
import type { GlassEngine, GlassLens, GlassView, Rgb, Spring } from '@/lib/liquid-glass/engine'

const props = withDefaults(
  defineProps<{
    open: boolean
    testId?: string
    ariaLabel?: string
    maxWidthClass?: string
    maxHeightClass?: string
    align?: 'center' | 'top'
    zIndexClass?: string
    dim?: number
    tint?: number
    blur?: number
    persistent?: boolean
    panelClass?: string
    roundedClass?: string
  }>(),
  {
    testId: undefined,
    ariaLabel: undefined,
    maxWidthClass: 'max-w-md',
    maxHeightClass: 'max-h-[84dvh]',
    align: 'center',
    zIndexClass: 'z-[130]',
    dim: 0.32,
    tint: undefined,
    blur: 10.25,
    persistent: false,
    panelClass: '',
    roundedClass: 'rounded-[32px] sm:rounded-[36px]'
  }
)

const emit = defineEmits<{
  (e: 'close'): void
}>()

const settings = useSettingStore()
const isDark = computed(() => settings.themeMode === 'dark')

const hostRef = ref<HTMLElement | null>(null)
const contentRef = ref<HTMLElement | null>(null)
const shadowRef = ref<HTMLElement | null>(null)
const backdropRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

// Rendered state stays mounted briefly during reverse liquid close animation (instant in tests/reduced-motion)
const renderedOpen = ref(props.open)
const isClosing = ref(false)
const glassReady = ref(false)
const webglUnavailable = ref(import.meta.env.MODE === 'test')

let cleanupGlass: (() => void) | null = null
let triggerCloseMotion: (() => void) | null = null
let fallbackCloseTimer: ReturnType<typeof setTimeout> | null = null
let mountGen = 0

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function requestClose() {
  if (props.persistent) return
  emit('close')
}

function handleKeydown(e: KeyboardEvent) {
  if (!props.open) return
  if (e.key === 'Escape' || (e.metaKey && e.key === '.')) {
    e.preventDefault()
    requestClose()
  }
}

function clampTriggerPill(origin: CapturedTriggerOrigin, dialogW: number, dialogH: number) {
  // Keep very wide bar triggers as a crisp pill centered under the tap point so liquid launch feels tactile
  const pillW = Math.min(origin.width, Math.max(82, dialogW * 0.48))
  const pillH = Math.min(origin.height, Math.max(34, Math.min(54, dialogH * 0.24)))
  const rawCx =
    origin.width > pillW + 20
      ? Math.max(origin.left + pillW * 0.5, Math.min(origin.left + origin.width - pillW * 0.5, origin.tapX))
      : origin.left + origin.width * 0.5
  const rawCy = origin.top + origin.height * 0.5
  return {
    cx: rawCx,
    cy: rawCy,
    hx: Math.max(22, pillW * 0.5),
    hy: Math.max(16, pillH * 0.5),
    radius: Math.min(pillH * 0.5, Math.max(12, origin.radius))
  }
}

async function mountLiquidGlass() {
  teardownLiquidGlass()
  if (!renderedOpen.value) return
  if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return

  const gen = ++mountGen
  const capturedOrigin = getRecentModalOrigin(1600)
  await nextTick()
  const host = hostRef.value
  const content = contentRef.value
  const shadowEl = shadowRef.value
  const backdropEl = backdropRef.value
  const canvas = canvasRef.value
  if (gen !== mountGen || !host || !canvas || !renderedOpen.value) return

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const [engineMod, snapMod] = await Promise.all([
    import('@/lib/liquid-glass/engine'),
    import('@/lib/liquid-glass/dom-snapshot')
  ])
  if (gen !== mountGen || !host.isConnected || !canvas.isConnected || !renderedOpen.value) return

  const engine: GlassEngine | null = engineMod.getGlassEngine()
  if (!engine) {
    webglUnavailable.value = true
    return
  }
  webglUnavailable.value = false

  const { drawDom } = snapMod
  const { clamp, lerp, smooth, stepSpring, surfaceColorOf } = engineMod
  const isAndroid = isAndroidNative()
  const reduced = prefersReducedMotion()

  let dW = 0
  let dH = 0
  let dLeft = 0
  let dTop = 0
  let dCx = 0
  let dCy = 0
  let cornerRadius = 34
  let surface: Rgb = isDark.value ? [0.07, 0.08, 0.11] : [0.96, 0.97, 0.99]
  let snapshotDirty = true
  let paintedKey = ''

  // Physical liquid springs (asynchronous 2-axis liquid stretch + overshoot!)
  let goal = reduced ? 1 : 1
  const openS: Spring = { x: reduced ? 1 : 0, v: reduced ? 0 : 1.6 }
  const crossS: Spring = { x: reduced ? 1 : 0, v: 0 }
  const calmS: Spring = { x: reduced ? 1 : 0, v: 0 }
  let closingNow = false
  let contentOut = reduced ? 1 : 0

  // Trigger geometry in viewport coordinates
  let anchor: { cx: number; cy: number; hx: number; hy: number; radius: number } | null = null
  let useGooeyBridge = false
  let canvasLeftOff = -28
  let canvasTopOff = -28
  let canvasW = 100
  let canvasH = 100

  const readGeometry = () => {
    const rect = host.getBoundingClientRect()
    const bw = host.offsetWidth || rect.width
    const bh = host.offsetHeight || rect.height
    if (bw > 1 && bh > 1) {
      dW = bw
      dH = bh
      dLeft = rect.left
      dTop = rect.top
      dCx = rect.left + bw * 0.5
      dCy = rect.top + bh * 0.5
    }
    const rawRad = parseFloat(getComputedStyle(host).borderTopLeftRadius)
    if (Number.isFinite(rawRad) && rawRad > 0) {
      cornerRadius = Math.min(rawRad, dW * 0.5, dH * 0.5)
    }
    const s = engine.resolveColor(surfaceColorOf(document.body))
    surface = [s[0], s[1], s[2]]

    if (capturedOrigin && dW > 1 && dH > 1) {
      anchor = clampTriggerPill(capturedOrigin, dW, dH)
      // Distance between trigger center and dialog rectangle
      const nearX = clamp(anchor.cx, dLeft, dLeft + dW)
      const nearY = clamp(anchor.cy, dTop, dTop + dH)
      const edgeGap = Math.hypot(anchor.cx - nearX, anchor.cy - nearY)

      // Compute union box for true GPU gooey neck bridge when trigger is within viscous reach
      const uL = Math.min(dLeft, anchor.cx - anchor.hx)
      const uT = Math.min(dTop, anchor.cy - anchor.hy)
      const uR = Math.max(dLeft + dW, anchor.cx + anchor.hx)
      const uB = Math.max(dTop + dH, anchor.cy + anchor.hy)
      const uW = uR - uL
      const uH = uB - uT
      const maxCanvasH = Math.max(dH + 180, window.innerHeight * 0.94)
      const maxCanvasW = Math.max(dW + 120, window.innerWidth * 0.98)

      if (edgeGap <= 260 && uW <= maxCanvasW && uH <= maxCanvasH) {
        useGooeyBridge = true
        const pad = 26
        canvasLeftOff = Math.round(uL - dLeft) - pad
        canvasTopOff = Math.round(uT - dTop) - pad
        canvasW = Math.round(uW) + pad * 2
        canvasH = Math.round(uH) + pad * 2
      } else {
        useGooeyBridge = false
        const pad = 30
        canvasLeftOff = -pad
        canvasTopOff = -pad
        canvasW = Math.round(dW) + pad * 2
        canvasH = Math.round(dH) + pad * 2
      }
    } else {
      anchor = null
      useGooeyBridge = false
      const pad = 28
      canvasLeftOff = -pad
      canvasTopOff = -pad
      canvasW = Math.round(dW) + pad * 2
      canvasH = Math.round(dH) + pad * 2
    }
  }

  readGeometry()

  // Apply live optical focus + riding transform to foreground dialog content (pure GPU compositor, zero Vue re-renders)
  const applyForegroundMotion = (curCx: number, curCy: number, curHx: number, curHy: number) => {
    const calm = clamp(calmS.x)
    const targetDim = isDark.value ? Math.min(0.6, props.dim + 0.14) : props.dim
    if (backdropEl) {
      const dimAlpha = targetDim * smooth(0, 0.72, calm)
      backdropEl.style.backgroundColor = `rgba(0, 0, 0, ${dimAlpha.toFixed(3)})`
    }
    if (shadowEl) {
      shadowEl.style.opacity = smooth(0.25, 0.92, calm).toFixed(3)
    }
    if (!content) return

    const sx = dW > 1 ? clamp((curHx * 2) / dW, 0.28, 1.08) : 1
    const sy = dH > 1 ? clamp((curHy * 2) / dH, 0.24, 1.08) : 1
    const dx = curCx - dCx
    const dy = curCy - dCy
    const settled =
      !closingNow &&
      Math.abs(openS.x - 1) < 0.002 &&
      Math.abs(crossS.x - 1) < 0.002 &&
      calm > 0.995 &&
      contentOut > 0.995

    if (settled) {
      content.style.transform = ''
      content.style.opacity = '1'
      content.style.filter = ''
      return
    }

    const blurPx = closingNow ? 4.5 * (1 - contentOut) : 5.5 * (1 - smooth(0.16, 0.92, calm))
    content.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`
    content.style.opacity = clamp(contentOut).toFixed(3)
    content.style.filter = blurPx > 0.12 ? `blur(${blurPx.toFixed(2)}px)` : ''
  }

  // Hide content cleanly on frame 0 before first spring step so it never flashes unblurred
  if (!reduced && content) {
    content.style.opacity = '0'
    content.style.filter = 'blur(5.5px)'
  }

  const finishClose = () => {
    if (gen !== mountGen) return
    isClosing.value = false
    renderedOpen.value = false
    teardownLiquidGlass()
  }

  triggerCloseMotion = () => {
    if (closingNow) return
    closingNow = true
    goal = 0
    isClosing.value = true
    if (reduced) {
      finishClose()
      return
    }
    engine.wake()
    // Safety bound so close ALWAYS completes even if tab backgrounds mid-animation
    if (fallbackCloseTimer) clearTimeout(fallbackCloseTimer)
    fallbackCloseTimer = setTimeout(finishClose, 340)
  }

  const view: GlassView = {
    canvas,
    ctx,
    dirty: true,
    visible: true,
    step: (dt, reducedMotion) => {
      if (reducedMotion || reduced) {
        openS.x = goal
        openS.v = 0
        crossS.x = goal
        crossS.v = 0
        calmS.x = goal
        calmS.v = 0
        contentOut = goal
        if (closingNow) finishClose()
        return false
      }

      const a = stepSpring(
        openS,
        goal,
        closingNow ? { omega: 24, zeta: 1.0 } : { omega: 20, zeta: 0.78 },
        dt
      )
      const b = stepSpring(
        crossS,
        goal,
        closingNow ? { omega: 21, zeta: 0.96 } : { omega: 13.8, zeta: 0.56 },
        dt
      )
      const c = stepSpring(
        calmS,
        goal,
        closingNow ? { omega: 25, zeta: 1.0 } : { omega: 12, zeta: 1.0 },
        dt
      )

      if (closingNow) {
        // Content clears ahead of the shrinking glass (MORPH.closeFade = 0.11s)
        contentOut = Math.max(0, contentOut - dt / 0.1)
      } else {
        contentOut = smooth(0.14, 0.78, clamp(calmS.x))
      }

      if (closingNow && openS.x < 0.03 && calmS.x < 0.04) {
        finishClose()
        return false
      }

      return a || b || c || (closingNow ? contentOut > 0.005 : contentOut < 0.999)
    },
    drawn: () => {
      if (gen === mountGen) {
        glassReady.value = true
      }
    },
    lost: () => {
      if (gen === mountGen) {
        glassReady.value = false
        webglUnavailable.value = true
      }
    },
    lens: (refresh): GlassLens | null => {
      if (refresh || dW < 2 || dH < 2) {
        readGeometry()
      }
      if (dW < 2 || dH < 2) return null

      const dark = isDark.value
      const tintCover = props.tint ?? (dark ? 0.64 : 0.6)
      const tintRgb: Rgb = dark ? [40 / 255, 40 / 255, 44 / 255] : [1, 1, 1]
      const borderRgb: Rgb = [1, 1, 1]
      const borderAlpha = dark ? 0.42 : 0.3
      const outlineAlpha = dark ? 0.17 : 0.06

      const tOpen = Math.max(0, openS.x)
      const tCross = Math.max(0, crossS.x)
      const tCalm = clamp(calmS.x)

      // Determine seed rect (trigger pill if within gooey/launch corridor, else compact liquid seed at dialog center)
      const seedCx = anchor
        ? useGooeyBridge
          ? anchor.cx
          : lerp(dCx, anchor.cx, 0.35)
        : dCx
      const seedCy = anchor
        ? useGooeyBridge
          ? anchor.cy
          : lerp(dCy, anchor.cy, 0.35)
        : dCy
      const seedHx = anchor ? anchor.hx : Math.max(48, dW * 0.24)
      const seedHy = anchor ? anchor.hy : Math.max(22, dH * 0.14)

      // Asynchronous 2-axis liquid expansion: wider axis follows faster openS, other axis bounces on crossS!
      const wideGrow = dW >= dH
      const gx = wideGrow ? tOpen : tCross
      const gy = wideGrow ? tCross : tOpen

      const curCx = lerp(seedCx, dCx, clamp(tOpen, 0, 1.06))
      const curCy = lerp(seedCy, dCy, clamp(tOpen, 0, 1.06))
      const curHx = Math.max(16, lerp(seedHx, dW * 0.5, gx))
      const curHy = Math.max(16, lerp(seedHy, dH * 0.5, gy))

      // Corners stay full pill early in the launch, then settle smoothly into concentric 34px dialog corners
      const pillRad = Math.min(curHx, curHy)
      const cornerBlend = smooth(0.28, 0.96, tCalm)
      const curRadius = lerp(pillRad, Math.min(cornerRadius, pillRad), cornerBlend)

      // Transition continuously from crystal-clear glossy liquid -> 10.25px frosted Apple glass!
      const frostProgress = smooth(0.08, 0.72, tCalm)
      const liveFrost = lerp(dark ? 0.24 : 0.18, tintCover, frostProgress)
      const liveBlur = lerp(2.2, props.blur, frostProgress)
      const liveBlurMix = lerp(0.38, 0.89, frostProgress)

      applyForegroundMotion(curCx, curCy, curHx, curHy)

      // Canvas screen origin
      const boxScreenLeft = dLeft + canvasLeftOff
      const boxScreenTop = dTop + canvasTopOff
      const snapKey = `${Math.round(boxScreenLeft)}|${Math.round(boxScreenTop)}|${canvasW}|${canvasH}|${dark ? 1 : 0}`

      // REAL WebGL2 GOOEY VISCOUS NECK BRIDGE between trigger button & dialog!
      const bridgeWindow =
        useGooeyBridge && anchor
          ? closingNow
            ? smooth(0.06, 0.34, tCalm) * (1 - smooth(0.55, 0.84, tCalm))
            : smooth(0.03, 0.2, tCalm) * (1 - smooth(0.46, 0.76, tCalm))
          : 0
      const hasLiveBridge = bridgeWindow > 0.015 && anchor !== null

      const refractionPayload: NonNullable<GlassLens['refraction']> = {
        shouldPaint: () => snapshotDirty || paintedKey !== snapKey,
        paint: (back) => {
          back.fillStyle = dark ? '#0b0d12' : '#f1f5f9'
          back.fillRect(0, 0, canvasW, canvasH)
          drawDom(back, document.body, {
            origin: { left: boxScreenLeft, top: boxScreenTop },
            region: {
              left: boxScreenLeft - 24,
              top: boxScreenTop - 24,
              right: boxScreenLeft + canvasW + 24,
              bottom: boxScreenTop + canvasH + 24
            },
            skip: (el) => el === host || el.hasAttribute('data-glass-skip'),
            cacheKey: dark ? 'dark' : 'light',
            onStale: () => {
              snapshotDirty = true
              view.repaint = true
              engine.wake()
            }
          })
          snapshotDirty = false
          paintedKey = snapKey
        },
        refract: 1,
        magnify: 0,
        dispersion: hasLiveBridge ? 0.35 : 0,
        blurCenter: 0,
        blurEdge: 0,
        frost: liveFrost,
        blur: liveBlur,
        blurMix: liveBlurMix,
        radial: 0.065
      }

      if (hasLiveBridge && anchor) {
        // Draw Trigger Pill as body + Growing Dialog as melted `blob` joined by viscous `neck`!
        const anchorScale = lerp(0.55, 1.0, bridgeWindow)
        const aHx = Math.max(12, anchor.hx * anchorScale)
        const aHy = Math.max(12, anchor.hy * anchorScale)
        const bodyCx = anchor.cx - boxScreenLeft
        const bodyCy = anchor.cy - boxScreenTop
        const relX = curCx - anchor.cx
        const relY = curCy - anchor.cy
        const neckSoftness = Math.min(48, Math.max(18, Math.min(anchor.hx, curHx) * 0.72)) * bridgeWindow

        return {
          left: canvasLeftOff,
          top: canvasTopOff,
          width: canvasW,
          height: canvasH,
          maxDpr: isAndroid ? 1.25 : 2,
          unit: Math.max(1, (aHy * 2) / 120),
          cx: bodyCx,
          cy: bodyCy,
          hx: aHx,
          hy: aHy,
          radius: Math.min(aHy, anchor.radius),
          bodyX: 0,
          blob: {
            x: relX,
            y: relY,
            hx: curHx,
            hy: curHy,
            r: curRadius,
            k: neckSoftness,
            neck: {
              x: relX * 0.42,
              w: Math.max(38, aHy * 2.4)
            },
            fade: {
              amount: 0.7,
              reach: 0.55
            },
            material: {
              frost: liveFrost,
              blur: liveBlur,
              bendCurve: 12,
              bendDepth: 0.7,
              borderAlpha,
              borderWidth: 0.95,
              color: tintRgb,
              saturation: 1.5,
              borderShade: dark ? 1 : 0.88
            }
          },
          bevel: 44,
          shadow: 0,
          shadowSoftness: 28,
          shadowOffset: 16,
          strength: 0.82,
          color: tintRgb,
          surface,
          edgeClear: 0.22,
          border: borderRgb,
          borderAlpha: borderAlpha * bridgeWindow,
          borderWidth: 0.95,
          outline: { color: [0, 0, 0], alpha: outlineAlpha, width: 0.35 },
          cursorLight: false,
          pointerLight: true,
          screenX: curCx,
          screenY: curCy,
          tune: {
            saturation: 1.5,
            frostEdge: 1.15,
            bendDepth: 0.7,
            bendCurve: 12,
            rim: dark ? 0.95 : 0.72,
            fresnel: dark ? 0.85 : 0.62,
            inner: dark ? 0.65 : 0.45,
            reflection: dark ? 0.58 : 0.44,
            caustic: 0,
            mirror: 0
          },
          refraction: refractionPayload
        }
      }

      // Detached / Settled Dialog Body (full GPU radial-bend frosted Apple Glass)
      return {
        left: canvasLeftOff,
        top: canvasTopOff,
        width: canvasW,
        height: canvasH,
        maxDpr: isAndroid ? 1.25 : 2,
        unit: Math.max(1, (curHy * 2) / 120),
        cx: curCx - boxScreenLeft,
        cy: curCy - boxScreenTop,
        hx: curHx,
        hy: curHy,
        radius: curRadius,
        bodyX: 0,
        bevel: Math.min(50, (curRadius / Math.max(1, (curHy * 2) / 120)) * 1.15),
        shadow: 0,
        shadowSoftness: 32,
        shadowOffset: 20,
        strength: 0.74,
        color: tintRgb,
        surface,
        edgeClear: 0.16,
        border: borderRgb,
        borderAlpha,
        borderWidth: 0.95,
        outline: { color: [0, 0, 0], alpha: outlineAlpha, width: 0.35 },
        cursorLight: false,
        pointerLight: true,
        screenX: curCx,
        screenY: curCy,
        tune: {
          saturation: 1.5,
          frostEdge: 1.15,
          bendDepth: 0.7,
          bendCurve: 12,
          rim: dark ? 0.88 : 0.65,
          fresnel: dark ? 0.78 : 0.55,
          inner: dark ? 0.62 : 0.42,
          reflection: dark ? 0.55 : 0.4,
          caustic: 0,
          mirror: 0
        },
        refraction: refractionPayload
      }
    }
  }

  engine.add(view)
  engine.wake()

  const ro = new ResizeObserver(() => {
    snapshotDirty = true
    view.dirty = true
    view.repaint = true
    engine.wake()
  })
  ro.observe(host)

  cleanupGlass = () => {
    if (fallbackCloseTimer) {
      clearTimeout(fallbackCloseTimer)
      fallbackCloseTimer = null
    }
    triggerCloseMotion = null
    ro.disconnect()
    engine.remove(view)
    glassReady.value = false
  }
}

function teardownLiquidGlass() {
  mountGen++
  if (fallbackCloseTimer) {
    clearTimeout(fallbackCloseTimer)
    fallbackCloseTimer = null
  }
  if (cleanupGlass) {
    cleanupGlass()
    cleanupGlass = null
  }
  triggerCloseMotion = null
  glassReady.value = false
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      isClosing.value = false
      renderedOpen.value = true
      void mountLiquidGlass()
    } else if (
      import.meta.env.MODE === 'test' ||
      prefersReducedMotion() ||
      !triggerCloseMotion ||
      !glassReady.value
    ) {
      isClosing.value = false
      renderedOpen.value = false
      teardownLiquidGlass()
    } else {
      triggerCloseMotion()
    }
  },
  { immediate: true }
)

watch(isDark, () => {
  if (props.open && renderedOpen.value) {
    void mountLiquidGlass()
  }
})

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  teardownLiquidGlass()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="lg-dialog-fallback">
      <div
        v-if="renderedOpen"
        ref="backdropRef"
        :data-testid="testId"
        data-glass-skip=""
        data-glass-backdrop=""
        role="dialog"
        aria-modal="true"
        :aria-label="ariaLabel"
        class="lg-dialog-backdrop fixed inset-0 flex justify-center overflow-hidden px-3 sm:px-6"
        :class="[
          zIndexClass,
          align === 'top' ? 'items-start' : 'items-center',
          { 'pointer-events-none': isClosing }
        ]"
        :style="{
          backgroundColor: glassReady ? 'rgba(0, 0, 0, 0)' : `rgba(0, 0, 0, ${isDark ? Math.min(0.6, dim + 0.14) : dim})`,
          paddingTop: 'max(1rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem))',
          paddingBottom: 'max(1rem, calc(max(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)), var(--cb-ime-bottom, 0px)) + 0.65rem))'
        }"
        @click.self="requestClose"
      >
        <div
          ref="hostRef"
          data-glass-host=""
          data-glass-skip=""
          :data-glass-ready="glassReady ? '' : undefined"
          :data-glass-fallback="webglUnavailable ? '' : undefined"
          :data-glass-tone="isDark ? 'dark' : 'light'"
          :data-glass-surface="isDark ? '#282b34' : '#eef2f7'"
          class="lg-dialog-pane relative flex min-h-0 w-full flex-col"
          :class="[maxWidthClass, maxHeightClass, roundedClass, isDark ? 'is-dark' : 'is-light', panelClass]"
        >
          <!-- Shared WebGL2 Liquid Glass Canvas (live gooey blob+neck & radial-bend refraction!) -->
          <canvas
            ref="canvasRef"
            aria-hidden="true"
            data-lg-dialog-canvas=""
            data-modal-bg-layer="true"
            class="pointer-events-none absolute -z-[1]"
          />

          <!-- Soft Apple two-layer floating elevation shadow underneath the glass -->
          <span
            ref="shadowRef"
            aria-hidden="true"
            data-modal-bg-layer="true"
            class="lg-dialog-shadow pointer-events-none absolute inset-0 -z-[2] rounded-[inherit]"
          />

          <!-- Foreground content rides the morphing liquid droplet & sharpens from blur -> crisp -->
          <div
            ref="contentRef"
            class="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit] will-change-transform"
          >
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* CSS fallback ONLY when WebGL2 is unavailable (zero 1-frame static-box flash before liquid droplet launches!) */
.lg-dialog-pane {
  isolation: isolate;
  background: transparent;
  border-color: transparent;
}

.lg-dialog-pane.is-light[data-glass-fallback] {
  background: rgba(255, 255, 255, 0.8);
  backdrop-filter: blur(22px) saturate(1.5);
  -webkit-backdrop-filter: blur(22px) saturate(1.5);
  border: 1px solid rgba(255, 255, 255, 0.72);
}

.lg-dialog-pane.is-dark[data-glass-fallback] {
  background: rgba(34, 36, 44, 0.8);
  backdrop-filter: blur(22px) saturate(1.5);
  -webkit-backdrop-filter: blur(22px) saturate(1.5);
  border: 1px solid rgba(255, 255, 255, 0.16);
}

.lg-dialog-pane.is-light .lg-dialog-shadow {
  box-shadow:
    0 18px 42px rgba(0, 0, 0, 0.11),
    0 28px 70px rgba(0, 0, 0, 0.16);
}

.lg-dialog-pane.is-dark .lg-dialog-shadow {
  box-shadow:
    0 20px 52px rgba(0, 0, 0, 0.42),
    0 28px 76px rgba(0, 0, 0, 0.52);
}

/* Fallback CSS transition only when WebGL2 is not active */
.lg-dialog-fallback-enter-active:not(:has([data-glass-ready])),
.lg-dialog-fallback-leave-active:not(:has([data-glass-ready])) {
  transition: opacity 0.18s ease-out;
}
.lg-dialog-fallback-enter-from:not(:has([data-glass-ready])),
.lg-dialog-fallback-leave-to:not(:has([data-glass-ready])) {
  opacity: 0;
}
</style>
