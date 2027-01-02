import {
  buildAiAssistantPromptWithSkills,
  type AiAssistantSkillId
} from '@/core/aiAssistantSkills'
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

export type AiRenameTargetType = 'module' | 'set' | 'state'

export interface AiRenameProposal {
  id: string
  cubeMode: CubeMode
  targetType: AiRenameTargetType
  moduleName?: string
  setName?: string
  code?: string
  stateName?: string
  oldName?: string
  newName: string
  newCode?: string
  newDesc?: string
  reason: string
  status: 'pending' | 'renamed' | 'not_found' | 'error'
  statusMessage?: string
}

export interface ParsedAiAssistantReply {
  displayText: string
  autoAddRequested: boolean
  autoDeleteRequested: boolean
  autoRenameRequested: boolean
  proposals: AiFormulaProposal[]
  deleteProposals: AiDeleteProposal[]
  renameProposals: AiRenameProposal[]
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

function normalizeRenameTargetType(
  raw: unknown,
  hasSet: boolean,
  hasState: boolean
): AiRenameTargetType {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'module' || s === 'system' || s === '体系' || s === '模块' || s === '公式体系') return 'module'
  if (s === 'set' || s === 'group' || s === '分组' || s === '状态集' || s === '合集') return 'set'
  if (s === 'state' || s === 'case' || s === '状态' || s === '情况' || s === '公式状态') return 'state'
  if (hasState) return 'state'
  if (hasSet) return 'set'
  return 'module'
}

const GENERIC_AI_SET_RE =
  /^(?:ai[\s_-]*(?:推荐公式|推荐|自定义公式|自定义|公式|扩展|custom|recommended|formulas?|algs?|assistant)|默认分组|全部状态|all\s*cases?)$/i

export function normalizeAiModuleName(raw: unknown): string {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ')
  if (!s) return '自定义公式'
  if (/^ai[\s_-]*(?:自定义公式?|推荐公式?|公式库?|custom(?:\s+formulas?)?)$/i.test(s)) {
    return '自定义公式'
  }
  const stripped = s.replace(/^(?:【\s*ai\s*】|ai[\s_-]+(?:助手|推荐|自定义)?|ai(?=[\u4e00-\u9fff]))/i, '').trim()
  return stripped || s
}

export function normalizeAiSetName(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ')
  if (!s || GENERIC_AI_SET_RE.test(s)) return undefined
  const stripped = s.replace(/^(?:【\s*ai\s*】|ai[\s_-]+)/i, '').trim()
  return stripped && !GENERIC_AI_SET_RE.test(stripped) ? stripped : undefined
}

export function deriveModuleCodePrefix(moduleName: string): string {
  const m = moduleName.trim()
  if (/花式|图案|pattern/i.test(m)) return 'PAT'
  if (/层先|lbl/i.test(m)) return 'LBL'
  if (/桥式|roux|cmll/i.test(m)) return 'ROUX'
  if (/ortega/i.test(m)) return 'ORT'
  if (/zbll/i.test(m)) return 'ZBLL'
  if (/zbls/i.test(m)) return 'ZBLS'
  if (/coll/i.test(m)) return 'COLL'
  if (/\bwv\b|冬季/i.test(m)) return 'WV'
  if (/盲拧|3bld|\bbld\b|pochmann|3-?style/i.test(m)) return 'BLD'
  if (/\bf2l\b/i.test(m)) return 'F2L'
  if (/\boll\b/i.test(m)) return 'OLL'
  if (/\bpll\b/i.test(m)) return 'PLL'
  if (/\bcll\b/i.test(m)) return 'CLL'
  if (/特殊|parity/i.test(m)) return 'PAR'
  if (/降阶|yau|redux/i.test(m)) return 'YAU'
  const ascii = m.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  if (ascii.length >= 2 && ascii.length <= 5) return ascii
  if (ascii.length > 5) return ascii.slice(0, 4)
  return 'ALG'
}

export function isCleanStandardCode(code: string): boolean {
  if (!code || code.length > 14) return false
  if (!/^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]{1,8}){1,2}$/.test(code)) return false
  const [prefix, seg1] = code.split('-')
  // Reject verbose generic prefixes like Pattern-CubeInCube or Custom-Something
  if (/^(?:pattern|custom|formula|algorithm|module|case|ai)$/i.test(prefix)) return false
  if (seg1 && seg1.length > 8) return false
  return true
}

