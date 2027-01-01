/**
 * L1–L3 Layered AI Solve Analysis Engine (v0.9.5).
 *
 * Hybrid zero-hallucination architecture:
 * - L1 (Process & Observation Pauses): Real 3D color-neutral CFOP phase splitting (Cross / F2L / OLL / PLL)
 *   + adaptive observation pause detection (default >= max(350ms, 2.5x avg step interval), tunable 200-1200ms).
 * - L2 (Execution Fluency & Mistake Counting): Backtrack reversals (R R'), unmerged same-face turns (U U),
 *   excessive AUF hesitation spins, cube rotations (x/y/z), net vs overall TPS, and 0-100 fluency score.
 * - L3 (Coaching Summary, Optimizations & Targeted Drills): Combines deterministic L1+L2 hard metrics with
 *   optional external LLM coaching (OpenAI-compatible / Claude Anthropic native / local Ollama), degrading
 *   cleanly to full offline L1–L3 coaching when unconfigured or offline.
 */

import {
  applyMoveToCubies,
  createSolvedCubies,
  isCubiesSolved,
  type Cubie3D,
  type FaceDirKey
} from '@/core/cube3dEngine'
import { expandFormulaMoves, type FaceColor } from '@/core/cubeSimulator'
import type { AiThinkingDepth, AppLocale } from '@/types/domain'

export type CfopPhaseId = 'cross' | 'f2l' | 'oll' | 'pll'
export type PhaseRating = 'excellent' | 'good' | 'slow' | 'bottleneck' | 'skipped'
export type AiApiProtocol = 'openai-compat' | 'anthropic' | 'ollama'
export type PauseThresholdMode = 'auto' | 'manual'

export const AI_THINKING_DEPTH_OPTIONS: ReadonlyArray<{
  id: AiThinkingDepth
  label: string
  labelEn: string
  desc: string
  descEn: string
}> = [
  { id: 'off', label: 'Off', labelEn: 'Off', desc: '关闭思考，直接流式输出（2–5s，默认推荐）', descEn: 'Direct streaming without reasoning (2–5s)' },
  { id: 'minimal', label: 'Minimal', labelEn: 'Minimal', desc: '极简思考，超低延迟快速校验', descEn: 'Ultra-light reasoning with minimal latency' },
  { id: 'low', label: 'Low', labelEn: 'Low', desc: '轻度推理，兼顾速度与条理', descEn: 'Light reasoning, balanced speed & clarity' },
  { id: 'medium', label: 'Medium', labelEn: 'Medium', desc: '标准深度推理，适合常规复盘诊断', descEn: 'Standard reasoning for regular solve analysis' },
  { id: 'high', label: 'High', labelEn: 'High', desc: '深度慢思考，细致拆解替代解法', descEn: 'Deep thinking for complex alg alternatives' },
  { id: 'xhigh', label: 'XHigh', labelEn: 'XHigh', desc: '超高深度推理，全面剖析复杂复原链路', descEn: 'Extra-high exhaustive reasoning' },
  { id: 'max', label: 'Max', labelEn: 'Max', desc: '极限满血思考，释放模型最高推理深度', descEn: 'Maximum unbounded reasoning effort' }
]

const CANONICAL_DEPTH_ORDER: readonly AiThinkingDepth[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

function mapRawThinkingToken(raw: unknown): AiThinkingDepth | null {
  if (typeof raw !== 'string') return null
  const token = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (!token) return null
  if (token === 'off' || token === 'none' || token === 'disabled' || token === 'false' || token === '0') return 'off'
  if (token === 'minimal' || token === 'min' || token === 'lowest') return 'minimal'
  if (token === 'low') return 'low'
  if (token === 'medium' || token === 'med' || token === 'mid' || token === 'standard' || token === 'normal') return 'medium'
  if (token === 'high') return 'high'
  if (token === 'xhigh' || token === 'extra_high' || token === 'very_high') return 'xhigh'
  if (token === 'max' || token === 'maximum' || token === 'ultra' || token === 'unlimited') return 'max'
  return null
}

/**
 * Extracts normalized thinking/reasoning depth levels from a gateway `/models` entry if provided.
 * Returns `undefined` when the gateway does not advertise explicit depth levels (caller keeps all 7 default tiers up to Max).
 */
export function extractGatewayThinkingLevels(entry: Record<string, unknown>): AiThinkingDepth[] | undefined {
  const containers: Array<Record<string, unknown>> = [entry]
  for (const nestedKey of [
    'capabilities',
    'reasoning',
    'thinking',
    'metadata',
    'config',
    'limits',
    'architecture',
    'extra',
    'parameters'
  ]) {
    const nested = entry[nestedKey]
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      containers.push(nested as Record<string, unknown>)
    }
  }

  const candidateKeys = [
    'reasoning_efforts',
    'supported_reasoning_efforts',
    'reasoning_effort_levels',
    'reasoning_effort',
    'thinking_levels',
    'supported_thinking_levels',
    'thinking_efforts',
    'thinking_modes',
    'effort_levels',
    'efforts',
    'levels',
    'supported_levels',
    'supported_efforts'
  ]

  const found = new Set<AiThinkingDepth>()
  const collectValue = (val: unknown) => {
    if (Array.isArray(val)) {
      for (const item of val) {
        const mapped = mapRawThinkingToken(item)
        if (mapped) found.add(mapped)
      }
    } else if (typeof val === 'string' && /[,/|]/.test(val)) {
      for (const part of val.split(/[,/|]+/)) {
        const mapped = mapRawThinkingToken(part)
        if (mapped) found.add(mapped)
      }
    } else if (val && typeof val === 'object') {
      for (const objKey of Object.keys(val as Record<string, unknown>)) {
        const mapped = mapRawThinkingToken(objKey)
        if (mapped) found.add(mapped)
      }
    }
  }

  for (const box of containers) {
    for (const key of candidateKeys) {
      if (key in box) collectValue(box[key])
    }
  }

  if (found.size === 0) return undefined
  // Always allow turning reasoning off alongside gateway-reported active levels
  found.add('off')
  return CANONICAL_DEPTH_ORDER.filter((d) => found.has(d))
}

/**
 * Resolves the UI thinking depth options: uses gateway-provided levels when present,
 * otherwise preserves all 7 built-in default English tiers (Off through Max).
 */
