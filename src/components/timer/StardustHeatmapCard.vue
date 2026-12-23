<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BarChart3, Sparkles } from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import { isAndroidNative } from '@/utils/mobileEnv'

export interface HeatmapMatrixCell {
  key: string
  row: number
  col: number
  level: 0 | 1 | 2 | 3 | 4
  rawScore: number
  count: number
  dayLabel: string
  hourLabel: string
  metricLabel: string
  title: string
}

const props = withDefaults(
  defineProps<{
    rows: HeatmapMatrixCell[][]
    cols: number
    ticks: string[]
    metric: 'count' | 'mean' | 'best'
    glassEnabled?: boolean
    isEn?: boolean
    /** Changes whenever filters/data change to re-trigger the stardust sweep */
    revealKey?: string
  }>(),
  {
    glassEnabled: true,
    isEn: false,
    revealKey: ''
  }
)

const emit = defineEmits<{
  'update:metric': [value: 'count' | 'mean' | 'best']
}>()

interface DustParticle {
  // Normalized grid coordinates (0..1)
  tx: number
  ty: number
  sx: number
  sy: number
  colNorm: number
  curlFreq: number
  curlAmp: number
  curlPhase: number
  size: number
  color: string
  alpha: number
  /** Extra ambient drift particles not bound to a specific cell */
  isCloud: boolean
}

const gridWrapRef = ref<HTMLElement | null>(null)
const dustCanvasRef = ref<HTMLCanvasElement | null>(null)

// Normalized wave frontier (-0.2 .. 1.35); 1.35 = fully revealed & settled
const waveFrontier = ref<number>(1.35)
const isAnimating = ref<boolean>(false)
const hoveredCell = ref<HeatmapMatrixCell | null>(null)

let rafId = 0
let animStartTs = 0
let particles: DustParticle[] = []
const SWEEP_DURATION_MS = 1680

const DUST_PALETTE = [
  '#C4B5FD', // soft lavender
  '#A78BFA', // amethyst violet
  '#F472B6', // orchid rose-pink
  '#FDBA74', // warm peach
  '#FDE047', // solar gold
  '#F5D0FE'  // luminous pink-white
]

const allCells = computed(() => props.rows.flat())

const overallBestCell = computed<HeatmapMatrixCell | null>(() => {
  let best: HeatmapMatrixCell | null = null
  for (const c of allCells.value) {
    if (c.count <= 0) continue
    if (!best || c.rawScore > best.rawScore) {
      best = c
    }
  }
  return best
})

// Dynamically discovers peak slot behind the advancing stardust wave (echoes reference live readout!)
const activeSlotReadout = computed(() => {
  if (hoveredCell.value) {
    return {
      label: `${hoveredCell.value.dayLabel} ${hoveredCell.value.hourLabel}`,
      value: hoveredCell.value.metricLabel,
      isHot: hoveredCell.value.level >= 3
    }
  }

  if (isAnimating.value) {
    const revealedCol = Math.floor(waveFrontier.value * props.cols)
    let partialBest: HeatmapMatrixCell | null = null
    for (const c of allCells.value) {
      if (c.col > revealedCol || c.count <= 0) continue
      if (!partialBest || c.rawScore > partialBest.rawScore) {
        partialBest = c
      }
    }
    if (partialBest) {
      return {
        label: `${partialBest.dayLabel} ${partialBest.hourLabel}`,
        value: partialBest.metricLabel,
        isHot: partialBest.level >= 3
      }
    }
    return {
      label: props.isEn ? 'Scanning...' : '汇聚中...',
      value: '--',
      isHot: false
    }
  }

  if (overallBestCell.value) {
    return {
      label: `${overallBestCell.value.dayLabel} ${overallBestCell.value.hourLabel}`,
      value: overallBestCell.value.metricLabel,
      isHot: true
    }
  }

  return {
    label: props.isEn ? 'No data yet' : '暂无记录',
    value: '--',
    isHot: false
  }
})

