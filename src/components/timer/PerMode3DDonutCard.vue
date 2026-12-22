<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Layers } from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import { playWheelTickSound } from '@/core/petSoundEngine'
import { useSettingStore } from '@/stores/settingStore'
import { isAndroidNative, triggerMobileHaptic } from '@/utils/mobileEnv'
import type { CubeMode } from '@/types/domain'

export type BreakdownMetric = 'count' | 'mean' | 'best'

export interface PerModeRowItem {
  mode: CubeMode
  label: string
  color: string
  count: number
  percent: number
  bestText: string
  meanText: string
  metricValue: number
  metricDisplay: string
}

const props = withDefaults(
  defineProps<{
    rows: PerModeRowItem[]
    totalSolves: number
    metric: BreakdownMetric
    isEn: boolean
    glassEnabled?: boolean
  }>(),
  {
    glassEnabled: true
  }
)

const emit = defineEmits<{
  'update:metric': [value: BreakdownMetric]
}>()

const settings = useSettingStore()
const isDark = computed(() => settings.themeMode === 'dark')

// View mode: '3d' (extruded isometric donut) vs 'flat' (clean 2D segmented ring)
const viewStyle = ref<'3d' | 'flat'>('3d')
const lockedMode = ref<CubeMode | null>(null)
const hoveredMode = ref<CubeMode | null>(null)

const focusedMode = computed<CubeMode | null>(() => hoveredMode.value ?? lockedMode.value)
const focusedRow = computed<PerModeRowItem | null>(() => {
  const m = focusedMode.value
  if (!m) return null
  return props.rows.find((r) => r.mode === m) ?? null
})

// Center Hero Readout (animates cleanly when switching slice / metric)
const centerHeadline = computed(() => {
  const row = focusedRow.value
  if (row) {
    if (props.metric === 'count') return `${row.count}`
    if (props.metric === 'mean') return row.meanText === '--' ? '--' : `${row.meanText}s`
    return row.bestText === '--' ? '--' : `${row.bestText}s`
  }
  return `${props.totalSolves}`
})

const centerSubline = computed(() => {
  const row = focusedRow.value
  if (row) {
    if (props.metric === 'count') {
      return `${row.label} · ${row.percent}%`
    }
    return `${row.label} · ${row.count} ${props.isEn ? 'solves' : '次'}`
  }
  return props.isEn ? 'All Modes' : '全阶累计'
})

// Rich, harmonious palette per cube mode (vibrant cobalt / vivid amber-orange / emerald-violet)
const MODE_3D_COLORS: Record<CubeMode, { top: string; side: string }> = {
  '3x3': { top: '#3B6EF6', side: '#2349BA' },
  '2x2': { top: '#F59E0B', side: '#B46906' },
  '4x4': { top: '#10B981', side: '#0A7D56' }
}

interface SegmentGeom {
  mode: CubeMode
  startAngle: number
  endAngle: number
  midAngle: number
  topRgb: [number, number, number]
  sideRgb: [number, number, number]
  isEmptyPlaceholder: boolean
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const r = Math.round(lerp(a[0], b[0], t))
  const g = Math.round(lerp(a[1], b[1], t))
  const bl = Math.round(lerp(a[2], b[2], t))
  return `rgb(${r}, ${g}, ${bl})`
}

// Compute proportional angular spans (with graceful equal 3-slice placeholder when total === 0)
const segments = computed<SegmentGeom[]>(() => {
  const activeRows = props.rows.filter((r) => r.metricValue > 0)
  const total = activeRows.reduce((acc, r) => acc + r.metricValue, 0)
  const gapRad = activeRows.length <= 1 && total > 0 ? 0.04 : 0.09

  if (total <= 0) {
    // Sculptural 3-slice matte placeholder ring when no solves yet
    const span = (Math.PI * 2) / 3
    return props.rows.map((r, i) => {
      const start = -Math.PI / 2 + i * span + gapRad / 2
      const end = -Math.PI / 2 + (i + 1) * span - gapRad / 2
      const pal = MODE_3D_COLORS[r.mode]
      return {
        mode: r.mode,
        startAngle: start,
        endAngle: end,
        midAngle: (start + end) / 2,
        topRgb: hexToRgb(pal.top),
        sideRgb: hexToRgb(pal.side),
        isEmptyPlaceholder: true
      }
    })
  }

  const usable = Math.PI * 2 - gapRad * activeRows.length
  let cursor = -Math.PI / 2 + gapRad / 2
  return activeRows.map((r) => {
    const rawSpan = (r.metricValue / total) * usable
    const span = Math.max(0.16, rawSpan)
    const start = cursor
    const end = cursor + span
    cursor = end + gapRad
    const pal = MODE_3D_COLORS[r.mode]
    return {
      mode: r.mode,
      startAngle: start,
      endAngle: end,
      midAngle: (start + end) / 2,
      topRgb: hexToRgb(pal.top),
      sideRgb: hexToRgb(pal.side),
      isEmptyPlaceholder: false
    }
  })
})

