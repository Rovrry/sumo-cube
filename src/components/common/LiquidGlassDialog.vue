<script setup lang="ts">
/**
 * LiquidGlassDialog — Vue 3 port of bilalgursen/liquid-glass `GlassDialog` (MIT).
 *
 * Renders a floating Apple HIG concentric-corner frosted glass pane over the real page DOM using the
 * shared singleton WebGL2 engine (`src/lib/liquid-glass/engine.ts`) + `dom-snapshot.ts`:
 * - Live real-DOM backdrop capture behind the pane (with `data-glass-skip` so the dim never taints the refraction)
 * - Exact GlassDialog / GlassCard optics: 10.25px GPU Gaussian frost, 89% frostMix (11% crisp rim refraction),
 *   1.5x vivid saturation, 0.065 radial rim bending (`bendDepth: 0.7`, `bendCurve: 12`)
 * - Exact GlassDialog spring rise (`0.92 -> 1.0` with omega=16, zeta=0.6 micro-overshoot) and fast 150ms sink (`1.0 -> 0.97`)
 * - Zero extra WebGL2 contexts, zero GPU frames at rest, graceful CSS frosted fallback when WebGL2 is unavailable
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useSettingStore } from '@/stores/settingStore'
import { isAndroidNative } from '@/utils/mobileEnv'
import type { GlassEngine, GlassLens, GlassView, Rgb } from '@/lib/liquid-glass/engine'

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
const canvasRef = ref<HTMLCanvasElement | null>(null)
const glassReady = ref(false)

let cleanupGlass: (() => void) | null = null
let mountGen = 0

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

async function mountLiquidGlass() {
  teardownLiquidGlass()
  if (!props.open) return
  if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return

  const gen = ++mountGen
  await nextTick()
  const host = hostRef.value
  const canvas = canvasRef.value
  if (gen !== mountGen || !host || !canvas || !props.open) return

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const [engineMod, snapMod] = await Promise.all([
    import('@/lib/liquid-glass/engine'),
    import('@/lib/liquid-glass/dom-snapshot')
  ])
  if (gen !== mountGen || !host.isConnected || !canvas.isConnected || !props.open) return

  const engine: GlassEngine | null = engineMod.getGlassEngine()
  if (!engine) return

  const { drawDom } = snapMod
  const { surfaceColorOf } = engineMod
  const isAndroid = isAndroidNative()

  let w = 0
  let h = 0
  let cornerRadius = 32
  let surface: Rgb = isDark.value ? [0.07, 0.08, 0.11] : [0.96, 0.97, 0.99]
  let snapshotDirty = true
  let paintedKey = ''

  const pad = 10

  const readGeometry = () => {
    const bw = host.offsetWidth
    const bh = host.offsetHeight
    if (bw > 1 && bh > 1) {
      w = bw
      h = bh
    }
    const rawRad = parseFloat(getComputedStyle(host).borderTopLeftRadius)
    if (Number.isFinite(rawRad) && rawRad > 0) {
      cornerRadius = Math.min(rawRad, w * 0.5, h * 0.5)
    }
    const s = engine.resolveColor(surfaceColorOf(document.body))
    surface = [s[0], s[1], s[2]]
  }

  const view: GlassView = {
    canvas,
    ctx,
    dirty: true,
    visible: true,
    step: () => false,
    drawn: () => {
      if (gen === mountGen) {
        glassReady.value = true
      }
    },
    lost: () => {
      if (gen === mountGen) {
        glassReady.value = false
      }
    },
    lens: (refresh): GlassLens | null => {
      if (refresh || w < 2 || h < 2) {
        readGeometry()
      }
      if (w < 2 || h < 2) return null

      const dark = isDark.value
      const tintCover = props.tint ?? (dark ? 0.64 : 0.6)
      const tintRgb: Rgb = dark ? [40 / 255, 40 / 255, 44 / 255] : [1, 1, 1]
      const borderRgb: Rgb = [1, 1, 1]
      const borderAlpha = dark ? 0.42 : 0.3
      const outlineAlpha = dark ? 0.17 : 0.06
      const rect = host.getBoundingClientRect()
      const cxScreen = rect.left + rect.width * 0.5
      const cyScreen = rect.top + rect.height * 0.5
      const snapKey = `${Math.round(cxScreen)}|${Math.round(cyScreen)}|${w}|${h}|${dark ? 1 : 0}`

      return {
        left: -pad,
        top: -pad,
        width: w + pad * 2,
        height: h + pad * 2,
        maxDpr: isAndroid ? 1.25 : 2,
        unit: Math.max(1, h / 120),
        cx: pad + w * 0.5,
        cy: pad + h * 0.5,
        hx: w * 0.5,
        hy: h * 0.5,
        radius: cornerRadius,
        bodyX: 0,
        bevel: Math.min(50, (cornerRadius / Math.max(1, h / 120)) * 1.15),
        shadow: 0,
        shadowSoftness: 32,
        shadowOffset: 20,
        strength: 0.72,
        color: tintRgb,
        surface,
        edgeClear: 0.16,
        border: borderRgb,
        borderAlpha,
        borderWidth: 0.95,
        outline: { color: [0, 0, 0], alpha: outlineAlpha, width: 0.35 },
        cursorLight: false,
        pointerLight: true,
        screenX: cxScreen,
        screenY: cyScreen,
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
        refraction: {
          shouldPaint: () => snapshotDirty || paintedKey !== snapKey,
          paint: (back) => {
            const boxLeft = cxScreen - w * 0.5 - pad
            const boxTop = cyScreen - h * 0.5 - pad
            back.fillStyle = dark ? '#0b0d12' : '#f1f5f9'
            back.fillRect(0, 0, w + pad * 2, h + pad * 2)
            drawDom(back, document.body, {
              origin: { left: boxLeft, top: boxTop },
              region: {
                left: boxLeft - 24,
                top: boxTop - 24,
                right: boxLeft + w + pad * 2 + 24,
                bottom: boxTop + h + pad * 2 + 24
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
          dispersion: 0,
          blurCenter: 0,
          blurEdge: 0,
          frost: tintCover,
          blur: props.blur,
          blurMix: 0.89,
          radial: 0.065
        }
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

  // Refresh backdrop cleanly once spring settle finishes (~240ms) so refraction matches final resting position
  const settleTimer = window.setTimeout(() => {
    if (gen !== mountGen) return
    snapshotDirty = true
    view.dirty = true
    view.repaint = true
    engine.wake()
  }, 240)

  cleanupGlass = () => {
    window.clearTimeout(settleTimer)
    ro.disconnect()
    engine.remove(view)
    glassReady.value = false
  }
}

function teardownLiquidGlass() {
  mountGen++
  if (cleanupGlass) {
    cleanupGlass()
    cleanupGlass = null
  }
  glassReady.value = false
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      void mountLiquidGlass()
    } else {
      teardownLiquidGlass()
    }
  },
  { immediate: true }
)

watch(isDark, () => {
  if (props.open) {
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
    <Transition name="lg-dialog">
      <div
        v-if="open"
        :data-testid="testId"
        data-glass-skip=""
        role="dialog"
        aria-modal="true"
        :aria-label="ariaLabel"
        class="lg-dialog-backdrop fixed inset-0 flex justify-center overflow-hidden px-3 sm:px-6"
        :class="[zIndexClass, align === 'top' ? 'items-start' : 'items-center']"
        :style="{
          backgroundColor: `rgba(0, 0, 0, ${isDark ? Math.min(0.6, dim + 0.14) : dim})`,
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
          :data-glass-tone="isDark ? 'dark' : 'light'"
          class="lg-dialog-pane relative flex min-h-0 w-full flex-col"
          :class="[maxWidthClass, maxHeightClass, roundedClass, isDark ? 'is-dark' : 'is-light', panelClass]"
        >
          <!-- Shared WebGL2 Liquid Glass Canvas (drawn behind content; bends the real page DOM underneath!) -->
          <canvas
            ref="canvasRef"
            aria-hidden="true"
            data-modal-bg-layer="true"
            class="pointer-events-none absolute -z-[1]"
          />

          <!-- Soft Apple two-layer floating elevation shadow underneath the glass -->
          <span
            aria-hidden="true"
            data-modal-bg-layer="true"
            class="lg-dialog-shadow pointer-events-none absolute inset-0 -z-[2] rounded-[inherit]"
          />

          <!-- Foreground content clipped cleanly to concentric corners -->
          <div class="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Fallback CSS Frosted Glass until frame 1 of WebGL2 renders (or when WebGL2 is unavailable) */