function cellRevealStyle(cell: HeatmapMatrixCell): Record<string, string> {
  if (!isAnimating.value && waveFrontier.value >= 1.25) {
    return {}
  }
  const colNorm = (cell.col + 0.5) / Math.max(1, props.cols)
  // Slight diagonal tilt across rows for an organic sweeping curtain
  const diagPos = colNorm + (cell.row / Math.max(1, props.rows.length)) * 0.09
  const delta = waveFrontier.value - diagPos
  if (delta <= -0.06) {
    return {
      opacity: '0.06',
      transform: 'scale(0.62)'
    }
  }
  if (delta < 0.16) {
    const p = Math.max(0, Math.min(1, (delta + 0.06) / 0.22))
    const ease = 1 - Math.pow(1 - p, 3)
    const pop = Math.sin(p * Math.PI) * (cell.level >= 3 ? 0.16 : 0.08)
    const scale = 0.65 + 0.35 * ease + pop
    return {
      opacity: (0.08 + 0.92 * ease).toFixed(3),
      transform: `scale(${scale.toFixed(3)})`
    }
  }
  return {
    opacity: '1',
    transform: 'scale(1)'
  }
}

function buildParticles() {
  const android = isAndroidNative()
  const targetCount = android ? 380 : 540
  const list: DustParticle[] = []
  const rowCount = Math.max(1, props.rows.length)
  const colCount = Math.max(1, props.cols)

  // 1) Coalescing particles bound to grid cells (weighted toward active/hotter cells!)
  const activeCells = allCells.value.filter((c) => c.level > 0)
  const cellDustCount = Math.round(targetCount * 0.62)
  for (let i = 0; i < cellDustCount; i++) {
    const useActive = activeCells.length > 0 && Math.random() < 0.58
    const cell = useActive
      ? activeCells[Math.floor(Math.random() * activeCells.length)]
      : allCells.value[Math.floor(Math.random() * Math.max(1, allCells.value.length))]

    const tx = cell ? (cell.col + 0.15 + Math.random() * 0.7) / colCount : Math.random()
    const ty = cell ? (cell.row + 0.15 + Math.random() * 0.7) / rowCount : Math.random()
    const colNorm = tx + ty * 0.09

    // Pick palette color matching cell heat intensity (gold/peach for hot spots, lavender/pink for rest)
    const color =
      cell && cell.level >= 4
        ? DUST_PALETTE[4]
        : cell && cell.level === 3
          ? Math.random() > 0.45
            ? DUST_PALETTE[2]
            : DUST_PALETTE[3]
          : DUST_PALETTE[Math.floor(Math.random() * 4)]

    list.push({
      tx,
      ty,
      sx: tx - (0.14 + Math.random() * 0.24),
      sy: ty + (Math.random() - 0.52) * 0.44,
      colNorm,
      curlFreq: 4 + Math.random() * 6,
      curlAmp: 0.025 + Math.random() * 0.055,
      curlPhase: Math.random() * Math.PI * 2,
      size: 1.0 + Math.random() * 1.45,
      color,
      alpha: 0.52 + Math.random() * 0.45,
      isCloud: false
    })
  }

  // 2) Sweeping cosmic stardust veil particles riding the diagonal wind frontier
  const cloudCount = targetCount - cellDustCount
  for (let i = 0; i < cloudCount; i++) {
    const tx = Math.random()
    const ty = Math.random()
    list.push({
      tx,
      ty,
      sx: tx - (0.18 + Math.random() * 0.22),
      sy: ty + (Math.random() - 0.5) * 0.36,
      colNorm: tx + ty * 0.12,
      curlFreq: 3 + Math.random() * 5,
      curlAmp: 0.04 + Math.random() * 0.07,
      curlPhase: Math.random() * Math.PI * 2,
      size: 0.9 + Math.random() * 1.35,
      color: DUST_PALETTE[Math.floor(Math.random() * DUST_PALETTE.length)],
      alpha: 0.38 + Math.random() * 0.48,
      isCloud: true
    })
  }

  particles = list
}

function stopSweep() {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
}

function clearDustCanvas() {
  const c = dustCanvasRef.value
  if (!c) return
  try {
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
  } catch {
    // Ignore in jsdom
  }
}

