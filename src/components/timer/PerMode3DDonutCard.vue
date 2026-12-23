<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, Layers } from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import { playWheelTickSound } from '@/core/petSoundEngine'
import { useSettingStore } from '@/stores/settingStore'
import { isAndroidNative, triggerMobileHaptic } from '@/utils/mobileEnv'
import type { CubeMode } from '@/types/domain'

export type BreakdownMetric = 'count' | 'mean' | 'best'

export interface ModeQuarterStat {
  id: 'night' | 'dawn' | 'morning' | 'afternoon'
  shortZh: string
  shortEn: string
  fullZh: string
  fullEn: string
  count: number
  percent: number
  meanText: string
}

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
  quarters?: ModeQuarterStat[]
}

const DEFAULT_QUARTERS: ModeQuarterStat[] = [
  { id: 'night', shortZh: '夜', shortEn: 'Night', fullZh: '夜间 18–24h', fullEn: 'Night 18–24h', count: 0, percent: 25, meanText: '--' },
  { id: 'dawn', shortZh: '晨', shortEn: 'Dawn', fullZh: '凌晨 00–06h', fullEn: 'Dawn 00–06h', count: 0, percent: 25, meanText: '--' },
  { id: 'morning', shortZh: '早', shortEn: 'AM', fullZh: '上午 06–12h', fullEn: 'Morning 06–12h', count: 0, percent: 25, meanText: '--' },
  { id: 'afternoon', shortZh: '午', shortEn: 'PM', fullZh: '下午 12–18h', fullEn: 'Afternoon 12–18h', count: 0, percent: 25, meanText: '--' }
]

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

// Overview vs Drill-Down state (clicking a mode sector or bottom card drills into its 4-quarter emerald wheel!)
const drilledMode = ref<CubeMode | null>(null)
const hoveredMode = ref<CubeMode | null>(null)
const activeQuarterIdx = ref<number>(0)
const hoveredQuarterIdx = ref<number | null>(null)

const stageWrapRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const drilledRow = computed<PerModeRowItem | null>(() =>
  drilledMode.value ? props.rows.find((r) => r.mode === drilledMode.value) ?? null : null
)

const drilledQuarters = computed<ModeQuarterStat[]>(() => {
  const qs = drilledRow.value?.quarters
  return qs && qs.length === 4 ? qs : DEFAULT_QUARTERS
})

const peakQuarterIdx = computed<number>(() => {
  let bestIdx = 0
  let bestVal = -1
  drilledQuarters.value.forEach((q, idx) => {
    if (q.count > bestVal) {
      bestVal = q.count
      bestIdx = idx
    }
  })
  return bestIdx
})

const focusedQuarterIdx = computed<number>(() => hoveredQuarterIdx.value ?? activeQuarterIdx.value)
const focusedQuarter = computed<ModeQuarterStat>(() => drilledQuarters.value[focusedQuarterIdx.value] ?? DEFAULT_QUARTERS[0])

const headlineText = computed(() => {
  if (drilledRow.value) {
    const pq = drilledQuarters.value[peakQuarterIdx.value]
    if (drilledRow.value.count === 0) {
      return props.isEn ? `${drilledRow.value.label} · No solves yet` : `${drilledRow.value.label} · 暂无训练记录`
    }
    return props.isEn
      ? `${pq.percent}% in ${pq.fullEn}`
      : `${drilledRow.value.label} · ${pq.fullZh} 占比 ${pq.percent}%`
  }
  return props.isEn ? 'Training Breakdown by Cube' : '各阶数训练统计'
})

// Compute Overview Sector Arcs clockwise starting from -PI/2 (12 o'clock)
interface SectorArc {
  row: PerModeRowItem
  start: number
  end: number
  mid: number
}