export function normalizeAiStateCode(
  rawCode: unknown,
  moduleName: string,
  fallbackIndex = 1,
  existingCodes: readonly string[] = []
): string {
  const prefix = deriveModuleCodePrefix(moduleName)
  const raw = String(rawCode ?? '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  let candidate = ''

  if (raw) {
    const parts = raw.split('-').filter(Boolean)
    if (parts.length >= 2 && /^pattern$/i.test(parts[0]) && /^[A-Za-z0-9]{1,6}$/.test(parts[1]) && parts.length === 2) {
      candidate = `PAT-${parts[1].toUpperCase()}`
    } else if (parts.length >= 2 && parts[0].length <= 6) {
      const normalized = `${parts[0].toUpperCase()}-${parts.slice(1).join('-')}`
      if (isCleanStandardCode(normalized)) {
        candidate = normalized
      }
    }
  }

  const used = new Set(existingCodes.map((c) => c.trim().toLowerCase()))
  if (candidate && !used.has(candidate.toLowerCase())) {
    return candidate
  }
  if (candidate && existingCodes.length === 0) {
    return candidate
  }

  // Generate clean sequential code: e.g. PAT-01, PAT-02, OLL-01
  let seq = Math.max(1, fallbackIndex)
  const prefixRe = new RegExp(`^${prefix}-0*(\\d+)$`, 'i')
  for (const code of existingCodes) {
    const m = prefixRe.exec(code.trim())
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n >= seq) seq = n + 1
    }
  }
  while (used.has(`${prefix}-${String(seq).padStart(2, '0')}`.toLowerCase())) {
    seq++
  }
  return `${prefix}-${String(seq).padStart(2, '0')}`
}