function triggerStardustSweep() {
  stopSweep()
  if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') {
    waveFrontier.value = 1.35
    isAnimating.value = false
    return
  }
  const reduced =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) {
    waveFrontier.value = 1.35
    isAnimating.value = false
    clearDustCanvas()
    return
  }

  const canvas = dustCanvasRef.value
  const host = gridWrapRef.value
  if (!canvas || !host) {
    waveFrontier.value = 1.35
    isAnimating.value = false
    return
  }

  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    ctx = null
  }
  if (!ctx) {
    waveFrontier.value = 1.35
    isAnimating.value = false
    return
  }

  const rect = host.getBoundingClientRect()
  const cssW = Math.max(180, Math.round(rect.width || host.clientWidth || 320))
  const cssH = Math.max(64, Math.round(rect.height || host.clientHeight || 96))
  const dpr = Math.min(isAndroidNative() ? 1.5 : 2, window.devicePixelRatio || 1)
  const pad = 12
  const cw = cssW + pad * 2
  const ch = cssH + pad * 2
  canvas.width = Math.round(cw * dpr)
  canvas.height = Math.round(ch * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  buildParticles()
  waveFrontier.value = -0.18
  isAnimating.value = true
  animStartTs = performance.now()

  const tick = (now: number) => {
    if (!ctx) {
      rafId = 0
      isAnimating.value = false
      return
    }
    const rawT = (now - animStartTs) / SWEEP_DURATION_MS
    if (rawT >= 1) {
      waveFrontier.value = 1.35
      isAnimating.value = false
      ctx.clearRect(0, 0, cw, ch)
      rafId = 0
      return
    }

    // Smooth ease-in-out sweep across the entire matrix
    const eased = rawT < 0.5 ? 2 * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 2) / 2
    const frontier = -0.18 + eased * 1.48
    waveFrontier.value = frontier

    ctx.clearRect(0, 0, cw, ch)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    // Soft sweeping nebula mist band right along the wavefront
    const frontPx = pad + frontier * cssW
    const mistGrad = ctx.createLinearGradient(frontPx - 70, 0, frontPx + 58, ch)
    mistGrad.addColorStop(0, 'rgba(167, 139, 250, 0)')
    mistGrad.addColorStop(0.45, 'rgba(244, 114, 182, 0.14)')
    mistGrad.addColorStop(0.7, 'rgba(253, 186, 116, 0.11)')
    mistGrad.addColorStop(1, 'rgba(167, 139, 250, 0)')
    ctx.fillStyle = mistGrad
    ctx.fillRect(Math.max(0, frontPx - 75), 0, 145, ch)

    // Render shimmering coalescing stardust particles
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      // Local progress [-0.35 .. +0.26] relative to wavefront
      const dist = frontier - p.colNorm
      if (dist < -0.34 || dist > 0.24) continue

      // Normalize u in [0..1] over the particle's active flight window
      const u = (dist + 0.34) / 0.58
      const settle = 1 - Math.pow(1 - Math.min(1, u), 3)
      const bell = Math.sin(Math.min(1, Math.max(0, u)) * Math.PI)

      const curl = Math.sin(u * p.curlFreq + p.curlPhase) * p.curlAmp * (1 - settle)
      const nx = p.isCloud
        ? p.sx + (p.tx - p.sx + 0.24) * u
        : p.sx + (p.tx - p.sx) * settle
      const ny = p.isCloud
        ? p.sy + (p.ty - p.sy) * u + curl
        : p.sy + (p.ty - p.sy) * settle + curl

      const px = pad + nx * cssW
      const py = pad + ny * cssH
      if (px < 0 || px > cw || py < 0 || py > ch) continue

      const twinkle = 0.72 + 0.28 * Math.sin(now * 0.022 + p.curlPhase * 3)
      ctx.globalAlpha = Math.min(1, p.alpha * bell * twinkle)
      ctx.fillStyle = p.color
      ctx.fillRect(px - p.size * 0.5, py - p.size * 0.5, p.size, p.size)
    }

    ctx.restore()
    rafId = requestAnimationFrame(tick)
  }

  rafId = requestAnimationFrame(tick)
}

