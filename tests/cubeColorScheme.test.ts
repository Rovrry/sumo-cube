import { describe, expect, it } from 'vitest'
import {
  ALL_WCA_COLORS,
  CANONICAL_WCA_PALETTE,
  getValidFrontColors,
  remapColorTermsInText,
  remapSvgToColorPalette,
  resolveCubeColorPalette,
  WCA_COLOR_DEFS
} from '@/core/cubeColorScheme'

function cross(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): readonly [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1] || 0,
    a[2] * b[0] - a[0] * b[2] || 0,
    a[0] * b[1] - a[1] * b[0] || 0
  ]
}

describe('WCA 24-orientation bottom-color scheme engine', () => {
  it('mathematically preserves physical WCA opposite faces and right-handed chirality across all 24 orientations', () => {
    let orientationCount = 0
    for (const bottom of ALL_WCA_COLORS) {
      const fronts = getValidFrontColors(bottom)
      expect(fronts.length).toBe(4)
      expect(fronts).not.toContain(bottom)
      expect(fronts).not.toContain(WCA_COLOR_DEFS[bottom].opposite)

      for (const front of fronts) {
        orientationCount++
        const pal = resolveCubeColorPalette(bottom, front)
        expect(pal.bottom).toBe(bottom)
        expect(pal.top).toBe(WCA_COLOR_DEFS[bottom].opposite)
        expect(pal.front).toBe(front)
        expect(pal.back).toBe(WCA_COLOR_DEFS[front].opposite)
        expect(pal.left).toBe(WCA_COLOR_DEFS[pal.right].opposite)

        // All 6 faces must be distinct colors
        const uniqueColors = new Set([pal.top, pal.bottom, pal.front, pal.back, pal.right, pal.left])
        expect(uniqueColors.size).toBe(6)

        // Physical right-handed WCA chirality: v(Top) × v(Front) === v(Right)
        const expectedRightVec = cross(WCA_COLOR_DEFS[pal.top].vec, WCA_COLOR_DEFS[pal.front].vec)
        expect(WCA_COLOR_DEFS[pal.right].vec).toEqual(expectedRightVec)
      }
    }
    expect(orientationCount).toBe(24)

    // Spot-check real physical cube rotations:
    // 1. Canonical: White bottom, Yellow top, Green front -> Orange right, Red left
    expect(CANONICAL_WCA_PALETTE.right).toBe('orange')
    expect(CANONICAL_WCA_PALETTE.left).toBe('red')
    expect(CANONICAL_WCA_PALETTE.isCanonical).toBe(true)

    // 2. Upside-down (Yellow bottom, White top, Green front) -> Red right, Orange left!
    const yellowBottom = resolveCubeColorPalette('yellow', 'green')
    expect(yellowBottom.top).toBe('white')
    expect(yellowBottom.right).toBe('red')
    expect(yellowBottom.left).toBe('orange')

    // 3. Blue bottom, Green top, White front -> Orange right, Red left, Yellow back!
    const blueBottom = resolveCubeColorPalette('blue', 'white')
    expect(blueBottom.top).toBe('green')
    expect(blueBottom.back).toBe('yellow')
    expect(blueBottom.right).toBe('orange')
    expect(blueBottom.left).toBe('red')
  })

  it('atomically remaps preset SVG sticker hexes without double-swapping White <-> Yellow and leaves grays untouched', () => {
    const sampleSvg =
      '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#FACC15" stroke="#1E293B"/><rect fill="#F8FAFC"/><rect fill="#22C55E"/><rect fill="#F97316"/><rect fill="#EF4444"/><rect fill="#CBD5E1"/></svg>'

    expect(remapSvgToColorPalette(sampleSvg, CANONICAL_WCA_PALETTE)).toBe(sampleSvg)

    const yellowPal = resolveCubeColorPalette('yellow', 'green')
    const remapped = remapSvgToColorPalette(sampleSvg, yellowPal)
    // U (#FACC15 Yellow) -> White (#F8FAFC), D (#F8FAFC White) -> Yellow (#FACC15), R (#F97316) -> Red (#EF4444), L (#EF4444) -> Orange (#F97316)
    expect(remapped).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#F8FAFC" stroke="#1E293B"/><rect fill="#FACC15"/><rect fill="#22C55E"/><rect fill="#EF4444"/><rect fill="#F97316"/><rect fill="#CBD5E1"/></svg>'
    )
  })

  it('remaps Chinese & English color words atomically while protecting non-cube compounds', () => {
    const yellowPal = resolveCubeColorPalette('yellow', 'green')
    const desc = '角块白朝右、顶面仅中心黄（支持蓝牙与空白模板）'
    expect(remapColorTermsInText(desc, yellowPal, 'zh-CN')).toBe('角块黄朝右、顶面仅中心白（支持蓝牙与空白模板）')

    const bluePal = resolveCubeColorPalette('blue', 'white')
    expect(remapColorTermsInText('白角在顶层右前，顶面黄色十字', bluePal, 'zh-CN')).toBe(
      '蓝角在顶层右前，顶面绿色十字'
    )
    expect(remapColorTermsInText('White bottom with Yellow top face', bluePal, 'en-US')).toBe(
      'Blue bottom with Green top face'
    )
    expect(remapColorTermsInText(desc, CANONICAL_WCA_PALETTE, 'zh-CN')).toBe(desc)
  })
})
