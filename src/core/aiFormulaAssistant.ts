import { validateFormula } from '@/core/formulaValidator'
import type { AppLocale, CubeMode, GripHand, ModuleRecord } from '@/types/domain'

export interface AiFormulaProposal {
  id: string
  cubeMode: CubeMode
  moduleName: string
  setName?: string
  code: string
  stateName: string
  desc: string
  formula: string
  formattedFormula?: string
  hand: GripHand
  remark: string
  valid: boolean
  validationError?: string
  status: 'pending' | 'added' | 'duplicate' | 'error'
  statusMessage?: string
  targetModuleId?: number
  targetSetId?: number
  targetStateId?: number
}

export interface ParsedAiAssistantReply {
  displayText: string
  autoAddRequested: boolean
  proposals: AiFormulaProposal[]
}

const VALID_MODES = new Set<CubeMode>(['2x2', '3x3', '4x4'])
const VALID_HANDS = new Set<GripHand>(['top', 'middle', 'bottom', ''])

function normalizeCubeMode(raw: unknown, fallback: CubeMode = '3x3'): CubeMode {
  const s = String(raw || '').trim().toLowerCase()
  if (s === '2x2' || s === '2' || s === '二阶') return '2x2'
  if (s === '3x3' || s === '3' || s === '三阶') return '3x3'
  if (s === '4x4' || s === '4' || s === '四阶') return '4x4'
  return VALID_MODES.has(fallback) ? fallback : '3x3'
}

function normalizeHand(raw: unknown): GripHand {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'top' || s === '上起手') return 'top'
  if (s === 'bottom' || s === '下起手') return 'bottom'
  if (s === 'middle' || s === '中起手') return 'middle'
  return VALID_HANDS.has(s as GripHand) ? (s as GripHand) : 'middle'
}

