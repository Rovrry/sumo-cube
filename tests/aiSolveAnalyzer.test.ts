import { describe, expect, it } from 'vitest'
import {
  AI_MODEL_PRESETS,
  analyzeMoveMistakesAndRotations,
  analyzeSolveL1L3Local,
  mergeExternalLlmIntoReport
} from '@/core/aiSolveAnalyzer'
import { validateAiEndpointUrl } from '../electron/aiGateway'
import { WORLD_RECORD_PRESETS } from '@/data/presets/worldRecords'

describe('L1–L3 AI solve analyzer & external LLM gateway', () => {
  it('L1: splits World Record into CFOP phases and detects smart-cube observation pauses accurately', () => {
    const maxPark = WORLD_RECORD_PRESETS.find((p) => p.id === 'wr-max-park-313')!
    const moves = maxPark.solution.split(/\s+/).filter(Boolean)
    // Inject two distinct observation pauses (1100ms at move 14 inside F2L, 950ms at move 24 before OLL)
    const timestamps: number[] = []
    let t = 0
    for (let i = 0; i < moves.length; i++) {
      if (i === 13) t += 1100
      else if (i === 23) t += 950
      else t += 150
      timestamps.push(t)
    }

    const report = analyzeSolveL1L3Local({
      title: 'F2L 停顿实测',
      scramble: maxPark.scramble,
      inspection: maxPark.inspection,
      solution: maxPark.solution,
      totalDurationMs: t,
      moveTimestampsMs: timestamps,
      pauseThresholdMode: 'manual',
      customPauseThresholdMs: 500
    })

    expect(report.solved).toBe(true)
    expect(report.l1.timingSource).toBe('smart-cube-timestamps')
    expect(report.l1.phases.length).toBe(4)
    expect(report.l1.pauseCount).toBe(2)
    expect(report.l1.longestPauseMs).toBe(1100)
    expect(report.l1.totalPauseMs).toBe(2050)
    // Net execution TPS excluding pauses must exceed overall TPS
    expect(report.l2.executionTps).toBeGreaterThan(report.l2.overallTps)
  })

  it('L2: counts backtrack reversals, unmerged same-face turns, excessive AUF spins, and cube rotations', () => {
    const res = analyzeMoveMistakesAndRotations(['R', "R'", 'U', 'U', "U'", 'y', "x'", 'F', 'F'])
    expect(res.backtrackCount).toBe(2) // R -> R' and U -> U'
    expect(res.unmergedSameFaceCount).toBe(2) // U -> U and F -> F
    expect(res.excessiveAufCount).toBe(1) // U U U'
    expect(res.rotationCount).toBe(2) // y, x'
    expect(res.totalErrorCount).toBe(5)
  })

  it('L3: merges fenced JSON external LLM coaching while preserving exact deterministic L1/L2 numbers', () => {
    const maxPark = WORLD_RECORD_PRESETS.find((p) => p.id === 'wr-max-park-313')!
    const base = analyzeSolveL1L3Local({
      title: maxPark.title,
      scramble: maxPark.scramble,
      inspection: maxPark.inspection,
      solution: maxPark.solution,
      totalDurationMs: maxPark.timeMs
    })

    const llmReply = [
      '```json',
      JSON.stringify({
        l1Insight: 'XX-Cross 与 F2L 衔接极快，几乎无观察停顿。',
        l2Insight: '无回退失误，换手极少，手速极为连贯。',
        l3Summary: '这是一把教科书级别的 CFOP 复原，可重点研究 OLLCP 跳 PLL 思路。',
        optimizationTips: [
          { phase: 'f2l', title: '巩固后槽观察', detail: '保持盲入后槽视野。', impact: 'medium' }
        ],
        targetedDrills: [
          { title: 'OLLCP 识别训练', targetModule: 'OLL', reason: '提升跳 PLL 概率', goal: '每天 15 分钟' }
        ]
      }),
      '```'
    ].join('\n')

    const merged = mergeExternalLlmIntoReport(base, llmReply, {
      protocol: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      latencyMs: 420
    })

    expect(merged.llmMeta.usedExternalLlm).toBe(true)
    expect(merged.llmMeta.protocol).toBe('anthropic')
    expect(merged.l1.llmInsight).toContain('XX-Cross')
    expect(merged.l2.llmInsight).toContain('无回退失误')
    expect(merged.l3.summary).toContain('教科书级别')
    expect(merged.l3.targetedDrills[0].targetModule).toBe('OLL')
    // Hard numbers stay untouched
    expect(merged.totalMoves).toBe(base.totalMoves)
    expect(merged.l2.totalErrorCount).toBe(base.l2.totalErrorCount)
  })

  it('validates external LLM endpoint URLs and includes OpenAI, Anthropic, and Ollama presets', () => {
    expect(AI_MODEL_PRESETS.some((p) => p.protocol === 'openai-compat')).toBe(true)
    expect(AI_MODEL_PRESETS.some((p) => p.protocol === 'anthropic')).toBe(true)
    expect(AI_MODEL_PRESETS.some((p) => p.protocol === 'ollama')).toBe(true)

    expect(validateAiEndpointUrl('https://api.deepseek.com/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('https://api.anthropic.com/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('http://127.0.0.1:11434/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('http://192.168.1.20:11434/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('http://api.deepseek.com/v1').ok).toBe(false)
    expect(validateAiEndpointUrl('file:///etc/passwd').ok).toBe(false)
  })
})
