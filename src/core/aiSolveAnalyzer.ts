/**
 * Extensible AI Solve Analysis Engine & Scaffold (v0.9.0).
 *
 * Architecture:
 * - `AiSolveAnalysisProvider` defines a clean pluggable contract so future local LLMs (Ollama)
 *   or user-configured AI endpoints can drop in seamlessly without refactoring UI components.
 * - `LocalCfopHeuristicProvider` ships built-in 100% offline: it simulates the solve on the
 *   real 3D cubie engine (color-neutral across all 6 faces) to split Cross / F2L / OLL / PLL,
 *   diagnose F2L timing bottlenecks, spot move cancellations, and prescribe targeted drills.
 */

import {
  applyMoveToCubies,
  createSolvedCubies,
  isCubiesSolved,
  type Cubie3D,
  type FaceDirKey
} from '@/core/cube3dEngine'
import { expandFormulaMoves, type FaceColor } from '@/core/cubeSimulator'

export type CfopPhaseId = 'cross' | 'f2l' | 'oll' | 'pll'
export type PhaseRating = 'excellent' | 'good' | 'slow' | 'bottleneck' | 'skipped'
export type AiProviderKind = 'local-cfop-heuristic' | 'external-llm-scaffold'

export interface SolveAnalysisInput {
  title: string
  scramble: string
  inspection?: string
  solution: string
  totalDurationMs: number
  /** Optional real millisecond offsets captured per move from a smart cube */
  moveTimestampsMs?: number[]
}

export interface CfopPhaseBreakdown {
  id: CfopPhaseId
  label: string
  moves: string[]
  moveCount: number
  durationMs: number
  sharePercent: number
  tps: number
  idealShareRange: [number, number]
  rating: PhaseRating
  note: string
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
  targetModule: 'F2L' | 'OLL' | 'PLL' | '层先法'
  reason: string
  goal: string
}

export interface AiSolveAnalysisReport {
  providerId: AiProviderKind
  providerLabel: string
  generatedAt: string
  solveTitle: string
  totalDurationMs: number
  totalMoves: number
  overallTps: number
  solved: boolean
  timingSource: 'smart-cube-timestamps' | 'estimated-by-moves'
  detectedCrossColor: FaceColor | null
  bottleneckPhase: CfopPhaseId | null
  summary: string
  phases: CfopPhaseBreakdown[]
  optimizationTips: OptimizationSuggestion[]
  targetedDrills: TargetedDrillPlan[]
  /** Reserved structured prompt payload for future LLM / local Ollama integration */
  llmPromptScaffold: string
}

export interface AiSolveAnalysisProvider {
  readonly id: AiProviderKind
  readonly label: string
  readonly ready: boolean
  readonly description: string
  analyze: (input: SolveAnalysisInput) => Promise<AiSolveAnalysisReport>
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
      const allMatch = keys.every((k) => c.stickers[k] === centers[k])
      if (allMatch) bottomCornersOk += 1
    } else if (keys.length === 2 && !hasB && !hasT) {
      const allMatch = keys.every((k) => c.stickers[k] === centers[k])
      if (allMatch) midEdgesOk += 1
    }
  }

  const crossSolved = bottomEdgesOk === 4
  const f2lSolved = crossSolved && bottomCornersOk === 4 && midEdgesOk === 4
  const ollSolved = f2lSolved && topStickersOk === 9

  return { crossSolved, f2lSolved, ollSolved, bottomColor: bColor }
}

/**
 * Finds adjacent redundant moves (e.g., `U` followed by `U'`, or `R` followed by `R` without merging into `R2`)
 * that indicate lookahead pauses or fingertrick hesitation.
 */
export function detectMoveInefficiencies(moves: readonly string[]): string[] {
  const issues: string[] = []
  for (let i = 1; i < moves.length; i++) {
    const prev = moves[i - 1]
    const curr = moves[i]
    if (!prev || !curr) continue
    if (prev[0] === curr[0] && !/^[xyz]/.test(prev[0])) {
      issues.push(`第 ${i}–${i + 1} 步出现同面连续转动（${prev} ${curr}）`)
    }
  }
  return issues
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
  // pll
  if (sharePct <= 19) return 'excellent'
  if (sharePct <= 25) return 'good'
  if (sharePct <= 31) return 'slow'
  return 'bottleneck'
}

