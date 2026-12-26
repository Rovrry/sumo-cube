<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { Activity, Calendar, ChevronDown, ChevronRight, Clock, Film, Gauge, History, Trash2, Trophy, X } from 'lucide-vue-next'
import { ALL_MODES, MODE_LABELS, MODE_SHORT_LABELS } from '@/config/cubeModes'
import { computeTimerStats, formatChineseDateHeader, formatSolveDateTime, formatTimerMs, getLocalDateKey } from '@/core/cubeTimer'
import { useI18n } from '@/i18n'
import { useUiStore } from '@/stores/uiStore'
import GlassDateReel, { type DateSolveDaySummary } from '@/components/common/GlassDateReel.vue'
import GlassLens from '@/components/common/GlassLens.vue'
import PerMode3DDonutCard from '@/components/timer/PerMode3DDonutCard.vue'
import StardustHeatmapCard, { type HeatmapMatrixCell } from '@/components/timer/StardustHeatmapCard.vue'
import StatsFloppyDeck from '@/components/timer/StatsFloppyDeck.vue'
import { useViewportLayout } from '@/utils/mobileEnv'
import { modalMorphHooks } from '@/utils/modalMorph'
import type { CubeMode, SolvePenalty, SolveRecord } from '@/types/domain'

type TimeRangeKey = '24h' | '7d' | '30d' | 'all'
type ModeFilterKey = 'all' | CubeMode
type HeatmapMetric = 'count' | 'mean' | 'best'
type BreakdownMetric = 'count' | 'mean' | 'best'

const props = withDefaults(
  defineProps<{
    solves: SolveRecord[]
    glassEnabled?: boolean
  }>(),
  {
    glassEnabled: true
  }
)

const emit = defineEmits<{
  'set-penalty': [solve: SolveRecord, penalty: SolvePenalty]
  'delete-solve': [solve: SolveRecord]
  'clear-solves': [scope: ModeFilterKey]
  'replay-solve': [solve: SolveRecord]
}>()

const { t, isEn } = useI18n()
const ui = useUiStore()
const { isAndroidTouchMode } = useViewportLayout()

const timeRange = ref<TimeRangeKey>('30d')
const modeFilter = ref<ModeFilterKey>('all')
const selectedDateFilter = ref<string>('all') // 'all' | 'YYYY-MM-DD'
const calendarDate = ref<Date>(new Date())
const heatmapMetric = ref<HeatmapMetric>('count')
const breakdownMetric = ref<BreakdownMetric>('count')
const selectedSolveKey = ref<string | null>(null)

function solveRowKey(solve: SolveRecord): string {
  return String(solve.id ?? solve.createdAt)
}

function selectTimeRange(range: TimeRangeKey) {
  timeRange.value = range
  selectedDateFilter.value = 'all'
}

function handleCalendarDateUpdate(next: Date) {
  calendarDate.value = next
}

function handleCalendarDateFilter(dateKey: string) {
  selectedDateFilter.value = dateKey
}

onBeforeUnmount(() => {
  ui.closeTimerHistory()
  ui.closeDatePicker()
})

const sourceSolves = computed(() => props.solves)

const rangeCutoffMs = computed(() => {
  const now = Date.now()
  if (timeRange.value === '24h') return now - 24 * 3_600_000
  if (timeRange.value === '7d') return now - 7 * 86_400_000
  if (timeRange.value === '30d') return now - 30 * 86_400_000
  return 0
})

const modeScopedSolves = computed(() =>
  sourceSolves.value.filter((s) => modeFilter.value === 'all' || s.cubeMode === modeFilter.value)
)

const solveStatsByDate = computed<Record<string, DateSolveDaySummary>>(() => {
  const map: Record<string, DateSolveDaySummary> = {}
  for (const s of modeScopedSolves.value) {
    const key = getLocalDateKey(s.createdAt)
    const entry = map[key] ?? { count: 0, bestMs: null }
    entry.count++
    if (s.penalty !== 'DNF') {
      const eff = s.timeMs + (s.penalty === '+2' ? 2000 : 0)
      if (entry.bestMs === null || eff < entry.bestMs) {
        entry.bestMs = eff
      }
    }
    map[key] = entry
  }
  return map
})

const calendarDateKey = computed(() => getLocalDateKey(calendarDate.value))
const solvesCountOnCalendarDate = computed(() => solveStatsByDate.value[calendarDateKey.value]?.count ?? 0)

const dateButtonLabel = computed(() => {
  const target = selectedDateFilter.value === 'all' ? new Date() : calendarDate.value
  if (isEn.value) {
    return target.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      weekday: 'short'
    })
  }
  return formatChineseDateHeader(target)
})

const scopedSolves = computed(() => {
  const cutoff = rangeCutoffMs.value
  return modeScopedSolves.value.filter((s) => {
    if (selectedDateFilter.value !== 'all') {
      return getLocalDateKey(s.createdAt) === selectedDateFilter.value
    }
    if (cutoff > 0) {
      const ts = new Date(s.createdAt).getTime()
      if (Number.isFinite(ts) && ts < cutoff) return false
    }
    return true
  })
})

const rangeDateLabel = computed(() => {
  const now = new Date()
  const fmt = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
  if (timeRange.value === '24h') {
    const start = new Date(now.getTime() - 24 * 3_600_000)
    return `${fmt(start)} ${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')} - ${isEn.value ? 'Now' : '现在'}`
  }
  if (timeRange.value === '7d') {
    return `${fmt(new Date(now.getTime() - 7 * 86_400_000))} - ${isEn.value ? 'Now' : '现在'}`
  }
  if (timeRange.value === '30d') {
    return `${fmt(new Date(now.getTime() - 30 * 86_400_000))} - ${isEn.value ? 'Now' : '现在'}`
  }
  return isEn.value ? 'All recorded history' : '全部历史记录'
})

const coreStats = computed(() => computeTimerStats(scopedSolves.value))

const penaltyCounts = computed(() => {
  let ok = 0
  let plus2 = 0
  let dnf = 0
  let smart = 0
  for (const s of scopedSolves.value) {
    if (s.penalty === 'DNF') dnf++
    else if (s.penalty === '+2') plus2++
    else ok++
    if (s.source === 'smart-cube') smart++
  }
  const total = scopedSolves.value.length
  const validRate = total === 0 ? 0 : Math.round(((total - dnf) / total) * 1000) / 10
  return { ok, plus2, dnf, smart, total, validRate }
})

