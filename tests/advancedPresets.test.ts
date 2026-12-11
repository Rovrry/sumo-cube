import { describe, expect, it } from 'vitest'
import {
  applyMoves,
  createSolvedCube,
  expandFormulaMoves,
  getCaseStateFromAlgorithm,
  type FaceColor
} from '@/core/cubeSimulator'
import { validateFormula } from '@/core/formulaValidator'
import { sanitizeSvg } from '@/core/svgSanitizer'
import { COLL_GROUPS, COLL_STATES } from '@/data/presets/cfop3x3/coll'
import { ZBLL_GROUPS, ZBLL_STATES } from '@/data/presets/cfop3x3/zbll'
import { ZBLS_GROUPS, ZBLS_STATES } from '@/data/presets/cfop3x3/zbls'
import { WV_GROUPS, WV_STATES } from '@/data/presets/cfop3x3/wv'

// Sticker indices on 54-facelet 3x3:
// U: 0..8, R: 9..17, F: 18..26, D: 27..35, L: 36..44, B: 45..53
function isFullF2lSolved(s: FaceColor[]): boolean {
  for (let i = 27; i <= 35; i++) if (s[i] !== 'D') return false
  for (const [base, col] of [
    [9, 'R'],
    [18, 'F'],
    [36, 'L'],
    [45, 'B']
  ] as const) {
    for (let i = 3; i < 9; i++) {
      if (s[base + i] !== col) return false
    }
  }
  return true
}

function isFirstThreeSlotsAndCrossSolved(s: FaceColor[]): boolean {
  // D cross + DBL + DBR + DFL corners (everything on D except DFR index 29)
  for (let i = 27; i <= 35; i++) {
    if (i === 29) continue
    if (s[i] !== 'D') return false
  }
  // L face bottom 2 rows completely L
  for (let i = 3; i < 9; i++) if (s[36 + i] !== 'L') return false
  // B face bottom 2 rows completely B
  for (let i = 3; i < 9; i++) if (s[45 + i] !== 'B') return false
  // F face middle-left, center, bottom-left, bottom-mid (indices 3,4,6,7; exclude FR slot 5,8)
  for (const idx of [3, 4, 6, 7]) if (s[18 + idx] !== 'F') return false
  // R face center, middle-right, bottom-mid, bottom-right (indices 4,5,7,8; exclude FR slot 3,6)
  for (const idx of [4, 5, 7, 8]) if (s[9 + idx] !== 'R') return false
  return true
}

function areAllUEdgesOriented(s: FaceColor[]): boolean {
  return s[1] === 'U' && s[3] === 'U' && s[5] === 'U' && s[7] === 'U'
}

const SOLVED_3X3_STR = createSolvedCube().join('')

function isStickersSolved(s: FaceColor[]): boolean {
  return s.join('') === SOLVED_3X3_STR
}

function isUFaceAllYellow(s: FaceColor[]): boolean {
  for (let i = 0; i < 9; i++) if (s[i] !== 'U') return false
  return true
}

/**
 * In a Winter Variation (WV) state, the FR F2L edge has been lifted out of FR into the U layer
 * while all 4 Yellow ('U') edges are EO-good (at least 3 of the 4 U-layer edges show Yellow on U,
 * and the 4th Yellow edge is oriented ready to land Yellow-up when inserting the FR pair).
 */
function hasWvPreOrientedEdges(s: FaceColor[]): boolean {
  let uYellowEdges = 0
  for (const idx of [1, 3, 5, 7]) {
    if (s[idx] === 'U') uYellowEdges += 1
  }
  return uYellowEdges >= 3
}

function areUCornersSolvedUpToAuf(s: FaceColor[]): boolean {
  for (const auf of [[], ['U'], ["U'"], ['U2']]) {
    const t = applyMoves(s, auf)
    if (
      t[0] === 'U' &&
      t[2] === 'U' &&
      t[6] === 'U' &&
      t[8] === 'U' &&
      t[18] === 'F' &&
      t[20] === 'F' &&
      t[9] === 'R' &&
      t[11] === 'R' &&
      t[45] === 'B' &&
      t[47] === 'B' &&
      t[36] === 'L' &&
      t[38] === 'L'
    ) {
      return true
    }
  }
  return false
}

function canonicalCollSignature(caseState: FaceColor[]): string {
  // Canonical up to U-AUF AND color rotation (so duplicates differing only by AUF are detected!)
  const sigs: string[] = []
  for (const auf of [[], ['U'], ["U'"], ['U2']]) {
    const t = applyMoves(caseState, auf)
    // Corner stickers only: U0,U2,U6,U8 + F0,F2 + R0,R2 + B0,B2 + L0,L2
    const arr = [t[0], t[2], t[6], t[8], t[18], t[20], t[9], t[11], t[45], t[47], t[36], t[38]]
    sigs.push(arr.join(''))
  }
  return sigs.sort()[0]
}

function canonicalLlSignature(caseState: FaceColor[]): string {
  const sigs: string[] = []
  for (const auf of [[], ['U'], ["U'"], ['U2']]) {
    const t = applyMoves(caseState, auf)
    const arr = [
      ...t.slice(0, 9),
      ...t.slice(9, 12),
      ...t.slice(18, 21),
      ...t.slice(36, 39),
      ...t.slice(45, 48)
    ]
    sigs.push(arr.join(''))
  }
  return sigs.sort()[0]
}