export function analyzeSolveCfopSync(input: SolveAnalysisInput): AiSolveAnalysisReport {
  const scrambleMoves = expandFormulaMoves(input.scramble)
  const inspectionMoves = expandFormulaMoves(input.inspection || '')
  const solutionMoves = expandFormulaMoves(input.solution)
  const totalDurationMs = Math.max(100, Math.round(input.totalDurationMs || 3000))
  const totalMoves = solutionMoves.length
  const overallTps = totalMoves > 0 ? Math.round((totalMoves / (totalDurationMs / 1000)) * 100) / 100 : 0

  // Replay scramble + inspection on 3D cubies
  let state = createSolvedCubies(3)
  for (const m of scrambleMoves) state = applyMoveToCubies(state, m, 3)
  for (const m of inspectionMoves) state = applyMoveToCubies(state, m, 3)

  // Step through solution moves and record milestone indices for every orientation (color-neutral!)
  const states: Cubie3D[][] = [state]
  for (const m of solutionMoves) {
    state = applyMoveToCubies(state, m, 3)
    states.push(state)
  }
  const solved = isCubiesSolved(state)

  // Pick the orientation whose F2L (or Cross if unsolved) finishes earliest/cleanest
  let bestOrientation: OrientationFaces = ORIENTATIONS[0]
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
      bestOrientation = orient
      bestCrossIdx = crossIdx
      bestF2lIdx = f2lIdx
      bestOllIdx = ollIdx
      bestCrossColor = bColor
    }
  }
  void bestOrientation

  // Fallback proportional split when solve is custom/partial or non-CFOP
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

  // Compute per-phase duration using real smart-cube timestamps when available, else proportional to move count
  const hasRealTimestamps =
    Array.isArray(input.moveTimestampsMs) && input.moveTimestampsMs.length === totalMoves && totalMoves > 0
  const ts = input.moveTimestampsMs ?? []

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
    const sharePercent = totalDurationMs > 0 ? Math.round((durationMs / totalDurationMs) * 1000) / 10 : 0
    const tps = durationMs > 0 ? Math.round((moves.length / (durationMs / 1000)) * 100) / 100 : 0
    const rating = ratePhase(s.id, sharePercent, moves.length, durationMs)

    let note = ''
    if (rating === 'skipped') {
      note = s.id === 'pll' ? '触发跳 PLL（OLLCP / ZBLL 一步归位）' : '本阶段 0 步跳过'
    } else if (s.id === 'f2l') {
      note =
        sharePercent > 55
          ? `F2L 耗时占比 ${sharePercent}%（高于推荐区间 46%–52%），建议重点强化观察连贯性`
          : `F2L 共 ${moves.length} 步，耗时 ${(durationMs / 1000).toFixed(2)}s（占比 ${sharePercent}%），节奏紧凑`
    } else if (s.id === 'cross') {
      note =
        moves.length > 8
          ? `十字用了 ${moves.length} 步（理想 ≤ 8 步），可在 15 秒观察期提前规划完整底十字`
          : `十字 ${moves.length} 步完成，效率优秀`
    } else if (s.id === 'oll') {
      note = `顶层翻色 ${moves.length} 步，耗时 ${(durationMs / 1000).toFixed(2)}s`
    } else {
      note = `顶层归位 ${moves.length} 步，耗时 ${(durationMs / 1000).toFixed(2)}s`
    }

    return {
      id: s.id,
      label: s.label,
      moves,
      moveCount: moves.length,
      durationMs,
      sharePercent,
      tps,
      idealShareRange: s.ideal,
      rating,
      note
    }
  })

  // Identify primary bottleneck phase (prioritize bottleneck/slow ratings, then largest deviation above ideal upper bound)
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

  // Generate actionable optimization suggestions
  const optimizationTips: OptimizationSuggestion[] = []
  const f2lPhase = phases.find((p) => p.id === 'f2l')!
  const crossPhase = phases.find((p) => p.id === 'cross')!
  const ollPhase = phases.find((p) => p.id === 'oll')!
  const pllPhase = phases.find((p) => p.id === 'pll')!

  if (f2lPhase.moveCount > 0) {
    if (f2lPhase.sharePercent > 52 || f2lPhase.moveCount > 28) {
      optimizationTips.push({
        id: 'tip-f2l-lookahead',
        phase: 'f2l',
        title: `重点压缩 F2L 时长（当前 ${(f2lPhase.durationMs / 1000).toFixed(2)}s · 占总时长 ${f2lPhase.sharePercent}%）`,
        detail: `本把 F2L 消耗 ${f2lPhase.moveCount} 步。建议在入当前槽时提前用余光追踪下一组角棱，减少无意义 U 调整与整体换手（y / y'），并优先将前两组入到后槽（BL / BR）保留前方视野。`,
        impact: 'high'
      })
    } else {
      optimizationTips.push({
        id: 'tip-f2l-efficiency',
        phase: 'f2l',
        title: `F2L 节奏良好（${(f2lPhase.durationMs / 1000).toFixed(2)}s · ${f2lPhase.moveCount} 步）`,
        detail: '前两层占比控制在合理区间，可进一步尝试在最后两组 F2L 衔接控顶（Edge Control / Winter Variation）提升跳 OLL 概率。',
        impact: 'medium'
      })
    }
  }

  if (crossPhase.moveCount > 8 || crossPhase.sharePercent > 16) {
    optimizationTips.push({
      id: 'tip-cross-plan',
      phase: 'cross',
      title: `精简 Cross 底十字步数（当前 ${crossPhase.moveCount} 步）`,
      detail: '任意 3×3 打乱的底十字均可在 8 步以内解决。建议闭眼练习“观察期记住全部十字步骤”，并顺带追踪第一组 F2L 角棱位置。',
      impact: 'high'
    })
  }

  const redundancies = detectMoveInefficiencies(solutionMoves)
  if (redundancies.length > 0) {
    optimizationTips.push({
      id: 'tip-move-cancel',
      phase: 'general',
      title: `检测到 ${redundancies.length} 处可消步/犹豫冗余转动`,
      detail: `${redundancies.slice(0, 3).join('；')}。这类同面连续操作通常来自顶层观察停顿，提前判断 AUF 与换手方向可直接省去无效步数。`,
      impact: 'medium'
    })
  }

  if (pllPhase.rating === 'skipped') {
    optimizationTips.push({
      id: 'tip-pll-skip',
      phase: 'pll',
      title: '顶层实现跳 PLL（OLLCP / ZBLL 级别收尾）',
      detail: '顶层在 OLL 阶段直接完成全六面归位，省去了一整套 PLL 识别与执行耗时。',
      impact: 'low'
    })
  } else if (ollPhase.sharePercent + pllPhase.sharePercent > 40) {
    optimizationTips.push({
      id: 'tip-ll-recog',
      phase: ollPhase.sharePercent >= pllPhase.sharePercent ? 'oll' : 'pll',
      title: `顶层（OLL + PLL）合计占比 ${Math.round((ollPhase.sharePercent + pllPhase.sharePercent) * 10) / 10}%，提速空间明显`,
      detail: '建议固定两面判断法（2-Sided PLL Recognition），减少做 U 转看四面的停顿时间，同时训练高频公式的连贯指法。',
      impact: 'high'
    })
  }

  // Targeted practice drills linked directly to Formula Library modules
  const targetedDrills: TargetedDrillPlan[] = []
  if (f2lPhase.sharePercent >= 50 || f2lPhase.moveCount > 24 || bottleneckPhase === 'f2l') {
    targetedDrills.push({
      id: 'drill-f2l-slow',
      title: 'F2L 慢转无停顿（Lookahead）专项',
      targetModule: 'F2L',
      reason: `本次 F2L 用时 ${(f2lPhase.durationMs / 1000).toFixed(2)}s（${f2lPhase.sharePercent}%）`,
      goal: '放慢转速至 3–4 TPS，强迫自己在完成第 1 组入槽前锁定第 2 组位置，连续 20 把零停顿。'
    })
  }
  if (ollPhase.moveCount > 10 || bottleneckPhase === 'oll') {
    targetedDrills.push({
      id: 'drill-oll-recog',
      title: 'OLL 57 态快速识别与手法巩固',
      targetModule: 'OLL',
      reason: `本次 OLL 用时 ${(ollPhase.durationMs / 1000).toFixed(2)}s（${ollPhase.moveCount} 步）`,
      goal: '每天抽取 10 个易混淆 OLL 形态进行 0.5 秒内瞬时识别 + 单次连贯执行训练。'
    })
  }
  if (pllPhase.moveCount > 0 && (pllPhase.sharePercent >= 20 || bottleneckPhase === 'pll')) {
    targetedDrills.push({
      id: 'drill-pll-exec',
      title: 'PLL 21 态两面识别与 AUF 衔接训练',
      targetModule: 'PLL',
      reason: `本次 PLL 用时 ${(pllPhase.durationMs / 1000).toFixed(2)}s（${pllPhase.moveCount} 步）`,
      goal: '针对 G-Perm / N-Perm / V-Perm 等长公式进行分组节拍练习，将单条执行压至 1.2 秒内。'
    })
  }
  if (targetedDrills.length === 0) {
    targetedDrills.push({
      id: 'drill-f2l-advanced',
      title: 'F2L 进阶多角度入槽与控顶练习',
      targetModule: 'F2L',
      reason: '整体四阶段配比均衡，可进一步挑战非标槽位无换手解法',
      goal: '在公式库 F2L 模块中重点巩固“槽内还原”与“连体拆分”分组，冲刺更低步数。'
    })
  }

  const crossColorStr = bestCrossColor ? FACE_COLOR_ZH[bestCrossColor] : '未知底面'
  const bottleneckObj = phases.find((p) => p.id === bottleneckPhase)
  const summary =
    totalMoves === 0
      ? '暂无可分析的还原步骤，请先模拟一次世界纪录或用智能魔方完成一次复原。'
      : `本把共 ${totalMoves} 步、耗时 ${(totalDurationMs / 1000).toFixed(2)}s（${overallTps} TPS，识别底十字为${crossColorStr}）。其中 F2L 阶段耗时 ${(f2lPhase.durationMs / 1000).toFixed(2)}s（占比 ${f2lPhase.sharePercent}%，${f2lPhase.moveCount} 步）${
          bottleneckObj ? `；当前最值得优先优化的环节为「${bottleneckObj.label}」。` : '。'
        }`

  const llmPromptScaffold = [
    `[CubeBase AI Solve Analysis Context]`,
    `Title: ${input.title}`,
    `Scramble: ${input.scramble}`,
    input.inspection ? `Inspection: ${input.inspection}` : '',
    `Solution (${totalMoves} STM, ${(totalDurationMs / 1000).toFixed(2)}s, ${overallTps} TPS): ${input.solution}`,
    `CFOP Breakdown: ${phases.map((p) => `${p.id.toUpperCase()}=${(p.durationMs / 1000).toFixed(2)}s/${p.moveCount}m/${p.sharePercent}%`).join(', ')}`
  ]
    .filter(Boolean)
    .join('\n')

  return {
    providerId: 'local-cfop-heuristic',
    providerLabel: '本地离线 CFOP 诊断引擎（AI 骨架 v1）',
    generatedAt: new Date().toISOString(),
    solveTitle: input.title,
    totalDurationMs,
    totalMoves,
    overallTps,
    solved,
    timingSource: hasRealTimestamps ? 'smart-cube-timestamps' : 'estimated-by-moves',
    detectedCrossColor: bestCrossColor,
    bottleneckPhase,
    summary,
    phases,
    optimizationTips,
    targetedDrills,
    llmPromptScaffold
  }
}