const stdDevMs = computed(() => {
  const vals = scopedSolves.value
    .filter((s) => s.penalty !== 'DNF')
    .map((s) => s.timeMs + (s.penalty === '+2' ? 2000 : 0))
  if (vals.length < 2) return null
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length
  const variance = vals.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / vals.length
  return Math.round(Math.sqrt(variance))
})

// Build smooth SVG sparkline points from 20 chronological buckets
function buildSparkline(values: number[], width = 260, height = 36): { line: string; area: string } {
  if (values.length === 0 || values.every((v) => v === 0)) {
    const y = height - 4
    return {
      line: `M 0 ${y} L ${width} ${y}`,
      area: `M 0 ${y} L ${width} ${y} L ${width} ${height} L 0 ${height} Z`
    }
  }
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = Math.max(1, max - min)
  const stepX = values.length > 1 ? width / (values.length - 1) : width
  const pts = values.map((v, i) => {
    const x = Number((i * stepX).toFixed(1))
    const norm = max === min ? 0.5 : (v - min) / span
    const y = Number((height - 4 - norm * (height - 9)).toFixed(1))
    return [x, y] as const
  })
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ')
  const area = `${line} L ${pts[pts.length - 1][0]} ${height} L 0 ${height} Z`
  return { line, area }
}

const kpiSparklines = computed(() => {
  const buckets = 20
  const list = [...scopedSolves.value].reverse() // oldest -> newest
  const countSeries = new Array<number>(buckets).fill(0)
  const speedSeries = new Array<number>(buckets).fill(0)
  const meanSeries = new Array<number>(buckets).fill(0)

  if (list.length > 0) {
    // Bucket solve count by equal chronological time intervals so peaks/valleys reflect real training bursts
    const timestamps = list.map((s) => new Date(s.createdAt).getTime()).filter((t) => Number.isFinite(t))
    const minTs = timestamps.length > 0 ? Math.min(...timestamps) : Date.now() - 86_400_000
    const maxTs = timestamps.length > 0 ? Math.max(...timestamps) : Date.now()
    const timeSpan = Math.max(60_000, maxTs - minTs)
    const timeBuckets: SolveRecord[][] = Array.from({ length: buckets }, () => [])
    for (const s of list) {
      const ts = new Date(s.createdAt).getTime()
      const idx = Number.isFinite(ts)
        ? Math.min(buckets - 1, Math.max(0, Math.floor(((ts - minTs) / timeSpan) * buckets)))
        : buckets - 1
      timeBuckets[idx].push(s)
    }

    const chunkSize = Math.max(1, Math.ceil(list.length / buckets))
    for (let b = 0; b < buckets; b++) {
      countSeries[b] = timeBuckets[b].length
      const start = Math.floor((b / buckets) * list.length)
      const end = Math.max(start + 1, Math.min(list.length, start + chunkSize))
      const slice = list.slice(start, end)
      const valid = slice
        .filter((s) => s.penalty !== 'DNF')
        .map((s) => s.timeMs + (s.penalty === '+2' ? 2000 : 0))
      if (valid.length > 0) {
        const localBest = Math.min(...valid)
        const localMean = valid.reduce((a, c) => a + c, 0) / valid.length
        // Invert time so faster solves curve UPWARD nicely
        speedSeries[b] = Math.round(60000 / Math.max(1000, localBest))
        meanSeries[b] = Math.round(60000 / Math.max(1000, localMean))
      }
    }
  }

  return {
    count: buildSparkline(countSeries),
    best: buildSparkline(speedSeries),
    mean: buildSparkline(meanSeries)
  }
})

// Row 2: Training Activity Heatmap (28 columns x 7 rows = 28 days x 7 daily time slots, stardust-coalesce violet->rose->gold matrix)
const HEATMAP_COLS = 28
const HEATMAP_ROWS = 7

