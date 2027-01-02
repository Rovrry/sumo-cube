import { describe, expect, it } from 'vitest'
import {
  AI_MODEL_PRESETS,
  AI_THINKING_DEPTH_OPTIONS,
  analyzeMoveMistakesAndRotations,
  analyzeSolveL1L3Local,
  buildL1L3SystemPrompt,
  extractGatewayThinkingLevels,
  extractStreamingCoachingPreview,
  formatAnalysisReportToMarkdown,
  mergeExternalLlmIntoReport
} from '@/core/aiSolveAnalyzer'
import {
  buildThinkingRequestBody,
  parseSseDeltaChunk,
  splitInlineThinkTags,
  validateAiEndpointUrl
} from '../electron/aiGateway'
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
        alternativeSolution: {
          phaseLabel: 'F2L 第 4 组',
          originalMoves: "U' R U R' d R' U' R",
          suggestedMoves: "U' R U R' y' U R' U' R",
          explanation: '示例替代手法对比'
        },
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
      thinkingDepth: 'high',
      reasoningContent: '先分析 12 步 XX-Cross，再评估后两组 F2L 连贯度...',
      latencyMs: 420
    })

    expect(merged.llmMeta.usedExternalLlm).toBe(true)
    expect(merged.llmMeta.protocol).toBe('anthropic')
    expect(merged.llmMeta.thinkingDepth).toBe('high')
    expect(merged.llmMeta.reasoningContent).toContain('XX-Cross')
    expect(merged.l1.llmInsight).toContain('XX-Cross')
    expect(merged.l2.llmInsight).toContain('无回退失误')
    expect(merged.l3.summary).toContain('教科书级别')
    expect(merged.l3.alternativeSolution?.suggestedMoves).toContain("y'")
    expect(merged.l3.targetedDrills[0].targetModule).toBe('OLL')
    // Hard numbers stay untouched
    expect(merged.totalMoves).toBe(base.totalMoves)
    expect(merged.l2.totalErrorCount).toBe(base.l2.totalErrorCount)

    const md = formatAnalysisReportToMarkdown(merged)
    expect(md).toContain('## L1 · 还原过程与停顿观察')
    expect(md).toContain('## L2 · 手法连贯性与错误次数')
    expect(md).toContain('## L3 · 教练总结与优化建议')
    expect(md).toContain('替代优化解法')
  })

  it('maps 7 English thinking depths (including Max) cleanly across OpenAI, Anthropic, and Ollama protocols and extracts gateway Max levels accurately', () => {
    expect(AI_THINKING_DEPTH_OPTIONS.map((o) => o.id)).toEqual(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(AI_THINKING_DEPTH_OPTIONS.map((o) => o.label)).toEqual(['Off', 'Minimal', 'Low', 'Medium', 'High', 'XHigh', 'Max'])

    // Gateway extraction preserves Max separately from XHigh across arrays, comma strings, and object maps
    expect(
      extractGatewayThinkingLevels({
        id: 'deepseek-reasoner',
        capabilities: { reasoning_efforts: ['low', 'medium', 'high', 'xhigh', 'max'] }
      })
    ).toEqual(['off', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(
      extractGatewayThinkingLevels({
        id: 'deepseek-r2',
        thinking: { levels: 'minimal, high, maximum' }
      })
    ).toEqual(['off', 'minimal', 'high', 'max'])
    expect(
      extractGatewayThinkingLevels({
        id: 'custom-reasoner',
        parameters: { effort_levels: { low: 1024, high: 8192, max: 32768 } }
      })
    ).toEqual(['off', 'low', 'high', 'max'])

    const oaiMinimal = buildThinkingRequestBody({
      protocol: 'openai-compat',
      model: 'o3-mini',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'minimal',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(oaiMinimal.reasoning_effort).toBe('minimal')

    const oaiHigh = buildThinkingRequestBody({
      protocol: 'openai-compat',
      model: 'o3-mini',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'high',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(oaiHigh.reasoning_effort).toBe('high')

    const oaiXHigh = buildThinkingRequestBody({
      protocol: 'openai-compat',
      model: 'o3-mini',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'xhigh',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(oaiXHigh.reasoning_effort).toBe('xhigh')
    expect(oaiXHigh.max_tokens).toBe(24576)

    const oaiMax = buildThinkingRequestBody({
      protocol: 'openai-compat',
      model: 'deepseek-reasoner',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'max',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(oaiMax.reasoning_effort).toBe('max')
    expect(oaiMax.max_tokens).toBe(32768)

    const claudeMed = buildThinkingRequestBody({
      protocol: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'medium',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(claudeMed.thinking).toEqual({ type: 'enabled', budget_tokens: 4096 })
    expect(claudeMed.temperature).toBeUndefined()

    const claudeXHigh = buildThinkingRequestBody({
      protocol: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'xhigh',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(claudeXHigh.thinking).toEqual({ type: 'enabled', budget_tokens: 16384 })

    const claudeMax = buildThinkingRequestBody({
      protocol: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'max',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(claudeMax.thinking).toEqual({ type: 'enabled', budget_tokens: 32768 })

    const ollamaLow = buildThinkingRequestBody({
      protocol: 'ollama',
      model: 'qwen3:8b',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'low',
      maxTokens: 1600,
      includeThinkingParams: true
    })
    expect(ollamaLow.think).toBe(true)

    const split = splitInlineThinkTags('<think>正在检查 F2L 停顿</think>{"l3Summary":"完成"}')
    expect(split.reasoning).toBe('正在检查 F2L 停顿')
    expect(split.content).toBe('{"l3Summary":"完成"}')

    // Unclosed <think> tag from truncated output stays out of content cleanly
    const truncatedSplit = splitInlineThinkTags('<think>正在深度推理三阶盲拧循环...')
    expect(truncatedSplit.content).toBe('')
    expect(truncatedSplit.reasoning).toContain('正在深度推理')

    // Consecutive user turns are merged cleanly to satisfy strict alternating role gateways
    const mergedBody = buildThinkingRequestBody({
      protocol: 'openai-compat',
      model: 'deepseek-flash',
      systemPrompt: 'sys',
      userPrompt: 'fallback',
      messages: [
        { role: 'user', content: '第一句' },
        { role: 'user', content: '重试第二句' },
        { role: 'assistant', content: '收到' },
        { role: 'user', content: '继续' }
      ],
      thinkingDepth: 'high',
      maxTokens: 4096,
      includeThinkingParams: true
    })
    const sentMessages = mergedBody.messages as Array<{ role: string; content: string }>
    expect(sentMessages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user'])
    expect(sentMessages[1].content).toContain('第一句')
    expect(sentMessages[1].content).toContain('重试第二句')
    expect(mergedBody.max_tokens).toBe(16384)
  })

  it('validates external LLM endpoint URLs and exposes DeepSeek and Custom presets', () => {
    expect(AI_MODEL_PRESETS.map((p) => p.id)).toEqual(['deepseek', 'custom'])
    expect(AI_MODEL_PRESETS.every((p) => p.protocol === 'openai-compat')).toBe(true)

    expect(validateAiEndpointUrl('https://api.deepseek.com/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('https://api.anthropic.com/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('http://127.0.0.1:11434/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('http://192.168.1.20:11434/v1').ok).toBe(true)
    expect(validateAiEndpointUrl('http://api.deepseek.com/v1').ok).toBe(false)
    expect(validateAiEndpointUrl('file:///etc/passwd').ok).toBe(false)
  })

  it('parses SSE streaming chunks across OpenAI, Anthropic, and Ollama protocols and extracts live partial coaching preview', () => {
    // OpenAI-compat SSE delta (content + reasoning_content + DONE)
    expect(
      parseSseDeltaChunk(
        'openai-compat',
        JSON.stringify({ choices: [{ delta: { reasoning_content: '检查F2L', content: '{"l1Insight":"快' }, finish_reason: null }] })
      )
    ).toEqual({ deltaText: '{"l1Insight":"快', deltaReasoning: '检查F2L', done: false })
    expect(parseSseDeltaChunk('openai-compat', '[DONE]')).toEqual({ done: true })

    // Anthropic SSE content_block_delta
    expect(
      parseSseDeltaChunk(
        'anthropic',
        JSON.stringify({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Checking pauses' } })
      )
    ).toEqual({ deltaReasoning: 'Checking pauses' })
    expect(
      parseSseDeltaChunk(
        'anthropic',
        JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Great F2L' } })
      )
    ).toEqual({ deltaText: 'Great F2L' })
    expect(parseSseDeltaChunk('anthropic', JSON.stringify({ type: 'message_stop' }))).toEqual({ done: true })

    // Ollama native NDJSON fallback
    expect(
      parseSseDeltaChunk('ollama', JSON.stringify({ message: { content: 'Fast solve' }, done: false }))
    ).toEqual({ deltaText: 'Fast solve', deltaReasoning: undefined, done: false })

    // Streaming fast body enables stream: true and keeps off-mode max_tokens compact
    const fastBody = buildThinkingRequestBody({
      protocol: 'openai-compat',
      model: 'deepseek-chat',
      systemPrompt: 'sys',
      userPrompt: 'usr',
      thinkingDepth: 'off',
      maxTokens: 950,
      includeThinkingParams: false,
      stream: true
    })
    expect(fastBody.stream).toBe(true)
    expect(fastBody.max_tokens).toBeLessThanOrEqual(1000)

    // Bilingual prompt check (English & Roux target module supported)
    const enPrompt = buildL1L3SystemPrompt('en-US')
    expect(enPrompt).toContain('reply in English')
    expect(enPrompt).toContain('桥式 (Roux)')

    // Partial JSON live preview parser extracts readable prose before JSON closes
    const preview = extractStreamingCoachingPreview(
      '{"l1Insight":"F2L 非常紧凑，仅 1 次短停顿","l2Insight":"净手速高达 8.2 TPS，无回退","l3Summary":"建议重点优化后槽观察'
    )
    expect(preview.l1).toBe('F2L 非常紧凑，仅 1 次短停顿')
    expect(preview.l2).toBe('净手速高达 8.2 TPS，无回退')
    expect(preview.l3).toBe('建议重点优化后槽观察')
  })
})