// Spring-driven 60fps 3D extrusion / tilt / focus spotlight canvas renderer
const canvasRef = ref<HTMLCanvasElement | null>(null)
const STAGE_W = 290
const STAGE_H = 198

let morph3D = viewStyle.value === '3d' ? 1 : 0 // 0 = Flat, 1 = 3D Extruded
let morph3DVel = 0
let spinOffset = 0
let spinVel = 0

const sliceLift: Record<CubeMode, number> = { '2x2': 0, '3x3': 0, '4x4': 0 }
const sliceDim: Record<CubeMode, number> = { '2x2': 0, '3x3': 0, '4x4': 0 }

let rafId: number | null = null
let lastTs = 0

function traceRoundedRingArc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAng: number,
  endAng: number,
  cornerPx: number
): void {
  const span = endAng - startAng
  if (span <= 0.02) return
  const thickness = outerR - innerR
  const cr = Math.min(cornerPx, thickness * 0.42, (span * innerR) * 0.36)
  const dOuter = cr / outerR
  const dInner = cr / innerR

  const a1 = startAng
  const a2 = endAng

  // Start on outer arc just after start corner
  ctx.beginPath()
  ctx.arc(cx, cy, outerR, a1 + dOuter, a2 - dOuter, false)

  // Outer-end rounded corner -> radial end edge
  const ox2 = cx + Math.cos(a2) * outerR
  const oy2 = cy + Math.sin(a2) * outerR
  const ex2 = cx + Math.cos(a2) * (outerR - cr)
  const ey2 = cy + Math.sin(a2) * (outerR - cr)
  ctx.quadraticCurveTo(ox2, oy2, ex2, ey2)

  // Radial inward edge at endAng
  const ix2 = cx + Math.cos(a2) * (innerR + cr)
  const iy2 = cy + Math.sin(a2) * (innerR + cr)
  ctx.lineTo(ix2, iy2)

  // Inner-end rounded corner -> inner arc back to start
  const icx2 = cx + Math.cos(a2) * innerR
  const icy2 = cy + Math.sin(a2) * innerR
  const ia2x = cx + Math.cos(a2 - dInner) * innerR
  const ia2y = cy + Math.sin(a2 - dInner) * innerR
  ctx.quadraticCurveTo(icx2, icy2, ia2x, ia2y)

  ctx.arc(cx, cy, innerR, a2 - dInner, a1 + dInner, true)

  // Inner-start rounded corner -> radial outward edge at startAng
  const icx1 = cx + Math.cos(a1) * innerR
  const icy1 = cy + Math.sin(a1) * innerR
  const sx1 = cx + Math.cos(a1) * (innerR + cr)
  const sy1 = cy + Math.sin(a1) * (innerR + cr)
  ctx.quadraticCurveTo(icx1, icy1, sx1, sy1)

  const ox1Inner = cx + Math.cos(a1) * (outerR - cr)
  const oy1Inner = cy + Math.sin(a1) * (outerR - cr)
  ctx.lineTo(ox1Inner, oy1Inner)

  // Outer-start rounded corner closing smoothly back to outer arc
  const ox1 = cx + Math.cos(a1) * outerR
  const oy1 = cy + Math.sin(a1) * outerR
  const oa1x = cx + Math.cos(a1 + dOuter) * outerR
  const oa1y = cy + Math.sin(a1 + dOuter) * outerR
  ctx.quadraticCurveTo(ox1, oy1, oa1x, oa1y)
  ctx.closePath()
}