const overviewArcs = computed<SectorArc[]>(() => {
  const totalMetric = props.rows.reduce((acc, r) => acc + Math.max(0, r.metricValue), 0)
  const gap = 0.032
  const count = Math.max(1, props.rows.length)
  const usable = Math.PI * 2 - gap * count
  let cursor = -Math.PI / 2

  return props.rows.map((row) => {
    const frac = totalMetric > 0 ? Math.max(0.06, row.metricValue / totalMetric) : 1 / count
    return { row, frac }
  }).map((item, _idx, arr) => {
    const normSum = arr.reduce((a, b) => a + b.frac, 0)
    const span = (item.frac / normSum) * usable
    const start = cursor
    const end = cursor + span
    cursor = end + gap
    return { row: item.row, start, end, mid: (start + end) * 0.5 }
  })
})

// Floating Glass Tooltip state
const tooltipInfo = computed<{
  visible: boolean
  title: string
  value: string
  sub: string
  xPct: number
  yPct: number
}>(() => {
  if (drilledRow.value) {
    const qIdx = focusedQuarterIdx.value
    const q = focusedQuarter.value
    // Quarter centers: 0 = top (-PI/2), 1 = right (0), 2 = bottom (PI/2), 3 = left (PI)
    const qAng = -Math.PI / 2 + qIdx * (Math.PI / 2)
    const xPct = 50 + Math.cos(qAng) * 18
    const yPct = 50 + Math.sin(qAng) * 16
    return {
      visible: true,
      title: props.isEn ? q.fullEn : q.fullZh,
      value: `${q.count}${props.isEn ? ' solves' : ' 次'} · ${q.percent}%`,
      sub: q.meanText !== '--' ? `${props.isEn ? 'Mean' : '均速'} ${q.meanText}s` : '',
      xPct,
      yPct
    }
  }
  if (hoveredMode.value) {
    const arc = overviewArcs.value.find((a) => a.row.mode === hoveredMode.value)
    if (arc) {
      const xPct = 50 + Math.cos(arc.mid) * 26
      const yPct = 50 + Math.sin(arc.mid) * 24
      return {
        visible: true,
        title: arc.row.label,
        value: `${arc.row.metricDisplay} · ${arc.row.percent}%`,
        sub: arc.row.bestText !== '--' ? `${props.isEn ? 'Best' : '最佳'} ${arc.row.bestText}s` : '',
        xPct,
        yPct
      }
    }
  }
  return { visible: false, title: '', value: '', sub: '', xPct: 50, yPct: 50 }
})

// === High-Performance Typed-Array Stippled Particle Vortex Engine ===
const PARTICLE_COUNT = isAndroidNative() ? 1850 : 2700
const px = new Float32Array(PARTICLE_COUNT)
const py = new Float32Array(PARTICLE_COUNT)
const vx = new Float32Array(PARTICLE_COUNT)
const vy = new Float32Array(PARTICLE_COUNT)
const tx = new Float32Array(PARTICLE_COUNT)
const ty = new Float32Array(PARTICLE_COUNT)
const pSize = new Float32Array(PARTICLE_COUNT)
const pSeed = new Float32Array(PARTICLE_COUNT)
const pGroup = new Int8Array(PARTICLE_COUNT) // overview sector idx (0..2) OR drilldown quad idx (0..3) / outer halo (-1)
const pSpawnOrder = new Float32Array(PARTICLE_COUNT) // 0..1 clockwise reveal order

let rafId = 0
let lastTs = 0
let animClock = 0
let spiralProgress = 0 // 0..1 initial clockwise comet-tail assembly (frames 000..002)
let morphBurst = 0 // 0..1 swirling galaxy vortex impulse on overview <-> drilldown transition (frame 007!)
let colorBlend = 0 // 0 = silver-stipple overview, 1 = luminous emerald-mint drilldown
let stageW = 340
let stageH = 264
let ro: ResizeObserver | null = null
let settledFrames = 0