export function resolveThinkingDepthOptions(gatewayLevels?: AiThinkingDepth[]) {
  if (!Array.isArray(gatewayLevels) || gatewayLevels.length === 0) {
    return AI_THINKING_DEPTH_OPTIONS
  }
  const allowed = new Set<AiThinkingDepth>(gatewayLevels)
  const filtered = AI_THINKING_DEPTH_OPTIONS.filter((opt) => allowed.has(opt.id))
  return filtered.length > 0 ? filtered : AI_THINKING_DEPTH_OPTIONS
}

export interface AiModelPreset {
  id: string
  label: string
  protocol: AiApiProtocol
  baseUrl: string
  defaultModel: string
  requiresKey: boolean
  hint: string
}

export const AI_MODEL_PRESETS: readonly AiModelPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai-compat',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    requiresKey: true,
    hint: 'OpenAI 兼容接口，中文魔方复盘与手法分析性价比高'
  },
  {
    id: 'custom',
    label: '自定义兼容端点',
    protocol: 'openai-compat',
    baseUrl: '',
    defaultModel: '',
    requiresKey: true,
    hint: '支持 SiliconFlow / Kimi / LM Studio / vLLM 等任意兼容端点'
  }
]

export interface SolveAnalysisInput {
  title: string
  scramble: string
  inspection?: string
  solution: string
  totalDurationMs: number
  /** Optional real millisecond offsets captured per move from a smart cube */
  moveTimestampsMs?: number[]
  /** Pause threshold mode (default auto = max(350ms, 2.5x avg step)) */
  pauseThresholdMode?: PauseThresholdMode
  /** Manual pause threshold in ms (200-1200) when pauseThresholdMode === 'manual' */
  customPauseThresholdMs?: number
}

export interface CfopPhaseBreakdown {
  id: CfopPhaseId
  label: string
  moves: string[]
  moveCount: number
  durationMs: number
  pauseMs: number
  sharePercent: number
  tps: number
  idealShareRange: [number, number]
  rating: PhaseRating
  note: string
}

export interface PauseEvent {
  moveIndex: number
  phase: CfopPhaseId
  durationMs: number
  beforeMove: string
  afterMove: string
}

export interface L1ProcessAnalysis {
  timingSource: 'smart-cube-timestamps' | 'estimated-by-moves'
  detectedCrossColor: FaceColor | null
  phases: CfopPhaseBreakdown[]
  effectivePauseThresholdMs: number
  totalPauseMs: number
  pauseSharePercent: number
  pauseCount: number
  longestPauseMs: number
  pauseEvents: PauseEvent[]
  /** Optional enriched L1 observation commentary returned by external LLM */
  llmInsight?: string
}

export interface L2ExecutionAnalysis {
  fluencyScore: number
  overallTps: number
  executionTps: number
  tpsStabilityLabel: string
  rotationCount: number
  backtrackCount: number
  unmergedSameFaceCount: number
  excessiveAufCount: number
  totalErrorCount: number
  errorDetails: string[]
  /** Optional enriched L2 fingertrick/error commentary returned by external LLM */
  llmInsight?: string
}

export interface OptimizationSuggestion {
  id: string
  phase: CfopPhaseId | 'general'
  title: string
  detail: string
  impact: 'high' | 'medium' | 'low'
}

export interface TargetedDrillPlan {
  id: string
  title: string
  targetModule: 'F2L' | 'OLL' | 'PLL' | '层先法' | '桥式 (Roux)'
  reason: string
  goal: string
}

export interface AlternativeSolutionNote {
  phaseLabel: string
  originalMoves: string
  suggestedMoves: string
  explanation: string
}

export interface L3SummaryOptimization {
  bottleneckPhase: CfopPhaseId | null
  summary: string
  alternativeSolution?: AlternativeSolutionNote
  optimizationTips: OptimizationSuggestion[]
  targetedDrills: TargetedDrillPlan[]
}

export interface AiLlmMeta {
  usedExternalLlm: boolean
  providerLabel: string
  protocol?: AiApiProtocol
  model?: string
  thinkingDepth?: AiThinkingDepth
  latencyMs?: number
  cached?: boolean
  reasoningContent?: string
  fallbackReason?: string
}

export interface AiSolveAnalysisReport {
  generatedAt: string
  solveTitle: string
  totalDurationMs: number
  totalMoves: number
  solved: boolean
  l1: L1ProcessAnalysis
  l2: L2ExecutionAnalysis
  l3: L3SummaryOptimization
  llmMeta: AiLlmMeta
  llmPromptPayload: string
}

interface OrientationFaces {
  bottom: FaceDirKey
  top: FaceDirKey
  sides: [FaceDirKey, FaceDirKey, FaceDirKey, FaceDirKey]
}

const ORIENTATIONS: readonly OrientationFaces[] = [
  { bottom: 'ny', top: 'py', sides: ['pz', 'px', 'nz', 'nx'] },
  { bottom: 'py', top: 'ny', sides: ['pz', 'nx', 'nz', 'px'] },
  { bottom: 'pz', top: 'nz', sides: ['py', 'px', 'ny', 'nx'] },
  { bottom: 'nz', top: 'pz', sides: ['py', 'nx', 'ny', 'px'] },
  { bottom: 'px', top: 'nx', sides: ['py', 'nz', 'ny', 'pz'] },
  { bottom: 'nx', top: 'px', sides: ['py', 'pz', 'ny', 'nz'] }
]

const FACE_COLOR_ZH: Record<FaceColor, string> = {
  U: '黄面',
  D: '白面',
  F: '绿面',
  B: '蓝面',
  R: '橙面',
  L: '红面'
}

function getCenterColors(cubies: Cubie3D[]): Record<FaceDirKey, FaceColor> {
  const map: Partial<Record<FaceDirKey, FaceColor>> = {}
  for (const c of cubies) {
    const keys = Object.keys(c.stickers) as FaceDirKey[]
    if (keys.length === 1) {
      map[keys[0]] = c.stickers[keys[0]]!
    }
  }
  return map as Record<FaceDirKey, FaceColor>
}