const heatmapData = computed(() => {
  const now = new Date()
  const dayKeys: string[] = []
  for (let c = HEATMAP_COLS - 1; c >= 0; c--) {
    const d = new Date(now)
    d.setDate(d.getDate() - c)
    dayKeys.push(getLocalDateKey(d))
  }
  const dayIdxMap = new Map(dayKeys.map((k, i) => [k, i]))

  // 7 rows = 7 time-of-day blocks (~3.4h each) so each column is a day and vertical density shows training periods
  const gridCount = Array.from({ length: HEATMAP_ROWS }, () => new Array<number>(HEATMAP_COLS).fill(0))
  const gridBest = Array.from({ length: HEATMAP_ROWS }, () => new Array<number>(HEATMAP_COLS).fill(Infinity))
  const gridSum = Array.from({ length: HEATMAP_ROWS }, () => new Array<number>(HEATMAP_COLS).fill(0))
  const gridValid = Array.from({ length: HEATMAP_ROWS }, () => new Array<number>(HEATMAP_COLS).fill(0))

  for (const s of scopedSolves.value) {
    const key = getLocalDateKey(s.createdAt)
    const col = dayIdxMap.get(key)
    if (col === undefined) continue
    const dt = new Date(s.createdAt)
    const row = Math.min(HEATMAP_ROWS - 1, Math.floor((dt.getHours() / 24) * HEATMAP_ROWS))
    gridCount[row][col]++
    if (s.penalty !== 'DNF') {
      const eff = s.timeMs + (s.penalty === '+2' ? 2000 : 0)
      gridSum[row][col] += eff
      gridValid[row][col]++
      if (eff < gridBest[row][col]) gridBest[row][col] = eff
    }
  }

  let maxVal = 1
  for (let r = 0; r < HEATMAP_ROWS; r++) {
    for (let c = 0; c < HEATMAP_COLS; c++) {
      if (heatmapMetric.value === 'count') {
        if (gridCount[r][c] > maxVal) maxVal = gridCount[r][c]
      } else if (heatmapMetric.value === 'mean' && gridValid[r][c] > 0) {
        const inv = 60000 / Math.max(1500, gridSum[r][c] / gridValid[r][c])
        if (inv > maxVal) maxVal = inv
      } else if (heatmapMetric.value === 'best' && gridBest[r][c] < Infinity) {
        const inv = 60000 / Math.max(1500, gridBest[r][c])
        if (inv > maxVal) maxVal = inv
      }
    }
  }

  const rows: HeatmapMatrixCell[][] = []
  for (let r = 0; r < HEATMAP_ROWS; r++) {
    const rowCells: HeatmapMatrixCell[] = []
    for (let c = 0; c < HEATMAP_COLS; c++) {
      const cnt = gridCount[r][c]
      const mean = gridValid[r][c] > 0 ? Math.round(gridSum[r][c] / gridValid[r][c]) : null
      const best = gridBest[r][c] < Infinity ? gridBest[r][c] : null
      let raw = 0
      if (cnt > 0) {
        if (heatmapMetric.value === 'count') raw = cnt
        else if (heatmapMetric.value === 'mean' && mean) raw = 60000 / Math.max(1500, mean)
        else if (heatmapMetric.value === 'best' && best) raw = 60000 / Math.max(1500, best)
      }
      const ratio = raw <= 0 ? 0 : raw / maxVal
      const level: 0 | 1 | 2 | 3 | 4 =
        ratio <= 0 ? 0 : ratio < 0.28 ? 1 : ratio < 0.55 ? 2 : ratio < 0.8 ? 3 : 4
      const hourStart = Math.round((r / HEATMAP_ROWS) * 24)
      const hourEnd = Math.round(((r + 1) / HEATMAP_ROWS) * 24)
      const dayStr = dayKeys[c]
      const hourLabel = `${String(hourStart).padStart(2, '0')}:00`
      const metricLabel =
        cnt === 0
          ? '--'
          : heatmapMetric.value === 'count'
            ? `${cnt}${isEn.value ? 'x' : '次'}`
            : heatmapMetric.value === 'mean'
              ? formatTimerMs(mean)
              : formatTimerMs(best)
      const title =
        cnt === 0
          ? `${dayStr} ${hourLabel}–${String(hourEnd).padStart(2, '0')}:00 · ${isEn.value ? 'No solves' : '无训练'}`
          : `${dayStr} ${hourLabel}–${String(hourEnd).padStart(2, '0')}:00 · ${cnt}${isEn.value ? ' solves' : ' 次'} · ${isEn.value ? 'Mean' : '均速'} ${formatTimerMs(mean)} · ${isEn.value ? 'Best' : '最佳'} ${formatTimerMs(best)}`
      rowCells.push({
        key: `${r}-${c}`,
        row: r,
        col: c,
        level,
        rawScore: raw,
        count: cnt,
        dayLabel: dayStr.slice(5),
        hourLabel,
        metricLabel,
        title
      })
    }
    rows.push(rowCells)
  }

  const ticks = [dayKeys[0], dayKeys[7], dayKeys[14], dayKeys[21], dayKeys[HEATMAP_COLS - 1]].map((k) => k.slice(5))
  return { rows, ticks }
})

// Row 3: Mode Consistency / Health Timeline (28 recent blocks per mode, green/amber/red status bars)
const TIMELINE_SLOTS = 28

const modeTimelines = computed(() => {
  return ALL_MODES.map((mode) => {
    const modeSolves = sourceSolves.value.filter((s) => {
      if (s.cubeMode !== mode) return false
      if (rangeCutoffMs.value > 0 && new Date(s.createdAt).getTime() < rangeCutoffMs.value) return false
      return true
    })
    const recent = [...modeSolves.slice(0, TIMELINE_SLOTS)].reverse()
    const padCount = Math.max(0, TIMELINE_SLOTS - recent.length)
    const slots: Array<{ key: string; status: 'empty' | 'ok' | '+2' | 'DNF'; title: string }> = []
    for (let i = 0; i < padCount; i++) {
      slots.push({ key: `${mode}-e-${i}`, status: 'empty', title: isEn.value ? 'No record' : '暂无记录' })
    }
    for (let i = 0; i < recent.length; i++) {
      const s = recent[i]
      slots.push({
        key: `${mode}-s-${s.id ?? i}`,
        status: s.penalty,
        title: `${formatTimerMs(s.timeMs, s.penalty)} (${s.penalty.toUpperCase()}) · ${getLocalDateKey(s.createdAt)}`
      })
    }
    const valid = modeSolves.filter((s) => s.penalty !== 'DNF').length
    const rate = modeSolves.length === 0 ? 100 : Math.round((valid / modeSolves.length) * 100)
    return {
      mode,
      label: isEn.value ? MODE_SHORT_LABELS[mode] : MODE_LABELS[mode],
      count: modeSolves.length,
      rate,
      slots
    }
  })
})

// Helper for crisp SVG Donut ring segments
interface DonutSlice {
  id: string
  label: string
  value: number
  displayValue: string
  percent: number
  color: string
  dasharray: string
  dashoffset: number
}

function buildDonutSlices(
  items: Array<{ id: string; label: string; value: number; displayValue: string; color: string }>,
  radius = 44
): DonutSlice[] {
  const circumference = 2 * Math.PI * radius
  const total = items.reduce((a, b) => a + b.value, 0)
  let accOffset = 0
  return items.map((item) => {
    const ratio = total > 0 ? item.value / total : 0
    const segLen = ratio * circumference
    const dasharray = `${Math.max(0, segLen - (segLen > 4 ? 1.5 : 0)).toFixed(2)} ${circumference.toFixed(2)}`
    const dashoffset = -accOffset
    accOffset += segLen
    return {
      ...item,
      percent: total > 0 ? Math.round(ratio * 1000) / 10 : 0,
      dasharray,
      dashoffset: Number(dashoffset.toFixed(2))
    }
  })
}

// Row 4 Left: Speed Bracket Donut Distribution
const speedBracketDonut = computed(() => {
  const brackets = [
    { id: 'sub10', label: 'Sub-10s', max: 10000, color: '#10B981', count: 0 },
    { id: '10-15', label: '10–15s', max: 15000, color: '#3B82F6', count: 0 },
    { id: '15-20', label: '15–20s', max: 20000, color: '#EAB308', count: 0 },
    { id: '20-35', label: '20–35s', max: 35000, color: '#8B5CF6', count: 0 },
    { id: '35+', label: '35s+', max: Infinity, color: '#F97316', count: 0 }
  ]
  for (const s of scopedSolves.value) {
    if (s.penalty === 'DNF') continue
    const eff = s.timeMs + (s.penalty === '+2' ? 2000 : 0)
    const found = brackets.find((b) => eff < b.max)
    if (found) found.count++
  }
  const active = brackets.filter((b) => b.count > 0)
  const items = (active.length ? active : brackets.slice(0, 3)).map((b) => ({
    id: b.id,
    label: b.label,
    value: b.count,
    displayValue: `${b.count}${isEn.value ? '' : ' 次'}`,
    color: b.color
  }))
  return buildDonutSlices(items)
})