function assignOverviewTargets(resetToSpiral: boolean) {
  const cx = stageW * 0.5
  const cy = stageH * 0.5
  const baseR = Math.min(stageW, stageH) * 0.375
  const innerR = baseR * 0.54
  const outerR = baseR * 0.96
  const arcs = overviewArcs.value
  const totalSpan = arcs.reduce((s, a) => s + (a.end - a.start), 0) || Math.PI * 2

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const u = (i + 0.5) / PARTICLE_COUNT
    const targetThetaOffset = u * totalSpan
    let acc = 0
    let sIdx = 0
    let ang = -Math.PI / 2
    for (let k = 0; k < arcs.length; k++) {
      const span = arcs[k].end - arcs[k].start
      if (targetThetaOffset <= acc + span || k === arcs.length - 1) {
        sIdx = k
        const localFrac = span > 0 ? Math.min(1, Math.max(0, (targetThetaOffset - acc) / span)) : 0.5
        // Slight edge jitter inside sector so boundaries stay razor crisp
        const margin = Math.min(0.025, span * 0.08)
        ang = arcs[k].start + margin + localFrac * Math.max(0.01, span - margin * 2)
        break
      }
      acc += span
    }

    // Uniform area distribution across annulus with subtle dense rim bias (matching frame 002!)
    const randR = Math.pow(Math.random(), 0.78)
    const r = innerR + randR * (outerR - innerR)
    const gx = cx + Math.cos(ang) * r
    const gy = cy + Math.sin(ang) * r
    tx[i] = gx
    ty[i] = gy
    pGroup[i] = sIdx
    pSpawnOrder[i] = u

    if (resetToSpiral) {
      // Spiral comet tail curled inward at 12 o'clock (exact frame 000..001 look!)
      const curlAng = -Math.PI / 2 - (1 - u) * 0.45
      const curlR = innerR * 0.72 + Math.random() * (outerR - innerR) * 0.45
      px[i] = cx + Math.cos(curlAng) * curlR
      py[i] = cy + Math.sin(curlAng) * curlR
      vx[i] = 0
      vy[i] = 0
    }
  }
}

function assignDrillDownTargets() {
  const cx = stageW * 0.5
  const cy = stageH * 0.5
  const baseR = Math.min(stageW, stageH) * 0.395
  const outerHaloR = baseR * 0.96
  const innerWheelR = baseR * 0.62
  const quarters = drilledQuarters.value
  const maxQ = Math.max(1, ...quarters.map((q) => q.count))
  const hasAny = quarters.some((q) => q.count > 0)

  // ~32% of particles form the crisp outer emerald halo ring; ~68% form the 4-quadrant stippled petals
  const haloCount = Math.floor(PARTICLE_COUNT * 0.32)
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    if (i < haloCount) {
      const ang = (i / haloCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.02
      const thickness = (Math.random() - 0.5) * (baseR * 0.095)
      const r = outerHaloR + thickness
      tx[i] = cx + Math.cos(ang) * r
      ty[i] = cy + Math.sin(ang) * r
      pGroup[i] = -1
      pSpawnOrder[i] = i / haloCount
    } else {
      const qIdx = (i - haloCount) % 4
      const q = quarters[qIdx]
      // Quarter 0 centered at -PI/2 (top), 1 at 0 (right), 2 at PI/2 (bottom), 3 at PI (left)
      const qCenter = -Math.PI / 2 + qIdx * (Math.PI / 2)
      const halfSpan = Math.PI / 4 - 0.075
      const ang = qCenter + (Math.random() * 2 - 1) * halfSpan
      // Scale petal reach subtly by quarter intensity (while keeping crisp readable 4-petal silhouette)
      const intensityScale = hasAny ? 0.68 + 0.32 * (q.count / maxQ) : 0.85
      const rMax = innerWheelR * intensityScale
      const r = Math.max(5, Math.sqrt(Math.random()) * rMax)
      tx[i] = cx + Math.cos(ang) * r
      ty[i] = cy + Math.sin(ang) * r
      pGroup[i] = qIdx
      pSpawnOrder[i] = (i - haloCount) / Math.max(1, PARTICLE_COUNT - haloCount)
    }
  }
}