export const localCfopAiProvider: AiSolveAnalysisProvider = {
  id: 'local-cfop-heuristic',
  label: '本地离线 CFOP 诊断引擎',
  ready: true,
  description: '纯离线逐动模拟 3D 魔方状态，自动拆分 Cross / F2L / OLL / PLL 时长与步数，生成优化解法与专项练习。',
  async analyze(input: SolveAnalysisInput): Promise<AiSolveAnalysisReport> {
    return analyzeSolveCfopSync(input)
  }
}

export const externalLlmScaffoldProvider: AiSolveAnalysisProvider = {
  id: 'external-llm-scaffold',
  label: '外部大模型 / 本地 Ollama 教练（接口骨架已预留）',
  ready: false,
  description: '已预留结构化 CFOP 复盘 Prompt 与 Provider 接口，后续接入本地 Ollama 或云端模型后可输出更深度的逐组 F2L 替代解法。',
  async analyze(input: SolveAnalysisInput): Promise<AiSolveAnalysisReport> {
    // Gracefully falls back to local heuristic analysis until external provider credentials/endpoint are configured
    return analyzeSolveCfopSync(input)
  }
}

export const AI_SOLVE_PROVIDERS: readonly AiSolveAnalysisProvider[] = [
  localCfopAiProvider,
  externalLlmScaffoldProvider
]
