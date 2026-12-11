import type { FaceColor } from '@/core/cubeSimulator'
import type { AppLocale, WcaColorId } from '@/types/domain'

export interface WcaColorDef {
  id: WcaColorId
  hex: string
  /** High-contrast dot/text hex for light surfaces (especially White & Yellow) */
  badgeHex: string
  rgb: readonly [number, number, number]
  zh: string
  zhFull: string
  en: string
  opposite: WcaColorId
  /** Unit normal vector of this color on the canonical WCA cube (U=Yellow, D=White, F=Green, R=Orange) */
  vec: readonly [number, number, number]
}

export const ALL_WCA_COLORS: readonly WcaColorId[] = ['white', 'yellow', 'green', 'blue', 'orange', 'red']

export const WCA_COLOR_DEFS: Record<WcaColorId, WcaColorDef> = {
  white: {
    id: 'white',
    hex: '#F8FAFC',
    badgeHex: '#CBD5E1',
    rgb: [248, 250, 252],
    zh: '白',
    zhFull: '白色',
    en: 'White',
    opposite: 'yellow',
    vec: [0, -1, 0]
  },
  yellow: {
    id: 'yellow',
    hex: '#FACC15',
    badgeHex: '#CA8A04',
    rgb: [250, 204, 21],
    zh: '黄',
    zhFull: '黄色',
    en: 'Yellow',
    opposite: 'white',
    vec: [0, 1, 0]
  },
  green: {
    id: 'green',
    hex: '#22C55E',
    badgeHex: '#16A34A',
    rgb: [34, 197, 94],
    zh: '绿',
    zhFull: '绿色',
    en: 'Green',
    opposite: 'blue',
    vec: [0, 0, 1]
  },
  blue: {
    id: 'blue',
    hex: '#3B82F6',
    badgeHex: '#2563EB',
    rgb: [59, 130, 246],
    zh: '蓝',
    zhFull: '蓝色',
    en: 'Blue',
    opposite: 'green',
    vec: [0, 0, -1]
  },
  orange: {
    id: 'orange',
    hex: '#F97316',
    badgeHex: '#EA580C',
    rgb: [249, 115, 22],
    zh: '橙',
    zhFull: '橙色',
    en: 'Orange',
    opposite: 'red',
    vec: [1, 0, 0]
  },
  red: {
    id: 'red',
    hex: '#EF4444',
    badgeHex: '#DC2626',
    rgb: [239, 68, 68],
    zh: '红',
    zhFull: '红色',
    en: 'Red',
    opposite: 'orange',
    vec: [-1, 0, 0]
  }
}

export interface CubeColorPalette {
  bottom: WcaColorId
  top: WcaColorId
  front: WcaColorId
  back: WcaColorId
  right: WcaColorId
  left: WcaColorId
  /** True iff canonical WCA CFOP orientation: White bottom, Yellow top, Green front, Orange right */
  isCanonical: boolean
  faceColorId: Record<FaceColor, WcaColorId>
  faceHex: Record<FaceColor, string>
  faceBadgeHex: Record<FaceColor, string>
  faceRgb: Record<FaceColor, readonly [number, number, number]>
  faceLabelsZh: Record<FaceColor, string>
  faceLabelsEn: Record<FaceColor, string>
}

const PREFERRED_FRONTS: Record<WcaColorId, readonly WcaColorId[]> = {
  white: ['green', 'red', 'blue', 'orange'],
  yellow: ['green', 'orange', 'blue', 'red'],
  green: ['white', 'red', 'yellow', 'orange'],
  blue: ['white', 'orange', 'yellow', 'red'],
  orange: ['green', 'yellow', 'blue', 'white'],
  red: ['green', 'white', 'blue', 'yellow']
}

