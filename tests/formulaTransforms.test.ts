import { describe, expect, it } from 'vitest'
import { applyMoveToCubies, buildCaseCubiesFromFormula, createSolvedCubies, isCubiesSolved, type Cubie3D, type FaceDirKey } from '@/core/cube3dEngine'
import { expandFormulaMoves, type FaceColor } from '@/core/cubeSimulator'
import { expandMovesForMode, invertFormula, mirrorFormulaLR } from '@/core/formulaTransforms'
import { applyNxnMoves, createSolvedNxnStickers, isNxnStickersSolved } from '@/core/nxnCubeSimulator'

function mirrorCubiesLR(cubies: Cubie3D[]): Cubie3D[] {
  const swapDir: Record<FaceDirKey, FaceDirKey> = {
    px: 'nx',
    nx: 'px',
    py: 'py',
    ny: 'ny',
    pz: 'pz',
    nz: 'nz'
  }
  const swapColor: Record<FaceColor, FaceColor> = {
    R: 'L',
    L: 'R',
    U: 'U',
    D: 'D',
    F: 'F',
    B: 'B'
  }
  return cubies.map((c) => {
    const nextStickers: Partial<Record<FaceDirKey, FaceColor>> = {}
    for (const [k, v] of Object.entries(c.stickers) as Array<[FaceDirKey, FaceColor]>) {
      nextStickers[swapDir[k]] = swapColor[v]
    }
    return {
      id: `m_${c.id}`,
      x: -c.x,
      y: c.y,
      z: c.z,
      stickers: nextStickers
    }
  })
}

describe('formulaTransforms (exact inverse / setup and L-R mirror across 2x2 / 3x3 / 4x4)', () => {
  it('computes exact inverses that return any 2x2 / 3x3 / 4x4 algorithm back to solved state', () => {
    const algs3 = [
      "R U R' U'",
      "(R U R' U')3",
      "R U R' U' R' F R2 U' R' U' R U R' F'",
      "r U R' U' M U R U' R'",
      "y' U' L' U L"
    ]
    for (const alg of algs3) {
      const inv = invertFormula(alg, '3x3')
      expect(inv.length).toBeGreaterThan(0)
      let c = createSolvedCubies(3)
      for (const m of [...expandFormulaMoves(alg), ...expandFormulaMoves(inv)]) {
        c = applyMoveToCubies(c, m, 3)
      }
      expect(isCubiesSolved(c), `3x3 alg + inverse must solve: ${alg}`).toBe(true)
    }

    // 4x4 parity algorithm + inverse must solve cleanly on exact 4x4 simulator
    const alg4 = "Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 Rw' U2 Rw U2 Rw' U2 Rw'"
    const inv4 = invertFormula(alg4, '4x4')
    const solved4 = applyNxnMoves(
      createSolvedNxnStickers(4),
      [...expandMovesForMode(alg4, '4x4'), ...expandMovesForMode(inv4, '4x4')],
      4
    )
    expect(isNxnStickersSolved(solved4)).toBe(true)
  })

  it('computes mathematically exact Left-Right mirrors (incl. wide, slice, rotations, and parentheses)', () => {
    expect(mirrorFormulaLR("(R U R' U')3", '3x3')).toBe("(L' U' L U)3")
    expect(mirrorFormulaLR("r U R' U' M U R U' R'", '3x3')).toBe("l' U' L U M U' L' U L")
    expect(mirrorFormulaLR("x R' U R' D2 R U' R' D2 R2", '3x3')).toBe("x L U' L D2 L' U L D2 L2")

    const testCases = [
      "U R U' R'",
      "R U R' U R U2 R'",
      "R U R' U' R' F R2 U' R' U' R U R' F'",
      "r U R' U' M U R U' R'",
      "y R U' R' U' R U R' F' R U R' U' R' F R"
    ]
    for (const alg of testCases) {
      const mirrored = mirrorFormulaLR(alg, '3x3')
      // Double mirroring restores exact original algorithm
      expect(mirrorFormulaLR(mirrored, '3x3')).toBe(alg)

      // Applying mirrored algorithm to the L-R mirrored case state MUST solve the 3D cube!
      const preCase = buildCaseCubiesFromFormula(alg, 3)
      let mirroredCase = mirrorCubiesLR(preCase)
      for (const mv of expandFormulaMoves(mirrored)) {
        mirroredCase = applyMoveToCubies(mirroredCase, mv, 3)
      }
      expect(isCubiesSolved(mirroredCase), `L/R mirrored alg must solve mirrored state: ${alg} -> ${mirrored}`).toBe(true)
    }

    // 4x4 mirror check
    expect(mirrorFormulaLR("Uw' R U R' F R' F' R Uw", '4x4')).toBe("Uw L' U' L F' L F L' Uw'")
  })
})
