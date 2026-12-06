import type { CubeMode, SolvePenalty, SolveRecord } from '@/types/domain'

const MODIFIERS = ['', "'", '2'] as const

const FACES_2X2 = ['U', 'R', 'F'] as const
const FACES_3X3 = ['U', 'D', 'R', 'L', 'F', 'B'] as const
const FACES_4X4 = ['U', 'D', 'R', 'L', 'F', 'B', 'Uw', 'Rw', 'Fw'] as const

const AXIS_GROUP: Record<string, number> = {
  U: 0,
  D: 0,
  Uw: 0,
  R: 1,
  L: 1,
  Rw: 1,
  F: 2,
  B: 2,
  Fw: 2
}

/**
 * Generates a WCA-style random scramble with no consecutive same-face repeats
 * and no redundant opposite-face triples (e.g. R L R).
 */
export function generateScramble(mode: CubeMode): string {
  const faces = mode === '2x2' ? FACES_2X2 : mode === '4x4' ? FACES_4X4 : FACES_3X3
  const length = mode === '2x2' ? 10 : mode === '4x4' ? 40 : 20

  const result: string[] = []
  let prevFace = ''
  let prevPrevFace = ''

  while (result.length < length) {
    const face = faces[Math.floor(Math.random() * faces.length)]
    if (face === prevFace) continue
    // Prevent redundant opposite-axis patterns like R L R or U D U
    if (
      prevFace &&
      prevPrevFace &&
      AXIS_GROUP[face] === AXIS_GROUP[prevFace] &&
      AXIS_GROUP[face] === AXIS_GROUP[prevPrevFace]
    ) {
      continue
    }
    const mod = MODIFIERS[Math.floor(Math.random() * MODIFIERS.length)]
    result.push(`${face}${mod}`)
    prevPrevFace = prevFace
    prevFace = face
  }

  return result.join(' ')
}

export function getEffectiveTimeMs(solve: Pick<SolveRecord, 'timeMs' | 'penalty'>): number | null {
  if (solve.penalty === 'DNF') return null
  return solve.timeMs + (solve.penalty === '+2' ? 2000 : 0)
}

/**
 * Formats milliseconds into WCA centisecond notation (e.g. 12.34, 1:05.43, 14.34+, DNF).
 */
export function formatTimerMs(ms: number | 'DNF' | null, penalty: SolvePenalty = 'ok'): string {
  if (ms === 'DNF' || penalty === 'DNF') return 'DNF'
  if (ms === null || !Number.isFinite(ms)) return '--'

  const effective = Math.max(0, ms + (penalty === '+2' ? 2000 : 0))
  const totalCs = Math.floor(effective / 10)
  const cs = totalCs % 100
  const totalSeconds = Math.floor(totalCs / 100)
  const seconds = totalSeconds % 60
  const minutes = Math.floor(totalSeconds / 60)

  const csStr = String(cs).padStart(2, '0')
  const base =
    minutes > 0
      ? `${minutes}:${String(seconds).padStart(2, '0')}.${csStr}`
      : `${seconds}.${csStr}`

  return penalty === '+2' ? `${base}+` : base
}

export type WcaAverage = number | 'DNF' | null

function computeTrimmedAverage(slice: SolveRecord[]): WcaAverage {
  if (slice.length === 0) return null
  const values: number[] = []
  let dnfCount = 0
  for (const s of slice) {
    const eff = getEffectiveTimeMs(s)
    if (eff === null) {
      dnfCount++
    } else {
      values.push(eff)
    }
  }
  const trimEach = Math.max(1, Math.ceil(slice.length * 0.05))
  if (dnfCount > trimEach) return 'DNF'

  // Sort valid times ascending; DNFs count as +Infinity at the top end
  values.sort((a, b) => a - b)
  const trimmedLow = values.slice(trimEach)
  const remainingHighToTrim = trimEach - dnfCount
  const kept =
    remainingHighToTrim > 0
      ? trimmedLow.slice(0, trimmedLow.length - remainingHighToTrim)
      : trimmedLow

  if (kept.length === 0) return 'DNF'
  const sum = kept.reduce((acc, v) => acc + v, 0)
  return sum / kept.length
}

export interface TimerStatsSummary {
  count: number
  best: number | null
  mean: number | null
  ao5: WcaAverage
  ao12: WcaAverage
  bestAo5: number | null
}

/**
 * Computes WCA session statistics from solves ordered newest-first.
 */
export function computeTimerStats(solvesNewestFirst: SolveRecord[]): TimerStatsSummary {
  const count = solvesNewestFirst.length
  let best: number | null = null
  let sum = 0
  let validCount = 0

  for (const s of solvesNewestFirst) {
    const eff = getEffectiveTimeMs(s)
    if (eff !== null) {
      validCount++
      sum += eff
      if (best === null || eff < best) best = eff
    }
  }

  const ao5 = count >= 5 ? computeTrimmedAverage(solvesNewestFirst.slice(0, 5)) : null
  const ao12 = count >= 12 ? computeTrimmedAverage(solvesNewestFirst.slice(0, 12)) : null

  let bestAo5: number | null = null
  if (count >= 5) {
    for (let i = 0; i <= count - 5; i++) {
      const avg = computeTrimmedAverage(solvesNewestFirst.slice(i, i + 5))
      if (typeof avg === 'number' && (bestAo5 === null || avg < bestAo5)) {
        bestAo5 = avg
      }
    }
  }

  return {
    count,
    best,
    mean: validCount > 0 ? sum / validCount : null,
    ao5,
    ao12,
    bestAo5
  }
}

const KEY_CODE_LABELS: Record<string, string> = {
  Space: '空格 Space',
  Enter: '回车 Enter',
  NumpadEnter: '小键盘 Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  ShiftLeft: '左 Shift',
  ShiftRight: '右 Shift',
  ControlLeft: '左 Ctrl',
  ControlRight: '右 Ctrl',
  AltLeft: '左 Alt',
  AltRight: '右 Alt',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Backquote: '`'
}

export function formatKeyBindingLabel(code: string): string {
  if (!code) return '空格 Space'
  if (KEY_CODE_LABELS[code]) return KEY_CODE_LABELS[code]
  if (code.startsWith('Key') && code.length === 4) return code.slice(3)
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5)
  if (code.startsWith('Numpad')) return `小键盘 ${code.slice(6)}`
  return code
}

const WEEKDAYS_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function getLocalDateKey(input: Date | string = new Date()): string {
  const d = typeof input === 'string' ? new Date(input) : input
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function formatChineseDateHeader(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = pad2(date.getMonth() + 1)
  const day = pad2(date.getDate())
  const weekday = WEEKDAYS_ZH[date.getDay()]
  return `${year}年${month}月${day}日 · ${weekday}`
}

export function formatSolveDateTime(isoString: string): {
  dateStr: string
  timeStr: string
  fullStr: string
} {
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) {
    return { dateStr: '--', timeStr: '--', fullStr: '--' }
  }
  const dateStr = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  const timeStr = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  return {
    dateStr,
    timeStr,
    fullStr: `${dateStr} ${timeStr}`
  }
}