export function normalizeAiStateName(rawName: unknown, code: string, fallbackIndex = 1): string {
  let name = String(rawName ?? '').trim().replace(/\s+/g, ' ')
  // Strip noisy AI prefixes
  name = name.replace(/^(?:【\s*ai\s*】|ai[\s_-]*(?:推荐|自定义|生成|公式)[:：\-\s]*)/i, '').trim()

  // Strip redundant leading code echo when followed by a real title (e.g. "PAT-01 六面回字" -> "六面回字")
  if (code) {
    const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const strippedCode = name.replace(new RegExp(`^${escaped}(?:\\s*[·:\\-—|]\\s*|\\s+)`, 'i'), '').trim()
    if (strippedCode.length >= 2) name = strippedCode
  }

  // When Chinese title already exists, strip verbose English parenthetical translation (e.g. "六面回字 (Cube in a Cube)")
  if (/[\u4e00-\u9fff]/.test(name)) {
    const cleaned = name
      .replace(/\s*[（(][A-Za-z][A-Za-z0-9\s\-']{6,}[）)]\s*$/g, '')
      .trim()
    if (cleaned.length >= 2) name = cleaned
  }

  if (!name) return `自定义公式 ${fallbackIndex}`
  return name.slice(0, 32)
}

export function buildAiAssistantSystemPrompt(
  locale: AppLocale,
  activeMode: CubeMode,
  existingModules: readonly ModuleRecord[],
  customSummaryText?: string,
  triggeredSkills: readonly AiAssistantSkillId[] = []
): string {
  return buildAiAssistantPromptWithSkills({
    locale,
    activeMode,
    existingModules,
    libraryInventorySummary: customSummaryText,
    triggeredSkills
  }).systemPrompt
}

export function parseAiAssistantReply(rawText: string, defaultMode: CubeMode = '3x3'): ParsedAiAssistantReply {
  let working = String(rawText || '')
  let autoAddRequested = false
  let autoDeleteRequested = false
  let autoRenameRequested = false
  const proposals: AiFormulaProposal[] = []
  const deleteProposals: AiDeleteProposal[] = []
  const renameProposals: AiRenameProposal[] = []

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
        const moduleName = normalizeAiModuleName(rec.moduleName ?? rec.module ?? rec.system)
        const setName = normalizeAiSetName(rec.setName ?? rec.set)
        const rawCode = rec.code
        const code = normalizeAiStateCode(rawCode, moduleName, i + 1)
        const stateName = normalizeAiStateName(rec.stateName ?? rec.name ?? rec.title ?? rawCode, code, i + 1)
        const desc = String(rec.desc ?? rec.description ?? '').trim()
        const remark = String(rec.remark ?? rec.note ?? 'AI 补充').trim()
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

  // 3. Parse `sumo-rename` block (Rename module / set / state)
  const renRegex = /```(?:sumo-rename|sumo_rename)\s*([\s\S]*?)```/i
  const renMatch = working.match(renRegex)
  if (renMatch) {
    try {
      const parsed = JSON.parse(renMatch[1].trim()) as {
        autoRename?: boolean
        items?: Array<Record<string, unknown>>
      }
      const rawItems = Array.isArray(parsed)
        ? (parsed as Array<Record<string, unknown>>)
        : Array.isArray(parsed?.items)
          ? parsed.items
          : []
      autoRenameRequested = Array.isArray(parsed) ? true : parsed?.autoRename !== false

      for (let i = 0; i < rawItems.length; i++) {
        const rec = rawItems[i]
        if (!rec || typeof rec !== 'object') continue
        const newName = String(rec.newName ?? rec.toName ?? rec.renameTo ?? rec.name ?? '').trim()
        if (!newName) continue
        const moduleName =
          String(rec.moduleName ?? rec.oldModuleName ?? rec.module ?? rec.system ?? rec.oldName ?? '').trim() ||
          undefined
        const setName = String(rec.setName ?? rec.oldSetName ?? rec.groupName ?? rec.set ?? '').trim() || undefined
        const stateName = String(rec.stateName ?? rec.oldStateName ?? '').trim() || undefined
        const code = String(rec.code ?? rec.oldCode ?? '').trim() || undefined
        const newCode = String(rec.newCode ?? '').trim() || undefined
        const newDesc = String(rec.newDesc ?? rec.desc ?? '').trim() || undefined
        const reason = String(rec.reason ?? rec.note ?? '按用户要求重命名').trim()
        const targetType = normalizeRenameTargetType(
          rec.targetType ?? rec.type,
          Boolean(setName),
          Boolean(stateName || code)
        )
        const cubeMode = normalizeCubeMode(
          rec.cubeMode ?? rec.mode,
          defaultMode,
          `${moduleName ?? ''} ${setName ?? ''} ${stateName ?? ''} ${code ?? ''} ${newName} ${reason}`
        )

        if (targetType === 'module' && !moduleName) continue
        if (targetType === 'set' && !setName) continue
        if (targetType === 'state' && !stateName && !code) continue

        renameProposals.push({
          id: `ren-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          cubeMode,
          targetType,
          moduleName,
          setName,
          code,
          stateName,
          oldName: targetType === 'module' ? moduleName : targetType === 'set' ? setName : stateName || code,
          newName,
          newCode,
          newDesc,
          reason,
          status: 'pending'
        })
      }
      working = working.replace(renRegex, '').trim()
    } catch {
      // Keep raw block visible if malformed JSON
    }
  }

  let displayText = working.trim()
  if (!displayText) {
    const actionParts: string[] = []
    if (proposals.length > 0) actionParts.push(`${proposals.length} 条新增公式`)
    if (renameProposals.length > 0) actionParts.push(`${renameProposals.length} 条重命名操作`)
    if (deleteProposals.length > 0) actionParts.push(`${deleteProposals.length} 条删除操作`)
    if (actionParts.length > 0) {
      displayText = `已整理 ${actionParts.join('、')}：`
    }
  }

  return {
    displayText,
    autoAddRequested,
    autoDeleteRequested,
    autoRenameRequested,
    proposals,
    deleteProposals,
    renameProposals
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
  updateModule: (moduleId: number, patch: { name?: string; desc?: string; color?: string }) => Promise<void>
  deleteModuleCascade: (moduleId: number) => Promise<void>
  addSet: (moduleId: number, name: string, desc?: string) => Promise<number>
  updateSet: (setId: number, patch: { name?: string; desc?: string }) => Promise<void>
  addState: (
    moduleId: number,
    targetSetId: number,
    payload: { code?: string; name: string; desc?: string; image?: string; imageType?: 'svg' | 'png' | 'jpeg' | 'webp' | '' }
  ) => Promise<number>
  updateState: (
    stateId: number,
    patch: { code?: string; name?: string; desc?: string; image?: string; imageType?: 'svg' | 'png' | 'jpeg' | 'webp' | '' }
  ) => Promise<void>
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
  const rawLower = rawName.trim().toLowerCase()
  const target = normalizeAiModuleName(rawName).trim().toLowerCase()
  if (!target && !rawLower) return undefined
  const exact = modules.find(
    (m) => m.name.trim().toLowerCase() === rawLower || m.name.trim().toLowerCase() === target
  )
  if (exact) return exact
  const aliasPairs: Array<[RegExp, RegExp]> = [
    [/^(lbl|层先|层先法|新手)$/i, /层先/i],
    [/^(roux|桥式|cmll)$/i, /桥式|roux/i],
    [/^(pattern|patterns|花式|图案|花式图案|魔方图案|魔方花式|造型)$/i, /花式|图案|pattern/i],
    [/^zbll$/i, /^zbll$/i],
    [/^zbls$/i, /^zbls$/i],
    [/^coll$/i, /^coll$/i],
    [/^(wv|冬季|冬季变体|winter)/i, /\bwv\b|冬季/i],
    [/^(bld|3bld|盲拧|三盲|三阶盲拧|old\s*pochmann|m2|3-?style)/i, /盲拧|3bld|\bbld\b/i],
    [/^f2l$/i, /^f2l$/i],
    [/^oll$/i, /^oll$/i],
    [/^pll$/i, /^pll$/i],
    [/^ortega/i, /ortega/i],
    [/^cll$/i, /^cll$/i],
    [/^(parity|特殊|翻棱|换棱|奇偶|四阶特殊|4x4特殊|4×4特殊)/i, /特殊|parity/i],
    [/^(redux|redux4|yau|降阶|降阶法|中心|拼棱|l2e|l2c)/i, /降阶|yau|中心|拼棱/i]
  ]
  for (const [inputRe, modRe] of aliasPairs) {
    if (inputRe.test(target) || inputRe.test(rawLower)) {
      const hit = modules.find((m) => modRe.test(m.name))
      if (hit) return hit
    }
  }
  return modules.find(
    (m) =>
      m.name.toLowerCase().includes(target) ||
      target.includes(m.name.toLowerCase()) ||
      m.name.toLowerCase().includes(rawLower) ||
      rawLower.includes(m.name.toLowerCase())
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

    const cleanModuleName = normalizeAiModuleName(proposal.moduleName)
    let mod = findMatchingModule(library.modules, cleanModuleName)
    let moduleId = mod?.id
    if (moduleId === undefined) {
      moduleId = await library.addModule(
        cleanModuleName,
        `${proposal.cubeMode} 自定义公式体系`,
        '#8B5CF6'
      )
      mod = library.modules.find((m) => m.id === moduleId)
    }
    const resolvedModuleName = mod?.name ?? cleanModuleName

    const modSets = library.getSetsByModule(moduleId)
    const builtInAllSet = modSets.find((s) => s.type === 'builtIn') ?? modSets[0]
    if (!builtInAllSet?.id) {
      throw new Error('目标体系缺少内置状态集')
    }

    const cleanSetName = normalizeAiSetName(proposal.setName)
    let targetSetId = builtInAllSet.id
    if (cleanSetName) {
      const existingSet = modSets.find(
        (s) => s.name.trim().toLowerCase() === cleanSetName.trim().toLowerCase()
      )
      if (existingSet?.id) {
        targetSetId = existingSet.id
      } else {
        targetSetId = await library.addSet(moduleId, cleanSetName, '自定义分组')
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
    let finalCode = matchedState?.code ?? proposal.code
    let finalStateName = matchedState?.name ?? proposal.stateName
    if (stateId === undefined) {
      finalCode = normalizeAiStateCode(
        proposal.code,
        resolvedModuleName,
        existingStates.length + 1,
        existingStates.map((s) => s.code)
      )
      finalStateName = normalizeAiStateName(proposal.stateName, finalCode, existingStates.length + 1)
      const autoSvg = generateAutoLegendSvg(proposal.cubeMode, proposal.formattedFormula || proposal.formula, {
        moduleName: resolvedModuleName,
        code: finalCode,
        stateName: finalStateName
      })
      stateId = await library.addState(moduleId, targetSetId, {
        code: finalCode,
        name: finalStateName,
        desc: proposal.desc || `${resolvedModuleName} · ${finalStateName}`,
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
        moduleName: resolvedModuleName,
        setName: cleanSetName,
        code: finalCode,
        stateName: finalStateName,
        status: 'duplicate',
        statusMessage: `公式库中已存在相同公式（${resolvedModuleName}）`,
        targetModuleId: moduleId,
        targetSetId,
        targetStateId: stateId
      }
    }

    await library.addFormula(stateId, {
      content: proposal.formula,
      hand: proposal.hand,
      remark: proposal.remark || 'AI 补充',
      isScramble: false
    })

    return {
      ...proposal,
      moduleName: resolvedModuleName,
      setName: cleanSetName,
      code: finalCode,
      stateName: finalStateName,
      status: 'added',
      statusMessage: `已加入 ${proposal.cubeMode} · ${resolvedModuleName}`,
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

/**
 * Renames a formula library module (system), set (group), or state (case) — both built-in and custom supported.
 */
export async function applySingleRenameProposal(
  proposal: AiRenameProposal,
  library: LibraryStoreAdapter
): Promise<AiRenameProposal> {
  const cleanNewName = proposal.newName.trim()
  if (!cleanNewName) {
    return {
      ...proposal,
      status: 'error',
      statusMessage: '新名称不能为空'
    }
  }

  const prevMode = library.activeMode
  try {
    if (library.activeMode !== proposal.cubeMode) {
      await library.loadMode(proposal.cubeMode)
    }

    // 1. Rename Module (System)
    if (proposal.targetType === 'module') {
      const targetName = proposal.moduleName || proposal.oldName || ''
      const mod = findMatchingModule(library.modules, targetName)
      if (!mod?.id) {
        return {
          ...proposal,
          status: 'not_found',
          statusMessage: `未在 ${proposal.cubeMode} 中找到公式体系「${targetName}」`
        }
      }
      const oldName = mod.name
      await library.updateModule(mod.id, {
        name: cleanNewName,
        ...(proposal.newDesc !== undefined ? { desc: proposal.newDesc } : {})
      })
      return {
        ...proposal,
        oldName,
        newName: cleanNewName,
        status: 'renamed',
        statusMessage: `已将 ${proposal.cubeMode} 体系「${oldName}」重命名为「${cleanNewName}」`
      }
    }

    // 2. Rename Set (Group)
    if (proposal.targetType === 'set') {
      const targetSetKey = normalizeMatchKey(proposal.setName || '')
      let candidateModules = [...library.modules]
      if (proposal.moduleName) {
        const mod = findMatchingModule(library.modules, proposal.moduleName)
        if (mod) candidateModules = [mod]
      }
      let matchedSet: { id?: number; name: string; type: string } | undefined
      let matchedModName = ''
      for (const mod of candidateModules) {
        if (mod.id === undefined) continue
        const modSets = library.getSetsByModule(mod.id)
        const hit =
          modSets.find((s) => normalizeMatchKey(s.name) === targetSetKey) ??
          modSets.find(
            (s) =>
              targetSetKey &&
              (normalizeMatchKey(s.name).includes(targetSetKey) || targetSetKey.includes(normalizeMatchKey(s.name)))
          )
        if (hit) {
          matchedSet = hit
          matchedModName = mod.name
          break
        }
      }
      if (!matchedSet?.id) {
        return {
          ...proposal,
          status: 'not_found',
          statusMessage: `未在 ${proposal.cubeMode} 中找到分组「${proposal.setName || ''}」`
        }
      }
      const oldName = matchedSet.name
      await library.updateSet(matchedSet.id, {
        name: cleanNewName,
        ...(proposal.newDesc !== undefined ? { desc: proposal.newDesc } : {})
      })
      return {
        ...proposal,
        oldName,
        newName: cleanNewName,
        status: 'renamed',
        statusMessage: `已将 ${proposal.cubeMode}${matchedModName ? ` · ${matchedModName}` : ''} 分组「${oldName}」重命名为「${cleanNewName}」`
      }
    }

    // 3. Rename State (Case)
    let candidateStates = [...library.states]
    if (proposal.moduleName) {
      const mod = findMatchingModule(library.modules, proposal.moduleName)
      if (mod?.id !== undefined) {
        const allSet =
          library.getSetsByModule(mod.id).find((s) => s.type === 'builtIn') ?? library.getSetsByModule(mod.id)[0]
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

    if (!matchedState?.id) {
      return {
        ...proposal,
        status: 'not_found',
        statusMessage: `未在 ${proposal.cubeMode} 中找到状态「${proposal.stateName || proposal.code || ''}」`
      }
    }

    const oldName = matchedState.name
    await library.updateState(matchedState.id, {
      name: cleanNewName,
      ...(proposal.newCode ? { code: proposal.newCode } : {}),
      ...(proposal.newDesc !== undefined ? { desc: proposal.newDesc } : {})
    })
    return {
      ...proposal,
      oldName,
      newName: cleanNewName,
      status: 'renamed',
      statusMessage: `已将 ${proposal.cubeMode} 状态「${oldName}」重命名为「${cleanNewName}」`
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