function triggerSwirlImpulse(inward: boolean) {
  const cx = stageW * 0.5
  const cy = stageH * 0.5
  morphBurst = 1.0
  settledFrames = 0
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const dx = px[i] - cx
    const dy = py[i] - cy
    const dist = Math.max(8, Math.hypot(dx, dy))
    const nx = dx / dist
    const ny = dy / dist
    // Tangential swirl + radial vortex pull/push (exact frame 007 galaxy swirl!)
    const swirl = (115 + Math.random() * 145) * (inward ? 1 : -1)
    const radial = (inward ? -95 : 115) * (0.5 + Math.random() * 0.7)
    vx[i] += -ny * swirl + nx * radial
    vy[i] += nx * swirl + ny * radial
  }
  wakeLoop()
}

function initParticles() {
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    pSize[i] = 0.95 + Math.random() * 0.85
    pSeed[i] = Math.random() * Math.PI * 2
  }
  if (drilledMode.value) {
    assignDrillDownTargets()
    colorBlend = 1
    spiralProgress = 1
  } else {
    assignOverviewTargets(true)
    colorBlend = 0
    spiralProgress = 0
  }
  settledFrames = 0
}

function syncStageSize(): boolean {
  const host = stageWrapRef.value
  const canvas = canvasRef.value
  if (!host || !canvas) return false
  const w = Math.max(220, Math.round(host.clientWidth || 340))
  const h = Math.max(210, Math.round(host.clientHeight || 260))
  const maxDpr = isAndroidNative() ? 1.5 : 2
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr)
  const changed = w !== stageW || h !== stageH
  stageW = w
  stageH = h
  const pw = Math.round(w * dpr)
  const ph = Math.round(h * dpr)
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw
    canvas.height = ph
  }
  return changed
}

function wakeLoop() {
  settledFrames = 0
  if (rafId || typeof requestAnimationFrame === 'undefined') return
  lastTs = performance.now()
  rafId = requestAnimationFrame(stepAndDraw)
}