function renderFrame(): void {
  const canvas = canvasRef.value
  if (!canvas) return
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    return
  }
  if (!ctx) return

  const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
  const targetW = Math.round(STAGE_W * dpr)
  const targetH = Math.round(STAGE_H * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, STAGE_W, STAGE_H)

  const m3 = Math.max(0, Math.min(1.15, morph3D))
  const m3Clamped = Math.max(0, Math.min(1, morph3D))
  const scaleY = lerp(1, 0.62, m3Clamped)
  const extrudePx = 17 * m3Clamped
  const cx = STAGE_W / 2
  const cy = STAGE_H / 2 - extrudePx * 0.28
  const outerR = lerp(74, 88, m3Clamped)
  const innerR = lerp(49, 58, m3Clamped)
  const cornerR = 6.5

  const mutedTop: [number, number, number] = isDark.value ? [48, 53, 66] : [229, 232, 238]
  const mutedSide: [number, number, number] = isDark.value ? [30, 34, 44] : [201, 206, 215]

  // Sort segments back-to-front by their screen Y midpoint so front slices cleanly occlude rear slices in 3D
  const ordered = [...segments.value].sort(
    (a, b) => Math.sin(a.midAngle + spinOffset) - Math.sin(b.midAngle + spinOffset)
  )

  const layers = m3Clamped > 0.03 ? 14 : 0

  for (const seg of ordered) {
    const lift = sliceLift[seg.mode]
    const dim = seg.isEmptyPlaceholder ? Math.max(0, 1 - lift) : sliceDim[seg.mode]
    const a1 = seg.startAngle + spinOffset
    const a2 = seg.endAngle + spinOffset
    const mid = seg.midAngle + spinOffset

    const explode = lift * 5.2
    const ox = Math.cos(mid) * explode
    const oy = Math.sin(mid) * explode * scaleY
    const liftY = -lift * (4.5 + 5.5 * m3Clamped)

    const topColor = mixRgb(seg.topRgb, mutedTop, dim)
    const sideBaseRgb: [number, number, number] = [
      Math.round(lerp(seg.sideRgb[0], mutedSide[0], dim)),
      Math.round(lerp(seg.sideRgb[1], mutedSide[1], dim)),
      Math.round(lerp(seg.sideRgb[2], mutedSide[2], dim))
    ]
    const sideBottomRgb: [number, number, number] = [
      Math.max(0, sideBaseRgb[0] - 18),
      Math.max(0, sideBaseRgb[1] - 18),
      Math.max(0, sideBaseRgb[2] - 18)
    ]

    // 1) Soft grounded ambient shadow beneath each extruded block
    if (m3Clamped > 0.05 || lift > 0.05) {
      ctx.save()
      ctx.translate(cx + ox, cy + oy + extrudePx + 5 + lift * 2.5)
      ctx.scale(1, scaleY)
      traceRoundedRingArc(ctx, 0, 0, innerR + 1, outerR + 1, a1, a2, cornerR)
      ctx.fillStyle = isDark.value
        ? `rgba(0, 0, 0, ${(0.28 * m3Clamped + 0.14 * lift).toFixed(3)})`
        : `rgba(15, 23, 42, ${(0.075 * m3Clamped + 0.06 * lift).toFixed(3)})`
      ctx.fill()
      ctx.restore()
    }

    // 2) Smooth 3D vertical extrusion side wall stack (bottom -> top)
    for (let k = layers; k >= 1; k--) {
      const frac = k / layers // 1 = bottom, 0 = top
      const dy = extrudePx * frac + liftY
      ctx.save()
      ctx.translate(cx + ox, cy + oy + dy)
      ctx.scale(1, scaleY)
      traceRoundedRingArc(ctx, 0, 0, innerR, outerR, a1, a2, cornerR)
      ctx.fillStyle = mixRgb(sideBaseRgb, sideBottomRgb, frac * 0.85)
      ctx.fill()
      ctx.restore()
    }

    // 3) Luminous crisp top surface face with delicate top specular bevel
    ctx.save()
    ctx.translate(cx + ox, cy + oy + liftY)
    ctx.scale(1, scaleY)
    traceRoundedRingArc(ctx, 0, 0, innerR, outerR, a1, a2, cornerR)
    ctx.fillStyle = topColor
    ctx.fill()

    // Subtle glossy rim highlight along top face
    const rimGrad = ctx.createLinearGradient(0, -outerR, 0, outerR)
    rimGrad.addColorStop(0, `rgba(255, 255, 255, ${(isDark.value ? 0.16 : 0.28) * (1 - dim * 0.55)})`)
    rimGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0)')
    rimGrad.addColorStop(1, `rgba(0, 0, 0, ${(isDark.value ? 0.12 : 0.04) * m3})`)
    ctx.fillStyle = rimGrad
    ctx.fill()
    ctx.restore()
  }
}