function inspectOrientationProgress(
  cubies: Cubie3D[],
  orient: OrientationFaces
): { crossSolved: boolean; f2lSolved: boolean; ollSolved: boolean; bottomColor: FaceColor } {
  const centers = getCenterColors(cubies)
  const bColor = centers[orient.bottom]
  const tColor = centers[orient.top]

  let bottomEdgesOk = 0
  let bottomCornersOk = 0
  let midEdgesOk = 0
  let topStickersOk = 0

  for (const c of cubies) {
    const keys = Object.keys(c.stickers) as FaceDirKey[]
    const hasB = Boolean(c.stickers[orient.bottom])
    const hasT = Boolean(c.stickers[orient.top])

    if (hasT && c.stickers[orient.top] === tColor) {
      topStickersOk += 1
    }

    if (keys.length === 2 && hasB) {
      const sideKey = keys.find((k) => k !== orient.bottom)!
      if (c.stickers[orient.bottom] === bColor && c.stickers[sideKey] === centers[sideKey]) {
        bottomEdgesOk += 1
      }
    } else if (keys.length === 3 && hasB) {
      if (keys.every((k) => c.stickers[k] === centers[k])) bottomCornersOk += 1
    } else if (keys.length === 2 && !hasB && !hasT) {
      if (keys.every((k) => c.stickers[k] === centers[k])) midEdgesOk += 1
    }
  }

  const crossSolved = bottomEdgesOk === 4
  const f2lSolved = crossSolved && bottomCornersOk === 4 && midEdgesOk === 4
  const ollSolved = f2lSolved && topStickersOk === 9

  return { crossSolved, f2lSolved, ollSolved, bottomColor: bColor }
}

function moveQuarterSigned(token: string): number {
  const suffix = token.slice(1)
  if (suffix === "'") return -1
  if (suffix === '2' || suffix === "2'") return 2
  return 1
}

function isImmediateInverse(a: string, b: string): boolean {
  if (!a || !b || a[0] !== b[0]) return false
  const qa = moveQuarterSigned(a)
  const qb = moveQuarterSigned(b)
  return (qa + qb + 4) % 4 === 0
}

/**
 * L2 helper: analyzes move sequence for backtrack reversals, unmerged same-face turns,
 * excessive U-spin AUF hesitation, and cube rotations.
 */
export function analyzeMoveMistakesAndRotations(moves: readonly string[]): {
  rotationCount: number
  backtrackCount: number
  unmergedSameFaceCount: number
  excessiveAufCount: number
  totalErrorCount: number
  errorDetails: string[]
} {
  let rotationCount = 0
  let backtrackCount = 0
  let unmergedSameFaceCount = 0
  let excessiveAufCount = 0
  const errorDetails: string[] = []

  for (let i = 0; i < moves.length; i++) {
    const curr = moves[i]
    if (/^[xyz]/.test(curr)) {
      rotationCount += 1
    }
    if (i > 0) {
      const prev = moves[i - 1]
      if (prev[0] === curr[0] && !/^[xyz]/.test(curr[0])) {
        if (isImmediateInverse(prev, curr)) {
          backtrackCount += 1
          errorDetails.push(`第 ${i}–${i + 1} 步出现回退撤销（${prev} → ${curr}）`)
        } else {
          unmergedSameFaceCount += 1
          errorDetails.push(`第 ${i}–${i + 1} 步同面未合并（${prev} ${curr}）`)
        }
      }
    }
    if (i >= 2 && moves[i - 2][0] === 'U' && moves[i - 1][0] === 'U' && curr[0] === 'U') {
      excessiveAufCount += 1
      errorDetails.push(`第 ${i - 1}–${i + 1} 步连续 3 次顶层找槽/AUF 试探（${moves[i - 2]} ${moves[i - 1]} ${curr}）`)
    }
  }

  const totalErrorCount = backtrackCount + unmergedSameFaceCount + excessiveAufCount
  return {
    rotationCount,
    backtrackCount,
    unmergedSameFaceCount,
    excessiveAufCount,
    totalErrorCount,
    errorDetails
  }
}

function ratePhase(id: CfopPhaseId, sharePct: number, moveCount: number, durationMs: number): PhaseRating {
  if (moveCount === 0 && durationMs === 0) return 'skipped'
  if (id === 'cross') {
    if (sharePct <= 14 && moveCount <= 8) return 'excellent'
    if (sharePct <= 19 && moveCount <= 10) return 'good'
    if (sharePct <= 25) return 'slow'
    return 'bottleneck'
  }
  if (id === 'f2l') {
    if (sharePct <= 48 && moveCount <= 28) return 'excellent'
    if (sharePct <= 55) return 'good'
    if (sharePct <= 63) return 'slow'
    return 'bottleneck'
  }
  if (id === 'oll') {
    if (sharePct <= 17) return 'excellent'
    if (sharePct <= 22) return 'good'
    if (sharePct <= 28) return 'slow'
    return 'bottleneck'
  }
  if (sharePct <= 19) return 'excellent'
  if (sharePct <= 25) return 'good'
  if (sharePct <= 31) return 'slow'
  return 'bottleneck'
}

/**
 * Deterministic 0ms local L1 + L2 + fallback L3 analyzer.
 */
