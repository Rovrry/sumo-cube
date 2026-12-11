import type { FaceColor } from '@/core/cubeSimulator'
import type { CubeMode } from '@/types/domain'

export type CubeStageMask =
  | 'full'
  | 'cross-top'
  | 'cross-daisy'
  | 'first-layer'
  | 'f2l'
  | 'eo-cross'
  | 'oll'
  | 'corners-perm'
  | 'roux-blocks'
  | 'roux-cmll'

export interface StageGoalMeta {
  zh: string
  en: string
  shortZh: string
  shortEn: string
}

const STAGE_GOAL_META: Record<CubeStageMask, StageGoalMeta> = {
  'cross-top': {
    zh: '底面十字已达成（翻到底部 z2 进入第 2 步）',
    en: 'Base Cross Complete (flip to bottom z2 for Step 2)',
    shortZh: '仅显示底面十字',
    shortEn: 'Cross Only'
  },
  'cross-daisy': {
    zh: '小花瓣已落入底面十字',
    en: 'Daisy Petal Dropped into Base Cross',
    shortZh: '仅显示小花与十字',
    shortEn: 'Daisy Cross'
  },
  'first-layer': {
    zh: '底层十字与四角已达成',
    en: 'First Layer Complete',
    shortZh: '仅显示底层',
    shortEn: '1st Layer'
  },
  f2l: {
    zh: '前两层（F2L）已达成',
    en: 'First Two Layers (F2L) Complete',
    shortZh: '仅显示前两层',
    shortEn: 'F2L Only'
  },
  'eo-cross': {
    zh: '顶层十字（棱翻正）已达成',
    en: 'Top Cross (Edge Orientation) Complete',
    shortZh: '仅显示前两层+顶棱',
    shortEn: 'F2L + Top EO'
  },
  oll: {
    zh: '顶面全色（OLL）已达成',
    en: 'Top Face Oriented (OLL)',
    shortZh: '仅显示前两层+顶色',
    shortEn: 'F2L + Top Color'
  },
  'corners-perm': {
    zh: '顶层四角归位已达成',
    en: 'Top Corners Permuted',
    shortZh: '聚焦顶层四角',
    shortEn: 'Top Corners'
  },
  'roux-blocks': {
    zh: '桥式左右 1×2×3 桥块已达成',
    en: 'Roux First & Second Blocks Complete',
    shortZh: '仅显示左右桥块',
    shortEn: 'Roux Blocks'
  },
  'roux-cmll': {
    zh: '桥式顶角（CMLL）已达成',
    en: 'Roux CMLL Complete',
    shortZh: '聚焦桥块+顶角',
    shortEn: 'Blocks + CMLL'
  },
  full: {
    zh: '六面完全复原',
    en: 'Cube Fully Solved',
    shortZh: '全彩六面',
    shortEn: 'Full Colors'
  }
}

export function getStageGoalMeta(stage: CubeStageMask): StageGoalMeta {
  return STAGE_GOAL_META[stage] ?? STAGE_GOAL_META.full
}

/**
 * Resolves the exact pedagogical stage mask for any preset case/module so irrelevant pieces
 * are masked in neutral matte gray (never creating the illusion that an intermediate step
 * magically solves the whole cube).
 */
export function resolveStageMaskForCase(params: {
  code?: string
  presetKey?: string
  moduleName?: string
  mode?: CubeMode
}): CubeStageMask {
  const rawCode = (params.code || params.presetKey?.split(':').pop() || '').trim().toUpperCase()
  const mod = (params.moduleName || '').trim().toUpperCase()

  // 1. Specific preset code rules (highest precision)
  if (rawCode.startsWith('LBL-105')) return 'cross-daisy'
  if (/^LBL-10[1-4]$/.test(rawCode)) return 'cross-top'
  if (rawCode.startsWith('LBL-2')) return 'first-layer'
  if (rawCode.startsWith('LBL-3')) return 'f2l'
  if (rawCode.startsWith('LBL-4')) return 'eo-cross'
  if (rawCode.startsWith('LBL-5')) return 'oll'
  if (rawCode.startsWith('LBL-6')) return 'corners-perm'
  if (rawCode.startsWith('LBL-7')) return 'full'

  if (rawCode.startsWith('F2L-')) return 'f2l'
  if (rawCode.startsWith('ZBLS-')) return 'eo-cross'
  if (rawCode.startsWith('OLL-') || rawCode.startsWith('WV-')) return 'oll'
  if (rawCode.startsWith('COLL-')) return 'corners-perm'
  if (rawCode.startsWith('PLL-') || rawCode.startsWith('ZBLL-')) return 'full'

  if (rawCode.startsWith('ROUX-FB') || rawCode.startsWith('ROUX-SB')) return 'roux-blocks'
  if (rawCode.startsWith('ROUX-C') || rawCode.startsWith('ROUX-M')) return 'roux-cmll'
  if (rawCode.startsWith('ROUX-E') || rawCode.startsWith('ROUX-L')) return 'full'

  if (/^2X2-O\d/.test(rawCode) || rawCode.startsWith('ORT-OLL')) return 'oll'
  if (rawCode.startsWith('2X2-CLL') || rawCode.startsWith('CLL-')) return 'full'
  if (rawCode.startsWith('2X2-PBL') || rawCode.startsWith('ORT-PBL')) return 'full'

  // 2. Fallback by module name for custom states placed inside built-in method modules
  if (mod.includes('ZBLS')) return 'eo-cross'
  if (mod.includes('COLL')) return 'corners-perm'
  if (mod.includes('OLL') || mod.includes('WV')) return 'oll'
  if (mod.includes('F2L')) return 'f2l'
  if (mod.includes('PLL') || mod.includes('ZBLL')) return 'full'

  return 'full'
}