function wakeLoop(): void {
  if (rafId !== null || typeof requestAnimationFrame === 'undefined') {
    if (typeof requestAnimationFrame === 'undefined') renderFrame()
    return
  }
  lastTs = typeof performance !== 'undefined' ? performance.now() : Date.now()
  rafId = requestAnimationFrame(stepAnim)
}

function stepAnim(now: number): void {
  const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000))
  lastTs = now
  let keepRunning = false

  // 1) 3D <-> Flat morph spring
  const target3D = viewStyle.value === '3d' ? 1 : 0
  const f3 = (target3D - morph3D) * 210 - morph3DVel * 20
  morph3DVel += f3 * dt
  morph3D += morph3DVel * dt
  if (Math.abs(target3D - morph3D) > 0.001 || Math.abs(morph3DVel) > 0.003) {
    keepRunning = true
  } else {
    morph3D = target3D
    morph3DVel = 0
  }

  // 2) Graceful spin settle when switching 3D <-> Flat
  const sf = (0 - spinOffset) * 140 - spinVel * 17
  spinVel += sf * dt
  spinOffset += spinVel * dt
  if (Math.abs(spinOffset) > 0.001 || Math.abs(spinVel) > 0.003) {
    keepRunning = true
  } else {
    spinOffset = 0
    spinVel = 0
  }

  // 3) Per-slice spotlight lift & muted-gray dim interpolation
  const focus = focusedMode.value
  const rate = 1 - Math.exp(-15 * dt)
  for (const mode of ['2x2', '3x3', '4x4'] as CubeMode[]) {
    const goalLift = focus === mode ? 1 : 0
    const goalDim = focus !== null && focus !== mode ? 1 : 0
    sliceLift[mode] += (goalLift - sliceLift[mode]) * rate
    sliceDim[mode] += (goalDim - sliceDim[mode]) * rate
    if (Math.abs(goalLift - sliceLift[mode]) > 0.004 || Math.abs(goalDim - sliceDim[mode]) > 0.004) {
      keepRunning = true
    } else {
      sliceLift[mode] = goalLift
      sliceDim[mode] = goalDim
    }
  }

  renderFrame()

  if (keepRunning) {
    rafId = requestAnimationFrame(stepAnim)
  } else {
    rafId = null
  }
}

function hitTestMode(clientX: number, clientY: number): CubeMode | null {
  const canvas = canvasRef.value
  if (!canvas) return null
  const rect = canvas.getBoundingClientRect()
  if (rect.width < 10 || rect.height < 10) return null

  const x = ((clientX - rect.left) / rect.width) * STAGE_W
  const y = ((clientY - rect.top) / rect.height) * STAGE_H

  const m3Clamped = Math.max(0, Math.min(1, morph3D))
  const scaleY = lerp(1, 0.62, m3Clamped)
  const extrudePx = 17 * m3Clamped
  const cx = STAGE_W / 2
  const cy = STAGE_H / 2 - extrudePx * 0.28
  const outerR = lerp(74, 88, m3Clamped) + 8
  const innerR = lerp(49, 58, m3Clamped) - 6

  // Check top face first, then slight downward offset for 3D side wall clicks
  for (const yOff of [0, extrudePx * 0.65]) {
    const dx = x - cx
    const dy = (y - (cy + yOff)) / scaleY
    const r = Math.hypot(dx, dy)
    if (r < innerR || r > outerR) continue

    let ang = Math.atan2(dy, dx) - spinOffset
    // Normalize into [-PI/2, 3*PI/2) matching segment construction
    while (ang < -Math.PI / 2) ang += Math.PI * 2
    while (ang >= (Math.PI * 3) / 2) ang -= Math.PI * 2

    for (const seg of segments.value) {
      if (ang >= seg.startAngle - 0.04 && ang <= seg.endAngle + 0.04) {
        return seg.mode
      }
    }
  }
  return null
}

