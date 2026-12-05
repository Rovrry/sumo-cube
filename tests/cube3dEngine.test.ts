import { describe, expect, it } from 'vitest'
import {
  applyMoveToCubies,
  buildCaseCubiesFromFormula,
  createSolvedCubies,
  isCubiesSolved,
  parseMoveFor3D,
  projectCubiesToQuads
} from '@/core/cube3dEngine'
import { expandFormulaMoves } from '@/core/cubeSimulator'

describe('cube3dEngine', () => {
  it('creates 27 solved cubies for 3x3 and 8 solved cubies for 2x2', () => {
    expect(createSolvedCubies(3).length).toBe(27)
    expect(createSolvedCubies(2).length).toBe(8)
    expect(isCubiesSolved(createSolvedCubies(3))).toBe(true)
    expect(isCubiesSolved(createSolvedCubies(2))).toBe(true)
  })

  it('satisfies exact group orders: (R U R\' U\')6 == solved, T-perm^2 == solved, and wide/slice moves work', () => {
    let cubies = createSolvedCubies(3)
    const sexy6 = expandFormulaMoves("(R U R' U')6")
    for (const m of sexy6) cubies = applyMoveToCubies(cubies, m, 3)
    expect(isCubiesSolved(cubies)).toBe(true)

    let tCubies = createSolvedCubies(3)
    const tPerm = expandFormulaMoves("R U R' U' R' F R2 U' R' U' R U R' F'")
    for (const m of [...tPerm, ...tPerm]) tCubies = applyMoveToCubies(tCubies, m, 3)
    expect(isCubiesSolved(tCubies)).toBe(true)

    // Wide & slice moves: OLL 28 (r U R' U' M U R U' R') applied inversely then forward returns solved
    const alg = "r U R' U' M U R U' R'"
    let pre = buildCaseCubiesFromFormula(alg, 3)
    expect(isCubiesSolved(pre)).toBe(false)
    for (const m of expandFormulaMoves(alg)) {
      pre = applyMoveToCubies(pre, m, 3)
    }
    expect(isCubiesSolved(pre)).toBe(true)
  })

  it('projects visible 3D quads with back-face culling, depth sorting, and mid-rotation interpolation', () => {
    const cubies = createSolvedCubies(3)
    const moveSpec = parseMoveFor3D('R', 3)
    expect(moveSpec).not.toBeNull()

    const quadsStatic = projectCubiesToQuads(cubies, {
      size: 3,
      width: 320,
      height: 320,
      yaw: -0.62,
      pitch: 0.48,
      zoom: 1.0
    })
    expect(quadsStatic.length).toBeGreaterThan(20)

    const quadsAnimating = projectCubiesToQuads(cubies, {
      size: 3,
      width: 320,
      height: 320,
      yaw: -0.62,
      pitch: 0.48,
      zoom: 1.25,
      activeMove: { token: 'R', progress: 0.5 }
    })
    expect(quadsAnimating.length).toBeGreaterThan(20)
    // Depth order must be back-to-front (increasing or decreasing consistently by avgZ)
    for (let i = 1; i < quadsAnimating.length; i++) {
      expect(quadsAnimating[i].depth).toBeGreaterThanOrEqual(quadsAnimating[i - 1].depth)
    }
  })
})
