import { generateAutoLegendSvg } from '@/core/cfopSvgGenerator'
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

export type AiDeleteTargetType = 'formula' | 'state' | 'module' | 'mode'

export interface AiDeleteProposal {
  id: string
  cubeMode: CubeMode
  targetType: AiDeleteTargetType
  moduleName?: string
  code?: string
  stateName?: string
  formula?: string
  reason: string
  status: 'pending' | 'deleted' | 'not_found' | 'error'
  statusMessage?: string
}

export interface ParsedAiAssistantReply {
  displayText: string
  autoAddRequested: boolean
  autoDeleteRequested: boolean
  proposals: AiFormulaProposal[]
  deleteProposals: AiDeleteProposal[]
}

const VALID_MODES = new Set<CubeMode>(['2x2', '3x3', '4x4'])
const VALID_HANDS = new Set<GripHand>(['top', 'middle', 'bottom', ''])

function normalizeCubeMode(raw: unknown, fallback: CubeMode = '3x3', hintText = ''): CubeMode {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[×*]/g, 'x')
    .replace(/\s+/g, '')
  if (/^(2x2|2x2x2|2|2阶|二阶)/.test(clean) || clean.includes('2x2') || clean.includes('二阶')) return '2x2'
  if (/^(4x4|4x4x4|4|4阶|四阶)/.test(clean) || clean.includes('4x4') || clean.includes('四阶')) return '4x4'
  if (/^(3x3|3x3x3|3|3阶|三阶)/.test(clean) || clean.includes('3x3') || clean.includes('三阶')) return '3x3'

  // Fallback inference from moduleName/stateName/code when LLM omitted cubeMode
  const hint = hintText.toLowerCase().replace(/[×*]/g, 'x')
  if (/4x4|四阶|4阶|yau|降阶|parity|l2e|l2c|redux4/.test(hint)) return '4x4'
  if (/2x2|二阶|2阶|ortega|cll/.test(hint)) return '2x2'

  return VALID_MODES.has(fallback) ? fallback : '3x3'
}

function normalizeHand(raw: unknown): GripHand {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'top' || s === '上起手') return 'top'
  if (s === 'bottom' || s === '下起手') return 'bottom'
  if (s === 'middle' || s === '中起手') return 'middle'
  return VALID_HANDS.has(s as GripHand) ? (s as GripHand) : 'middle'
}

function isWholeModeName(raw?: string): boolean {
  if (!raw) return false
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[×*]/g, 'x')
    .replace(/\s+/g, '')
  return /^(\*|all|全部|全部体系|所有|所有公式|公式库|(2x2|3x3|4x4|二阶|三阶|四阶|2阶|3阶|4阶)(魔方)?(全部)?(公式库|体系)?)$/.test(clean)
}

function normalizeDeleteTargetType(
  raw: unknown,
  hasFormula: boolean,
  hasState: boolean,
  moduleName?: string
): AiDeleteTargetType {
  const s = String(raw || '').trim().toLowerCase()
  if (
    s === 'mode' ||
    s === 'all' ||
    s === 'library' ||
    s === 'cube' ||
    s === 'cube_mode' ||
    s === '阶数' ||
    s === '整阶' ||
    s === '全部' ||
    s === '公式库'
  ) {
    return 'mode'
  }
  if (s === 'module' || s === 'system' || s === '体系' || s === '模块') {
    return isWholeModeName(moduleName) ? 'mode' : 'module'
  }
  if (s === 'state' || s === 'case' || s === '状态') return 'state'
  if (s === 'formula' || s === 'alg' || s === 'algorithm' || s === '公式') return 'formula'
  if (isWholeModeName(moduleName) && !hasFormula && !hasState) return 'mode'
  if (hasFormula) return 'formula'
  if (hasState) return 'state'
  return 'module'
}