watch(
  () => [props.metric, props.revealKey] as const,
  () => {
    hoveredCell.value = null
    triggerStardustSweep()
  }
)

onMounted(() => {
  triggerStardustSweep()
})

onBeforeUnmount(() => {
  stopSweep()
})
</script>

<template>
  <section data-testid="stats-heatmap-card" class="cb-glass-panel relative overflow-hidden rounded-2xl p-4">
    <!-- Header: Title + Live Scrambling Best Slot Readout + Metric Switcher -->
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <BarChart3 class="h-4 w-4 shrink-0 text-violet-400" />
        <h3 class="text-sm font-semibold" style="color: var(--text-primary)">
          {{ isEn ? 'Training Activity Heatmap' : '训练活跃热力图' }}
        </h3>
        <button
          type="button"
          data-testid="heatmap-replay-btn"
          :title="isEn ? 'Replay stardust reveal' : '重播星尘凝聚动画'"
          class="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-violet-500/15"
          style="color: var(--text-muted)"
          @click="triggerStardustSweep"
        >
          <Sparkles class="h-3.5 w-3.5 text-fuchsia-400" />
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <!-- Live Decoding Peak / Hovered Slot Pill (Echoes reference top-right "Best slot") -->
        <div
          data-testid="heatmap-best-slot"
          class="inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors"
          style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
        >
          <span style="color: var(--text-muted)">
            {{ hoveredCell ? (isEn ? 'Slot' : '时段') : isEn ? 'Peak' : '最佳' }}
          </span>
          <span style="color: var(--text-secondary)">{{ activeSlotReadout.label }}</span>
          <span
            class="font-semibold"
            :style="{ color: activeSlotReadout.isHot ? '#F59E0B' : 'var(--accent)' }"
          >
            {{ activeSlotReadout.value }}
          </span>
        </div>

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
            class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-0.5 text-[11px] font-medium transition-colors"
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
      </div>
    </div>

    <!-- Heatmap Matrix + Stardust Sandstorm Particle Overlay -->
    <div ref="gridWrapRef" class="relative" @pointerleave="hoveredCell = null">
      <canvas
        ref="dustCanvasRef"
        data-testid="heatmap-stardust-canvas"
        aria-hidden="true"
        class="pointer-events-none absolute -inset-3 z-20 h-[calc(100%+24px)] w-[calc(100%+24px)]"
      />

      <div class="space-y-1">
        <div
          v-for="(row, rIdx) in rows"
          :key="rIdx"
          class="grid gap-1"
          :style="{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }"
        >
          <div
            v-for="cell in row"
            :key="cell.key"
            :title="cell.title"
            class="aspect-square cursor-pointer rounded-[3px] transition-transform duration-150 hover:z-10 hover:scale-125"
            :class="[
              `cb-heat-lv-${cell.level}`,
              hoveredCell?.key === cell.key ? 'ring-1 ring-white/85' : ''
            ]"
            :style="cellRevealStyle(cell)"
            @pointerenter="hoveredCell = cell"
            @click="hoveredCell = hoveredCell?.key === cell.key ? null : cell"
          />
        </div>
      </div>
    </div>

    <!-- Bottom Axis Ticks + Violet-Rose-Gold Intensity Legend Bar -->
    <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums" style="color: var(--text-muted)">
      <div class="flex flex-1 items-center justify-between gap-2">
        <span v-for="(tk, i) in ticks" :key="i">{{ tk }}</span>
      </div>
      <div class="ml-2 flex shrink-0 items-center gap-1.5 text-[10px]">
        <span>{{ isEn ? 'Low' : '低' }}</span>
        <span
          class="h-1.5 w-16 rounded-full"
          style="background: linear-gradient(90deg, #433878 0%, #8B5CF6 38%, #EC4899 72%, #FDE047 100%)"
        />
        <span>{{ isEn ? 'Peak' : '高' }}</span>
      </div>
    </div>
  </section>
</template>