function toggleModeSelection(mode: CubeMode): void {
  const row = props.rows.find((r) => r.mode === mode)
  if (!row || (props.totalSolves > 0 && row.metricValue <= 0)) return
  lockedMode.value = lockedMode.value === mode ? null : mode
  if (isAndroidNative()) {
    void triggerMobileHaptic('light')
  }
  playWheelTickSound()
  wakeLoop()
}

function setViewStyle(next: '3d' | 'flat'): void {
  if (viewStyle.value === next) return
  viewStyle.value = next
  // Crisp subtle swirl impulse just like Frames #1 -> #3 in the reference video!
  spinOffset = next === '3d' ? -0.45 : 0.45
  if (isAndroidNative()) {
    void triggerMobileHaptic('light')
  }
  wakeLoop()
}

function onCanvasPointerMove(e: PointerEvent): void {
  if (e.pointerType === 'touch') return
  const hit = hitTestMode(e.clientX, e.clientY)
  if (hit !== hoveredMode.value) {
    hoveredMode.value = hit
    wakeLoop()
  }
}

function onCanvasPointerLeave(): void {
  if (hoveredMode.value !== null) {
    hoveredMode.value = null
    wakeLoop()
  }
}

function onCanvasClick(e: MouseEvent): void {
  const hit = hitTestMode(e.clientX, e.clientY)
  if (hit) {
    toggleModeSelection(hit)
  } else if (lockedMode.value !== null) {
    lockedMode.value = null
    wakeLoop()
  }
}

watch(
  [() => props.rows, () => props.metric, isDark],
  () => {
    wakeLoop()
  },
  { deep: true }
)

onMounted(() => {
  renderFrame()
})

onBeforeUnmount(() => {
  if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = null
  }
})
</script>