function cross3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): readonly [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

function vecToWcaColor(v: readonly [number, number, number]): WcaColorId {
  for (const id of ALL_WCA_COLORS) {
    const dv = WCA_COLOR_DEFS[id].vec
    if (dv[0] === v[0] && dv[1] === v[1] && dv[2] === v[2]) return id
  }
  return 'orange'
}

/**
 * Returns the 4 physically adjacent WCA colors that can serve as the Front (F) face
 * when `bottom` sits on the Down (D) face. Index 0 is the idiomatic default Front color.
 */
export function getValidFrontColors(bottom: WcaColorId): readonly WcaColorId[] {
  return PREFERRED_FRONTS[bottom] ?? PREFERRED_FRONTS.white
}

/**
 * Resolves any of the 24 physically valid WCA cube orientations (6 bottom colors × 4 adjacent fronts)
 * using exact right-handed 3D cross product `v(Right) = v(Top) × v(Front)` so WCA chirality
 * can NEVER be violated.
 */
export function resolveCubeColorPalette(bottom: WcaColorId = 'white', front?: WcaColorId): CubeColorPalette {
  const safeBottom: WcaColorId = WCA_COLOR_DEFS[bottom] ? bottom : 'white'
  const top = WCA_COLOR_DEFS[safeBottom].opposite
  const validFronts = getValidFrontColors(safeBottom)
  const safeFront: WcaColorId = front && validFronts.includes(front) ? front : validFronts[0]
  const back = WCA_COLOR_DEFS[safeFront].opposite

  // In right-handed coordinates (+Y = Top, +Z = Front, +X = Right): Top × Front = Right
  const right = vecToWcaColor(cross3(WCA_COLOR_DEFS[top].vec, WCA_COLOR_DEFS[safeFront].vec))
  const left = WCA_COLOR_DEFS[right].opposite

  const faceColorId: Record<FaceColor, WcaColorId> = {
    U: top,
    D: safeBottom,
    F: safeFront,
    B: back,
    R: right,
    L: left
  }

  const faceHex: Record<FaceColor, string> = {
    U: WCA_COLOR_DEFS[top].hex,
    D: WCA_COLOR_DEFS[safeBottom].hex,
    F: WCA_COLOR_DEFS[safeFront].hex,
    B: WCA_COLOR_DEFS[back].hex,
    R: WCA_COLOR_DEFS[right].hex,
    L: WCA_COLOR_DEFS[left].hex
  }

  const faceBadgeHex: Record<FaceColor, string> = {
    U: WCA_COLOR_DEFS[top].badgeHex,
    D: WCA_COLOR_DEFS[safeBottom].badgeHex,
    F: WCA_COLOR_DEFS[safeFront].badgeHex,
    B: WCA_COLOR_DEFS[back].badgeHex,
    R: WCA_COLOR_DEFS[right].badgeHex,
    L: WCA_COLOR_DEFS[left].badgeHex
  }

  const faceRgb: Record<FaceColor, readonly [number, number, number]> = {
    U: WCA_COLOR_DEFS[top].rgb,
    D: WCA_COLOR_DEFS[safeBottom].rgb,
    F: WCA_COLOR_DEFS[safeFront].rgb,
    B: WCA_COLOR_DEFS[back].rgb,
    R: WCA_COLOR_DEFS[right].rgb,
    L: WCA_COLOR_DEFS[left].rgb
  }

  const faceLabelsZh: Record<FaceColor, string> = {
    U: WCA_COLOR_DEFS[top].zh,
    D: WCA_COLOR_DEFS[safeBottom].zh,
    F: WCA_COLOR_DEFS[safeFront].zh,
    B: WCA_COLOR_DEFS[back].zh,
    R: WCA_COLOR_DEFS[right].zh,
    L: WCA_COLOR_DEFS[left].zh
  }

  const faceLabelsEn: Record<FaceColor, string> = {
    U: WCA_COLOR_DEFS[top].en,
    D: WCA_COLOR_DEFS[safeBottom].en,
    F: WCA_COLOR_DEFS[safeFront].en,
    B: WCA_COLOR_DEFS[back].en,
    R: WCA_COLOR_DEFS[right].en,
    L: WCA_COLOR_DEFS[left].en
  }

  return {
    bottom: safeBottom,
    top,
    front: safeFront,
    back,
    right,
    left,
    isCanonical: safeBottom === 'white' && safeFront === 'green',
    faceColorId,
    faceHex,
    faceBadgeHex,
    faceRgb,
    faceLabelsZh,
    faceLabelsEn
  }
}

export const CANONICAL_WCA_PALETTE: CubeColorPalette = resolveCubeColorPalette('white', 'green')

/**
 * Physically flips a WCA color palette upside down (z2 rotation around Front-Back axis)
 * so the user's chosen Bottom color sits ON TOP (+Y) while keeping the same Front color.
 * Used in Beginner LBL Step 1 (Cross-on-Top) so novices can directly observe cross pieces.
 */
export function flipPaletteUpsideDown(palette: CubeColorPalette): CubeColorPalette {
  return resolveCubeColorPalette(palette.top, palette.front)
}

const CROSS_ON_TOP_CODES = new Set(['LBL-101', 'LBL-102', 'LBL-103', 'LBL-104'])

export function isCrossOnTopCase(state?: { presetKey?: string; code?: string } | null): boolean {
  if (!state) return false
  if (state.code && CROSS_ON_TOP_CODES.has(state.code)) return true
  if (state.presetKey) {
    const suffix = state.presetKey.split(':').pop() ?? ''
    return CROSS_ON_TOP_CODES.has(suffix)
  }
  return false
}

export function isDaisyCrossCase(state?: { presetKey?: string; code?: string } | null): boolean {
  if (!state) return false
  return state.code === 'LBL-105' || state.presetKey === 'cfop3x3:LBL-105'
}

const CANONICAL_HEX_TO_FACE: Record<string, FaceColor> = {
  '#FACC15': 'U',
  '#F8FAFC': 'D',
  '#22C55E': 'F',
  '#3B82F6': 'B',
  '#F97316': 'R',
  '#EF4444': 'L'
}

const CANONICAL_HEX_REGEX = /#(?:FACC15|F8FAFC|22C55E|3B82F6|F97316|EF4444)\b/gi

/**
 * Non-destructively remaps all 6 canonical WCA sticker hexes inside a preset SVG
 * in a single atomic regex pass so swapping colors (e.g. White ↔ Yellow) never double-replaces.
 */
export function remapSvgToColorPalette(svg: string, palette: CubeColorPalette): string {
  if (!svg || palette.isCanonical) return svg
  return svg.replace(CANONICAL_HEX_REGEX, (match) => {
    const face = CANONICAL_HEX_TO_FACE[match.toUpperCase()]
    return face ? palette.faceHex[face] : match
  })
}

// Protect common non-cube Chinese compounds containing color characters from accidental substitution
const PROTECTED_ZH_COMPOUNDS = ['空白', '黑白', '留白', '明白', '表白', '纯白', '白板', '蓝图', '蓝牙', '网红', '黄昏']

const CANONICAL_ZH_TO_FACE: Record<string, FaceColor> = {
  白: 'D',
  黄: 'U',
  绿: 'F',
  蓝: 'B',
  橙: 'R',
  红: 'L'
}

const CANONICAL_EN_TO_FACE: Record<string, FaceColor> = {
  white: 'D',
  yellow: 'U',
  green: 'F',
  blue: 'B',
  orange: 'R',
  red: 'L'
}

/**
 * Remaps cube sticker color terms inside formula descriptions/remarks to match the user's
 * active bottom/front color orientation in a single atomic pass (no double-swap).
 */
export function remapColorTermsInText(
  text: string,
  palette: CubeColorPalette,
  locale: AppLocale = 'zh-CN'
): string {
  if (!text || palette.isCanonical) return text

  let working = text
  const tokens: string[] = []
  for (const phrase of PROTECTED_ZH_COMPOUNDS) {
    if (working.includes(phrase)) {
      const placeholder = `\uE000${tokens.length}\uE001`
      tokens.push(phrase)
      working = working.split(phrase).join(placeholder)
    }
  }

  working = working.replace(/[白黄绿蓝橙红]/g, (ch) => {
    const face = CANONICAL_ZH_TO_FACE[ch]
    return face ? palette.faceLabelsZh[face] : ch
  })

  if (locale === 'en-US' || /\b(?:White|Yellow|Green|Blue|Orange|Red)\b/i.test(working)) {
    working = working.replace(/\b(White|Yellow|Green|Blue|Orange|Red)\b/gi, (word) => {
      const face = CANONICAL_EN_TO_FACE[word.toLowerCase()]
      if (!face) return word
      const target = palette.faceLabelsEn[face]
      if (word === word.toUpperCase()) return target.toUpperCase()
      if (word[0] === word[0].toLowerCase()) return target.toLowerCase()
      return target
    })
  }

  for (let i = 0; i < tokens.length; i++) {
    working = working.split(`\uE000${i}\uE001`).join(tokens[i])
  }
  return working
}