export function analyzeSolveL1L3Local(input: SolveAnalysisInput): AiSolveAnalysisReport {
  const scrambleMoves = expandFormulaMoves(input.scramble)
  const inspectionMoves = expandFormulaMoves(input.inspection || '')
  const solutionMoves = expandFormulaMoves(input.solution)
  const totalDurationMs = Math.max(100, Math.round(input.totalDurationMs || 3000))
  const totalMoves = solutionMoves.length
  const overallTps = totalMoves > 0 ? Math.round((totalMoves / (totalDurationMs / 1000)) * 100) / 100 : 0

  // Replay scramble + inspection + solution on real 3D cubies
  let state = createSolvedCubies(3)
  for (const m of scrambleMoves) state = applyMoveToCubies(state, m, 3)
  for (const m of inspectionMoves) state = applyMoveToCubies(state, m, 3)

  const states: Cubie3D[][] = [state]
  for (const m of solutionMoves) {
    state = applyMoveToCubies(state, m, 3)
    states.push(state)
  }
  const solved = isCubiesSolved(state)

  // Detect color-neutral CFOP milestones across all 6 bottom orientations
  let bestCrossIdx = -1
  let bestF2lIdx = -1
  let bestOllIdx = -1
  let bestCrossColor: FaceColor | null = null
  let bestScore = -1

  for (const orient of ORIENTATIONS) {
    let crossIdx = -1
    let f2lIdx = -1
    let ollIdx = -1
    let bColor: FaceColor = 'D'

    for (let i = 1; i < states.length; i++) {
      const p = inspectOrientationProgress(states[i], orient)
      bColor = p.bottomColor
      if (crossIdx === -1 && p.crossSolved) crossIdx = i
      if (f2lIdx === -1 && p.f2lSolved) f2lIdx = i
      if (ollIdx === -1 && p.ollSolved) ollIdx = i
    }

    const score =
      (f2lIdx > 0 ? 100 : 0) +
      (ollIdx > 0 ? 40 : 0) +
      (crossIdx > 0 ? 30 : 0) +
      (orient.bottom === 'ny' ? 5 : 0)

    if (score > bestScore) {
      bestScore = score
      bestCrossIdx = crossIdx
      bestF2lIdx = f2lIdx
      bestOllIdx = ollIdx
      bestCrossColor = bColor
    }
  }

  const hasRealCfopSplit = bestF2lIdx > 0
  const crossEnd = hasRealCfopSplit
    ? Math.max(0, bestCrossIdx > 0 && bestCrossIdx <= bestF2lIdx ? bestCrossIdx : Math.min(bestF2lIdx, Math.round(totalMoves * 0.16)))
    : Math.min(totalMoves, Math.round(totalMoves * 0.16))
  const f2lEnd = hasRealCfopSplit
    ? bestF2lIdx
    : Math.min(totalMoves, Math.max(crossEnd, Math.round(totalMoves * 0.68)))
  const ollEnd = hasRealCfopSplit
    ? bestOllIdx >= f2lEnd
      ? bestOllIdx
      : totalMoves
    : Math.min(totalMoves, Math.max(f2lEnd, Math.round(totalMoves * 0.85)))
  const pllEnd = totalMoves

  const slices: Array<{ id: CfopPhaseId; label: string; start: number; end: number; ideal: [number, number] }> = [
    { id: 'cross', label: 'Cross 十字', start: 0, end: crossEnd, ideal: [10, 14] },
    { id: 'f2l', label: 'F2L 前两层', start: crossEnd, end: f2lEnd, ideal: [46, 52] },
    { id: 'oll', label: 'OLL 顶层翻色', start: f2lEnd, end: ollEnd, ideal: [15, 19] },
    { id: 'pll', label: 'PLL 顶层归位', start: ollEnd, end: pllEnd, ideal: [18, 23] }
  ]

  const phaseForMoveIndex = (idx: number): CfopPhaseId => {
    if (idx < crossEnd) return 'cross'
    if (idx < f2lEnd) return 'f2l'
    if (idx < ollEnd) return 'oll'
    return 'pll'
  }

  // L1 Pause & Per-Move Timing Analysis
  const hasRealTimestamps =
    Array.isArray(input.moveTimestampsMs) && input.moveTimestampsMs.length === totalMoves && totalMoves > 0
  const ts = input.moveTimestampsMs ?? []

  const avgStepMs = totalMoves > 0 ? totalDurationMs / totalMoves : 200
  const effectivePauseThresholdMs =
    input.pauseThresholdMode === 'manual' && typeof input.customPauseThresholdMs === 'number'
      ? Math.max(200, Math.min(1200, Math.round(input.customPauseThresholdMs)))
      : Math.max(350, Math.round(avgStepMs * 2.5))

  const pauseEvents: PauseEvent[] = []
  const phasePauseMap: Record<CfopPhaseId, number> = { cross: 0, f2l: 0, oll: 0, pll: 0 }
  const deltas: number[] = []

  if (hasRealTimestamps) {
    for (let i = 0; i < totalMoves; i++) {
      const prevT = i === 0 ? 0 : ts[i - 1]
      const delta = Math.max(0, Math.round(ts[i] - prevT))
      deltas.push(delta)
      if (i > 0 && delta >= effectivePauseThresholdMs) {
        const ph = phaseForMoveIndex(i)
        pauseEvents.push({
          moveIndex: i + 1,
          phase: ph,
          durationMs: delta,
          beforeMove: solutionMoves[i - 1],
          afterMove: solutionMoves[i]
        })
        phasePauseMap[ph] += delta
      }
    }
  }

  const totalPauseMs = pauseEvents.reduce((acc, e) => acc + e.durationMs, 0)
  const pauseSharePercent = totalDurationMs > 0 ? Math.round((totalPauseMs / totalDurationMs) * 1000) / 10 : 0
  const longestPauseMs = pauseEvents.length > 0 ? Math.max(...pauseEvents.map((e) => e.durationMs)) : 0

  const getSliceDurationMs = (start: number, end: number): number => {
    const count = Math.max(0, end - start)
    if (count === 0 || totalMoves === 0) return 0
    if (hasRealTimestamps) {
      const tStart = start === 0 ? 0 : ts[start - 1]
      const tEnd = ts[end - 1]
      return Math.max(0, Math.round(tEnd - tStart))
    }
    return Math.round((count / totalMoves) * totalDurationMs)
  }

  const phases: CfopPhaseBreakdown[] = slices.map((s) => {
    const moves = solutionMoves.slice(s.start, s.end)
    const durationMs = getSliceDurationMs(s.start, s.end)
    const pauseMs = phasePauseMap[s.id]
    const sharePercent = totalDurationMs > 0 ? Math.round((durationMs / totalDurationMs) * 1000) / 10 : 0
    const tps = durationMs > 0 ? Math.round((moves.length / (durationMs / 1000)) * 100) / 100 : 0
    const rating = ratePhase(s.id, sharePercent, moves.length, durationMs)

    let note = ''
    if (rating === 'skipped') {
      note = s.id === 'pll' ? '触发跳 PLL（OLLCP / ZBLL 一步归位）' : '本阶段 0 步跳过'
    } else if (s.id === 'f2l') {
      note =
        pauseMs > 0
          ? `F2L 耗时 ${(durationMs / 1000).toFixed(2)}s（其中观察停顿 ${(pauseMs / 1000).toFixed(2)}s）`
          : `F2L 共 ${moves.length} 步，耗时 ${(durationMs / 1000).toFixed(2)}s（占比 ${sharePercent}%）`
    } else {
      note = `${moves.length} 步 · ${(durationMs / 1000).toFixed(2)}s（${tps} TPS）`
    }

    return {
      id: s.id,
      label: s.label,
      moves,
      moveCount: moves.length,
      durationMs,
      pauseMs,
      sharePercent,
      tps,
      idealShareRange: s.ideal,
      rating,
      note
    }
  })

  // L2 Execution Fluency & Mistakes
  const mistakes = analyzeMoveMistakesAndRotations(solutionMoves)
  const netExecMs = Math.max(100, totalDurationMs - totalPauseMs)
  const executionTps = totalMoves > 0 ? Math.round((totalMoves / (netExecMs / 1000)) * 100) / 100 : 0

  // Compute TPS rhythm smoothness from per-move interval CV when timestamps exist
  let rhythmPenalty = 0
  let tpsStabilityLabel = hasRealTimestamps ? '节奏流畅' : '按步骤结构评估'
  if (deltas.length >= 4) {
    const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length
    const variance = deltas.reduce((a, b) => a + (b - mean) ** 2, 0) / deltas.length
    const cv = mean > 0 ? Math.sqrt(variance) / mean : 0
    if (cv > 1.0) {
      rhythmPenalty = 18
      tpsStabilityLabel = '波动较大（停顿断层明显）'
    } else if (cv > 0.65) {
      rhythmPenalty = 9
      tpsStabilityLabel = '中等波动（偶发观察卡顿）'
    } else {
      tpsStabilityLabel = '连贯稳定（手速均匀）'
    }
  }

  const rawFluency =
    100 -
    mistakes.backtrackCount * 12 -
    mistakes.unmergedSameFaceCount * 6 -
    mistakes.excessiveAufCount * 8 -
    Math.max(0, mistakes.rotationCount - 3) * 4 -
    Math.round(pauseSharePercent * 0.45) -
    rhythmPenalty
  const fluencyScore = totalMoves === 0 ? 0 : Math.max(20, Math.min(100, rawFluency))

  // L3 Bottleneck & Local Coaching Synthesis
  let bottleneckPhase: CfopPhaseId | null = null
  let worstExcess = -Infinity
  for (const ph of phases) {
    if (ph.rating === 'skipped') continue
    const excess = ph.sharePercent - ph.idealShareRange[1]
    if (excess > worstExcess) {
      worstExcess = excess
      bottleneckPhase = ph.id
    }
  }

  const f2lPhase = phases.find((p) => p.id === 'f2l')!
  const crossPhase = phases.find((p) => p.id === 'cross')!
  const ollPhase = phases.find((p) => p.id === 'oll')!
  const pllPhase = phases.find((p) => p.id === 'pll')!

  const optimizationTips: OptimizationSuggestion[] = []
  if (pauseEvents.length > 0) {
    optimizationTips.push({
      id: 'tip-l1-pauses',
      phase: f2lPhase.pauseMs >= crossPhase.pauseMs ? 'f2l' : 'general',
      title: `L1 检测到 ${pauseEvents.length} 次观察停顿（累计 ${(totalPauseMs / 1000).toFixed(2)}s，占 ${pauseSharePercent}%）`,
      detail: `最长停顿 ${(longestPauseMs / 1000).toFixed(2)}s（位于第 ${pauseEvents.reduce((a, b) => (b.durationMs > a.durationMs ? b : a)).moveIndex} 步前）。降速 15% 练习预判下一组槽位，比盲目拉高爆发手速更能直接提速。`,
      impact: 'high'
    })
  }
  if (f2lPhase.moveCount > 0 && (f2lPhase.sharePercent > 52 || f2lPhase.moveCount > 28)) {
    optimizationTips.push({
      id: 'tip-f2l-lookahead',
      phase: 'f2l',
      title: `重点压缩 F2L 时长（${(f2lPhase.durationMs / 1000).toFixed(2)}s · 占 ${f2lPhase.sharePercent}%）`,
      detail: `F2L 消耗 ${f2lPhase.moveCount} 步。优先将前两组入至后槽（BL / BR）保留前方视野，并减少入槽前的试探性 U 转。`,
      impact: 'high'
    })
  }
  if (mistakes.totalErrorCount > 0) {
    optimizationTips.push({
      id: 'tip-l2-errors',
      phase: 'general',
      title: `L2 检出 ${mistakes.totalErrorCount} 次手法失误（回退 ${mistakes.backtrackCount} · 未合并 ${mistakes.unmergedSameFaceCount} · 多余 AUF ${mistakes.excessiveAufCount}）`,
      detail: `${mistakes.errorDetails.slice(0, 3).join('；')}。建议放慢单步确认指法起点，消除“转错再转回”的无效消耗。`,
      impact: 'high'
    })
  }
  if (mistakes.rotationCount > 3) {
    optimizationTips.push({
      id: 'tip-l2-rotations',
      phase: 'f2l',
      title: `整体换手偏多（共 ${mistakes.rotationCount} 次 x/y/z 旋转）`,
      detail: '过多整体翻面会打断手指节奏并增加重抓时间，建议练习左手槽位与后槽非换手入槽公式。',
      impact: 'medium'
    })
  }
  if (crossPhase.moveCount > 8) {
    optimizationTips.push({
      id: 'tip-cross-plan',
      phase: 'cross',
      title: `Cross 底十字步数可进一步精简（当前 ${crossPhase.moveCount} 步）`,
      detail: '3×3 底十字理论上界为 8 步，可在观察期先在脑中模拟完整十字路线并顺带锁定第一组 F2L。',
      impact: 'medium'
    })
  }
  if (optimizationTips.length === 0) {
    optimizationTips.push({
      id: 'tip-balanced',
      phase: 'f2l',
      title: `手法连贯度 ${fluencyScore}/100，整体节奏紧凑`,
      detail: '未检出明显回退失误，可尝试在最后一组 F2L 衔接控顶（Edge Control / ZBLS）冲刺更高上限。',
      impact: 'low'
    })
  }

  const targetedDrills: TargetedDrillPlan[] = []
  if (f2lPhase.sharePercent >= 50 || f2lPhase.pauseMs > 800 || bottleneckPhase === 'f2l') {
    targetedDrills.push({
      id: 'drill-f2l-lookahead',
      title: 'F2L 零停顿慢转观察（Lookahead）专项',
      targetModule: 'F2L',
      reason: `F2L 用时 ${(f2lPhase.durationMs / 1000).toFixed(2)}s（占比 ${f2lPhase.sharePercent}%）`,
      goal: '限定节拍 3–4 TPS 连续复原 15 把，在当前槽最后两步即锁定下一组角棱，力争 F2L 停顿占比压至 15% 以下。'
    })
  }
  if (ollPhase.moveCount > 10 || bottleneckPhase === 'oll') {
    targetedDrills.push({
      id: 'drill-oll-speed',
      title: 'OLL 57 态瞬时识别与手法提速',
      targetModule: 'OLL',
      reason: `OLL 阶段 ${ollPhase.moveCount} 步 · ${(ollPhase.durationMs / 1000).toFixed(2)}s`,
      goal: '在公式库 OLL 模块按形状分组盲抽，要求 0.4 秒内完成判断并零卡顿执行。'
    })
  }
  if (pllPhase.moveCount > 0 && (pllPhase.sharePercent >= 20 || bottleneckPhase === 'pll')) {
    targetedDrills.push({
      id: 'drill-pll-2sided',
      title: 'PLL 两面识别与零犹豫 AUF 衔接',
      targetModule: 'PLL',
      reason: `PLL 阶段 ${pllPhase.moveCount} 步 · ${(pllPhase.durationMs / 1000).toFixed(2)}s`,
      goal: '重点训练仅看前右两面即判别 PLL 形态，避免转 U 观察四面产生停顿。'
    })
  }
  if (targetedDrills.length === 0) {
    targetedDrills.push({
      id: 'drill-f2l-slot',
      title: 'F2L 非标槽位与后槽无换手强化',
      targetModule: 'F2L',
      reason: `当前手法连贯评分 ${fluencyScore}/100，可进一步优化换手与步数效率`,
      goal: '前往公式库 F2L「槽内还原 / 连体拆分」分组强化无 y 转入槽。'
    })
  }

  const crossColorStr = bestCrossColor ? FACE_COLOR_ZH[bestCrossColor] : '未知底面'
  const bottleneckObj = phases.find((p) => p.id === bottleneckPhase)
  const summary =
    totalMoves === 0
      ? '暂无可分析的还原步骤，请先用智能魔方完成一次复原或从计时记录导入。'
      : `本把共 ${totalMoves} 步、总耗时 ${(totalDurationMs / 1000).toFixed(2)}s（综合 ${overallTps} TPS / 净手速 ${executionTps} TPS，底十字为${crossColorStr}）。L1 拆解显示 F2L 耗时 ${(f2lPhase.durationMs / 1000).toFixed(2)}s（占比 ${f2lPhase.sharePercent}%）${
          pauseEvents.length > 0 ? `，共出现 ${pauseEvents.length} 次观察停顿（累计 ${(totalPauseMs / 1000).toFixed(2)}s）` : ''
        }；L2 手法连贯度 ${fluencyScore}/100、检出 ${mistakes.totalErrorCount} 次操作失误与 ${mistakes.rotationCount} 次整体换手${
          bottleneckObj ? `。建议优先突破「${bottleneckObj.label}」。` : '。'
        }`

  const l1: L1ProcessAnalysis = {
    timingSource: hasRealTimestamps ? 'smart-cube-timestamps' : 'estimated-by-moves',
    detectedCrossColor: bestCrossColor,
    phases,
    effectivePauseThresholdMs,
    totalPauseMs,
    pauseSharePercent,
    pauseCount: pauseEvents.length,
    longestPauseMs,
    pauseEvents
  }

  const l2: L2ExecutionAnalysis = {
    fluencyScore,
    overallTps,
    executionTps,
    tpsStabilityLabel,
    rotationCount: mistakes.rotationCount,
    backtrackCount: mistakes.backtrackCount,
    unmergedSameFaceCount: mistakes.unmergedSameFaceCount,
    excessiveAufCount: mistakes.excessiveAufCount,
    totalErrorCount: mistakes.totalErrorCount,
    errorDetails: mistakes.errorDetails
  }

  const l3: L3SummaryOptimization = {
    bottleneckPhase,
    summary,
    optimizationTips,
    targetedDrills
  }

  const promptPayload = buildL1L3PromptPayload(input, l1, l2)

  return {
    generatedAt: new Date().toISOString(),
    solveTitle: input.title,
    totalDurationMs,
    totalMoves,
    solved,
    l1,
    l2,
    l3,
    llmMeta: {
      usedExternalLlm: false,
      providerLabel: '本地 L1–L3 离线精准引擎'
    },
    llmPromptPayload: promptPayload
  }
}

