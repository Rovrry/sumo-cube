import { formatFormula, tokenizeFormula } from '@/core/formulaValidator'
import type { CubeMode } from '@/types/domain'

/**
 * Expands parentheses and repeat counts (e.g. "(R U R' U')3") for any cube mode (2x2 / 3x3 / 4x4).
 */
export function expandMovesForMode(formula: string, mode: CubeMode = '3x3'): string[] {
  const tokens = tokenizeFormula(formula, mode)
  const stack: string[][] = [[]]

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === '(') {
      stack.push([])
    } else if (t === ')') {
      const group = stack.pop() ?? []
      let mult = 1
      if (i + 1 < tokens.length && /^[0-9]+$/.test(tokens[i + 1])) {
        mult = Number(tokens[i + 1])
        i++
      }
      const target = stack[stack.length - 1]
      for (let m = 0; m < mult; m++) target.push(...group)
    } else if (/^[0-9]+$/.test(t)) {
      const target = stack[stack.length - 1]
      const prev = target[target.length - 1]
      if (prev) {
        const mult = Number(t)
        for (let m = 1; m < mult; m++) target.push(prev)
      }
    } else {
      stack[stack.length - 1].push(t)
    }
  }
  return stack[0]
}

function splitMoveSuffix(token: string): { base: string; suffix: '' | "'" | '2' | "2'" } {
  if (token.endsWith("2'")) return { base: token.slice(0, -2), suffix: "2'" }
  if (token.endsWith('2')) return { base: token.slice(0, -1), suffix: '2' }
  if (token.endsWith("'")) return { base: token.slice(0, -1), suffix: "'" }
  return { base: token, suffix: '' }
}

function flipDirectionSuffix(suffix: '' | "'" | '2' | "2'"): '' | "'" | '2' {
  if (suffix === '') return "'"
  if (suffix === "'") return ''
  return '2'
}

export function invertMoveTokenAnyMode(token: string): string {
  const { base, suffix } = splitMoveSuffix(token)
  return `${base}${flipDirectionSuffix(suffix)}`
}

/**
 * Computes the exact inverse (setup / reverse) sequence for any 2x2 / 3x3 / 4x4 algorithm.
 * Applying `invertFormula(alg)` to a solved cube yields the exact pre-algorithm case state.
 */
export function invertFormula(formula: string, mode: CubeMode = '3x3'): string {
  const expanded = expandMovesForMode(formula, mode)
  if (expanded.length === 0) return ''
  const inverted = expanded.slice().reverse().map(invertMoveTokenAnyMode)
  return formatFormula(inverted.join(' '), mode)
}

const LR_BASE_SWAP: Record<string, string> = {
  R: 'L',
  L: 'R',
  r: 'l',
  l: 'r',
  Rw: 'Lw',
  Lw: 'Rw',
  '2R': '2L',
  '2L': '2R',
  MR: 'ML',
  ML: 'MR',
  '3Rw': '3Lw',
  '3Lw': '3Rw'
}

// Moves symmetric across the YZ mirror plane (x -> -x) keep their rotation direction unchanged
const X_SYMMETRIC_BASES = new Set(['M', 'x'])

/**
 * Mirrors a single move token across the Left-Right (YZ) plane:
 * - R <-> L (incl. wide/inner slice forms) with flipped turn direction (R -> L', R' -> L, R2 -> L2)
 * - U/D/F/B/E/S/y/z (incl. wide/inner slice forms) keep face and flip direction (U -> U', F -> F', y -> y')
 * - M and x preserve both face and direction (M -> M, x -> x)
 */
export function mirrorMoveTokenLR(token: string): string {
  const { base, suffix } = splitMoveSuffix(token)
  if (X_SYMMETRIC_BASES.has(base)) {
    const cleanSuffix = suffix === "2'" ? '2' : suffix
    return `${base}${cleanSuffix}`
  }
  const swappedBase = LR_BASE_SWAP[base] ?? base
  return `${swappedBase}${flipDirectionSuffix(suffix)}`
}

/**
 * Computes the exact Left ↔ Right hand mirror of any 2x2 / 3x3 / 4x4 algorithm,
 * preserving parentheses and repeat counts for readable speedcubing notation.
 */
export function mirrorFormulaLR(formula: string, mode: CubeMode = '3x3'): string {
  const tokens = tokenizeFormula(formula, mode)
  if (tokens.length === 0) return ''
  const mirrored = tokens.map((t) => {
    if (t === '(' || t === ')' || /^[0-9]+$/.test(t)) return t
    return mirrorMoveTokenLR(t)
  })
  return formatFormula(mirrored.join(' '), mode)
}