.lg-dialog-pane {
  isolation: isolate;
  transition: background-color 0.18s ease;
}

.lg-dialog-pane.is-light:not([data-glass-ready]) {
  background: rgba(255, 255, 255, 0.8);
  backdrop-filter: blur(22px) saturate(1.5);
  -webkit-backdrop-filter: blur(22px) saturate(1.5);
  border: 1px solid rgba(255, 255, 255, 0.72);
}

.lg-dialog-pane.is-dark:not([data-glass-ready]) {
  background: rgba(34, 36, 44, 0.8);
  backdrop-filter: blur(22px) saturate(1.5);
  -webkit-backdrop-filter: blur(22px) saturate(1.5);
  border: 1px solid rgba(255, 255, 255, 0.16);
}

/* Once WebGL2 glass draws frame 1, drop CSS fill/border so real refracted glass shines through cleanly */
.lg-dialog-pane[data-glass-ready] {
  background: transparent;
  border-color: transparent;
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

/* Exact bilalgursen/liquid-glass GlassDialog Motion:
   - Enter: opacity 200ms ease-out + scale 0.92 -> 1.0 on sampled spring (omega 16, zeta 0.6, 560ms)
   - Leave: opacity + scale 1.0 -> 0.97 in 150ms cubic-bezier(0.23, 1, 0.32, 1) */
.lg-dialog-enter-active {
  transition: opacity 0.2s ease-out;
}
.lg-dialog-leave-active {
  transition: opacity 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}
.lg-dialog-enter-from,
.lg-dialog-leave-to {
  opacity: 0;
}

.lg-dialog-enter-active .lg-dialog-pane {
  transition:
    opacity 0.2s ease-out,
    transform 0.56s linear(
      0,
      0.094,
      0.303,
      0.54,
      0.752,
      0.914,
      1.02,
      1.076,
      1.094,
      1.089,
      1.07,
      1.048,
      1.027,
      1.011,
      1,
      0.993,
      0.991,
      0.991,
      0.993,
      0.995,
      1
    );
}
.lg-dialog-enter-from .lg-dialog-pane {
  opacity: 0;
  transform: scale(0.92);
}

.lg-dialog-leave-active .lg-dialog-pane {
  transition:
    opacity 0.15s cubic-bezier(0.23, 1, 0.32, 1),
    transform 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}
.lg-dialog-leave-to .lg-dialog-pane {
  opacity: 0;
  transform: scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  .lg-dialog-enter-from .lg-dialog-pane,
  .lg-dialog-leave-to .lg-dialog-pane {
    transform: scale(1);
  }
}
</style>