export function buildL1L3PromptPayload(
  input: SolveAnalysisInput,
  l1: L1ProcessAnalysis,
  l2: L2ExecutionAnalysis
): string {
  const phaseLines = l1.phases
    .map(
      (p) =>
        `- ${p.label}: ${(p.durationMs / 1000).toFixed(2)}s (${p.sharePercent}%), ${p.moveCount}步, ${p.tps} TPS, 停顿 ${(p.pauseMs / 1000).toFixed(2)}s, 公式=[${p.moves.join(' ')}]`
    )
    .join('\n')

  const pauseLines =
    l1.pauseEvents.length > 0
      ? l1.pauseEvents
          .slice(0, 8)
          .map((e) => `第${e.moveIndex}步(${e.phase.toUpperCase()}): ${e.durationMs}ms (${e.beforeMove} -> ${e.afterMove})`)
          .join('; ')
      : l1.timingSource === 'estimated-by-moves'
        ? '无逐动硬件时间戳（静态步骤估算）'
        : '无超过阈值的明显停顿'

  return [
    `复原标题: ${input.title}`,
    `打乱公式: ${input.scramble}`,
    input.inspection ? `观察旋转: ${input.inspection}` : '',
    `还原步骤: ${input.solution}`,
    `总耗时: ${(input.totalDurationMs / 1000).toFixed(2)}s | 总步数: ${expandFormulaMoves(input.solution).length} STM`,
    ``,
    `[L1 本地精准测算 - 还原过程与停顿观察]`,
    phaseLines,
    `停顿判定阈值: ${l1.effectivePauseThresholdMs}ms | 停顿总次数: ${l1.pauseCount} | 累计停顿: ${(l1.totalPauseMs / 1000).toFixed(2)}s (${l1.pauseSharePercent}%) | 最长停顿: ${(l1.longestPauseMs / 1000).toFixed(2)}s`,
    `停顿明细: ${pauseLines}`,
    ``,
    `[L2 本地精准测算 - 手法连贯性与错误次数]`,
    `连贯评分: ${l2.fluencyScore}/100 | 综合TPS: ${l2.overallTps} | 净手速TPS: ${l2.executionTps} | 节奏评价: ${l2.tpsStabilityLabel}`,
    `整体换手(x/y/z): ${l2.rotationCount}次 | 错误总数: ${l2.totalErrorCount}次 (回退撤销=${l2.backtrackCount}, 未合并同面=${l2.unmergedSameFaceCount}, 连续顶层试探=${l2.excessiveAufCount})`,
    l2.errorDetails.length > 0 ? `失误明细: ${l2.errorDetails.slice(0, 6).join('; ')}` : `失误明细: 无明显回退失误`
  ]
    .filter(Boolean)
    .join('\n')
}