function drawScene(ctx: CanvasRenderingContext2D) {
  const cx = stageW * 0.5
  const cy = stageH * 0.5
  const dark = isDark.value
  const isDrill = Boolean(drilledMode.value)
  const baseR = Math.min(stageW, stageH) * (isDrill ? 0.395 : 0.375)
  const innerR = baseR * 0.54
  const outerR = baseR * 0.96

  ctx.clearRect(0, 0, stageW, stageH)

  // Subtle radial ambient center vignette
  const bgGlow = ctx.createRadialGradient(cx, cy, baseR * 0.15, cx, cy, baseR * 1.32)
  if (colorBlend > 0.2) {
    bgGlow.addColorStop(0, `rgba(16, 185, 129, ${(0.08 * colorBlend).toFixed(3)})`)
    bgGlow.addColorStop(0.7, `rgba(16, 185, 129, ${(0.03 * colorBlend).toFixed(3)})`)
    bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  } else {
    bgGlow.addColorStop(0, dark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(15, 23, 42, 0.03)')
    bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  }
  ctx.fillStyle = bgGlow
  ctx.fillRect(0, 0, stageW, stageH)

  // Draw crisp architectural sector / quadrant hairlines (matching frames 002..008)
  ctx.save()
  if (!isDrill && spiralProgress > 0.35) {
    const lineAlpha = Math.min(1, (spiralProgress - 0.35) / 0.55) * (dark ? 0.24 : 0.2)
    ctx.strokeStyle = dark ? `rgba(255, 255, 255, ${lineAlpha.toFixed(3)})` : `rgba(15, 23, 42, ${lineAlpha.toFixed(3)})`
    ctx.lineWidth = 1
    // Outer & inner hairline circles
    ctx.beginPath()
    ctx.arc(cx, cy, outerR + 1, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, innerR - 1, 0, Math.PI * 2)
    ctx.stroke()

    // Sector dividers + active hovered sector crisp highlight arc
    for (const arc of overviewArcs.value) {
      const isHov = hoveredMode.value === arc.row.mode
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(arc.start) * innerR, cy + Math.sin(arc.start) * innerR)
      ctx.lineTo(cx + Math.cos(arc.start) * outerR, cy + Math.sin(arc.start) * outerR)
      ctx.stroke()
      if (isHov) {
        ctx.save()
        ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.72)' : arc.row.color
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.arc(cx, cy, outerR + 1.5, arc.start, arc.end)
        ctx.stroke()
        ctx.restore()
      }
    }
  } else if (isDrill) {
    // Drill-down crisp outer halo border + 4-quadrant petal outlines (frames 003..006)
    const innerWheelR = baseR * 0.62
    ctx.strokeStyle = dark ? 'rgba(110, 231, 183, 0.48)' : 'rgba(16, 185, 129, 0.5)'
    ctx.lineWidth = 1.25
    ctx.beginPath()
    ctx.arc(cx, cy, outerR + 1.5, 0, Math.PI * 2)
    ctx.stroke()

    ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.16)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(cx, cy, outerR - baseR * 0.095, 0, Math.PI * 2)
    ctx.stroke()

    // Highlight active quadrant crisp rim arc (matching frame 004 / 005 / 006!)
    const fIdx = focusedQuarterIdx.value
    const qCenter = -Math.PI / 2 + fIdx * (Math.PI / 2)
    const halfSpan = Math.PI / 4 - 0.065
    ctx.strokeStyle = dark ? 'rgba(167, 243, 208, 0.88)' : 'rgba(5, 150, 105, 0.85)'
    ctx.lineWidth = 1.75
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, innerWheelR + 2, qCenter - halfSpan, qCenter + halfSpan)
    ctx.closePath()
    ctx.stroke()
  }
  ctx.restore()

  // Draw all stippled micro-particles!
  const hoveredIdx = hoveredMode.value
    ? overviewArcs.value.findIndex((a) => a.row.mode === hoveredMode.value)
    : -1
  const focusedQ = focusedQuarterIdx.value

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    // Clockwise comet-tail progressive reveal in overview mode
    if (!isDrill && spiralProgress < 0.999) {
      const revealDelta = spiralProgress * 1.18 - pSpawnOrder[i]
      if (revealDelta <= 0) continue
    }

    const g = pGroup[i]
    const twinkle = 0.72 + 0.28 * Math.sin(animClock * 2.2 + pSeed[i])
    let alpha = 0.56 * twinkle
    let rCol = dark ? 226 : 51
    let gCol = dark ? 232 : 65
    let bCol = dark ? 240 : 85

    if (colorBlend > 0.05) {
      // Blend toward luminous emerald-mint stipple palette (frames 003..007)
      const isFocusedQuad = isDrill && g === focusedQ
      const isOuterHalo = isDrill && g === -1
      const emR = isFocusedQuad ? 167 : isOuterHalo ? 110 : 52
      const emG = isFocusedQuad ? 243 : isOuterHalo ? 231 : 211
      const emB = isFocusedQuad ? 208 : isOuterHalo ? 183 : 153
      rCol = Math.round(rCol + (emR - rCol) * colorBlend)
      gCol = Math.round(gCol + (emG - gCol) * colorBlend)
      bCol = Math.round(bCol + (emB - bCol) * colorBlend)
      if (isDrill) {
        alpha = (isFocusedQuad ? 0.92 : isOuterHalo ? 0.68 : 0.34) * twinkle
      }
    }

    if (!isDrill && hoveredIdx >= 0) {
      alpha = (g === hoveredIdx ? 0.92 : 0.26) * twinkle
    }

    const s = pSize[i]
    ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${Math.min(1, alpha).toFixed(2)})`
    ctx.fillRect(px[i] - s * 0.5, py[i] - s * 0.5, s, s)
  }

  // Draw Crisp Radial Outer Labels (Overview: 3×3 / 2×2 / 4×4; Drill-down: 夜间 / 清晨 / 上午 / 下午)
  ctx.save()
  ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (!isDrill) {
    const lblR = outerR + 22
    for (const arc of overviewArcs.value) {
      const lx = cx + Math.cos(arc.mid) * lblR
      const ly = cy + Math.sin(arc.mid) * lblR
      const isHov = hoveredMode.value === arc.row.mode
      ctx.fillStyle = isHov
        ? dark
          ? 'rgba(255, 255, 255, 0.96)'
          : '#0F172A'
        : dark
          ? 'rgba(203, 213, 225, 0.66)'
          : 'rgba(51, 65, 85, 0.72)'
      ctx.fillText(arc.row.label, lx, ly)
    }
  } else {
    const qLblR = baseR * 0.78
    drilledQuarters.value.forEach((q, idx) => {
      const qAng = -Math.PI / 2 + idx * (Math.PI / 2)
      const lx = cx + Math.cos(qAng) * qLblR
      const ly = cy + Math.sin(qAng) * qLblR
      const isAct = idx === focusedQ
      ctx.fillStyle = isAct
        ? dark
          ? '#A7F3D0'
          : '#047857'
        : dark
          ? 'rgba(203, 213, 225, 0.62)'
          : 'rgba(51, 65, 85, 0.68)'
      ctx.fillText(props.isEn ? q.shortEn : q.shortZh, lx, ly)
    })
  }
  ctx.restore()
}

function stepAndDraw(now: number) {
  const canvas = canvasRef.value
  if (!canvas) {
    rafId = 0
    return
  }
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    rafId = 0
    return
  }
  if (!ctx) {
    rafId = 0
    return
  }

  if (syncStageSize()) {
    if (drilledMode.value) assignDrillDownTargets()
    else assignOverviewTargets(false)
  }

  const dt = Math.min(0.036, Math.max(0.004, (now - lastTs) / 1000))
  lastTs = now
  animClock += dt

  // Advance clockwise comet-tail reveal
  if (spiralProgress < 1) {
    spiralProgress = Math.min(1, spiralProgress + dt * 0.85)
  }
  morphBurst = Math.max(0, morphBurst - dt * 1.45)

  const targetColor = drilledMode.value ? 1 : 0
  colorBlend += (targetColor - colorBlend) * (1 - Math.exp(-7.5 * dt))

  // Integrate damped particle springs toward target coordinates
  const stiffness = morphBurst > 0.15 ? 24 : 38
  const damping = Math.exp(-7.2 * dt)
  let maxErr = 0

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const dx = tx[i] - px[i]
    const dy = ty[i] - py[i]
    vx[i] = (vx[i] + dx * stiffness * dt) * damping
    vy[i] = (vy[i] + dy * stiffness * dt) * damping
    px[i] += vx[i] * dt
    py[i] += vy[i] * dt
    const err = Math.abs(dx) + Math.abs(dy)
    if (err > maxErr) maxErr = err
  }

  const dpr = canvas.width / Math.max(1, stageW)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawScene(ctx)

  const colorDone = Math.abs(colorBlend - targetColor) < 0.01
  if (spiralProgress >= 1 && morphBurst <= 0.01 && colorDone && maxErr < 0.65) {
    settledFrames++
  } else {
    settledFrames = 0
  }

  // Stop rAF once completely settled (zero idle GPU/CPU drain; wakes instantly on hover/tap/switch!)
  if (settledFrames > 18) {
    rafId = 0
  } else {
    rafId = requestAnimationFrame(stepAndDraw)
  }
}

function hitTestCanvas(clientX: number, clientY: number): {
  mode: CubeMode | null
  quarterIdx: number | null
  insideOuterRing: boolean
} {
  const el = stageWrapRef.value
  if (!el) return { mode: null, quarterIdx: null, insideOuterRing: false }
  const rect = el.getBoundingClientRect()
  const x = clientX - rect.left - rect.width * 0.5
  const y = clientY - rect.top - rect.height * 0.5
  const dist = Math.hypot(x, y)
  const baseR = Math.min(rect.width, rect.height) * (drilledMode.value ? 0.395 : 0.375)
  let ang = Math.atan2(y, x)
  // Normalize angle into [-PI/2 .. 3*PI/2) matching clockwise start at 12 o'clock
  if (ang < -Math.PI / 2) ang += Math.PI * 2

  if (drilledMode.value) {
    if (dist <= baseR * 0.68) {
      // Shift by +PI/4 so Top quarter (-PI/2) spans [-3*PI/4 .. -PI/4] -> idx 0
      const shifted = (Math.atan2(y, x) + Math.PI * 2 + Math.PI * 0.75) % (Math.PI * 2)
      const qIdx = Math.floor(shifted / (Math.PI / 2)) % 4
      return { mode: null, quarterIdx: qIdx, insideOuterRing: false }
    }
    return { mode: null, quarterIdx: null, insideOuterRing: dist <= baseR * 1.05 }
  }

  if (dist >= baseR * 0.45 && dist <= baseR * 1.05) {
    for (const arc of overviewArcs.value) {
      if (ang >= arc.start && ang <= arc.end) {
        return { mode: arc.row.mode, quarterIdx: null, insideOuterRing: true }
      }
    }
  }
  return { mode: null, quarterIdx: null, insideOuterRing: false }
}

function handleCanvasPointerMove(e: PointerEvent) {
  const hit = hitTestCanvas(e.clientX, e.clientY)
  if (drilledMode.value) {
    if (hit.quarterIdx !== hoveredQuarterIdx.value) {
      hoveredQuarterIdx.value = hit.quarterIdx
      if (hit.quarterIdx !== null) {
        activeQuarterIdx.value = hit.quarterIdx
      }
      wakeLoop()
    }
  } else {
    if (hit.mode !== hoveredMode.value) {
      hoveredMode.value = hit.mode
      wakeLoop()
    }
  }
}

function handleCanvasPointerLeave() {
  if (hoveredMode.value !== null || hoveredQuarterIdx.value !== null) {
    hoveredMode.value = null
    hoveredQuarterIdx.value = null
    wakeLoop()
  }
}

function toggleDrillMode(mode: CubeMode) {
  void triggerMobileHaptic('light')
  playWheelTickSound()
  if (drilledMode.value === mode) {
    drilledMode.value = null
    hoveredQuarterIdx.value = null
    assignOverviewTargets(false)
    triggerSwirlImpulse(false)
  } else {
    drilledMode.value = mode
    hoveredMode.value = null
    activeQuarterIdx.value = peakQuarterIdx.value
    assignDrillDownTargets()
    triggerSwirlImpulse(true)
  }
}

function handleCanvasClick(e: MouseEvent) {
  const hit = hitTestCanvas(e.clientX, e.clientY)
  if (drilledMode.value) {
    if (hit.quarterIdx !== null) {
      void triggerMobileHaptic('light')
      playWheelTickSound()
      activeQuarterIdx.value = hit.quarterIdx
      hoveredQuarterIdx.value = hit.quarterIdx
      wakeLoop()
    } else if (hit.insideOuterRing) {
      toggleDrillMode(drilledMode.value)
    }
  } else if (hit.mode) {
    toggleDrillMode(hit.mode)
  }
}

watch(
  () => [props.metric, props.totalSolves, props.rows.map((r) => `${r.mode}:${r.metricValue}`).join(',')] as const,
  () => {
    if (drilledMode.value) {
      assignDrillDownTargets()
      triggerSwirlImpulse(true)
    } else {
      assignOverviewTargets(false)
      triggerSwirlImpulse(false)
    }
  }
)

watch(isDark, () => {
  wakeLoop()
})

onMounted(() => {
  syncStageSize()
  initParticles()
  if (typeof ResizeObserver !== 'undefined' && stageWrapRef.value) {
    ro = new ResizeObserver(() => {
      if (syncStageSize()) {
        if (drilledMode.value) assignDrillDownTargets()
        else assignOverviewTargets(false)
        wakeLoop()
      }
    })
    ro.observe(stageWrapRef.value)
  }
  wakeLoop()
})

onBeforeUnmount(() => {
  if (rafId && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  ro?.disconnect()
  ro = null
})
</script>

<template>
  <section
    data-testid="stats-per-mode-card"
    class="cb-glass-panel relative overflow-hidden rounded-2xl p-4"
  >
    <!-- Header Bar: Dynamic Headline + Back Chip (when drilled in) + Metric Switcher -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <button
          v-if="drilledMode"
          type="button"
          data-testid="per-mode-back-btn"
          class="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition-colors hover:border-emerald-400/50"
          style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: #10B981"
          @click="toggleDrillMode(drilledMode)"
        >
          <ArrowLeft class="h-3 w-3" />
          <span>{{ isEn ? 'All' : '总览' }}</span>
        </button>
        <Layers v-else class="h-4 w-4 shrink-0 text-emerald-400" />
        <h3 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
          {{ headlineText }}
        </h3>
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

    <!-- Interactive Stippled Particle-Swirl Donut & Drill-Down Stage -->
    <div
      ref="stageWrapRef"
      class="relative mt-2 h-[248px] w-full select-none sm:h-[268px]"
      :class="hoveredMode || hoveredQuarterIdx !== null ? 'cursor-pointer' : 'cursor-default'"
      @pointermove="handleCanvasPointerMove"
      @pointerleave="handleCanvasPointerLeave"
      @click="handleCanvasClick"
    >
      <canvas
        ref="canvasRef"
        data-testid="per-mode-3d-canvas"
        class="h-full w-full"
      />

      <!-- Floating Dark Glass Tooltip Pill (Echoes reference frames 003..008!) -->
      <Transition name="cb-tooltip-fade">
        <div
          v-if="tooltipInfo.visible"
          data-testid="per-mode-floating-tooltip"
          class="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-xl border px-2.5 py-1.5 shadow-xl"
          :style="{
            left: `${Math.min(82, Math.max(18, tooltipInfo.xPct))}%`,
            top: `${Math.min(82, Math.max(18, tooltipInfo.yPct))}%`,
            background: isDark ? 'rgba(15, 17, 24, 0.88)' : 'rgba(15, 23, 42, 0.88)',
            borderColor: drilledMode ? 'rgba(110, 231, 183, 0.35)' : 'rgba(255, 255, 255, 0.16)'
          }"
        >
          <div class="text-[10.5px] font-medium text-white/70">{{ tooltipInfo.title }}</div>
          <div class="mt-0.5 font-mono text-xs font-bold text-white tabular-nums">{{ tooltipInfo.value }}</div>
          <div v-if="tooltipInfo.sub" class="font-mono text-[10px] text-emerald-300/90 tabular-nums">
            {{ tooltipInfo.sub }}
          </div>
        </div>
      </Transition>
    </div>

    <!-- Bottom Segmented Mode Strip (Matches reference bottom cards: click to drill down, click again to swirl back!) -->
    <div class="mt-2 grid grid-cols-3 gap-1.5">
      <button
        v-for="row in rows"
        :key="row.mode"
        type="button"
        :data-testid="`per-mode-legend-${row.mode}`"
        :data-focused="drilledMode === row.mode ? 'true' : 'false'"
        class="cursor-pointer rounded-xl border px-2.5 py-2 text-left transition-all active:scale-[0.98]"
        :style="
          drilledMode === row.mode
            ? {
                background: isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.1)',
                borderColor: 'rgba(16, 185, 129, 0.55)'
              }
            : {
                background: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-subtle)'
              }
        "
        @click="toggleDrillMode(row.mode)"
      >
        <div class="flex items-center justify-between gap-1">
          <span
            class="truncate text-[11.5px] font-semibold"
            :style="{ color: drilledMode === row.mode ? '#10B981' : 'var(--text-secondary)' }"
          >
            {{ row.label }}
          </span>
          <span
            class="h-1.5 w-1.5 shrink-0 rounded-full"
            :style="{ backgroundColor: drilledMode === row.mode ? '#10B981' : row.color }"
          />
        </div>
        <div class="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
          <span class="text-sm font-bold" style="color: var(--text-primary)">{{ row.percent }}%</span>
          <span class="truncate text-[10px]" style="color: var(--text-muted)">{{ row.metricDisplay }}</span>
        </div>
      </button>
    </div>
  </section>
</template>

<style scoped>
.cb-tooltip-fade-enter-active,
.cb-tooltip-fade-leave-active {
  transition: opacity 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.cb-tooltip-fade-enter-from,
.cb-tooltip-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, -44%) scale(0.92);
}
</style>