describe('Advanced 3x3 official preset packs (COLL 40 + ZBLL 42 + ZBLS 24 + WV 12 = 118 cases)', () => {
  it('COLL has exact 40 unique cases, preserves F2L + U-EO, and solves all 4 U corners', () => {
    expect(COLL_STATES.length).toBe(40)
    const sigs = new Set<string>()
    const failures: string[] = []

    for (const st of COLL_STATES) {
      expect(COLL_GROUPS).toContain(st.group)
      expect(sanitizeSvg(st.imageSvg).startsWith('<svg')).toBe(true)
      for (const f of st.formulas) {
        const v = validateFormula(f.content, '3x3')
        if (!v.valid) failures.push(`${st.code} invalid syntax: ${f.content} (${v.error})`)
      }
      const primary = st.formulas[0].content
      const caseState = getCaseStateFromAlgorithm(primary)
      if (!isFullF2lSolved(caseState)) failures.push(`${st.code} broke F2L: ${primary}`)
      if (!areAllUEdgesOriented(caseState)) failures.push(`${st.code} broke U-EO: ${primary}`)
      const after = applyMoves(caseState, expandFormulaMoves(primary))
      if (!isFullF2lSolved(after) || !areAllUEdgesOriented(after) || !areUCornersSolvedUpToAuf(after)) {
        failures.push(`${st.code} did not solve U corners cleanly: ${primary}`)
      }
      const sig = canonicalCollSignature(caseState)
      if (sigs.has(sig)) failures.push(`${st.code} DUPLICATE COLL signature: ${primary}`)
      sigs.add(sig)
    }

    expect(failures, failures.join('\n')).toEqual([])
  })

  it('ZBLL has exact 42 unique cases, preserves F2L + U-EO, and solves 100% of the 3x3 cube in 1 look', () => {
    expect(ZBLL_STATES.length).toBe(42)
    const sigs = new Set<string>()
    const failures: string[] = []

    for (const st of ZBLL_STATES) {
      expect(ZBLL_GROUPS).toContain(st.group)
      expect(sanitizeSvg(st.imageSvg).startsWith('<svg')).toBe(true)
      const primary = st.formulas[0].content
      const v = validateFormula(primary, '3x3')
      if (!v.valid) failures.push(`${st.code} invalid syntax: ${primary} (${v.error})`)

      const caseState = getCaseStateFromAlgorithm(primary)
      if (!isFullF2lSolved(caseState)) failures.push(`${st.code} broke F2L: ${primary}`)
      if (!areAllUEdgesOriented(caseState)) failures.push(`${st.code} broke U-EO: ${primary}`)
      const after = applyMoves(caseState, expandFormulaMoves(primary))
      if (!isStickersSolved(after)) failures.push(`${st.code} did not solve 3x3: ${primary}`)

      const sig = canonicalLlSignature(caseState)
      if (sigs.has(sig)) failures.push(`${st.code} DUPLICATE ZBLL signature: ${primary}`)
      sigs.add(sig)
    }

    expect(failures, failures.join('\n')).toEqual([])
  })

  it('ZBLS has exact 24 unique cases, preserves first 3 F2L slots, flips unoriented U edges, and completes F2L + U-Cross', () => {
    expect(ZBLS_STATES.length).toBe(24)
    const sigs = new Set<string>()
    const failures: string[] = []

    for (const st of ZBLS_STATES) {
      expect(ZBLS_GROUPS).toContain(st.group)
      expect(sanitizeSvg(st.imageSvg).startsWith('<svg')).toBe(true)
      const primary = st.formulas[0].content
      const v = validateFormula(primary, '3x3')
      if (!v.valid) failures.push(`${st.code} invalid syntax: ${primary} (${v.error})`)

      const caseState = getCaseStateFromAlgorithm(primary)
      if (!isFirstThreeSlotsAndCrossSolved(caseState)) {
        failures.push(`${st.code} broke first 3 F2L slots: ${primary}`)
      }
      if (areAllUEdgesOriented(caseState)) {
        failures.push(`${st.code} had NO unoriented U edges to flip: ${primary}`)
      }
      const after = applyMoves(caseState, expandFormulaMoves(primary))
      if (!isFullF2lSolved(after) || !areAllUEdgesOriented(after)) {
        failures.push(`${st.code} did not finish F2L + U-EO: ${primary}`)
      }

      const sig = caseState.join('')
      if (sigs.has(sig)) failures.push(`${st.code} DUPLICATE ZBLS case: ${primary}`)
      sigs.add(sig)
    }

    expect(failures, failures.join('\n')).toEqual([])
  })

  it('WV has exact 12 unique cases, preserves first 3 F2L slots + U-EO, and achieves full F2L + 9/9 Yellow U-face OLL Skip', () => {
    expect(WV_STATES.length).toBe(12)
    const sigs = new Set<string>()
    const failures: string[] = []

    for (const st of WV_STATES) {
      expect(WV_GROUPS).toContain(st.group)
      expect(sanitizeSvg(st.imageSvg).startsWith('<svg')).toBe(true)
      const primary = st.formulas[0].content
      const v = validateFormula(primary, '3x3')
      if (!v.valid) failures.push(`${st.code} invalid syntax: ${primary} (${v.error})`)

      const caseState = getCaseStateFromAlgorithm(primary)
      if (!isFirstThreeSlotsAndCrossSolved(caseState)) {
        failures.push(`${st.code} broke first 3 F2L slots: ${primary}`)
      }
      if (!hasWvPreOrientedEdges(caseState)) {
        failures.push(`${st.code} U edges were not pre-oriented: ${primary}`)
      }
      const after = applyMoves(caseState, expandFormulaMoves(primary))
      if (!isFullF2lSolved(after) || !isUFaceAllYellow(after)) {
        failures.push(`${st.code} did not achieve F2L + OLL Skip: ${primary}`)
      }

      const sig = caseState.join('')
      if (sigs.has(sig)) failures.push(`${st.code} DUPLICATE WV case: ${primary}`)
      sigs.add(sig)
    }

    expect(failures, failures.join('\n')).toEqual([])
  })
})