export function buildL1L3SystemPrompt(locale: AppLocale = 'zh-CN'): string {
  if (locale === 'en-US') {
    return `You are a concise WCA 3x3 speedcubing coach. Given exact 3D-computed L1 (phases & pauses) and L2 (fluency & mistakes) telemetry, reply in English with crisp, high-density coaching (1–2 short sentences per field to minimize latency).
Never alter the provided move counts, timings, or mistake counts.
Output ONLY valid compact JSON (no markdown fences or extra text):
{"l1Insight":"1-2 crisp sentences on F2L share & pause spots","l2Insight":"1-2 crisp sentences on TPS gap, rotations & mistakes","l3Summary":"2-3 crisp sentences on top speed bottleneck","alternativeSolution":{"phaseLabel":"e.g. F2L Slot 4","originalMoves":"short segment","suggestedMoves":"cleaner alg","explanation":"1 short sentence why better"},"optimizationTips":[{"phase":"f2l","title":"short title","detail":"1 actionable sentence","impact":"high"}],"targetedDrills":[{"title":"drill name","targetModule":"F2L","reason":"short reason","goal":"quantified drill target"}]}
Keep optimizationTips to 2–3 items and targetedDrills to 1–2 items. targetModule must be one of "F2L"|"OLL"|"PLL"|"层先法"|"桥式 (Roux)"; phase must be "cross"|"f2l"|"oll"|"pll"|"general".`
  }

  return `你是专业 WCA 三阶速拧教练。基于已精确测算的 L1（阶段与停顿）和 L2（手法连贯与失误）硬数据，用极简高密度中文输出复盘（每段 1–2 句直击痛点，勿废话以加快响应）。
严禁篡改步数、毫秒数与错误数。严格仅输出合法紧凑 JSON（不要多余文字）：
{"l1Insight":"1-2句点评F2L占比与停顿","l2Insight":"1-2句点评净手速差距、换手与失误","l3Summary":"2-3句总结最优先提速抓手","alternativeSolution":{"phaseLabel":"如F2L某段","originalMoves":"原片段","suggestedMoves":"更顺手改法","explanation":"1句说明优势"},"optimizationTips":[{"phase":"f2l","title":"短标题","detail":"1句可执行建议","impact":"high"}],"targetedDrills":[{"title":"专项训练名","targetModule":"F2L","reason":"原因","goal":"可量化目标"}]}
optimizationTips 精简至 2–3 条，targetedDrills 精简至 1–2 条。targetModule 仅限 "F2L"|"OLL"|"PLL"|"层先法"|"桥式 (Roux)"，phase 仅限 "cross"|"f2l"|"oll"|"pll"|"general"。`
}

