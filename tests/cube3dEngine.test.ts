import { describe, expect, it } from 'vitest'
import {
  applyMoveToCubies,
  buildCaseCubiesFromFormula,
  createSolvedCubies,
  isCubiesSolved,
  isReferenceOrientationAligned,
  parseMoveFor3D,
  projectCubiesToQuads,
  projectMoveArrows3D,
  projectReferencePlane3D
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

  it('projects 3D curved turn direction arrows with opposite tangents for R vs R\' and double badge for U2', () => {
    const baseOpts = {
      size: 3 as const,
      width: 320,
      height: 320,
      yaw: -0.58,
      pitch: 0.46,
      zoom: 1.0
    }
    const arrowsR = projectMoveArrows3D('R', baseOpts)
    const arrowsRp = projectMoveArrows3D("R'", baseOpts)
    const arrowsU2 = projectMoveArrows3D('U2', baseOpts)

    expect(arrowsR.length).toBeGreaterThan(0)
    expect(arrowsR[0].points.length).toBeGreaterThanOrEqual(6)
    expect(arrowsR[0].head.length).toBe(3)
    expect(arrowsR[0].isDouble).toBe(false)
    expect(arrowsU2[0].isDouble).toBe(true)

    // Opposite rotation direction must flip the arrow tip/tail orientation
    const tipR = arrowsR[0].points[arrowsR[0].points.length - 1]
    const startR = arrowsR[0].points[0]
    const tipRp = arrowsRp[0].points[arrowsRp[0].points.length - 1]
    const startRp = arrowsRp[0].points[0]
    const dirDot = (tipR[0] - startR[0]) * (tipRp[0] - startRp[0]) + (tipR[1] - startR[1]) * (tipRp[1] - startRp[1])
    expect(dirDot).toBeLessThan(0)
  })

  it('projects fixed F/U/R 3D reference plane, floor pointer, and accurately detects camera orientation drift', () => {
    const defaultYaw = -0.58
    const defaultPitch = 0.46
    const refPlane = projectReferencePlane3D({
      size: 3,
      width: 360,
      height: 300,
      yaw: defaultYaw,
      pitch: defaultPitch,
      zoom: 1.0
    })

    expect(refPlane.frontFrameQuad.length).toBe(4)
    expect(refPlane.floorPointer.length).toBe(3)
    expect(refPlane.faceBadges.map((b) => b.face)).toEqual(['F', 'U', 'R'])
    const frontBadge = refPlane.faceBadges.find((b) => b.face === 'F')!
    expect(frontBadge.frontFacing).toBe(true)

    // Rotating 180deg to back makes F face away from camera
    const refBack = projectReferencePlane3D({
      size: 3,
      width: 360,
      height: 300,
      yaw: defaultYaw + Math.PI,
      pitch: defaultPitch,
      zoom: 1.0
    })
    expect(refBack.faceBadges.find((b) => b.face === 'F')!.frontFacing).toBe(false)

    expect(isReferenceOrientationAligned(defaultYaw, defaultPitch, defaultYaw, defaultPitch)).toBe(true)
    expect(isReferenceOrientationAligned(defaultYaw + 0.02, defaultPitch - 0.02, defaultYaw, defaultPitch)).toBe(true)
    expect(isReferenceOrientationAligned(defaultYaw + 0.5, defaultPitch, defaultYaw, defaultPitch)).toBe(false)
  })
})