<template>
  <section data-testid="stats-per-mode-card" class="cb-glass-panel rounded-2xl p-4 sm:p-5">
    <!-- Top Header: Title + 3D/Flat Toggle + Metric Switcher -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Layers class="h-4 w-4 text-sky-400" />
        <h3 class="text-sm font-semibold" style="color: var(--text-primary)">
          {{ isEn ? 'Per-Mode Training' : '各阶数训练统计' }}
        </h3>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <!-- Metric Switcher (次数 / 均速 / 最佳) -->
        <div
          role="radiogroup"
          aria-orientation="horizontal"
          data-glass-host=""
          class="cb-segmented flex items-center gap-0.5"
          style="--cb-segmented-inactive-color: var(--text-muted)"
        >
          <GlassLens :value="metric" orientation="horizontal" :disabled="!glassEnabled" />
          <button
            v-for="m in [
              { id: 'count', zh: '次数', en: 'Count' },
              { id: 'mean', zh: '均速', en: 'Mean' },
              { id: 'best', zh: '最佳', en: 'Best' }
            ] as const"
            :key="m.id"
            type="button"
            role="radio"
            :aria-checked="metric === m.id"
            class="relative cursor-pointer select-none rounded-[7px] px-2 py-0.5 text-[11px] font-medium transition-colors"
            :style="metric === m.id ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
            @click="emit('update:metric', m.id)"
          >
            <span
              v-if="metric === m.id"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
            />
            <span class="relative z-20">{{ isEn ? m.en : m.zh }}</span>
          </button>
        </div>

        <!-- 3D | Flat View Mode Switcher (Matches Reference Video Top-Right Toggle!) -->
        <div
          role="radiogroup"
          aria-orientation="horizontal"
          data-glass-host=""
          class="cb-segmented flex items-center gap-0.5"
          style="--cb-segmented-inactive-color: var(--text-muted)"
        >
          <GlassLens :value="viewStyle" orientation="horizontal" :disabled="!glassEnabled" />
          <button
            v-for="v in [
              { id: '3d', label: '3D' },
              { id: 'flat', label: isEn ? 'Flat' : '平面' }
            ] as const"
            :key="v.id"
            type="button"
            role="radio"
            :aria-checked="viewStyle === v.id"
            :data-testid="`per-mode-view-${v.id}`"
            class="relative cursor-pointer select-none rounded-[7px] px-2 py-0.5 text-[11px] font-semibold transition-colors"
            :style="viewStyle === v.id ? { color: 'var(--text-primary)' } : { color: 'var(--text-muted)' }"
            @click="setViewStyle(v.id)"
          >
            <span
              v-if="viewStyle === v.id"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
            />
            <span class="relative z-20">{{ v.label }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Centered 3D Extruded / Flat Interactive Donut Stage -->
    <div class="relative mx-auto mt-2 flex h-[198px] w-full max-w-[290px] items-center justify-center">
      <canvas
        ref="canvasRef"
        data-testid="per-mode-3d-canvas"
        class="h-full w-full cursor-pointer select-none"
        @pointermove="onCanvasPointerMove"
        @pointerleave="onCanvasPointerLeave"
        @click="onCanvasClick"
      />

      <!-- Floating Center Readout (Matches the bold centered "$359" / "$61" inside the ring!) -->
      <div
        class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center transition-transform duration-200"
        :style="{ transform: viewStyle === '3d' ? 'translateY(-7px)' : 'translateY(0)' }"
      >
        <div
          data-testid="per-mode-center-value"
          class="font-mono text-[28px] font-bold leading-none tracking-tight tabular-nums"
          style="color: var(--text-primary)"
        >
          {{ centerHeadline }}
        </div>
        <div class="mt-1 text-[11px] font-medium tabular-nums" style="color: var(--text-muted)">
          {{ centerSubline }}
        </div>
      </div>
    </div>

    <!-- Compact Interactive Legend Pills (Spotlight highlight matching reference video!) -->
    <div class="mt-2 flex flex-wrap items-center justify-center gap-1.5">
      <button
        v-for="row in rows"
        :key="row.mode"
        type="button"
        :data-testid="`per-mode-legend-${row.mode}`"
        :data-focused="focusedMode === row.mode ? 'true' : 'false'"
        class="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all duration-200 active:scale-95"
        :style="
          focusedMode === row.mode
            ? {
                background: 'var(--bg-surface-muted)',
                color: 'var(--text-primary)',
                fontWeight: 600,
                boxShadow: 'inset 0 0 0 1px var(--border-strong)'
              }
            : {
                background: 'transparent',
                color: focusedMode !== null ? 'var(--text-muted)' : 'var(--text-secondary)',
                opacity: focusedMode !== null ? 0.55 : 1
              }
        "
        @pointerenter="hoveredMode = row.mode; wakeLoop()"
        @pointerleave="hoveredMode = null; wakeLoop()"
        @click="toggleModeSelection(row.mode)"
      >
        <span
          class="h-2 w-2 shrink-0 rounded-full transition-colors duration-200"
          :style="{
            backgroundColor:
              focusedMode !== null && focusedMode !== row.mode
                ? 'var(--text-muted)'
                : MODE_3D_COLORS[row.mode].top
          }"
        />
        <span>{{ row.label }}</span>
        <span class="font-mono text-[11px] tabular-nums opacity-80">{{ row.percent }}%</span>
      </button>
    </div>

    <!-- Focused Mode Micro Telemetry Strip (shows Best & Mean cleanly when inspecting a slice) -->
    <div
      class="mt-3 flex flex-wrap items-center justify-center gap-3 border-t pt-2.5 font-mono text-[11px] tabular-nums"
      style="border-color: var(--border-subtle); color: var(--text-muted)"
    >
      <template v-if="focusedRow">
        <span style="color: var(--text-primary)">{{ focusedRow.label }}</span>
        <span>{{ isEn ? 'Solves' : '次数' }} {{ focusedRow.count }}</span>
        <span>{{ isEn ? 'Mean' : '均速' }} {{ focusedRow.meanText }}</span>
        <span>{{ isEn ? 'Best' : '最佳' }} {{ focusedRow.bestText }}</span>
      </template>
      <template v-else>
        <span v-for="row in rows" :key="`meta-${row.mode}`" class="inline-flex items-center gap-1">
          <span class="h-1.5 w-1.5 rounded-full" :style="{ backgroundColor: MODE_3D_COLORS[row.mode].top }" />
          <span>{{ row.mode }}: {{ row.bestText }}</span>
        </span>
      </template>
    </div>
  </section>
</template>