export const L1_L3_SYSTEM_PROMPT = buildL1L3SystemPrompt('zh-CN')

/**
 * Extracts human-readable partial field values from a streaming JSON coaching response
 * so the UI can show clean prose arriving live instead of raw JSON punctuation.
 */
export function extractStreamingCoachingPreview(rawStream: string): {
  l1?: string
  l2?: string
  l3?: string
  rawFallback?: string
} {
  const extractField = (key: string): string | undefined => {
    const marker = `"${key}"`
    const keyIdx = rawStream.indexOf(marker)
    if (keyIdx < 0) return undefined
    const colonIdx = rawStream.indexOf(':', keyIdx + marker.length)
    if (colonIdx < 0) return undefined
    const quoteIdx = rawStream.indexOf('"', colonIdx + 1)
    if (quoteIdx < 0) return undefined
    let out = ''
    let escaped = false
    for (let i = quoteIdx + 1; i < rawStream.length; i++) {
      const ch = rawStream[i]
      if (escaped) {
        if (ch === 'n') out += '\n'
        else if (ch === 't') out += ' '
        else out += ch
        escaped = false
        continue
      }
      if (ch === '\\') {
        escaped = true
        continue
      }
      if (ch === '"') break
      out += ch
    }
    return out.trim() || undefined
  }

  const l1 = extractField('l1Insight')
  const l2 = extractField('l2Insight')
  const l3 = extractField('l3Summary')
  if (l1 || l2 || l3) {
    return { l1, l2, l3 }
  }
  const cleanRaw = rawStream.replace(/^```(?:json)?\s*/i, '').trim()
  return cleanRaw && !cleanRaw.startsWith('{') ? { rawFallback: cleanRaw } : {}
}

/**
 * Merges external LLM structured JSON output (or graceful plain-text fallback) into our deterministic
 * 3D L1/L2 factual telemetry without ever corrupting exact hard numbers.
 */
export function mergeExternalLlmIntoReport(
  baseReport: AiSolveAnalysisReport,
  rawLlmContent: string,
  meta: {
    protocol: AiApiProtocol
    model: string
    latencyMs: number
    thinkingDepth?: AiThinkingDepth
    reasoningContent?: string
  }
): AiSolveAnalysisReport {
  const trimmed = rawLlmContent.trim()
  let parsed: Record<string, unknown> | null = null

  const jsonMatch = trimmed.match(/\{[\s\S]*\}/)
  if (jsonMatch) {
    try {
      parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>
    } catch {
      parsed = null
    }
  }

  const next: AiSolveAnalysisReport = {
    ...baseReport,
    l1: { ...baseReport.l1 },
    l2: { ...baseReport.l2 },
    l3: { ...baseReport.l3 },
    llmMeta: {
      usedExternalLlm: true,
      providerLabel: `${meta.model}`,
      protocol: meta.protocol,
      model: meta.model,
      thinkingDepth: meta.thinkingDepth,
      latencyMs: meta.latencyMs,
      reasoningContent: meta.reasoningContent
    }
  }

  if (!parsed) {
    if (trimmed.length > 0) {
      next.l3.summary = trimmed.slice(0, 1800)
    }
    return next
  }

  if (typeof parsed.l1Insight === 'string' && parsed.l1Insight.trim()) {
    next.l1.llmInsight = parsed.l1Insight.trim()
  }
  if (typeof parsed.l2Insight === 'string' && parsed.l2Insight.trim()) {
    next.l2.llmInsight = parsed.l2Insight.trim()
  }
  if (typeof parsed.l3Summary === 'string' && parsed.l3Summary.trim()) {
    next.l3.summary = parsed.l3Summary.trim()
  }

  if (parsed.alternativeSolution && typeof parsed.alternativeSolution === 'object') {
    const alt = parsed.alternativeSolution as Record<string, unknown>
    const suggestedMoves = typeof alt.suggestedMoves === 'string' ? alt.suggestedMoves.trim() : ''
    const explanation = typeof alt.explanation === 'string' ? alt.explanation.trim() : ''
    if (suggestedMoves && explanation) {
      next.l3.alternativeSolution = {
        phaseLabel: typeof alt.phaseLabel === 'string' && alt.phaseLabel.trim() ? alt.phaseLabel.trim() : '关键阶段',
        originalMoves: typeof alt.originalMoves === 'string' ? alt.originalMoves.trim() : '',
        suggestedMoves,
        explanation
      }
    }
  }

  if (Array.isArray(parsed.optimizationTips) && parsed.optimizationTips.length > 0) {
    const validPhases = new Set(['cross', 'f2l', 'oll', 'pll', 'general'])
    const validImpacts = new Set(['high', 'medium', 'low'])
    const mappedTips: OptimizationSuggestion[] = []
    parsed.optimizationTips.slice(0, 5).forEach((item, idx) => {
      if (!item || typeof item !== 'object') return
      const r = item as Record<string, unknown>
      const title = typeof r.title === 'string' ? r.title.trim() : ''
      const detail = typeof r.detail === 'string' ? r.detail.trim() : ''
      if (!title || !detail) return
      mappedTips.push({
        id: `llm-tip-${idx}`,
        phase: (validPhases.has(String(r.phase)) ? String(r.phase) : 'general') as CfopPhaseId | 'general',
        title,
        detail,
        impact: (validImpacts.has(String(r.impact)) ? String(r.impact) : 'medium') as 'high' | 'medium' | 'low'
      })
    })
    if (mappedTips.length > 0) next.l3.optimizationTips = mappedTips
  }

  if (Array.isArray(parsed.targetedDrills) && parsed.targetedDrills.length > 0) {
    const validModules = new Set(['F2L', 'OLL', 'PLL', '层先法', '桥式 (Roux)'])
    const mappedDrills: TargetedDrillPlan[] = []
    parsed.targetedDrills.slice(0, 4).forEach((item, idx) => {
      if (!item || typeof item !== 'object') return
      const r = item as Record<string, unknown>
      const title = typeof r.title === 'string' ? r.title.trim() : ''
      const goal = typeof r.goal === 'string' ? r.goal.trim() : ''
      if (!title || !goal) return
      mappedDrills.push({
        id: `llm-drill-${idx}`,
        title,
        targetModule: (validModules.has(String(r.targetModule)) ? String(r.targetModule) : 'F2L') as
          | 'F2L'
          | 'OLL'
          | 'PLL'
          | '层先法'
          | '桥式 (Roux)',
        reason: typeof r.reason === 'string' && r.reason.trim() ? r.reason.trim() : 'AI 综合 L1–L2 数据推荐',
        goal
      })
    })
    if (mappedDrills.length > 0) next.l3.targetedDrills = mappedDrills
  }

  return next
}

/**
 * Exports an AI solve analysis report to clean Markdown for clipboard sharing or study notes.
 */
export function formatAnalysisReportToMarkdown(report: AiSolveAnalysisReport): string {
  const lines: string[] = [
    `# 素魔 AI 复原复盘报告（L1–L3）`,
    ``,
    `- **复原标题**：${report.solveTitle}`,
    `- **总耗时 / 总步数**：${(report.totalDurationMs / 1000).toFixed(2)}s / ${report.totalMoves} STM`,
    `- **分析模型**：${report.llmMeta.model || report.llmMeta.providerLabel}${report.llmMeta.thinkingDepth ? `（思考深度：${report.llmMeta.thinkingDepth}）` : ''}`,
    ``,
    `## L1 · 还原过程与停顿观察`,
    ...report.l1.phases.map(
      (p) => `- **${p.label}**：${(p.durationMs / 1000).toFixed(2)}s（${p.sharePercent}%）· ${p.moveCount} 步 · ${p.tps} TPS`
    ),
    `- **观察停顿**：共 ${report.l1.pauseCount} 次，累计 ${(report.l1.totalPauseMs / 1000).toFixed(2)}s（占比 ${report.l1.pauseSharePercent}%），最长 ${(report.l1.longestPauseMs / 1000).toFixed(2)}s`,
    report.l1.llmInsight ? `\n> **AI L1 点评**：${report.l1.llmInsight}` : '',
    ``,
    `## L2 · 手法连贯性与错误次数`,
    `- **连贯评分**：${report.l2.fluencyScore}/100（${report.l2.tpsStabilityLabel}）`,
    `- **净手速 / 综合手速**：${report.l2.executionTps} / ${report.l2.overallTps} TPS`,
    `- **错误次数**：${report.l2.totalErrorCount} 次（回退 ${report.l2.backtrackCount} / 未合并 ${report.l2.unmergedSameFaceCount} / 连续 AUF ${report.l2.excessiveAufCount}）· 整体换手 ${report.l2.rotationCount} 次`,
    report.l2.llmInsight ? `\n> **AI L2 点评**：${report.l2.llmInsight}` : '',
    ``,
    `## L3 · 教练总结与优化建议`,
    report.l3.summary,
    report.l3.alternativeSolution
      ? `\n### 替代优化解法（${report.l3.alternativeSolution.phaseLabel}）\n- 原步骤：\`${report.l3.alternativeSolution.originalMoves}\`\n- 建议改法：\`${report.l3.alternativeSolution.suggestedMoves}\`\n- 说明：${report.l3.alternativeSolution.explanation}`
      : '',
    ``,
    `### 优化要点`,
    ...report.l3.optimizationTips.map((t) => `- **${t.title}**：${t.detail}`),
    ``,
    `### 针对性练习`,
    ...report.l3.targetedDrills.map((d) => `- **${d.title}**（${d.targetModule}）：${d.reason} → ${d.goal}`)
  ]
  return lines.filter((l) => l !== '').join('\n')
}
