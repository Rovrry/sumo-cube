import { describe, expect, it } from 'vitest'
import { createSolvedCubies } from '@/core/cube3dEngine'
import { generateStagedIsoSvgFromAlg, generateStagedTopSvgFromAlg } from '@/core/cfopSvgGenerator'
import {
  getStageGoalMeta,
  isStickerVisibleInStage,
  resolveStageMaskForCase
} from '@/core/cubeStageMask'

describe('Cubie-identity Stage Masking engine (3D + 2D 1:1 sync)', () => {
  it('maps every LBL step, CFOP, ZB, COLL, WV, Roux, and 2x2 preset to its exact pedagogical stage', () => {
    expect(resolveStageMaskForCase({ code: 'LBL-101' })).toBe('cross-top')
    expect(resolveStageMaskForCase({ code: 'LBL-104' })).toBe('cross-top')
    expect(resolveStageMaskForCase({ code: 'LBL-105' })).toBe('cross-daisy')
    expect(resolveStageMaskForCase({ code: 'LBL-201' })).toBe('first-layer')
    expect(resolveStageMaskForCase({ code: 'LBL-301' })).toBe('f2l')
    expect(resolveStageMaskForCase({ code: 'LBL-401' })).toBe('eo-cross')
    expect(resolveStageMaskForCase({ code: 'LBL-501' })).toBe('oll')
    expect(resolveStageMaskForCase({ code: 'LBL-601' })).toBe('corners-perm')
    expect(resolveStageMaskForCase({ code: 'LBL-701' })).toBe('full')

    expect(resolveStageMaskForCase({ code: 'F2L-01' })).toBe('f2l')
    expect(resolveStageMaskForCase({ code: 'ZBLS-01' })).toBe('eo-cross')
    expect(resolveStageMaskForCase({ code: 'OLL-27' })).toBe('oll')
    expect(resolveStageMaskForCase({ code: 'WV-01' })).toBe('oll')
    expect(resolveStageMaskForCase({ code: 'COLL-H1' })).toBe('corners-perm')
    expect(resolveStageMaskForCase({ code: 'PLL-T' })).toBe('full')
    expect(resolveStageMaskForCase({ code: 'ZBLL-T1' })).toBe('full')

    expect(resolveStageMaskForCase({ code: 'ROUX-FB01' })).toBe('roux-blocks')
    expect(resolveStageMaskForCase({ code: 'ROUX-C01' })).toBe('roux-cmll')
    expect(resolveStageMaskForCase({ code: 'ROUX-L01' })).toBe('full')
    expect(resolveStageMaskForCase({ code: '2X2-O1' })).toBe('oll')
    expect(resolveStageMaskForCase({ code: '2X2-PBL1' })).toBe('full')

    expect(getStageGoalMeta('cross-top').zh).toContain('底面十字')
  })

  it('strictly hides all irrelevant cubies & stickers per stage on 3x3 cubie home IDs', () => {
    const cubies = createSolvedCubies(3)
    const countVisibleStickers = (stage: Parameters<typeof isStickerVisibleInStage>[2]) => {
      let n = 0
      for (const c of cubies) {
        for (const col of Object.values(c.stickers)) {
          if (col && isStickerVisibleInStage(c.id, col, stage, 3)) n++
        }
      }
      return n
    }

    // 1. cross-top: 6 centers (6) + 4 top cross edges (4*2=8) = 14 stickers ONLY! (40 irrelevant stickers masked!)
    expect(countVisibleStickers('cross-top')).toBe(14)
    expect(isStickerVisibleInStage('1_1_1', 'U', 'cross-top', 3)).toBe(false) // corner masked
    expect(isStickerVisibleInStage('1_0_1', 'F', 'cross-top', 3)).toBe(false) // middle edge masked
    expect(isStickerVisibleInStage('0_1_1', 'U', 'cross-top', 3)).toBe(true)  // top cross edge visible

    // 2. cross-daisy: 6 centers (6) + 4 bottom cross edges (8) = 14 stickers ONLY!
    expect(countVisibleStickers('cross-daisy')).toBe(14)
    expect(isStickerVisibleInStage('0_-1_1', 'D', 'cross-daisy', 3)).toBe(true)
    expect(isStickerVisibleInStage('0_1_1', 'U', 'cross-daisy', 3)).toBe(false)

    // 3. first-layer: 6 centers (6) + 4 bottom edges (8) + 4 bottom corners (12) = 26 stickers ONLY!
    expect(countVisibleStickers('first-layer')).toBe(26)
    expect(isStickerVisibleInStage('1_0_1', 'F', 'first-layer', 3)).toBe(false) // mid edge masked
    expect(isStickerVisibleInStage('1_-1_1', 'D', 'first-layer', 3)).toBe(true) // bottom corner visible

    // 4. f2l: 26 (first layer) + 4 mid edges (8) = 34 stickers (all 8 top pieces = 20 stickers masked!)
    expect(countVisibleStickers('f2l')).toBe(34)
    expect(isStickerVisibleInStage('1_1_1', 'U', 'f2l', 3)).toBe(false)
    expect(isStickerVisibleInStage('0_1_1', 'U', 'f2l', 3)).toBe(false)
    expect(isStickerVisibleInStage('1_0_1', 'F', 'f2l', 3)).toBe(true)

    // 5. eo-cross: 34 (F2L) + 4 top-edge 'U' stickers = 38 stickers (top corners & top-edge sides masked!)
    expect(countVisibleStickers('eo-cross')).toBe(38)
    expect(isStickerVisibleInStage('0_1_1', 'U', 'eo-cross', 3)).toBe(true)
    expect(isStickerVisibleInStage('0_1_1', 'F', 'eo-cross', 3)).toBe(false)
    expect(isStickerVisibleInStage('1_1_1', 'U', 'eo-cross', 3)).toBe(false)

    // 6. oll: 34 (F2L) + 8 top 'U' stickers = 42 stickers (all 12 top-layer side stickers masked!)
    expect(countVisibleStickers('oll')).toBe(42)
    expect(isStickerVisibleInStage('1_1_1', 'U', 'oll', 3)).toBe(true)
    expect(isStickerVisibleInStage('1_1_1', 'F', 'oll', 3)).toBe(false)

    // 7. corners-perm: 34 (F2L) + 4 top corners (12) + 4 top-edge 'U' (4) = 50 stickers (4 top-edge sides masked!)
    expect(countVisibleStickers('corners-perm')).toBe(50)
    expect(isStickerVisibleInStage('1_1_1', 'F', 'corners-perm', 3)).toBe(true)
    expect(isStickerVisibleInStage('0_1_1', 'F', 'corners-perm', 3)).toBe(false)

    // 8. full: all 54 stickers visible
    expect(countVisibleStickers('full')).toBe(54)
  })

  it('generates clean 2D SVGs masking irrelevant corners/edges identically to the 3D stage mask', () => {
    // LBL-101 cross-top: corner U0 and middle-left edge F3 must be matte gray #525E70
    const svgCross = generateStagedIsoSvgFromAlg("U' R U", 'cross-top')
    expect(svgCross).toContain('fill="#525E70" stroke="#1E293B" stroke-width="1.5" stroke-linejoin="round" data-cell="U0"')
    expect(svgCross).toContain('fill="#525E70" stroke="#1E293B" stroke-width="1.5" stroke-linejoin="round" data-cell="F3"')

    // LBL-401 eo-cross: all 4 top corners (U0, U2, U6, U8) are masked gray #525E70 so only the edge line shows
    const svgEo = generateStagedTopSvgFromAlg("F R U R' U' F'", 'eo-cross')
    for (const cornerCell of ['U0', 'U2', 'U6', 'U8']) {
      expect(svgEo).toContain(`fill="#525E70" stroke="#1E293B" stroke-width="1.8" data-cell="${cornerCell}"`)
    }

    // LBL-601 corners-perm: 4 edge side bars (BT1, FT1, LT1, RT1) are masked gray #525E70 while corners stay colorful
    const svgCorners = generateStagedTopSvgFromAlg("R' F R' B2 R F' R' B2 R2", 'corners-perm')
    for (const edgeBar of ['BT1', 'FT1', 'LT1', 'RT1']) {
      expect(svgCorners).toContain(`fill="#525E70" stroke="#1E293B" stroke-width="1.2" data-cell="${edgeBar}"`)
    }
  })
})