// Row 4 Right: Penalty & Source Donut Distribution
const penaltyDonut = computed(() => {
  const p = penaltyCounts.value
  const items = [
    { id: 'ok', label: isEn.value ? 'Clean OK' : '正常有效 (OK)', value: p.ok, displayValue: `${p.ok}${isEn.value ? '' : ' 次'}`, color: '#3B82F6' },
    { id: 'plus2', label: isEn.value ? '+2 Penalty' : '+2 罚时', value: p.plus2, displayValue: `${p.plus2}${isEn.value ? '' : ' 次'}`, color: '#EAB308' },
    { id: 'dnf', label: 'DNF', value: p.dnf, displayValue: `${p.dnf}${isEn.value ? '' : ' 次'}`, color: '#EF4444' }
  ]
  return buildDonutSlices(items)
})

// Row 5: Per-Mode Training Breakdown (Donut + Stacked Mode Cards with Mini Activity Blocks)
const MODE_COLORS: Record<CubeMode, string> = {
  '3x3': '#3B82F6',
  '2x2': '#EAB308',
  '4x4': '#10B981'
}

const perModeBreakdown = computed(() => {
  const rows = (['3x3', '2x2', '4x4'] as CubeMode[]).map((mode) => {
    const modeSolves = sourceSolves.value.filter((s) => {
      if (s.cubeMode !== mode) return false
      if (rangeCutoffMs.value > 0 && new Date(s.createdAt).getTime() < rangeCutoffMs.value) return false
      return true
    })
    const st = computeTimerStats(modeSolves)
    const miniBars = Array.from({ length: 24 }, (_, idx) => {
      const bucketCount = modeSolves.filter((_, sIdx) => sIdx % 24 === idx).length
      const level = bucketCount === 0 ? 0 : bucketCount === 1 ? 1 : bucketCount === 2 ? 2 : 3
      return { key: `${mode}-m-${idx}`, level }
    })
    const metricValue =
      breakdownMetric.value === 'count'
        ? modeSolves.length
        : breakdownMetric.value === 'mean'
          ? st.mean
            ? Math.round(60000 / Math.max(1000, st.mean))
            : 0
          : st.best
            ? Math.round(60000 / Math.max(1000, st.best))
            : 0

    const metricDisplay =
      breakdownMetric.value === 'count'
        ? `${modeSolves.length} ${isEn.value ? 'solves' : '次'}`
        : breakdownMetric.value === 'mean'
          ? `${isEn.value ? 'Mean' : '均'} ${formatTimerMs(st.mean)}`
          : `${isEn.value ? 'Best' : '最'} ${formatTimerMs(st.best)}`

    return {
      mode,
      label: isEn.value ? MODE_SHORT_LABELS[mode] : MODE_LABELS[mode],
      color: MODE_COLORS[mode],
      count: modeSolves.length,
      bestText: formatTimerMs(st.best),
      meanText: formatTimerMs(st.mean),
      metricValue,
      metricDisplay,
      miniBars
    }
  })

  const totalMetric = rows.reduce((a, r) => a + r.metricValue, 0)
  const slices = buildDonutSlices(
    rows.map((r) => ({
      id: r.mode,
      label: r.label,
      value: r.metricValue,
      displayValue: r.metricDisplay,
      color: r.color
    })),
    50
  )

  return {
    totalSolves: rows.reduce((a, r) => a + r.count, 0),
    slices,
    rows: rows.map((r) => ({
      ...r,
      percent: totalMetric > 0 ? Math.round((r.metricValue / totalMetric) * 1000) / 10 : 0
    }))
  }
})

const timeRangeOptions: Array<{ value: TimeRangeKey; labelZh: string; labelEn: string }> = [
  { value: '24h', labelZh: '最近 24 小时', labelEn: '24h' },
  { value: '7d', labelZh: '最近 7 天', labelEn: '7 Days' },
  { value: '30d', labelZh: '最近 30 天', labelEn: '30 Days' },
  { value: 'all', labelZh: '全部', labelEn: 'All' }
]

const modeScopeOptions: Array<{ value: ModeFilterKey; labelZh: string; labelEn: string }> = [
  { value: 'all', labelZh: '全部阶数', labelEn: 'All Modes' },
  { value: '2x2', labelZh: '2×2', labelEn: '2×2' },
  { value: '3x3', labelZh: '3×3', labelEn: '3×3' },
  { value: '4x4', labelZh: '4×4', labelEn: '4×4' }
]

const activeSolveKey = computed<string | null>(() => {
  if (scopedSolves.value.length === 0) return null
  if (selectedSolveKey.value && scopedSolves.value.some((s) => solveRowKey(s) === selectedSolveKey.value)) {
    return selectedSolveKey.value
  }
  return solveRowKey(scopedSolves.value[0])
})

const historyScopeLabel = computed(() => {
  const modeOpt = modeScopeOptions.find((opt) => opt.value === modeFilter.value)
  const rangeOpt = timeRangeOptions.find((opt) => opt.value === timeRange.value)
  const modeText = modeOpt ? (isEn.value ? modeOpt.labelEn : modeOpt.labelZh) : ''
  const rangeText =
    selectedDateFilter.value !== 'all'
      ? selectedDateFilter.value
      : rangeOpt
        ? isEn.value
          ? rangeOpt.labelEn
          : rangeOpt.labelZh
        : ''
  return `${modeText} · ${rangeText}`
})
</script>