export function buildAiAssistantSystemPrompt(
  locale: AppLocale,
  activeMode: CubeMode,
  existingModules: readonly ModuleRecord[],
  customSummaryText?: string
): string {
  const modList = existingModules.map((m) => `${m.name}${m.type === 'custom' ? '(自定义)' : ''}`).join(', ') || 'LBL, F2L, OLL, PLL'
  const customContext = customSummaryText?.trim() ? `\n${customSummaryText.trim()}` : ''

  if (locale === 'en-US') {
    return [
      'You are SuMo AI Cubing Coach & Formula Librarian inside the SuMo Rubik\'s Cube app.',
      `Current active cube mode: ${activeMode}. Existing modules in this mode: ${modList}.${customContext}`,
      'Answer user questions about speedcubing, fingertricks, lookahead, CFOP/Roux/Ortega/4x4 parity, and cube patterns concisely and accurately.',
      'IMPORTANT — Autonomous Formula Library Actions:',
      '1) To ADD formulas/cases/modules, append ONE fenced JSON block with language tag `sumo-formulas`:',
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
      '2) To DELETE formulas, cases, or custom modules when the user asks to remove/delete them, append ONE fenced JSON block with language tag `sumo-delete`:',
      '```sumo-delete',
      '{',
      '  "autoDelete": true,',
      '  "items": [',
      '    {',
      '      "cubeMode": "3x3",',
      '      "targetType": "state",',
      '      "moduleName": "AI Patterns",',
      '      "code": "PAT-CUBE",',
      '      "stateName": "Cube in a Cube",',
      '      "formula": "",',
      '      "reason": "Delete requested custom case"',
      '    }',
      '  ]',
      '}',
      '```',
      'targetType can be "formula" (delete one algorithm), "state" (delete a case and its algorithms), "module" (delete one module/system), or "mode" (clear ALL modules in the target cubeMode, e.g. deleting the entire 4x4 library). Both built-in and custom formulas, cases, and modules can be deleted freely when requested by the user.',,,
      'Notation rules for adding: strictly use space-separated WCA notation valid for the target cubeMode (2x2: U R F D L B x y z; 3x3: + M E S Rw/r etc.; 4x4: + 2R 2U etc. space-separated).',
      'Do NOT emit `sumo-formulas` or `sumo-delete` when the user is only chatting without asking to modify the library.'
    ].join('\n')
  }

  return [
    '你是「素魔 SuMo」魔方应用内置的 AI 魔方教练与公式库助手。',
    `用户当前所在阶数：${activeMode}；该阶数已有公式体系：${modList}。${customContext}`,
    '请用简洁、专业、易懂的中文回答用户的魔方手法、观察、CFOP/桥式/层先/二阶/四阶特殊情况或花式图案问题。',
    '【重要能力 1：自由添加公式到公式库】',
    '当用户希望添加、补充、收集、或让你推荐并写入新公式/替代手法/自定义状态/花式图案时，请在回复末尾附带唯一一个语言标记为 `sumo-formulas` 的 JSON 代码块：',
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
    '【重要能力 2：自由删除公式库中的公式 / 状态 / 体系（含内置与自定义）】',
    '当用户明确要求删除、移除、清理某条公式、某个状态或某个公式体系（无论是内置官方体系还是自定义体系）时，请在回复末尾附带唯一一个语言标记为 `sumo-delete` 的 JSON 代码块：',
    '```sumo-delete',
    '{',
    '  "autoDelete": true,',
    '  "items": [',
    '    {',
    '      "cubeMode": "3x3",',
    '      "targetType": "state",',
    '      "moduleName": "OLL",',
    '      "code": "OLL-21",',
    '      "stateName": "OLL 21",',
    '      "formula": "",',
    '      "reason": "按用户要求删除该公式状态"',
    '    }',
    '  ]',
    '}',
    '```',
    '其中 `targetType` 可选：`"formula"`（仅删除指定公式）、`"state"`（删除该状态及其公式）、`"module"`（删除某个公式体系，如 4x4 的 `降阶法 / Yau 核心` 或 `四阶特殊情况 (Parity)`）、`"mode"`（清空整个阶数的全部公式库，例如用户说「删除 4x4 公式库」时直接使用 `{"cubeMode":"4x4","targetType":"mode"}`）。内置与自定义均支持自由删除。',
    '添加公式时的符号规范（每步用空格分隔，确保可通过校验与 3D 演示）：',
    '- 2x2：仅使用 U R F D L B（含 \'、2）及整体转动 x y z；',
    '- 3x3：使用 U R F D L B、中层 M E S、双层 Rw Lw Uw Dw Fw Bw（或 r l u d f b）、x y z；',
    '- 4x4：支持三阶符号及 Rw Lw Uw Dw Fw Bw、2R 2L 2U 2D 2F 2B（每步之间务必加空格）。',
    '普通聊天提问、未要求增删公式时，请直接自然回复，不要附带上述 JSON 代码块。'
  ].join('\n')
}