export function buildAiAssistantSystemPrompt(
  locale: AppLocale,
  activeMode: CubeMode,
  existingModules: readonly ModuleRecord[]
): string {
  const modList = existingModules.map((m) => m.name).join(', ') || 'LBL, F2L, OLL, PLL'
  if (locale === 'en-US') {
    return [
      'You are SuMo AI Cubing Coach & Formula Librarian inside the SuMo Rubik\'s Cube app.',
      `Current active cube mode: ${activeMode}. Existing modules in this mode: ${modList}.`,
      'Answer user questions about speedcubing, fingertricks, lookahead, CFOP/Roux/Ortega/4x4 parity, and cube patterns concisely and accurately.',
      'IMPORTANT — Autonomous Formula Library Action:',
      'Whenever the user asks to add, save, create, recommend-and-add, or collect formulas/algorithms/cases into their formula library, append ONE fenced JSON block at the very end of your reply with language tag `sumo-formulas`:',
      '```sumo-formulas',
      '{',
      '  "autoAdd": true,',
      '  "items": [',
      '    {',
      '      "cubeMode": "3x3",',
      '      "moduleName": "OLL",',
      '      "setName": "AI Custom",',
      '      "code": "OLL-Sune-L",',
      '      "stateName": "Left Sune Alternative",',
      '      "desc": "Smooth left-hand Sune alternative",',
      '      "formula": "L\' U\' L U\' L\' U2 L",',
      '      "hand": "middle",',
      '      "remark": "Lefty OH / mirror execution"',
      '    }',
      '  ]',
      '}',
      '```',
      'Notation rules: strictly use standard space-separated WCA notation valid for the target cubeMode:',
      '- 2x2: U R F D L B with \', 2, x y z',
      '- 3x3: U R F D L B, M E S, Rw Lw Uw Dw Fw Bw (or r l u d f b), x y z, optional grouping parentheses (R U R\' U\')',
      '- 4x4: standard 3x3 moves + wide/slice moves Rw Lw Uw Dw Fw Bw, 2R 2L 2U 2D 2F 2B (space-separated!).',
      'Do NOT emit `sumo-formulas` when the user is only chatting or asking a theory question without wanting formulas added.'
    ].join('\n')
  }

  return [
    '你是「素魔 SuMo」魔方应用内置的 AI 魔方教练与公式库助手。',
    `用户当前所在阶数：${activeMode}；该阶数已有公式体系：${modList}。`,
    '请用简洁、专业、易懂的中文回答用户的魔方手法、观察、CFOP/桥式/层先/二阶/四阶特殊情况或花式图案问题。',
    '【重要能力：自由添加公式到用户的公式库】',
    '当用户希望添加、补充、收集、或让你推荐并写入新公式/替代手法/自定义状态/花式图案到公式库时，请在回复末尾附带唯一一个语言标记为 `sumo-formulas` 的 JSON 代码块：',
    '```sumo-formulas',
    '{',
    '  "autoAdd": true,',
    '  "items": [',
    '    {',
    '      "cubeMode": "3x3",',
    '      "moduleName": "OLL",',
    '      "setName": "AI 推荐公式",',
    '      "code": "OLL-Sune-L",',
    '      "stateName": "左手小鱼替代",',
    '      "desc": "适合左手顺手执行的小鱼手法",',
    '      "formula": "L\' U\' L U\' L\' U2 L",',
    '      "hand": "middle",',
    '      "remark": "左手镜像起手"',
    '    }',
    '  ]',
    '}',
    '```',
    '公式符号规范（务必严格遵守并用空格分隔每一步，确保可直接通过校验与 3D 演示）：',
    '- 2x2：仅使用 U R F D L B（含 \'、2）及整体转动 x y z；',
    '- 3x3：使用 U R F D L B、中层 M E S、双层 Rw Lw Uw Dw Fw Bw（或 r l u d f b）、x y z，可用括号如 (R U R\' U\')；',
    '- 4x4：支持三阶符号及双层/内层 Rw Lw Uw Dw Fw Bw、2R 2L 2U 2D 2F 2B（每步之间务必加空格，避免 U2R 连写）。',
    '如果用户只是普通聊天提问、没有表达添加公式的需求，请直接自然回复，不要附带 `sumo-formulas` 代码块。'
  ].join('\n')
}

