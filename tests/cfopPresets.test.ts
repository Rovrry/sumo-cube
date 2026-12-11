import { describe, expect, it } from 'vitest'
import { CFOP_3X3_PRESET } from '@/data/presets'
import { validateFormula } from '@/core/formulaValidator'
import { sanitizeSvg } from '@/core/svgSanitizer'
import { getBlankLegendTemplate } from '@/core/cfopSvgGenerator'
import { createSolvedCube, expandFormulaMoves, getCaseStateFromAlgorithm } from '@/core/cubeSimulator'
import { applyMoveToCubies, buildCaseCubiesFromFormula, isCubiesSolved } from '@/core/cube3dEngine'

describe('CFOP + LBL + Roux + ZB + COLL + WV 3x3 community preset pack', () => {
  it('contains exact module counts: 21 LBL, 41 F2L, 57 OLL, 21 PLL, 36 Roux, 24 ZBLS, 42 ZBLL, 40 COLL, 12 WV (294 total)', () => {
    const lbl = CFOP_3X3_PRESET.modules.find((m) => m.key === 'LBL')
    const f2l = CFOP_3X3_PRESET.modules.find((m) => m.key === 'F2L')
    const oll = CFOP_3X3_PRESET.modules.find((m) => m.key === 'OLL')
    const pll = CFOP_3X3_PRESET.modules.find((m) => m.key === 'PLL')
    const roux = CFOP_3X3_PRESET.modules.find((m) => m.key === 'ROUX')
    const zbls = CFOP_3X3_PRESET.modules.find((m) => m.key === 'ZBLS')
    const zbll = CFOP_3X3_PRESET.modules.find((m) => m.key === 'ZBLL')
    const coll = CFOP_3X3_PRESET.modules.find((m) => m.key === 'COLL')
    const wv = CFOP_3X3_PRESET.modules.find((m) => m.key === 'WV')

    expect(lbl?.states.length).toBe(21)
    expect(lbl?.groups.length).toBe(7)
    expect(f2l?.states.length).toBe(41)
    expect(oll?.states.length).toBe(57)
    expect(pll?.states.length).toBe(21)
    expect(roux?.states.length).toBe(36)
    expect(roux?.groups.length).toBe(6)
    expect(zbls?.states.length).toBe(24)
    expect(zbls?.folder).toBe('ZB')
    expect(zbll?.states.length).toBe(42)
    expect(zbll?.folder).toBe('ZB')
    expect(coll?.states.length).toBe(40)
    expect(wv?.states.length).toBe(12)
  })

  it('has unique presetKeys and codes, valid groups, valid formulas, safe SVGs, and 3D solvability for all 140 cases', () => {
    const seenPresetKeys = new Set<string>()
    let formulaCount = 0

    for (const mod of CFOP_3X3_PRESET.modules) {
      const seenCodes = new Set<string>()
      const validGroups = new Set(mod.groups)

      expect(sanitizeSvg(mod.iconSvg)).toContain('<svg')

      for (const state of mod.states) {
        expect(seenPresetKeys.has(state.presetKey)).toBe(false)
        seenPresetKeys.add(state.presetKey)

        expect(seenCodes.has(state.code)).toBe(false)
        seenCodes.add(state.code)

        expect(validGroups.has(state.group)).toBe(true)
        expect(state.formulas.length).toBeGreaterThan(0)

        const cleanSvg = sanitizeSvg(state.imageSvg)
        expect(cleanSvg).toContain('<svg')
        expect(cleanSvg.toLowerCase()).not.toContain('<script')

        for (const formula of state.formulas) {
          const check = validateFormula(formula.content, '3x3')
          expect(check.valid, `${state.presetKey} invalid formula "${formula.content}": ${check.error}`).toBe(true)

          // Every preset formula must solve cleanly on the 3D cubie engine
          let cubies = buildCaseCubiesFromFormula(formula.content, 3)
          for (const mv of expandFormulaMoves(formula.content)) {
            cubies = applyMoveToCubies(cubies, mv, 3)
          }
          expect(isCubiesSolved(cubies), `${state.presetKey} failed 3D engine round-trip`).toBe(true)
          formulaCount++
        }
      }
    }

    expect(seenPresetKeys.size).toBe(294)
    expect(formulaCount).toBeGreaterThanOrEqual(338)
  })

  it('mathematically proves every OLL and PLL primary algorithm preserves F2L and solves its layer role', () => {
    const solved = createSolvedCube()
    // F2L + D face indices: D(27..35), F bottom/mid(21..26), R bottom/mid(12..17), L bottom/mid(39..44), B bottom/mid(48..53)
    const f2lIndices = [
      27, 28, 29, 30, 31, 32, 33, 34, 35,
      21, 22, 23, 24, 25, 26,
      12, 13, 14, 15, 16, 17,
      39, 40, 41, 42, 43, 44,
      48, 49, 50, 51, 52, 53
    ]

    const oll = CFOP_3X3_PRESET.modules.find((m) => m.key === 'OLL')!
    for (const state of oll.states) {
      const alg = state.formulas[0].content
      const pre = getCaseStateFromAlgorithm(alg)
      for (const idx of f2lIndices) {
        expect(pre[idx], `${state.code} (${alg}) broke F2L at sticker ${idx}`).toBe(solved[idx])
      }
      const nonYellowCount = pre.slice(0, 9).filter((c) => c !== 'U').length
      expect(nonYellowCount, `${state.code} (${alg}) did not change U orientation`).toBeGreaterThan(0)
    }

    const pll = CFOP_3X3_PRESET.modules.find((m) => m.key === 'PLL')!
    for (const state of pll.states) {
      const alg = state.formulas[0].content
      const pre = getCaseStateFromAlgorithm(alg)
      for (const idx of f2lIndices) {
        expect(pre[idx], `${state.code} (${alg}) broke F2L at sticker ${idx}`).toBe(solved[idx])
      }
      for (let u = 0; u < 9; u++) {
        expect(pre[u], `${state.code} (${alg}) broke U yellow at ${u}`).toBe('U')
      }
    }

    // F2L: must preserve D Cross (28,30,31,32,34) and the other 3 F2L slots (FL, BL, BR)
    const preservedF2lIndices = [
      27, 28, 30, 31, 32, 33, 34, 35, // D face except DRF(29)
      21, 22, 24, 25,                 // F face: FL, F center, FDL, FD
      13, 14, 16, 17,                 // R face: R center, RB, RD, RBD
      39, 40, 41, 42, 43, 44,         // L face lower 2 layers
      48, 49, 50, 51, 52, 53          // B face lower 2 layers
    ]
    const f2l = CFOP_3X3_PRESET.modules.find((m) => m.key === 'F2L')!
    for (const state of f2l.states) {
      const alg = state.formulas[0].content
      const pre = getCaseStateFromAlgorithm(alg)
      for (const idx of preservedF2lIndices) {
        expect(pre[idx], `${state.code} (${alg}) broke Cross/other F2L slot at sticker ${idx}`).toBe(solved[idx])
      }
    }

    // Roux CMLL: must preserve Left 1x2x3 block and Right 1x2x3 block (L/R lower 2 layers + DL/DR bottom edges/corners)
    const roux = CFOP_3X3_PRESET.modules.find((m) => m.key === 'ROUX')!
    const rouxBlockIndices = [
      27, 30, 33, // D left column (DLF, DL, DLB)
      29, 32, 35, // D right column (DRF, DR, DRB)
      39, 40, 41, 42, 43, 44, // L lower 2 layers
      12, 13, 14, 15, 16, 17, // R lower 2 layers
      21, 23, 24, 26, // F left & right lower columns (excluding M slice)
      48, 50, 51, 53  // B left & right lower columns (excluding M slice)
    ]
    for (const state of roux.states) {
      if (state.code.startsWith('ROUX-C') || state.code.startsWith('ROUX-M')) {
        const alg = state.formulas[0].content
        const pre = getCaseStateFromAlgorithm(alg)
        for (const idx of rouxBlockIndices) {
          expect(pre[idx], `${state.code} (${alg}) broke Roux 1x2x3 block at sticker ${idx}`).toBe(solved[idx])
        }
      }
    }
  })

  it('provides clean editable blank templates for 2x2, 3x3, and 4x4 legend painter', () => {
    for (const mode of ['2x2', '3x3', '4x4'] as const) {
      for (const variant of ['top', 'global'] as const) {
        const svg = getBlankLegendTemplate(mode, variant)
        expect(sanitizeSvg(svg)).toContain('<svg')
      }
    }
  })
})
