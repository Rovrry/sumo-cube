import { describe, expect, it } from 'vitest'
import {
  computeTimerStats,
  formatChineseDateHeader,
  formatKeyBindingLabel,
  formatSolveDateTime,
  formatTimerMs,
  generateScramble,
  getLocalDateKey
} from '@/core/cubeTimer'
import type { SolveRecord } from '@/types/domain'

function makeSolve(id: number, timeMs: number, penalty: SolveRecord['penalty'] = 'ok'): SolveRecord {
  return {
    id,
    cubeMode: '3x3',
    timeMs,
    penalty,
    scramble: "R U R' U'",
    createdAt: new Date(1700000000000 + id * 1000).toISOString()
  }
}

describe('cubeTimer core engine', () => {
  it('generates valid non-repeating scrambles for 2x2, 3x3, and 4x4', () => {
    const s2 = generateScramble('2x2').split(' ')
    const s3 = generateScramble('3x3').split(' ')
    const s4 = generateScramble('4x4').split(' ')

    expect(s2.length).toBe(10)
    expect(s3.length).toBe(20)
    expect(s4.length).toBe(40)

    for (const seq of [s2, s3, s4]) {
      for (let i = 1; i < seq.length; i++) {
        const prevFace = seq[i - 1].replace(/['2]/g, '')
        const currFace = seq[i].replace(/['2]/g, '')
        expect(currFace).not.toBe(prevFace)
      }
    }
  })

  it('formats milliseconds accurately for normal, minute+, +2, and DNF solves', () => {
    expect(formatTimerMs(0)).toBe('0.00')
    expect(formatTimerMs(12345)).toBe('12.34')
    expect(formatTimerMs(65432)).toBe('1:05.43')
    expect(formatTimerMs(12345, '+2')).toBe('14.34+')
    expect(formatTimerMs(12345, 'DNF')).toBe('DNF')
  })

  it('computes WCA best, mean, Ao5 (trimming min/max + DNF rules), and Ao12 accurately', () => {
    // Latest 5 (newest first): 10.00, 12.00, 14.00, 11.00, 20.00 -> trim 10 & 20 -> avg(11, 12, 14) = 12.333s
    const solves5 = [
      makeSolve(5, 10000),
      makeSolve(4, 12000),
      makeSolve(3, 14000),
      makeSolve(2, 11000),
      makeSolve(1, 20000)
    ]
    const stats5 = computeTimerStats(solves5)
    expect(stats5.count).toBe(5)
    expect(stats5.best).toBe(10000)
    expect(Math.round(stats5.ao5 as number)).toBe(12333)
    expect(stats5.ao12).toBeNull()

    // One DNF in Ao5 counts as worst (trimmed out)
    const solvesWithOneDnf = [
      makeSolve(5, 10000),
      makeSolve(4, 12000),
      makeSolve(3, 14000),
      makeSolve(2, 11000),
      makeSolve(1, 9000, 'DNF')
    ]
    const statsOneDnf = computeTimerStats(solvesWithOneDnf)
    expect(statsOneDnf.best).toBe(10000)
    expect(Math.round(statsOneDnf.ao5 as number)).toBe(12333)

    // Two DNFs in Ao5 -> Ao5 is 'DNF'
    const solvesTwoDnf = [
      makeSolve(5, 10000, 'DNF'),
      makeSolve(4, 12000),
      makeSolve(3, 14000),
      makeSolve(2, 11000),
      makeSolve(1, 9000, 'DNF')
    ]
    expect(computeTimerStats(solvesTwoDnf).ao5).toBe('DNF')

    // 12 solves -> Ao12 computed (trim best 1 & worst 1)
    const solves12 = Array.from({ length: 12 }, (_, idx) => makeSolve(12 - idx, (10 + idx) * 1000))
    const stats12 = computeTimerStats(solves12)
    expect(stats12.ao12).toBe(15500)
  })

  it('formats KeyboardEvent.code labels cleanly for UI display', () => {
    expect(formatKeyBindingLabel('Space')).toContain('Space')
    expect(formatKeyBindingLabel('Enter')).toContain('Enter')
    expect(formatKeyBindingLabel('KeyK')).toBe('K')
    expect(formatKeyBindingLabel('Digit5')).toBe('5')
    expect(formatKeyBindingLabel('ShiftLeft')).toContain('Shift')
  })

  it('formats Chinese year-month-day date header and per-solve local date/time strings', () => {
    const sample = new Date(2026, 11, 6, 8, 5, 9) // 2026-12-06 08:05:09 local time (Sunday)
    expect(formatChineseDateHeader(sample)).toBe('2026年12月06日 · 星期日')
    expect(getLocalDateKey(sample)).toBe('2026-12-06')

    const formatted = formatSolveDateTime(sample.toISOString())
    expect(formatted.dateStr).toBe('2026-12-06')
    expect(formatted.timeStr).toBe('08:05:09')
    expect(formatted.fullStr).toBe('2026-12-06 08:05:09')
  })
})