export function parseAiAssistantReply(rawText: string, defaultMode: CubeMode = '3x3'): ParsedAiAssistantReply {
  let working = String(rawText || '')
  let autoAddRequested = false
  let autoDeleteRequested = false
  const proposals: AiFormulaProposal[] = []
  const deleteProposals: AiDeleteProposal[] = []

  // 1. Parse `sumo-formulas` block (Add)
  const addRegex = /```(?:sumo-formulas|sumo_formulas)\s*([\s\S]*?)```/i
  const addMatch = working.match(addRegex)
  if (addMatch) {
    try {
      const parsed = JSON.parse(addMatch[1].trim()) as {
        autoAdd?: boolean
        items?: Array<Record<string, unknown>>
      }
      const rawItems = Array.isArray(parsed)
        ? (parsed as Array<Record<string, unknown>>)
        : Array.isArray(parsed?.items)
          ? parsed.items
          : []
      autoAddRequested = Array.isArray(parsed) ? true : parsed?.autoAdd !== false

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
      working = working.replace(addRegex, '').trim()
    } catch {
      // Keep raw block visible if malformed JSON
    }
  }

  // 2. Parse `sumo-delete` block (Delete)
  const delRegex = /```(?:sumo-delete|sumo_delete)\s*([\s\S]*?)```/i
  const delMatch = working.match(delRegex)
  if (delMatch) {
    try {
      const parsed = JSON.parse(delMatch[1].trim()) as {
        autoDelete?: boolean
        items?: Array<Record<string, unknown>>
      }
      const rawItems = Array.isArray(parsed)
        ? (parsed as Array<Record<string, unknown>>)
        : Array.isArray(parsed?.items)
          ? parsed.items
          : []
      autoDeleteRequested = Array.isArray(parsed) ? true : parsed?.autoDelete !== false

      for (let i = 0; i < rawItems.length; i++) {
        const rec = rawItems[i]
        if (!rec || typeof rec !== 'object') continue
        const moduleName = String(rec.moduleName ?? rec.module ?? rec.system ?? '').trim() || undefined
        const stateName = String(rec.stateName ?? rec.name ?? rec.title ?? '').trim() || undefined
        const code = String(rec.code ?? '').trim() || undefined
        const formula = String(rec.formula ?? rec.alg ?? rec.content ?? '').trim() || undefined
        const reason = String(rec.reason ?? rec.note ?? '按用户要求删除').trim()
        const cubeMode = normalizeCubeMode(
          rec.cubeMode ?? rec.mode,
          defaultMode,
          `${moduleName ?? ''} ${stateName ?? ''} ${code ?? ''} ${reason}`
        )
        const targetType = normalizeDeleteTargetType(
          rec.targetType ?? rec.type,
          Boolean(formula),
          Boolean(stateName || code),
          moduleName
        )

        if (targetType !== 'mode' && !moduleName && !stateName && !code && !formula) continue
        deleteProposals.push({
          id: `del-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          cubeMode,
          targetType,
          moduleName,
          code,
          stateName,
          formula,
          reason,
          status: 'pending'
        })
      }
      working = working.replace(delRegex, '').trim()
    } catch {
      // Keep raw block visible if malformed JSON
    }
  }

  let displayText = working.trim()
  if (!displayText) {
    if (proposals.length > 0 && deleteProposals.length > 0) {
      displayText = `已整理 ${proposals.length} 条新增公式与 ${deleteProposals.length} 条删除操作：`
    } else if (proposals.length > 0) {
      displayText = `已为你整理 ${proposals.length} 条公式方案：`
    } else if (deleteProposals.length > 0) {
      displayText = `已整理 ${deleteProposals.length} 条公式库删除操作：`
    }
  }

  return {
    displayText,
    autoAddRequested,
    autoDeleteRequested,
    proposals,
    deleteProposals
  }
}

export interface LibraryStoreAdapter {
  activeMode: CubeMode
  modules: ModuleRecord[]
  states: Array<{ id?: number; code: string; name: string; presetKey?: string }>
  formulas: Array<{ id?: number; stateId: number; formatted: string; content: string; remark: string }>
  loadMode: (mode: CubeMode) => Promise<void>
  getSetsByModule: (moduleId: number) => Array<{ id?: number; name: string; type: string }>
  getStatesBySet: (setId: number) => Array<{ id?: number; code: string; name: string; presetKey?: string }>
  getFormulasByState: (stateId: number) => Array<{ id?: number; formatted: string; content: string; remark: string }>
  addModule: (name: string, desc: string, color?: string) => Promise<number>
  deleteModuleCascade: (moduleId: number) => Promise<void>
  addSet: (moduleId: number, name: string, desc?: string) => Promise<number>
  addState: (
    moduleId: number,
    targetSetId: number,
    payload: { code?: string; name: string; desc?: string; image?: string; imageType?: 'svg' | 'png' | 'jpeg' | 'webp' | '' }
  ) => Promise<number>
  deleteStatePermanently: (stateId: number) => Promise<void>
  addFormula: (
    stateId: number,
    payload: { content: string; hand?: GripHand; remark?: string; isScramble?: boolean }
  ) => Promise<number>
  deleteFormula: (formulaId: number) => Promise<void>
}

export function buildLibraryCustomSummary(library: LibraryStoreAdapter): string {
  const customMods = library.modules.filter((m) => m.type === 'custom')
  const customStates = library.states.filter((s) => !s.presetKey).slice(-15)
  const parts: string[] = []
  if (customMods.length > 0) {
    parts.push(`用户自定义体系：${customMods.map((m) => m.name).join('、')}`)
  }
  if (customStates.length > 0) {
    parts.push(`用户自定义状态：${customStates.map((s) => `${s.code}(${s.name})`).join('、')}`)
  }
  return parts.join('；')
}

function findMatchingModule(modules: readonly ModuleRecord[], rawName: string): ModuleRecord | undefined {
  const target = rawName.trim().toLowerCase()
  if (!target) return undefined
  const exact = modules.find((m) => m.name.trim().toLowerCase() === target)
  if (exact) return exact
  const aliasPairs: Array<[RegExp, RegExp]> = [
    [/^(lbl|层先|新手)$/i, /层先/i],
    [/^(roux|桥式|cmll)$/i, /桥式|roux/i],
    [/^f2l$/i, /^f2l$/i],
    [/^oll$/i, /^oll$/i],
    [/^pll$/i, /^pll$/i],
    [/^ortega/i, /ortega/i],
    [/^cll$/i, /cll/i],
    [/^(parity|特殊|翻棱|换棱|奇偶|四阶特殊|4x4特殊|4×4特殊)/i, /特殊|parity/i],
    [/^(redux|redux4|yau|降阶|降阶法|中心|拼棱|l2e|l2c)/i, /降阶|yau|中心|拼棱/i]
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

    const existingStates = library.getStatesBySet(builtInAllSet.id)
    const normCode = proposal.code.trim().toLowerCase()
    const normName = proposal.stateName.trim().toLowerCase()
    const matchedState = existingStates.find(
      (s) =>
        (normCode && s.code.trim().toLowerCase() === normCode) ||
        s.name.trim().toLowerCase() === normName
    )

    let stateId = matchedState?.id
    if (stateId === undefined) {
      const autoSvg = generateAutoLegendSvg(proposal.cubeMode, proposal.formattedFormula || proposal.formula, {
        moduleName: mod?.name ?? proposal.moduleName,
        code: proposal.code,
        stateName: proposal.stateName
      })
      stateId = await library.addState(moduleId, targetSetId, {
        code: proposal.code,
        name: proposal.stateName,
        desc: proposal.desc || `由 AI 助手添加（${proposal.moduleName}）`,
        image: autoSvg,
        imageType: 'svg'
      })
    }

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

function normalizeAlgForCompare(raw: string): string {
  return raw.replace(/[()]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function normalizeMatchKey(raw: string): string {
  return raw.toLowerCase().replace(/[\s\-_·()（）]+/g, '')
}

/**
 * Deletes a requested formula, state, or module (both built-in and custom) from the Dexie-backed formula library.
 */
export async function applySingleDeleteProposal(
  proposal: AiDeleteProposal,
  library: LibraryStoreAdapter
): Promise<AiDeleteProposal> {
  const prevMode = library.activeMode
  try {
    if (library.activeMode !== proposal.cubeMode) {
      await library.loadMode(proposal.cubeMode)
    }

    // 0. Delete ALL modules in the target cubeMode (e.g. "删除 4x4 公式库")
    if (
      proposal.targetType === 'mode' ||
      (proposal.targetType === 'module' && isWholeModeName(proposal.moduleName || proposal.stateName))
    ) {
      const modIds = library.modules.map((m) => m.id).filter((id): id is number => id !== undefined)
      if (modIds.length === 0) {
        return {
          ...proposal,
          status: 'not_found',
          statusMessage: `${proposal.cubeMode} 公式库当前已为空，无需删除`
        }
      }
      for (const id of modIds) {
        await library.deleteModuleCascade(id)
      }
      return {
        ...proposal,
        status: 'deleted',
        statusMessage: `已清空 ${proposal.cubeMode} 全部 ${modIds.length} 个公式体系`
      }
    }

    // 1. Delete module (both built-in and custom)
    if (proposal.targetType === 'module') {
      const targetName = proposal.moduleName || proposal.stateName || proposal.code || ''
      const mod = findMatchingModule(library.modules, targetName)
      if (!mod?.id) {
        return {
          ...proposal,
          status: 'not_found',
          statusMessage: `未在 ${proposal.cubeMode} 中找到公式体系「${targetName}」`
        }
      }
      await library.deleteModuleCascade(mod.id)
      return {
        ...proposal,
        status: 'deleted',
        statusMessage: `已从 ${proposal.cubeMode} 删除${mod.type === 'builtIn' ? '内置' : '自定义'}体系「${mod.name}」`
      }
    }

    // Gather candidate states (scoped to specified module first, falling back to all states in cubeMode)
    let candidateStates = [...library.states]
    if (proposal.moduleName) {
      const mod = findMatchingModule(library.modules, proposal.moduleName)
      if (mod?.id !== undefined) {
        const allSet = library.getSetsByModule(mod.id).find((s) => s.type === 'builtIn') ?? library.getSetsByModule(mod.id)[0]
        if (allSet?.id !== undefined) {
          const modStates = library.getStatesBySet(allSet.id)
          if (modStates.length > 0) candidateStates = modStates
        }
      }
    }

    const normCode = normalizeMatchKey(proposal.code || '')
    const normName = normalizeMatchKey(proposal.stateName || '')
    const matchedState = candidateStates.find((s) => {
      const sc = normalizeMatchKey(s.code)
      const sn = normalizeMatchKey(s.name)
      if (normCode && sc === normCode) return true
      if (normName && sn === normName) return true
      if (normCode && sn === normCode) return true
      if (normName && sc === normName) return true
      if (normName && (sn.includes(normName) || normName.includes(sn))) return true
      if (normCode && (sc.includes(normCode) || sn.includes(normCode))) return true
      return false
    })

    // 2. Delete entire state
    if (proposal.targetType === 'state') {
      if (!matchedState?.id) {
        return {
          ...proposal,
          status: 'not_found',
          statusMessage: `未找到状态「${proposal.stateName || proposal.code || ''}」`
        }
      }
      await library.deleteStatePermanently(matchedState.id)
      return {
        ...proposal,
        status: 'deleted',
        statusMessage: `已从 ${proposal.cubeMode} 删除状态「${matchedState.name}」`
      }
    }

    // 3. Delete specific formula
    const normTargetAlg = proposal.formula ? normalizeAlgForCompare(proposal.formula) : ''
    let targetFormula: { id?: number; formatted: string; content: string; remark: string } | undefined

    if (matchedState?.id !== undefined) {
      const stateFormulas = library.getFormulasByState(matchedState.id)
      if (normTargetAlg) {
        targetFormula = stateFormulas.find(
          (f) =>
            normalizeAlgForCompare(f.formatted) === normTargetAlg ||
            normalizeAlgForCompare(f.content) === normTargetAlg
        )
      } else if (stateFormulas.length === 1) {
        targetFormula = stateFormulas[0]
      }
    }

    // Fallback global formula search in active cubeMode if state wasn't matched directly
    if (!targetFormula && normTargetAlg) {
      targetFormula = library.formulas.find(
        (f) =>
          normalizeAlgForCompare(f.formatted) === normTargetAlg ||
          normalizeAlgForCompare(f.content) === normTargetAlg
      )
    }

    if (!targetFormula?.id) {
      return {
        ...proposal,
        status: 'not_found',
        statusMessage: `未在 ${proposal.cubeMode} 中找到匹配的公式「${proposal.formula || proposal.stateName || ''}」`
      }
    }

    await library.deleteFormula(targetFormula.id)
    return {
      ...proposal,
      status: 'deleted',
      statusMessage: `已从 ${proposal.cubeMode} 删除公式 ${targetFormula.formatted}`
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
