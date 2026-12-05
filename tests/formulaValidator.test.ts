import { describe, expect, it } from 'vitest'
import { formatFormula, normalizeToken, tokenizeFormula, validateFormula } from '@/core/formulaValidator'
import { ALL_MODES, MODE_LETTERS, resolveCanonicalMove } from '@/config/cubeModes'
import { getBundledMoveSvg } from '@/core/moveAssets'

describe('formulaValidator & cubeModes', () => {
  it('normalizes legacy prime-2 tokens', () => {
    expect(normalizeToken("R'2")).toBe("R2'")
    expect(normalizeToken("Rw'2")).toBe("Rw2'")
    expect(normalizeToken("3Rw'2")).toBe("3Rw2'")
  })

  it('formats standard 3x3 CFOP triggers and normalizes lowercase m/e/s', () => {
    expect(formatFormula("RUR'U'", '3x3')).toBe("R U R' U'")
    expect(formatFormula("(R U R' U')", '3x3')).toBe("(R U R' U')")
    expect(formatFormula("R'2 U2", '3x3')).toBe("R2' U2")
    expect(formatFormula("m' U2 m", '3x3')).toBe("M' U2 M")
    expect(formatFormula("(R U R' U')3", '3x3')).toBe("(R U R' U')3")
  })

  it('rejects M/E/S and wide turns in 2x2 mode', () => {
    expect(validateFormula("M' U2 M", '2x2').valid).toBe(false)
    expect(validateFormula("r U R' U'", '2x2').valid).toBe(false)
    expect(validateFormula("R U' R F2 R' U R'", '2x2').valid).toBe(true)
  })

  it('supports 4x4 wide/inner layers and 2R alias while preserving user input', () => {
    const res = validateFormula("2R2 B2 U2 2L U2 2R' U2 2R U2 F2 2R F2 2L' B2 2R2", '4x4')
    expect(res.valid).toBe(true)
    expect(res.formatted).toContain('2R2')
    expect(resolveCanonicalMove('2R2', '4x4')).toBe('MR2')
    expect(getBundledMoveSvg('4x4', '2R2')).toBeTruthy()
  })

  it('hard-fails spaceless digit-boundary ambiguity in 4x4 mode with space hint', () => {
    const r1 = validateFormula('U2R', '4x4')
    const r2 = validateFormula('U23Fw', '4x4')
    const r3 = validateFormula("R'2L", '4x4')
    expect(r1.valid).toBe(false)
    expect(r1.error).toMatch(/空格/)
    expect(r2.valid).toBe(false)
    expect(r2.error).toMatch(/空格/)
    expect(r3.valid).toBe(false)
    expect(r3.error).toMatch(/空格/)
  })

  it('rejects unmatched parentheses and illegal characters', () => {
    expect(validateFormula("(R U R'", '3x3').valid).toBe(false)
    expect(validateFormula('R U K', '3x3').valid).toBe(false)
    expect(validateFormula('   ', '3x3').valid).toBe(false)
  })

  it('tokenizes move sequence cleanly for graphic mapping', () => {
    expect(tokenizeFormula("(R U R' U') R' F R2", '3x3')).toEqual([
      '(', 'R', 'U', "R'", "U'", ')', "R'", 'F', 'R2'
    ])
  })

  it('resolves a bundled SVG for every standard letter across 2x2, 3x3 (including wide turns), and 4x4', () => {
    for (const mode of ALL_MODES) {
      for (const letter of MODE_LETTERS[mode]) {
        expect(getBundledMoveSvg(mode, letter), `Missing move SVG for ${mode}:${letter}`).toBeTruthy()
      }
    }
  })

  it('accepts unambiguous 4x4 R2x and keeps R3 validation consistent on round-trip', () => {
    const r2x = validateFormula('R2x', '4x4')
    expect(r2x.valid).toBe(true)
    expect(r2x.formatted).toBe('R2 x')

    const r3 = validateFormula('R3', '3x3')
    if (r3.valid && r3.formatted) {
      expect(validateFormula(r3.formatted, '3x3').valid).toBe(true)
    } else {
      expect(r3.valid).toBe(false)
    }
  })
})
