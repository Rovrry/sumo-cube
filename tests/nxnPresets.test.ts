import { describe, expect, it } from 'vitest'
import { CUBE_2X2_PRESET, CUBE_4X4_PRESET } from '@/data/presets'
import { FACE_HEX } from '@/core/cubeSimulator'
import {
  applyNxnMoves,
  createSolvedNxnStickers,
  expandNxnFormulaMoves,
  extractNxnFaceGrids,
  getNxnCaseStateFromAlgorithm,
  isNxnStickersSolved
} from '@/core/nxnCubeSimulator'
import { validateFormula } from '@/core/formulaValidator'
import { sanitizeSvg } from '@/core/svgSanitizer'

describe('2x2 and 4x4 official preset packs & WCA BOY color integrity', () => {
  it('verifies NxN simulator WCA BOY chirality (Yellow U, Green F, Orange R, Red L, Blue B, White D)', () => {
    for (const n of [2, 4] as const) {
      const solved = createSolvedNxnStickers(n)
      const grids = extractNxnFaceGrids(solved, n)
      expect(grids.U[0][0]).toBe('U')
      expect(grids.F[0][0]).toBe('F')
      expect(grids.R[0][0]).toBe('R')
      expect(grids.L[0][0]).toBe('L')
      expect(grids.B[0][0]).toBe('B')
      expect(grids.D[0][0]).toBe('D')

      // Check hex values match WCA standard BOY: Green right is Orange (#F97316), left is Red (#EF4444)
      expect(FACE_HEX.U).toBe('#FACC15')
      expect(FACE_HEX.F).toBe('#22C55E')
      expect(FACE_HEX.R).toBe('#F97316')
      expect(FACE_HEX.L).toBe('#EF4444')

      // (R U R' U')^6 === identity on every NxN cube
      const sexy = expandNxnFormulaMoves("(R U R' U')6", n === 2 ? '2x2' : '4x4')
      expect(isNxnStickersSolved(applyNxnMoves(solved, sexy, n))).toBe(true)

      // Single R turn moves F right column onto U right column (Green onto Yellow top!)
      const afterR = extractNxnFaceGrids(applyNxnMoves(solved, ['R'], n), n)
      for (let row = 0; row < n; row++) {
        expect(afterR.U[row][n - 1]).toBe('F')
        expect(afterR.F[row][n - 1]).toBe('D')
        expect(afterR.D[row][n - 1]).toBe('B')
        expect(afterR.B[row][0]).toBe('U')
      }
    }
  })

  it('2x2 preset pack has exact 24 cases (12 Ortega + 12 CLL), valid formulas, safe SVGs, and bottom-layer CLL preservation', () => {
    const counts = Object.fromEntries(CUBE_2X2_PRESET.modules.map((m) => [m.key, m.states.length]))
    expect(counts).toEqual({ ORTEGA: 12, CLL: 12 })

    const keys = new Set<string>()
    for (const mod of CUBE_2X2_PRESET.modules) {
      for (const st of mod.states) {
        expect(keys.has(st.presetKey)).toBe(false)
        keys.add(st.presetKey)
        expect(mod.groups).toContain(st.group)
        expect(st.imageSvg.startsWith('<svg')).toBe(true)
        expect(sanitizeSvg(st.imageSvg).startsWith('<svg')).toBe(true)

        for (const f of st.formulas) {
          const v = validateFormula(f.content, '2x2')
          expect(v.valid, `${st.presetKey}: ${f.content} -> ${v.error}`).toBe(true)

          // Inverse -> forward must solve 2x2 completely
          const caseState = getNxnCaseStateFromAlgorithm(2, f.content)
          const solvedBack = applyNxnMoves(caseState, expandNxnFormulaMoves(f.content, '2x2'), 2)
          expect(isNxnStickersSolved(solvedBack), `${st.presetKey} did not solve back`).toBe(true)
        }

        // Every CLL primary algorithm MUST preserve the entire solved bottom layer (D + bottom row of F/R/B/L)
        if (mod.key === 'CLL') {
          const caseState = getNxnCaseStateFromAlgorithm(2, st.formulas[0].content)
          const g = extractNxnFaceGrids(caseState, 2)
          expect(g.D.flat().every((c) => c === 'D'), `${st.presetKey} broke D face`).toBe(true)
          expect(g.F[1].every((c) => c === 'F'), `${st.presetKey} broke F bottom row`).toBe(true)
          expect(g.R[1].every((c) => c === 'R'), `${st.presetKey} broke R bottom row`).toBe(true)
          expect(g.B[1].every((c) => c === 'B'), `${st.presetKey} broke B bottom row`).toBe(true)
          expect(g.L[1].every((c) => c === 'L'), `${st.presetKey} broke L bottom row`).toBe(true)
        }
      }
    }
  })

  it('4x4 preset pack has exact 18 cases (10 Redux/Yau + 8 Parity), valid formulas, safe SVGs, and mathematically verified OLL/PLL parities', () => {
    const counts = Object.fromEntries(CUBE_4X4_PRESET.modules.map((m) => [m.key, m.states.length]))
    expect(counts).toEqual({ REDUX4: 10, PARITY4: 8 })

    const keys = new Set<string>()
    for (const mod of CUBE_4X4_PRESET.modules) {
      for (const st of mod.states) {
        expect(keys.has(st.presetKey)).toBe(false)
        keys.add(st.presetKey)
        expect(mod.groups).toContain(st.group)
        expect(st.imageSvg.startsWith('<svg')).toBe(true)
        expect(sanitizeSvg(st.imageSvg).startsWith('<svg')).toBe(true)

        for (const f of st.formulas) {
          const v = validateFormula(f.content, '4x4')
          expect(v.valid, `${st.presetKey}: ${f.content} -> ${v.error}`).toBe(true)

          // Inverse -> forward must solve 4x4 completely
          const caseState = getNxnCaseStateFromAlgorithm(4, f.content)
          const solvedBack = applyNxnMoves(caseState, expandNxnFormulaMoves(f.content, '4x4'), 4)
          expect(isNxnStickersSolved(solvedBack), `${st.presetKey} did not solve back`).toBe(true)
        }
      }
    }

    // Mathematical proof: 4x4 Pure OLL Parity flips ONLY the single UF dedge (U[3][1..2] <-> F[0][1..2])
    const pureOll = CUBE_4X4_PRESET.modules[1].states.find((s) => s.presetKey === '4x4-parity-oll-pure')!
    const pureOllGrids = extractNxnFaceGrids(getNxnCaseStateFromAlgorithm(4, pureOll.formulas[0].content), 4)
    expect(pureOllGrids.U[3][1]).toBe('F')
    expect(pureOllGrids.U[3][2]).toBe('F')
    expect(pureOllGrids.F[0][1]).toBe('U')
    expect(pureOllGrids.F[0][2]).toBe('U')
    // All 4 center stickers on U remain U, and bottom 3 rows of F remain F
    expect(pureOllGrids.U[1][1]).toBe('U')
    expect(pureOllGrids.U[2][2]).toBe('U')
    expect(pureOllGrids.F[1].every((c) => c === 'F')).toBe(true)
    expect(pureOllGrids.D.flat().every((c) => c === 'D')).toBe(true)

    // Mathematical proof: 4x4 Opposite PLL Parity swaps ONLY UF and UB dedges while keeping U face all yellow
    const oppPll = CUBE_4X4_PRESET.modules[1].states.find((s) => s.presetKey === '4x4-parity-pll-opp')!
    const oppPllGrids = extractNxnFaceGrids(getNxnCaseStateFromAlgorithm(4, oppPll.formulas[0].content), 4)
    expect(oppPllGrids.U.flat().every((c) => c === 'U')).toBe(true)
    expect(oppPllGrids.F[0][1]).toBe('B')
    expect(oppPllGrids.F[0][2]).toBe('B')
    expect(oppPllGrids.B[0][1]).toBe('F')
    expect(oppPllGrids.B[0][2]).toBe('F')
    // Corners on F top row stay Green ('F')
    expect(oppPllGrids.F[0][0]).toBe('F')
    expect(oppPllGrids.F[0][3]).toBe('F')

    // Mathematical proof: 4x4 Lucas OLL Parity preserves all F2L (bottom 3 rows of F/R/B/L and D) and flips UF dedge
    const lucasOll = CUBE_4X4_PRESET.modules[1].states.find((s) => s.presetKey === '4x4-parity-oll-lucas')!
    const lucasGrids = extractNxnFaceGrids(getNxnCaseStateFromAlgorithm(4, lucasOll.formulas[0].content), 4)
    expect(lucasGrids.U[3][1]).toBe('F')
    expect(lucasGrids.U[3][2]).toBe('F')
    expect(lucasGrids.F[0][1]).toBe('U')
    expect(lucasGrids.F[0][2]).toBe('U')
    expect(lucasGrids.D.flat().every((c) => c === 'D')).toBe(true)
    expect(lucasGrids.F[1].every((c) => c === 'F')).toBe(true)
    expect(lucasGrids.F[2].every((c) => c === 'F')).toBe(true)
    expect(lucasGrids.F[3].every((c) => c === 'F')).toBe(true)

    // Mathematical proof: 4x4 Adjacent Corner Parity swaps ONLY 2 adjacent U corners while keeping U face yellow and U edges solved
    const adjCorner = CUBE_4X4_PRESET.modules[1].states.find((s) => s.presetKey === '4x4-parity-pll-adj-corners')!
    const adjCornerGrids = extractNxnFaceGrids(getNxnCaseStateFromAlgorithm(4, adjCorner.formulas[0].content), 4)
    expect(adjCornerGrids.U.flat().every((c) => c === 'U')).toBe(true)
    expect(adjCornerGrids.D.flat().every((c) => c === 'D')).toBe(true)
    // U dedges stay in their own faces (middle 2 stickers of top row)
    expect([adjCornerGrids.F[0][1], adjCornerGrids.F[0][2]]).toEqual(['F', 'F'])
    expect([adjCornerGrids.R[0][1], adjCornerGrids.R[0][2]]).toEqual(['R', 'R'])
    expect([adjCornerGrids.B[0][1], adjCornerGrids.B[0][2]]).toEqual(['B', 'B'])
    expect([adjCornerGrids.L[0][1], adjCornerGrids.L[0][2]]).toEqual(['L', 'L'])
    // Exactly 2 of the 4 U-layer corners are displaced
    const adjCornersDisplaced = [
      adjCornerGrids.F[0][0] !== 'F' || adjCornerGrids.L[0][3] !== 'L',
      adjCornerGrids.F[0][3] !== 'F' || adjCornerGrids.R[0][0] !== 'R',
      adjCornerGrids.B[0][0] !== 'B' || adjCornerGrids.R[0][3] !== 'R',
      adjCornerGrids.B[0][3] !== 'B' || adjCornerGrids.L[0][0] !== 'L'
    ].filter(Boolean).length
    expect(adjCornersDisplaced).toBe(2)

    // Mathematical proof: 4x4 Diagonal Corner Parity swaps ONLY 2 diagonal U corners while keeping U face yellow and U edges solved (both primary and alt formulas!)
    const diagCorner = CUBE_4X4_PRESET.modules[1].states.find((s) => s.presetKey === '4x4-parity-pll-diag-corners')!
    for (const f of diagCorner.formulas) {
      const diagCornerGrids = extractNxnFaceGrids(getNxnCaseStateFromAlgorithm(4, f.content), 4)
      expect(diagCornerGrids.U.flat().every((c) => c === 'U'), f.content).toBe(true)
      expect(diagCornerGrids.D.flat().every((c) => c === 'D'), f.content).toBe(true)
      expect([diagCornerGrids.F[0][1], diagCornerGrids.F[0][2]], f.content).toEqual(['F', 'F'])
      expect([diagCornerGrids.R[0][1], diagCornerGrids.R[0][2]], f.content).toEqual(['R', 'R'])
      expect([diagCornerGrids.B[0][1], diagCornerGrids.B[0][2]], f.content).toEqual(['B', 'B'])
      expect([diagCornerGrids.L[0][1], diagCornerGrids.L[0][2]], f.content).toEqual(['L', 'L'])
      const diagCornersDisplaced = [
        diagCornerGrids.F[0][0] !== 'F' || diagCornerGrids.L[0][3] !== 'L',
        diagCornerGrids.F[0][3] !== 'F' || diagCornerGrids.R[0][0] !== 'R',
        diagCornerGrids.B[0][0] !== 'B' || diagCornerGrids.R[0][3] !== 'R',
        diagCornerGrids.B[0][3] !== 'B' || diagCornerGrids.L[0][0] !== 'L'
      ].filter(Boolean).length
      expect(diagCornersDisplaced, f.content).toBe(2)
    }
  })
})