export function parseAiAssistantReply(rawText: string, defaultMode: CubeMode = '3x3'): ParsedAiAssistantReply {
  const source = String(rawText || '')
  const fenceRegex = /```(?:sumo-formulas|sumo_formulas)\s*([\s\S]*?)```/i
  const match = source.match(fenceRegex)

  if (!match) {
    return {
      displayText: source.trim(),
      autoAddRequested: false,
      proposals: []
    }
  }

  const displayText = source.replace(fenceRegex, '').trim()
  const jsonBody = match[1].trim()

  try {
    const parsed = JSON.parse(jsonBody) as {
      autoAdd?: boolean
      items?: Array<Record<string, unknown>>
    }
    const rawItems = Array.isArray(parsed)
      ? (parsed as Array<Record<string, unknown>>)
      : Array.isArray(parsed?.items)
        ? parsed.items
        : []
    const autoAddRequested = Array.isArray(parsed) ? true : parsed?.autoAdd !== false

    const proposals: AiFormulaProposal[] = []
    for (let i = 0; i < rawItems.length; i++) {
      const rec = rawItems[i]
      if (!rec || typeof rec !== 'object') continue
      const formula = String(rec.formula ?? rec.alg ?? rec.algorithm ?? rec.content ?? '').trim()
      if (!formula) continue
      const cubeMode = normalizeCubeMode(rec.cubeMode ?? rec.mode, defaultMode)
      const moduleName = String(rec.moduleName ?? rec.module ?? rec.system ?? 'AI 自定义公式').trim() || 'AI 自定义公式'
      const setName = String(rec.setName ?? rec.set ?? '').trim() || undefined
      const stateName =
        String(rec.stateName ?? rec.name ?? rec.title ?? rec.code ?? `AI 公式 #${i + 1}`).trim() || `AI 公式 #${i + 1}`
      const code = String(rec.code ?? stateName).trim().slice(0, 24) || stateName.slice(0, 24)
      const desc = String(rec.desc ?? rec.description ?? '').trim()
      const remark = String(rec.remark ?? rec.note ?? '由 AI 助手生成').trim()
      const hand = normalizeHand(rec.hand)

      const check = validateFormula(formula, cubeMode)
      proposals.push({
        id: `prop-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        cubeMode,
        moduleName,
        setName,
        code,
        stateName,
        desc,
        formula,
        formattedFormula: check.valid ? check.formatted : undefined,
        hand,
        remark,
        valid: check.valid,
        validationError: check.valid ? undefined : check.error ?? '公式格式校验未通过',
        status: check.valid ? 'pending' : 'error',
        statusMessage: check.valid ? undefined : check.error ?? '公式格式校验未通过'
      })
    }

    return {
      displayText:
        displayText ||
        (proposals.length > 0 ? `已为你整理 ${proposals.length} 条公式方案：` : ''),
      autoAddRequested,
      proposals
    }
  } catch {
    // Malformed JSON block: show clean raw text without crashing
    return {
      displayText: source.trim(),
      autoAddRequested: false,
      proposals: []
    }
  }
}

export interface LibraryStoreAdapter {
  activeMode: CubeMode
  modules: ModuleRecord[]
  loadMode: (mode: CubeMode) => Promise<void>
  getSetsByModule: (moduleId: number) => Array<{ id?: number; name: string; type: string }>
  getStatesBySet: (setId: number) => Array<{ id?: number; code: string; name: string }>
  getFormulasByState: (stateId: number) => Array<{ id?: number; formatted: string; content: string }>
  addModule: (name: string, desc: string, color?: string) => Promise<number>
  addSet: (moduleId: number, name: string, desc?: string) => Promise<number>
  addState: (
    moduleId: number,
    targetSetId: number,
    payload: { code?: string; name: string; desc?: string }
  ) => Promise<number>
  addFormula: (
    stateId: number,
    payload: { content: string; hand?: GripHand; remark?: string; isScramble?: boolean }
  ) => Promise<number>
}

function findMatchingModule(modules: readonly ModuleRecord[], rawName: string): ModuleRecord | undefined {
  const target = rawName.trim().toLowerCase()
  if (!target) return undefined
  const exact = modules.find((m) => m.name.trim().toLowerCase() === target)
  if (exact) return exact
  // Common alias matching (e.g. "Roux" -> "桥式 (Roux)", "LBL" -> "层先法", "Ortega" -> "Ortega 面先法")
  const aliasPairs: Array<[RegExp, RegExp]> = [
    [/^(lbl|层先|新手)$/i, /层先/i],
    [/^(roux|桥式|cmll)$/i, /桥式|roux/i],
    [/^f2l$/i, /^f2l$/i],
    [/^oll$/i, /^oll$/i],
    [/^pll$/i, /^pll$/i],
    [/^ortega/i, /ortega/i],
    [/^cll$/i, /cll/i],
    [/^(parity|特殊|翻棱|换棱|四阶特殊)/i, /特殊|parity/i],
    [/^(redux|降阶|中心|拼棱)/i, /降阶|中心|拼棱/i]
  ]
  for (const [inputRe, modRe] of aliasPairs) {
    if (inputRe.test(target)) {
      const hit = modules.find((m) => modRe.test(m.name))
      if (hit) return hit
    }
  }
  return modules.find(
    (m) => m.name.toLowerCase().includes(target) || target.includes(m.name.toLowerCase())
  )
}

/**
 * Autonomously inserts a single validated AI formula proposal into the Dexie-backed formula library.
 * Creates missing custom module / set / state seamlessly and deduplicates identical normalized formulas.
 */
export async function applySingleFormulaProposal(
  proposal: AiFormulaProposal,
  library: LibraryStoreAdapter
): Promise<AiFormulaProposal> {
  if (!proposal.valid) {
    return {
      ...proposal,
      status: 'error',
      statusMessage: proposal.validationError || '公式符号不合法'
    }
  }

  const prevMode = library.activeMode
  try {
    if (library.activeMode !== proposal.cubeMode) {
      await library.loadMode(proposal.cubeMode)
    }

    // 1. Find or create target module
    let mod = findMatchingModule(library.modules, proposal.moduleName)
    let moduleId = mod?.id
    if (moduleId === undefined) {
      moduleId = await library.addModule(
        proposal.moduleName,
        `由 AI 助手创建的 ${proposal.cubeMode} 自定义公式体系`,
        '#8B5CF6'
      )
      mod = library.modules.find((m) => m.id === moduleId)
    }

    // 2. Resolve target set ("全部状态" built-in set or requested custom set)
    const modSets = library.getSetsByModule(moduleId)
    const builtInAllSet = modSets.find((s) => s.type === 'builtIn') ?? modSets[0]
    if (!builtInAllSet?.id) {
      throw new Error('目标体系缺少内置状态集')
    }

    let targetSetId = builtInAllSet.id
    if (proposal.setName && proposal.setName !== '全部状态' && proposal.setName !== 'All Cases') {
      const existingSet = modSets.find(
        (s) => s.name.trim().toLowerCase() === proposal.setName!.trim().toLowerCase()
      )
      if (existingSet?.id) {
        targetSetId = existingSet.id
      } else {
        targetSetId = await library.addSet(moduleId, proposal.setName, 'AI 助手自动分组')
      }
    }

    // 3. Find existing state by code or name inside this module, or create a new state
    const existingStates = library.getStatesBySet(builtInAllSet.id)
    const normCode = proposal.code.trim().toLowerCase()
    const normName = proposal.stateName.trim().toLowerCase()
    let matchedState = existingStates.find(
      (s) =>
        (normCode && s.code.trim().toLowerCase() === normCode) ||
        s.name.trim().toLowerCase() === normName
    )

    let stateId = matchedState?.id
    if (stateId === undefined) {
      stateId = await library.addState(moduleId, targetSetId, {
        code: proposal.code,
        name: proposal.stateName,
        desc: proposal.desc || `由 AI 助手添加（${proposal.moduleName}）`
      })
    }

    // 4. Deduplicate formula on the matched state
    const existingFormulas = library.getFormulasByState(stateId)
    const targetFormatted = (proposal.formattedFormula || proposal.formula).replace(/\s+/g, ' ').trim()
    const duplicate = existingFormulas.some(
      (f) => f.formatted.replace(/\s+/g, ' ').trim() === targetFormatted
    )
    if (duplicate) {
      return {
        ...proposal,
        status: 'duplicate',
        statusMessage: `公式库中已存在相同公式（${mod?.name ?? proposal.moduleName}）`,
        targetModuleId: moduleId,
        targetSetId,
        targetStateId: stateId
      }
    }

    await library.addFormula(stateId, {
      content: proposal.formula,
      hand: proposal.hand,
      remark: proposal.remark || '由 AI 助手添加',
      isScramble: false
    })

    return {
      ...proposal,
      status: 'added',
      statusMessage: `已加入 ${proposal.cubeMode} · ${mod?.name ?? proposal.moduleName}`,
      targetModuleId: moduleId,
      targetSetId,
      targetStateId: stateId
    }
  } catch (err) {
    return {
      ...proposal,
      status: 'error',
      statusMessage: err instanceof Error ? err.message : String(err)
    }
  } finally {
    if (library.activeMode !== prevMode) {
      await library.loadMode(prevMode)
    }
  }
}