function parseCubieHomeCoords(cubieId: string): [number, number, number] | null {
  const parts = cubieId.split('_')
  if (parts.length !== 3) return null
  const x = Number(parts[0])
  const y = Number(parts[1])
  const z = Number(parts[2])
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  return [x, y, z]
}

/**
 * Pure cubie-identity visibility predicate (shared 1:1 by both the 3D MagLev renderer and 2D SVG generator):
 * Uses a cubie's permanent solved home coordinates (`cubieId`) and sticker home face (`stickerColor`)
 * so masking remains mathematically exact throughout every rotation and animation frame.
 */
export function isStickerVisibleInStage(
  cubieId: string,
  stickerColor: FaceColor,
  stage: CubeStageMask,
  size: 2 | 3 = 3
): boolean {
  if (stage === 'full') return true
  const coords = parseCubieHomeCoords(cubieId)
  if (!coords) return true
  const [hx, hy, hz] = coords

  if (size === 2) {
    // 2x2 has 8 corners at (+/-0.5, +/-0.5, +/-0.5)
    if (stage === 'oll') {
      // Bottom layer corners fully visible; top layer corners show ONLY 'U' sticker
      return hy < 0 || stickerColor === 'U'
    }
    if (stage === 'first-layer') {
      return hy < 0
    }
    return true
  }

  // 3x3 integer home coordinates in {-1, 0, +1}
  const ax = Math.abs(hx)
  const ay = Math.abs(hy)
  const az = Math.abs(hz)
  const manhattan = ax + ay + az
  const isCenter = manhattan === 1
  const isEdge = manhattan === 2
  const isCorner = manhattan === 3

  if (isCenter) return true

  switch (stage) {
    case 'cross-top':
      // Only 6 centers + 4 Top-face cross edges (homeY === +1, edges)
      return isEdge && hy === 1

    case 'cross-daisy':
      // Only 6 centers + 4 Bottom-face cross edges (homeY === -1, edges)
      return isEdge && hy === -1

    case 'first-layer':
      // 6 centers + full Bottom layer (4 cross edges + 4 bottom corners)
      return hy === -1

    case 'f2l':
      // Full First Two Layers (bottom + middle layers) + top center
      return hy <= 0

    case 'eo-cross':
      // F2L + Top center + Top 4 edges' TOP ('U') stickers ONLY (top corners & edge sides masked)
      if (hy <= 0) return true
      return isEdge && hy === 1 && stickerColor === 'U'

    case 'oll':
      // F2L + Top center + ALL Top-layer pieces' TOP ('U') stickers ONLY (top side stickers masked)
      if (hy <= 0) return true
      return stickerColor === 'U'

    case 'corners-perm':
      // F2L + Top center + ALL 4 Top Corners (full 3 colors) + Top 4 edges' TOP ('U') sticker ONLY
      if (hy <= 0) return true
      if (isCorner && hy === 1) return true
      return isEdge && hy === 1 && stickerColor === 'U'

    case 'roux-blocks':
      // Left 1x2x3 block (x=-1, y<=0) + Right 1x2x3 block (x=+1, y<=0) + 6 centers
      return ax === 1 && hy <= 0

    case 'roux-cmll':
      // Left & Right 1x2x3 blocks + 6 centers + ALL 4 Top Corners (full 3 colors); LSE 6 edges masked
      if (ax === 1 && hy <= 0) return true
      return isCorner && hy === 1

    default:
      return true
  }
}
