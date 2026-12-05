import {
  ALL_MODES,
  MODE_LETTER_ALIASES,
  MODE_LETTERS,
  MODE_NORMALIZE_LETTERS
} from '@/config/cubeModes'
import type { CubeMode } from '@/types/domain'

export interface FormulaValidationResult {
  valid: boolean
  error?: string
  formatted?: string
  tokens?: string[]
}

/**
 * Normalize legacy prime-2 notation (e.g. R'2 -> R2', Rw'2 -> Rw2', 3Rw'2 -> 3Rw2').
 */
export function normalizeToken(token: string): string {
  return token.replace(/^([A-Za-z0-9]+)'2$/, "$12'")
}

const MODE_ALLOWED_TOKENS: Record<CubeMode, Set<string>> = {
  '2x2': new Set(),
  '3x3': new Set(),
  '4x4': new Set()
}

const MODE_LEGACY_TOKENS: Record<CubeMode, Set<string>> = {
  '2x2': new Set(),
  '3x3': new Set(),
  '4x4': new Set()
}

const MODE_SORTED_CANDIDATES: Record<CubeMode, string[]> = {
  '2x2': [],
  '3x3': [],
  '4x4': []
}

for (const mode of ALL_MODES) {
  const allowed = MODE_ALLOWED_TOKENS[mode]
  const legacy = MODE_LEGACY_TOKENS[mode]
  const normalizeMap = MODE_NORMALIZE_LETTERS[mode]
  const allMembers = [...MODE_LETTERS[mode], ...Object.keys(MODE_LETTER_ALIASES[mode])]

  for (const member of allMembers) {
    allowed.add(member)
    const prime2 = member.match(/^([A-Za-z0-9]+)2'$/)
    if (prime2) {
      legacy.add(`${prime2[1]}'2`)
    }
  }

  // Also allow lowercase m/e/s input forms where configured
  const candidates = new Set<string>([...allowed, ...legacy])
  for (const [lower, upper] of Object.entries(normalizeMap)) {
    for (const token of [...allowed, ...legacy]) {
      if (token.startsWith(upper)) {
        candidates.add(lower + token.slice(upper.length))
      }
    }
  }

  MODE_SORTED_CANDIDATES[mode] = [...candidates].sort((a, b) => b.length - a.length)
}

function normalizeCandidate(raw: string, mode: CubeMode): string {
  const normalizeMap = MODE_NORMALIZE_LETTERS[mode]
  let out = raw
  if (out.length > 0 && normalizeMap[out[0]]) {
    out = normalizeMap[out[0]] + out.slice(1)
  }
  return normalizeToken(out)
}

function isValidMoveToken(raw: string, mode: CubeMode): boolean {
  const norm = normalizeCandidate(raw, mode)
  return MODE_ALLOWED_TOKENS[mode].has(norm)
}

/**
 * Detect spaceless digit-boundary ambiguity (e.g. 4x4 "U2R" = "U2 R" vs "U 2R",
 * "U23Fw" = "U2 3Fw" vs "U23 Fw", "R'2L" = "R2' L" vs "R' 2L").
 */
function detectDigitBoundaryAmbiguity(chunk: string, mode: CubeMode): string | null {
  if (mode !== '4x4') return null

  const len = chunk.length
  const ways: string[][][] = Array.from({ length: len + 1 }, () => [])
  ways[0] = [[]]

  const candidates = MODE_SORTED_CANDIDATES[mode]

  for (let i = 0; i < len; i++) {
    if (ways[i].length === 0) continue
    for (const cand of candidates) {
      if (chunk.startsWith(cand, i)) {
        const nextIdx = i + cand.length
        const norm = normalizeCandidate(cand, mode)
        for (const prefix of ways[i]) {
          if (ways[nextIdx].length < 3) {
            ways[nextIdx].push([...prefix, norm])
          }
        }
      }
    }
    // Also allow standalone repeat digit after a valid token (e.g. U2 + 3Fw vs U + 23 + Fw)
    if (i > 0 && /[0-9]/.test(chunk[i])) {
      let dEnd = i
      while (dEnd < len && /[0-9]/.test(chunk[dEnd])) dEnd++
      const digits = chunk.slice(i, dEnd)
      for (const prefix of ways[i]) {
        const prev = prefix[prefix.length - 1]
        if (prev && !/^[0-9]+$/.test(prev) && ways[dEnd].length < 3) {
          ways[dEnd].push([...prefix, digits])
        }
      }
    }
  }

  // Deduplicate interpretations by normalized sequence
  const unique = new Map<string, string[]>()
  for (const seq of ways[len]) {
    const key = seq.join(' ')
    if (!unique.has(key)) unique.set(key, seq)
  }

  if (unique.size > 1) {
    const examples = [...unique.keys()].slice(0, 2).join(' 或 ')
    return `公式片段 "${chunk}" 存在数字边界歧义（可解析为 ${examples}），请用空格分隔`
  }

  return null
}

function tokenizeSpacelessSegment(segment: string, mode: CubeMode): { tokens?: string[]; error?: string } {
  const ambiguity = detectDigitBoundaryAmbiguity(segment, mode)
  if (ambiguity) return { error: ambiguity }

  const candidates = MODE_SORTED_CANDIDATES[mode]
  const tokens: string[] = []
  let i = 0

  while (i < segment.length) {
    let matched: string | null = null
    for (const cand of candidates) {
      if (segment.startsWith(cand, i)) {
        matched = cand
        break
      }
    }

    if (matched) {
      tokens.push(normalizeCandidate(matched, mode))
      i += matched.length
      continue
    }

    // Standalone repeat count directly after a move (rare, e.g. R3)
    if (/[0-9]/.test(segment[i]) && tokens.length > 0 && !/^[0-9]+$/.test(tokens[tokens.length - 1])) {
      let end = i
      while (end < segment.length && /[0-9]/.test(segment[end])) end++
      tokens.push(segment.slice(i, end))
      i = end
      continue
    }

    return { error: `不支持的公式字符或动作："${segment.slice(i, i + 4)}"（当前模式：${mode}）` }
  }

  return { tokens }
}

export function validateFormula(input: string, mode: CubeMode = '3x3'): FormulaValidationResult {
  const trimmed = (input ?? '').trim()
  if (!trimmed) {
    return { valid: false, error: '公式不能为空' }
  }

  // Normalize full-width Chinese brackets / smart quotes
  const sanitizedInput = trimmed
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[’‘`]/g, "'")

  // Validate parentheses balance first
  let depth = 0
  for (const ch of sanitizedInput) {
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth < 0) return { valid: false, error: '公式中存在未匹配的右括号 ")"' }
    }
  }
  if (depth !== 0) {
    return { valid: false, error: '公式中存在未闭合的左括号 "("' }
  }

  const tokens: string[] = []
  // Split around whitespace and parentheses while preserving parentheses
  const parts = sanitizedInput.split(/(\s+|\(|\))/).filter((p) => p.length > 0)

  for (const part of parts) {
    if (/^\s+$/.test(part)) continue
    if (part === '(' || part === ')') {
      tokens.push(part)
      continue
    }

    // Repeat count right after a closing paren, e.g. (R U R' U')3
    if (/^[0-9]+$/.test(part)) {
      if (tokens.length === 0 || tokens[tokens.length - 1] !== ')') {
        return { valid: false, error: `数字 "${part}" 只能跟在合法动作或右括号之后` }
      }
      tokens.push(part)
      continue
    }

    // If a closing paren is followed directly by a repeat digit and moves, split leading repeat digits
    let working = part
    if (tokens.length > 0 && tokens[tokens.length - 1] === ')' && /^[0-9]+/.test(working)) {
      const m = working.match(/^([0-9]+)(.*)$/)
      if (m) {
        tokens.push(m[1])
        working = m[2]
        if (!working) continue
      }
    }

    if (isValidMoveToken(working, mode)) {
      tokens.push(normalizeCandidate(working, mode))
      continue
    }

    const seg = tokenizeSpacelessSegment(working, mode)
    if (seg.error || !seg.tokens) {
      return { valid: false, error: seg.error ?? '公式格式不合法' }
    }
    tokens.push(...seg.tokens)
  }

  if (tokens.length === 0 || tokens.every((t) => t === '(' || t === ')')) {
    return { valid: false, error: '公式必须包含至少一个合法转动动作' }
  }

  // Format tokens: single space between moves, no space inside brackets or before repeat digit
  const formattedParts: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const curr = tokens[i]
    const prev = i > 0 ? tokens[i - 1] : null

    if (prev === null) {
      formattedParts.push(curr)
      continue
    }

    const noSpace =
      prev === '(' ||
      curr === ')' ||
      (/^[0-9]+$/.test(curr) && prev === ')') ||
      (prev === '(' && curr === '(') ||
      (prev === ')' && curr === ')')

    formattedParts.push(noSpace ? curr : ` ${curr}`)
  }

  return {
    valid: true,
    formatted: formattedParts.join(''),
    tokens
  }
}

export function formatFormula(input: string, mode: CubeMode = '3x3'): string {
  const res = validateFormula(input, mode)
  return res.valid && res.formatted ? res.formatted : input.trim()
}

export function tokenizeFormula(input: string, mode: CubeMode = '3x3'): string[] {
  const res = validateFormula(input, mode)
  return res.valid && res.tokens ? res.tokens : []
}
