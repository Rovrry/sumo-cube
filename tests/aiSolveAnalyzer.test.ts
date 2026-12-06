import { describe, expect, it } from 'vitest'
import {
  AI_SOLVE_PROVIDERS,
  analyzeSolveCfopSync,
  detectMoveInefficiencies,
  localCfopAiProvider
} from '@/core/aiSolveAnalyzer'
import { WORLD_RECORD_PRESETS } from '@/data/presets/worldRecords'

describe('aiSolveAnalyzer (CFOP phase split, F2L duration analysis & coaching scaffold)', () => {
  it('splits real World Record reconstructions into Cross / F2L / OLL / PLL and detects PLL skips', () => {
    // Max Park 3.13s (x2 inspection, 33 moves, OLLCP -> PLL skip)
    const maxPark = WORLD_RECORD_PRESETS.find((p) => p.id === 'wr-max-park-313')!
    const report = analyzeSolveCfopSync({
      title: maxPark.title,
      scramble: maxPark.scramble,
      inspection: maxPark.inspection,
      solution: maxPark.solution,
      totalDurationMs: maxPark.timeMs
    })

    expect(report.solved).toBe(true)
    expect(report.totalMoves).toBe(31)
    expect(report.phases.length).toBe(4)

    const f2l = report.phases.find((p) => p.id === 'f2l')!
    expect(f2l.moveCount).toBeGreaterThan(0)
    expect(f2l.durationMs).toBeGreaterThan(0)
    expect(report.summary).toContain('F2L')
    expect(report.optimizationTips.length).toBeGreaterThanOrEqual(1)
    expect(report.targetedDrills.length).toBeGreaterThanOrEqual(1)
    expect(report.llmPromptScaffold).toContain('CFOP Breakdown:')
  })

  it('uses genuine smart-cube per-move timestamps to flag slow F2L duration bottlenecks', async () => {
    // Simulate a 20.0s solve where Cross (moves 1..12) takes 2.4s, F2L (moves 13..23) takes 14.0s (70%), LL takes 3.6s
    const maxPark = WORLD_RECORD_PRESETS.find((p) => p.id === 'wr-max-park-313')!
    const moves = maxPark.solution.split(/\s+/).filter(Boolean)
    const timestamps = moves.map((_, idx) => {
      if (idx < 12) return (idx + 1) * 200
      if (idx < 23) return 2400 + Math.round(((idx - 11) / 11) * 14000)
      return 16400 + Math.round(((idx - 22) / (moves.length - 23)) * 3600)
    })

    const report = await localCfopAiProvider.analyze({
      title: '我的智能魔方 F2L 测试复原',
      scramble: maxPark.scramble,
      inspection: maxPark.inspection,
      solution: maxPark.solution,
      totalDurationMs: 20000,
      moveTimestampsMs: timestamps
    })

    expect(report.timingSource).toBe('smart-cube-timestamps')
    const f2l = report.phases.find((p) => p.id === 'f2l')!
    expect(f2l.sharePercent).toBeGreaterThan(55)
    expect(report.targetedDrills.some((d) => d.targetModule === 'F2L')).toBe(true)
    expect(AI_SOLVE_PROVIDERS.some((p) => p.id === 'external-llm-scaffold')).toBe(true)
  })

  it('detects redundant consecutive same-face moves as lookahead hesitation', () => {
    const issues = detectMoveInefficiencies(['R', 'U', "U'", "R'", 'F', 'F'])
    expect(issues.length).toBe(2)
  })
})