<template>
  <div data-testid="timer-stats-dashboard" class="cb-scroll min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden pr-0.5 pb-4">
    <!-- Top Filter Toolbar (Time Range + Cube Mode + Demo/Live Indicator) -->
    <div class="flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <!-- Time Range Segmented Pill -->
        <div
          role="radiogroup"
          aria-orientation="horizontal"
          data-glass-host=""
          class="cb-segmented flex items-center gap-0.5"
          style="--cb-segmented-inactive-color: var(--text-muted)"
        >
          <GlassLens :value="selectedDateFilter === 'all' ? timeRange : null" orientation="horizontal" :disabled="!glassEnabled" />
          <button
            v-for="opt in timeRangeOptions"
            :key="opt.value"
            type="button"
            role="radio"
            :aria-checked="selectedDateFilter === 'all' && timeRange === opt.value"
            :data-testid="`stats-range-${opt.value}`"
            class="relative cursor-pointer select-none rounded-[7px] px-2.5 py-1 text-xs font-medium transition-colors"
            :style="selectedDateFilter === 'all' && timeRange === opt.value ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
            @click="selectTimeRange(opt.value)"
          >
            <span
              v-if="selectedDateFilter === 'all' && timeRange === opt.value"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
            />
            <span class="relative z-20">{{ isEn ? opt.labelEn : opt.labelZh }}</span>
          </button>
        </div>

        <!-- Cube Mode Scope Pill -->
        <div
          role="radiogroup"
          aria-orientation="horizontal"
          data-glass-host=""
          class="cb-segmented flex items-center gap-0.5"
          style="--cb-segmented-inactive-color: var(--text-muted)"
        >
          <GlassLens :value="modeFilter" orientation="horizontal" :disabled="!glassEnabled" />
          <button
            v-for="opt in modeScopeOptions"
            :key="opt.value"
            type="button"
            role="radio"
            :aria-checked="modeFilter === opt.value"
            :data-testid="`stats-mode-${opt.value}`"
            class="relative cursor-pointer select-none rounded-[7px] min-h-[30px] px-2.5 py-1 text-xs font-medium transition-colors"
            :style="modeFilter === opt.value ? { color: 'var(--text-primary)', fontWeight: 600 } : { color: 'var(--text-muted)' }"
            @click="modeFilter = opt.value"
          >
            <span
              v-if="modeFilter === opt.value"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-[7px]"
            />
            <span class="relative z-20">{{ isEn ? opt.labelEn : opt.labelZh }}</span>
          </button>
        </div>

        <!-- Desk Flip Calendar Trigger Pill (Analytics Only) -->
        <span data-glass-host="" class="inline-flex">
          <button
            type="button"
            data-testid="timer-date-header"
            :data-value="selectedDateFilter"
            :aria-expanded="ui.datePickerOpen"
            class="cb-glass-action-btn relative inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium tabular-nums"
            :style="{
              color: ui.datePickerOpen || selectedDateFilter !== 'all' ? 'var(--text-primary)' : 'var(--text-secondary)'
            }"
            :title="isEn ? 'Open Calendar Picker' : '点击打开周/月滑行日历选择日期'"
            @click="ui.datePickerOpen ? ui.closeDatePicker() : ui.openDatePicker()"
          >
            <span
              v-if="(ui.datePickerOpen || selectedDateFilter !== 'all') && glassEnabled"
              aria-hidden="true"
              data-glass-highlight=""
              class="cb-glass-active-tab pointer-events-none absolute -inset-[1px] rounded-full"
            />
            <Calendar class="relative z-20 h-3.5 w-3.5" style="color: var(--accent)" />
            <span class="relative z-20">{{ dateButtonLabel }}</span>
            <ChevronDown
              class="relative z-20 h-3 w-3 transition-transform duration-200"
              :class="ui.datePickerOpen ? 'rotate-180' : ''"
              style="color: var(--text-muted)"
            />
          </button>
        </span>

        <span v-if="selectedDateFilter === 'all'" class="font-mono text-[11px] tabular-nums" style="color: var(--text-muted)">
          {{ rangeDateLabel }}
        </span>
      </div>

      <!-- Independent Solve History Trigger Button (opens Secondary Modal) -->
      <button
        type="button"
        data-testid="timer-history-open-btn"
        class="cb-glass-panel cb-glass-panel-interactive flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-2 text-left transition-transform active:scale-[0.985] sm:w-auto sm:min-w-[228px]"
        @click="ui.openTimerHistory()"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <div
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
            style="background: var(--accent-soft); color: var(--accent)"
          >
            <History class="h-3.5 w-3.5" />
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="text-xs font-semibold" style="color: var(--text-primary)">
                {{ t('timer.history') }}
              </span>
              <span
                class="rounded-full px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums"
                style="background: var(--bg-surface-muted); color: var(--accent)"
              >
                {{ scopedSolves.length }}
              </span>
            </div>
            <div class="mt-0.5 truncate text-[10.5px]" style="color: var(--text-muted)">
              <template v-if="scopedSolves.length > 0">
                {{ isEn ? 'Latest:' : '最近：' }}
                <span class="font-mono font-semibold tabular-nums" style="color: var(--text-secondary)">
                  {{ formatTimerMs(scopedSolves[0].timeMs, scopedSolves[0].penalty) }}
                </span>
              </template>
              <template v-else>
                {{ isEn ? 'View solve records' : '点击查看成绩明细' }}
              </template>
            </div>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-0.5 text-[11px] font-medium" style="color: var(--text-muted)">
          <span>{{ isEn ? 'View' : '查看' }}</span>
          <ChevronRight class="h-3.5 w-3.5" />
        </div>
      </button>
    </div>

    <!-- Row 1: 3 Hero KPI Sparkline Cards (Android Fanned 3.5" Floppy Deck / Desktop 3-col Grid) -->
    <StatsFloppyDeck
      v-if="isAndroidTouchMode"
      :penalty-counts="penaltyCounts"
      :core-stats="coreStats"
      :std-dev-ms="stdDevMs"
      :kpi-sparklines="kpiSparklines"
      :is-en="isEn"
    />

    <section v-else class="grid grid-cols-1 gap-3.5 md:grid-cols-3">
      <!-- KPI 1: Total Solves -->
      <div class="cb-glass-panel cb-glass-panel-interactive flex flex-col justify-between rounded-2xl p-4">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-xs font-medium" style="color: var(--text-muted)">
              {{ isEn ? 'Total Solves' : '还原次数' }}
            </div>
            <div data-testid="stats-kpi-total" class="mt-1.5 font-mono text-3xl font-bold tracking-tight tabular-nums" style="color: var(--text-primary)">
              {{ penaltyCounts.total }}
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-2.5 text-[11px] tabular-nums">
              <span class="inline-flex items-center gap-1 text-emerald-500">
                <span class="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {{ penaltyCounts.ok }} {{ isEn ? 'OK' : '有效' }}
              </span>
              <span class="inline-flex items-center gap-1 text-amber-500">
                <span class="h-1.5 w-1.5 rounded-full bg-amber-500" />
                {{ penaltyCounts.plus2 }} +2
              </span>
              <span class="inline-flex items-center gap-1 text-rose-500">
                <span class="h-1.5 w-1.5 rounded-full bg-rose-500" />
                {{ penaltyCounts.dnf }} DNF
              </span>
            </div>
          </div>
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-400">
            <Activity class="h-4 w-4" />
          </div>
        </div>
        <svg viewBox="0 0 260 36" class="mt-3 h-9 w-full overflow-visible" preserveAspectRatio="none">
          <defs>
            <linearGradient id="cb-spark-blue" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#3B82F6" stop-opacity="0.28" />
              <stop offset="100%" stop-color="#3B82F6" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path :d="kpiSparklines.count.area" fill="url(#cb-spark-blue)" />
          <path :d="kpiSparklines.count.line" fill="none" stroke="#3B82F6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </div>

      <!-- KPI 2: Best Single & Ao5 -->
      <div class="cb-glass-panel cb-glass-panel-interactive flex flex-col justify-between rounded-2xl p-4">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-xs font-medium" style="color: var(--text-muted)">
              {{ isEn ? 'Best Single' : '最佳单次' }}
            </div>
            <div data-testid="stats-kpi-best" class="mt-1.5 font-mono text-3xl font-bold tracking-tight tabular-nums" style="color: var(--text-primary)">
              {{ formatTimerMs(coreStats.best) }}<span v-if="coreStats.best !== null" class="ml-0.5 text-base font-medium" style="color: var(--text-muted)">s</span>
            </div>
            <div class="mt-2 space-y-0.5 text-[11px] tabular-nums" style="color: var(--text-muted)">
              <div>
                {{ isEn ? 'Best Ao5' : '最佳 Ao5' }} <span class="font-mono font-semibold" style="color: var(--text-secondary)">{{ formatTimerMs(coreStats.bestAo5) }}</span>
                · Ao12 <span class="font-mono font-semibold" style="color: var(--text-secondary)">{{ formatTimerMs(coreStats.ao12) }}</span>
              </div>
              <div class="text-emerald-500">
                {{ isEn ? 'Valid rate' : '有效复原率' }} <span class="font-mono font-semibold">{{ penaltyCounts.validRate }}%</span>
              </div>
            </div>
          </div>
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
            <Trophy class="h-4 w-4" />
          </div>
        </div>
        <svg viewBox="0 0 260 36" class="mt-3 h-9 w-full overflow-visible" preserveAspectRatio="none">
          <defs>
            <linearGradient id="cb-spark-indigo" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#6366F1" stop-opacity="0.28" />
              <stop offset="100%" stop-color="#6366F1" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path :d="kpiSparklines.best.area" fill="url(#cb-spark-indigo)" />
          <path :d="kpiSparklines.best.line" fill="none" stroke="#6366F1" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </div>

      <!-- KPI 3: Global Mean & Consistency -->
      <div class="cb-glass-panel cb-glass-panel-interactive flex flex-col justify-between rounded-2xl p-4">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="text-xs font-medium" style="color: var(--text-muted)">
              {{ isEn ? 'Global Mean' : '平均成绩' }}
            </div>
            <div data-testid="stats-kpi-mean" class="mt-1.5 font-mono text-3xl font-bold tracking-tight tabular-nums" style="color: var(--text-primary)">
              {{ formatTimerMs(coreStats.mean) }}<span v-if="coreStats.mean !== null" class="ml-0.5 text-base font-medium" style="color: var(--text-muted)">s</span>
            </div>
            <div class="mt-2 space-y-0.5 text-[11px] tabular-nums" style="color: var(--text-muted)">
              <div>
                {{ isEn ? 'Current Ao5' : '当前 Ao5' }} <span class="font-mono font-semibold" style="color: var(--text-secondary)">{{ formatTimerMs(coreStats.ao5) }}</span>
              </div>
              <div>
                {{ isEn ? 'Std Dev' : '稳定波动' }} <span class="font-mono font-semibold" style="color: var(--text-secondary)">±{{ formatTimerMs(stdDevMs) }}s</span>
              </div>
            </div>
          </div>
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <Gauge class="h-4 w-4" />
          </div>
        </div>
        <svg viewBox="0 0 260 36" class="mt-3 h-9 w-full overflow-visible" preserveAspectRatio="none">
          <defs>
            <linearGradient id="cb-spark-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0EA5E9" stop-opacity="0.28" />
              <stop offset="100%" stop-color="#0EA5E9" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path :d="kpiSparklines.mean.area" fill="url(#cb-spark-sky)" />
          <path :d="kpiSparklines.mean.line" fill="none" stroke="#0EA5E9" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </div>
    </section>

    <!-- Row 2: Training Activity Heatmap Matrix with Stardust Coalesce Reveal -->
    <StardustHeatmapCard
      :rows="heatmapData.rows"
      :cols="HEATMAP_COLS"
      :ticks="heatmapData.ticks"
      :metric="heatmapMetric"
      :glass-enabled="glassEnabled"
      :is-en="isEn"
      :reveal-key="`${timeRange}:${modeFilter}:${scopedSolves.length}`"
      @update:metric="heatmapMetric = $event"
    />

    <!-- Row 3: Mode Consistency / Health Timeline -->
    <section data-testid="stats-timeline-card" class="cb-glass-panel rounded-2xl p-4">
      <div class="mb-3 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Clock class="h-4 w-4 text-emerald-400" />
          <h3 class="text-sm font-semibold" style="color: var(--text-primary)">
            {{ isEn ? 'Solve Consistency Timeline' : '各阶数有效率时间线' }}
          </h3>
        </div>
        <span class="font-mono text-xs font-medium tabular-nums" style="color: var(--text-secondary)">
          {{ penaltyCounts.validRate }}% {{ isEn ? 'Valid' : '有效' }}
        </span>
      </div>

      <div class="space-y-2.5">
        <div v-for="tl in modeTimelines" :key="tl.mode" class="grid grid-cols-[76px_minmax(0,1fr)_44px] items-center gap-3">
          <span class="truncate text-xs font-medium" style="color: var(--text-secondary)">{{ tl.label }}</span>
          <div class="grid gap-1" :style="{ gridTemplateColumns: `repeat(${TIMELINE_SLOTS}, minmax(0, 1fr))` }">
            <div
              v-for="slot in tl.slots"
              :key="slot.key"
              :title="slot.title"
              class="h-4 rounded-[3px] transition-opacity hover:opacity-85"
              :class="{
                'cb-timeline-empty': slot.status === 'empty',
                'bg-emerald-500/80': slot.status === 'ok',
                'bg-amber-500/85': slot.status === '+2',
                'bg-rose-500/85': slot.status === 'DNF'
              }"
            />
          </div>
          <span class="text-right font-mono text-xs font-semibold tabular-nums" style="color: var(--text-secondary)">
            {{ tl.rate }}%
          </span>
        </div>
      </div>
    </section>

    <!-- Row 4: Dual SVG Donut Distribution Cards -->
    <section class="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
      <!-- Left Donut: Speed Bracket Distribution -->
      <div class="cb-glass-panel rounded-2xl p-4">
        <h3 class="text-sm font-semibold" style="color: var(--text-primary)">
          {{ isEn ? 'Speed Bracket Distribution' : '成绩速度区间分布' }}
        </h3>
        <div class="mt-3 flex flex-wrap items-center gap-5">
          <div class="relative h-[124px] w-[124px] shrink-0">
            <svg viewBox="0 0 112 112" class="h-full w-full -rotate-90">
              <circle cx="56" cy="56" r="44" fill="none" stroke="var(--border-subtle)" stroke-width="11" />
              <circle
                v-for="sl in speedBracketDonut"
                :key="sl.id"
                cx="56"
                cy="56"
                r="44"
                fill="none"
                :stroke="sl.color"
                stroke-width="11"
                stroke-linecap="butt"
                :stroke-dasharray="sl.dasharray"
                :stroke-dashoffset="sl.dashoffset"
              />
            </svg>
            <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span class="font-mono text-lg font-bold tabular-nums" style="color: var(--text-primary)">
                {{ penaltyCounts.total }}
              </span>
              <span class="text-[10px]" style="color: var(--text-muted)">{{ isEn ? 'Solves' : '总次数' }}</span>
            </div>
          </div>

          <div class="min-w-[160px] flex-1 space-y-2">
            <div v-for="sl in speedBracketDonut" :key="sl.id" class="flex items-center justify-between gap-2 text-xs">
              <div class="flex min-w-0 items-center gap-2">
                <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: sl.color }" />
                <span class="truncate font-medium" style="color: var(--text-secondary)">{{ sl.label }}</span>
              </div>
              <div class="flex shrink-0 items-center gap-2.5 font-mono tabular-nums">
                <span style="color: var(--text-primary)">{{ sl.displayValue }}</span>
                <span class="w-10 text-right" style="color: var(--text-muted)">{{ sl.percent }}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Right Donut: Penalty Distribution -->
      <div class="cb-glass-panel rounded-2xl p-4">
        <h3 class="text-sm font-semibold" style="color: var(--text-primary)">
          {{ isEn ? 'Penalty Breakdown' : '判罚与有效率分布' }}
        </h3>
        <div class="mt-3 flex flex-wrap items-center gap-5">
          <div class="relative h-[124px] w-[124px] shrink-0">
            <svg viewBox="0 0 112 112" class="h-full w-full -rotate-90">
              <circle cx="56" cy="56" r="44" fill="none" stroke="var(--border-subtle)" stroke-width="11" />
              <circle
                v-for="sl in penaltyDonut"
                :key="sl.id"
                cx="56"
                cy="56"
                r="44"
                fill="none"
                :stroke="sl.color"
                stroke-width="11"
                stroke-linecap="butt"
                :stroke-dasharray="sl.dasharray"
                :stroke-dashoffset="sl.dashoffset"
              />
            </svg>
            <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span class="font-mono text-lg font-bold tabular-nums" style="color: var(--text-primary)">
                {{ penaltyCounts.validRate }}%
              </span>
              <span class="text-[10px]" style="color: var(--text-muted)">{{ isEn ? 'Valid' : '有效率' }}</span>
            </div>
          </div>

          <div class="min-w-[160px] flex-1 space-y-2">
            <div v-for="sl in penaltyDonut" :key="sl.id" class="flex items-center justify-between gap-2 text-xs">
              <div class="flex min-w-0 items-center gap-2">
                <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: sl.color }" />
                <span class="truncate font-medium" style="color: var(--text-secondary)">{{ sl.label }}</span>
              </div>
              <div class="flex shrink-0 items-center gap-2.5 font-mono tabular-nums">
                <span style="color: var(--text-primary)">{{ sl.displayValue }}</span>
                <span class="w-10 text-right" style="color: var(--text-muted)">{{ sl.percent }}%</span>
              </div>
            </div>
            <div class="flex items-center justify-between gap-2 border-t pt-2 text-xs" style="border-color: var(--border-subtle)">
              <span style="color: var(--text-muted)">{{ isEn ? 'Smart Cube Linked' : '智能魔方联动' }}</span>
              <span class="font-mono font-semibold tabular-nums" style="color: var(--accent)">
                {{ penaltyCounts.smart }} {{ isEn ? 'solves' : '次' }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Row 5: Per-Mode Training Summary (Interactive 3D / Flat Extruded Donut Card) -->
    <PerMode3DDonutCard
      :rows="perModeBreakdown.rows"
      :total-solves="perModeBreakdown.totalSolves"
      :metric="breakdownMetric"
      :is-en="isEn"
      :glass-enabled="glassEnabled"
      @update:metric="breakdownMetric = $event"
    />

    <!-- Spiral Desk Flip Calendar Secondary Modal -->
    <Teleport to="body">
      <Transition :css="false" v-bind="modalMorphHooks">
        <div
          v-if="ui.datePickerOpen"
          data-testid="stats-date-picker-modal"
          class="fixed inset-0 z-[120] flex items-center justify-center bg-black/48 px-4 py-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="ui.closeDatePicker()"
        >
          <GlassDateReel
            :model-value="calendarDate"
            :active-filter="selectedDateFilter"
            :solve-count-on-date="solvesCountOnCalendarDate"
            :total-solves="modeScopedSolves.length"
            :solve-stats-by-date="solveStatsByDate"
            :glass-enabled="glassEnabled"
            @update:model-value="handleCalendarDateUpdate"
            @select-date-filter="handleCalendarDateFilter"
            @close="ui.closeDatePicker()"
          />
        </div>
      </Transition>
    </Teleport>

    <!-- Solve History Secondary Modal -->
    <Teleport to="body">
      <Transition :css="false" v-bind="modalMorphHooks">
        <div
          v-if="ui.timerHistoryOpen"
          data-testid="timer-history-modal"
          class="fixed inset-0 z-[120] flex items-center justify-center bg-black/52 px-3 py-5 sm:px-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="ui.closeTimerHistory()"
        >
          <div
            class="cb-glass-modal flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-[22px] border shadow-2xl"
            style="background: var(--bg-surface); border-color: var(--border-subtle)"
          >
            <!-- Modal Header -->
            <div
              class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5"
              style="border-color: var(--border-subtle)"
            >
              <div class="flex min-w-0 items-center gap-2">
                <History class="h-4 w-4 shrink-0" style="color: var(--accent)" />
                <h2 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
                  {{ t('timer.history') }} ({{ scopedSolves.length }})
                </h2>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                  style="background: var(--bg-surface-muted); color: var(--text-muted)"
                >
                  {{ historyScopeLabel }}
                </span>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <button
                  v-if="scopedSolves.length > 0"
                  type="button"
                  data-testid="timer-history-clear-btn"
                  class="cb-glass-action-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-red-500 hover:border-red-500/60"
                  @click="emit('clear-solves', modeFilter)"
                >
                  <Trash2 class="h-3 w-3" />{{ t('common.clear') }}
                </button>
                <button
                  type="button"
                  data-testid="timer-history-close-btn"
                  :aria-label="t('common.close')"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                  style="border-color: var(--border-subtle); color: var(--text-secondary)"
                  @click="ui.closeTimerHistory()"
                >
                  <X class="h-4 w-4" />
                </button>
              </div>
            </div>

            <!-- Modal Body -->
            <div class="cb-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
              <div
                v-if="scopedSolves.length === 0"
                class="flex min-h-[180px] items-center justify-center rounded-xl border border-dashed p-6 text-center text-xs"
                style="border-color: color-mix(in srgb, var(--border-strong) 55%, transparent); color: var(--text-muted)"
              >
                {{ t('timer.empty') }}
              </div>

              <div
                v-else
                role="radiogroup"
                aria-orientation="vertical"
                :aria-label="t('timer.history')"
                data-glass-host=""
                class="relative space-y-2"
              >
                <GlassLens
                  :value="activeSolveKey"
                  orientation="grid"
                  :layout-key="scopedSolves.length"
                  :touch-hold-ms="280"
                  :disabled="!glassEnabled"
                />
                <div
                  v-for="(s, idx) in scopedSolves"
                  :key="s.id ?? s.createdAt"
                  role="radio"
                  :aria-checked="activeSolveKey === solveRowKey(s)"
                  data-testid="timer-solve-row"
                  class="cb-glass-panel relative min-w-0 cursor-pointer select-none overflow-hidden rounded-lg px-3 py-2 text-xs"
                  @click="selectedSolveKey = solveRowKey(s)"
                >
                  <span
                    v-if="activeSolveKey === solveRowKey(s)"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-lg"
                  />
                  <div class="relative z-20 flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <span class="font-mono text-[11px] tabular-nums" style="color: var(--text-muted)">
                        #{{ scopedSolves.length - idx }}
                      </span>
                      <span
                        v-if="modeFilter === 'all'"
                        class="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                        style="background: var(--bg-surface-muted); color: var(--text-secondary)"
                      >
                        {{ MODE_SHORT_LABELS[s.cubeMode] }}
                      </span>
                      <span
                        class="font-mono text-sm font-bold tabular-nums"
                        :style="{ color: s.penalty === 'DNF' ? '#DC2626' : s.penalty === '+2' ? '#D97706' : 'var(--text-primary)' }"
                      >
                        {{ formatTimerMs(s.timeMs, s.penalty) }}
                      </span>
                    </div>

                    <div class="flex items-center gap-1">
                      <button
                        type="button"
                        data-glass-no-drag=""
                        class="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
                        :style="s.penalty === '+2' ? { color: '#D97706', fontWeight: 700 } : { color: 'var(--text-muted)' }"
                        @click.stop="emit('set-penalty', s, s.penalty === '+2' ? 'ok' : '+2')"
                      >
                        +2
                      </button>
                      <button
                        type="button"
                        data-glass-no-drag=""
                        class="rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-black/5"
                        :style="s.penalty === 'DNF' ? { color: '#DC2626', fontWeight: 700 } : { color: 'var(--text-muted)' }"
                        @click.stop="emit('set-penalty', s, s.penalty === 'DNF' ? 'ok' : 'DNF')"
                      >
                        DNF
                      </button>
                      <button
                        type="button"
                        data-glass-no-drag=""
                        class="rounded p-1 text-red-500 hover:bg-red-500/10"
                        title="删除此记录"
                        @click.stop="emit('delete-solve', s)"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div class="relative z-20 mt-1 flex items-center justify-between gap-2 text-[11px]" style="color: var(--text-muted)">
                    <span class="shrink-0 font-mono tabular-nums">{{ formatSolveDateTime(s.createdAt).fullStr }}</span>
                    <button
                      v-if="s.solution"
                      type="button"
                      data-glass-no-drag=""
                      class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold transition-colors"
                      style="background: var(--accent-soft); color: var(--accent)"
                      title="前往智能魔方工作台回放并导出复原视频"
                      @click.stop="emit('replay-solve', s)"
                    >
                      <Film class="h-3 w-3" />
                      <span>{{ t('timer.replayExport') }}</span>
                    </button>
                  </div>
                  <p class="relative z-20 mt-1 truncate font-mono text-[10.5px]" style="color: var(--text-muted)" :title="s.scramble">
                    {{ s.scramble }}
                  </p>
                  <p
                    v-if="s.solution"
                    class="relative z-20 mt-0.5 truncate font-mono text-[10px]"
                    style="color: var(--text-secondary)"
                    :title="`还原步骤：${s.solution}`"
                  >
                    解法：{{ s.solution }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
