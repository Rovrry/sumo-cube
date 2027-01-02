import type { CubeMode } from '@/types/domain'
import {
  FACE_HEX,
  getCaseStateFromAlgorithm,
  type FaceColor
} from '@/core/cubeSimulator'
import {
  buildCaseCubiesFromFormula,
  normalizeCubiesOrientation,
  type Cubie3D,
  type FaceDirKey
} from '@/core/cube3dEngine'
import { isStickerVisibleInStage, type CubeStageMask } from '@/core/cubeStageMask'
import {
  extractNxnFaceGrids,
  getNxnCaseStateFromAlgorithm,
  type NxnSize
} from '@/core/nxnCubeSimulator'
import template2x2Global from '@/assets/legend-templates/2x2/2x2-global.svg?raw'
import template2x2Top from '@/assets/legend-templates/2x2/2x2-top.svg?raw'
import template4x4Global from '@/assets/legend-templates/4x4/4x4-global.svg?raw'
import template4x4Top from '@/assets/legend-templates/4x4/4x4-top.svg?raw'

const GRAY_STICKER = '#CBD5E1'
const DARK_STICKER = '#475569'
const STAGE_MASK_GRAY = '#525E70'
const STROKE_COLOR = '#1E293B'

/**
 * Generate a crisp 3x3 OLL top-view SVG directly from the primary algorithm.
 * U face (9 tiles) + 12 side bars (B, R, F, L) highlight Yellow ('U') stickers.
 */
export function generateOllSvgFromAlg(algorithm: string): string {
  const s = getCaseStateFromAlgorithm(algorithm)
  const yellow = FACE_HEX.U

  const uTiles: string[] = []
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c
      const x = 18 + c * 28
      const y = 18 + r * 28
      const fill = s[idx] === 'U' ? yellow : DARK_STICKER
      uTiles.push(
        `<rect x="${x}" y="${y}" width="26" height="26" rx="4" fill="${fill}" stroke="${STROKE_COLOR}" stroke-width="1.8" data-cell="U${idx}"/>`
      )
    }
  }

  // Side bars around U face:
  // Top edge = B face top row (left-to-right viewing from U: B[2]=47, B[1]=46, B[0]=45)
  // Right edge = R face top row (top-to-bottom: R[2]=11, R[1]=10, R[0]=9)
  // Bottom edge = F face top row (left-to-right: F[0]=18, F[1]=19, F[2]=20)
  // Left edge = L face top row (top-to-bottom: L[0]=36, L[1]=37, L[2]=38)
  const sideBars: string[] = []
  const topIds = [47, 46, 45]
  const rightIds = [11, 10, 9]
  const bottomIds = [18, 19, 20]
  const leftIds = [36, 37, 38]

  for (let i = 0; i < 3; i++) {
    const fillTop = s[topIds[i]] === 'U' ? yellow : '#E2E8F0'
    sideBars.push(
      `<rect x="${20 + i * 28}" y="7" width="22" height="7" rx="2.5" fill="${fillTop}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="BT${i}"/>`
    )
    const fillBottom = s[bottomIds[i]] === 'U' ? yellow : '#E2E8F0'
    sideBars.push(
      `<rect x="${20 + i * 28}" y="106" width="22" height="7" rx="2.5" fill="${fillBottom}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="FT${i}"/>`
    )
    const fillLeft = s[leftIds[i]] === 'U' ? yellow : '#E2E8F0'
    sideBars.push(
      `<rect x="7" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${fillLeft}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="LT${i}"/>`
    )
    const fillRight = s[rightIds[i]] === 'U' ? yellow : '#E2E8F0'
    sideBars.push(
      `<rect x="106" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${fillRight}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="RT${i}"/>`
    )
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${sideBars.join('')}${uTiles.join('')}</svg>`
}

/**
 * Generate a crisp 3x3 PLL top-view SVG with full side colors + permutation arrows.
 * Arrow indices use 0..8 grid positions on U face:
 *   0 1 2
 *   3 4 5
 *   6 7 8
 */
export function generatePllSvgFromAlg(
  algorithm: string,
  arrows: Array<[number, number, boolean?]>
): string {
  const s = getCaseStateFromAlgorithm(algorithm)

  const uTiles: string[] = []
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c
      const x = 18 + c * 28
      const y = 18 + r * 28
      uTiles.push(
        `<rect x="${x}" y="${y}" width="26" height="26" rx="4" fill="${FACE_HEX.U}" stroke="${STROKE_COLOR}" stroke-width="1.8" data-cell="U${idx}"/>`
      )
    }
  }

  const sideBars: string[] = []
  const topIds = [47, 46, 45]
  const rightIds = [11, 10, 9]
  const bottomIds = [18, 19, 20]
  const leftIds = [36, 37, 38]

  for (let i = 0; i < 3; i++) {
    sideBars.push(
      `<rect x="${20 + i * 28}" y="7" width="22" height="7" rx="2.5" fill="${FACE_HEX[s[topIds[i]]]}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="BT${i}"/>`
    )
    sideBars.push(
      `<rect x="${20 + i * 28}" y="106" width="22" height="7" rx="2.5" fill="${FACE_HEX[s[bottomIds[i]]]}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="FT${i}"/>`
    )
    sideBars.push(
      `<rect x="7" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${FACE_HEX[s[leftIds[i]]]}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="LT${i}"/>`
    )
    sideBars.push(
      `<rect x="106" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${FACE_HEX[s[rightIds[i]]]}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="RT${i}"/>`
    )
  }

  const centerOf = (cell: number): [number, number] => {
    const r = Math.floor(cell / 3)
    const c = cell % 3
    return [31 + c * 28, 31 + r * 28]
  }

  const arrowEls = arrows
    .map(([from, to, bidir]) => {
      const [x1, y1] = centerOf(from)
      const [x2, y2] = centerOf(to)
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.hypot(dx, dy) || 1
      const padStart = bidir ? 7 : 5
      const padEnd = 8
      const sx = (x1 + (dx / len) * padStart).toFixed(1)
      const sy = (y1 + (dy / len) * padStart).toFixed(1)
      const ex = (x2 - (dx / len) * padEnd).toFixed(1)
      const ey = (y2 - (dy / len) * padEnd).toFixed(1)
      const markerStart = bidir ? ' marker-start="url(#pll-arrow-start)"' : ''
      return `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="#0F172A" stroke-width="3.2" stroke-linecap="round"${markerStart} marker-end="url(#pll-arrow-end)"/>`
    })
    .join('')

  const defs = `<defs><marker id="pll-arrow-end" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto"><path d="M0,0.6 L5.2,3 L0,5.4 Z" fill="#0F172A"/></marker><marker id="pll-arrow-start" markerWidth="6" markerHeight="6" refX="1.5" refY="3" orient="auto"><path d="M6,0.6 L0.8,3 L6,5.4 Z" fill="#0F172A"/></marker></defs>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${defs}${sideBars.join('')}${uTiles.join('')}${arrowEls}</svg>`
}

/**
 * Helper for isometric 3x3 cube projection (U, F, R faces visible).
 */
function isoPoint(u: number, f: number, r: number): [number, number] {
  // Center of cube top vertex (0,0,0) = center of top-back corner
  const ox = 60
  const oy = 14
  const dx = 14.5
  const dy = 8.4
  const dz = 16.5
  const x = ox + (r - f) * dx
  const y = oy + (r + f) * dy + u * dz
  return [x, y]
}

function polyStr(pts: Array<[number, number]>): string {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}

/**
 * Generate a crisp 3x3 isometric F2L SVG directly from the primary algorithm.
 * Uses true cubie-identity stage masking so all 8 irrelevant top-layer pieces stay matte slate gray.
 */
export function generateF2lSvgFromAlg(algorithm: string): string {
  return generateStagedIsoSvgFromAlg(algorithm, 'f2l')
}

// Exact z2 upside-down canonical WCA hex map (Cross color White on Top U, Green on Front F, Red on Right R)
// Uses canonical WCA hexes so SafeSvgViewer's remapSvgToColorPalette automatically adapts to ALL 24 user bottom colors!
const CROSS_ON_TOP_CANONICAL_HEX: Record<FaceColor, string> = {
  U: FACE_HEX.D, // #F8FAFC White (active bottom color on top)
  D: FACE_HEX.U, // #FACC15 Yellow (opposite color on bottom)
  F: FACE_HEX.F, // #22C55E Green
  B: FACE_HEX.B, // #3B82F6 Blue
  R: FACE_HEX.L, // #EF4444 Red (right of Green when White is on top)
  L: FACE_HEX.R  // #F97316 Orange (left of Green when White is on top)
}

function buildCubieLookup(algorithm: string): Map<string, Cubie3D> {
  const normalized = normalizeCubiesOrientation(buildCaseCubiesFromFormula(algorithm, 3))
  const byCoord = new Map<string, Cubie3D>()
  for (const c of normalized) {
    byCoord.set(`${Math.round(c.x)},${Math.round(c.y)},${Math.round(c.z)}`, c)
  }
  return byCoord
}

function pickStagedCellFill(
  byCoord: Map<string, Cubie3D>,
  x: number,
  y: number,
  z: number,
  dir: FaceDirKey,
  stage: CubeStageMask,
  hexMap: Record<FaceColor, string>
): string {
  const cubie = byCoord.get(`${x},${y},${z}`)
  const color = cubie?.stickers[dir]
  if (!cubie || !color) return STAGE_MASK_GRAY
  if (!isStickerVisibleInStage(cubie.id, color, stage, 3)) return STAGE_MASK_GRAY
  return hexMap[color]
}

/**
 * Generates an exact 3x3 isometric (U + F + R) SVG using true cubie-identity stage masking
 * so 2D formula cards match the 3D MagLev cube 1:1 (only pieces belonging to `stage` are colored;
 * all irrelevant pieces are rendered in matte slate gray #525E70).
 */
export function generateStagedIsoSvgFromAlg(algorithm: string, stage: CubeStageMask): string {
  const byCoord = buildCubieLookup(algorithm)
  const hexMap = stage === 'cross-top' ? CROSS_ON_TOP_CANONICAL_HEX : FACE_HEX
  const polys: string[] = []

  // U face (+y): row back->front (z: -1..1), col left->right (x: -1..1)
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const p0 = isoPoint(0, row, col)
      const p1 = isoPoint(0, row, col + 1)
      const p2 = isoPoint(0, row + 1, col + 1)
      const p3 = isoPoint(0, row + 1, col)
      const fill = pickStagedCellFill(byCoord, col - 1, 1, row - 1, 'py', stage, hexMap)
      polys.push(
        `<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${fill}" stroke="${STROKE_COLOR}" stroke-width="1.5" stroke-linejoin="round" data-cell="U${row * 3 + col}"/>`
      )
    }
  }

  // F face (+z): u top->bottom (y: 1..-1), col left->right (x: -1..1)
  for (let u = 0; u < 3; u++) {
    for (let col = 0; col < 3; col++) {
      const p0 = isoPoint(u, 3, col)
      const p1 = isoPoint(u, 3, col + 1)
      const p2 = isoPoint(u + 1, 3, col + 1)
      const p3 = isoPoint(u + 1, 3, col)
      const fill = pickStagedCellFill(byCoord, col - 1, 1 - u, 1, 'pz', stage, hexMap)
      polys.push(
        `<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${fill}" stroke="${STROKE_COLOR}" stroke-width="1.5" stroke-linejoin="round" data-cell="F${u * 3 + col}"/>`
      )
    }
  }

  // R face (+x): u top->bottom (y: 1..-1), col front->back (z: 1..-1)
  for (let u = 0; u < 3; u++) {
    for (let col = 0; col < 3; col++) {
      const fCoord = 3 - col
      const p0 = isoPoint(u, fCoord, 3)
      const p1 = isoPoint(u, fCoord - 1, 3)
      const p2 = isoPoint(u + 1, fCoord - 1, 3)
      const p3 = isoPoint(u + 1, fCoord, 3)
      const fill = pickStagedCellFill(byCoord, 1, 1 - u, 1 - col, 'px', stage, hexMap)
      polys.push(
        `<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${fill}" stroke="${STROKE_COLOR}" stroke-width="1.5" stroke-linejoin="round" data-cell="R${u * 3 + col}"/>`
      )
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${polys.join('')}</svg>`
}

/**
 * Generates an exact 3x3 top-view SVG (U 3x3 + 12 side bars + optional permutation arrows)
 * with true cubie-identity stage masking:
 * - 'eo-cross' (LBL Step 4): masks all 4 top corners & their side bars so only the edge cross shape shows
 * - 'oll' (LBL Step 5 / OLL): highlights 'U' stickers only
 * - 'corners-perm' (LBL Step 6 / COLL): keeps top yellow + 8 corner side headlights vivid, masks 4 edge side bars
 * - 'roux-cmll': keeps 4 top corners & center vivid, masks 4 top edges (LSE)
 */
export function generateStagedTopSvgFromAlg(
  algorithm: string,
  stage: CubeStageMask,
  arrows?: Array<[number, number, boolean?]>
): string {
  const byCoord = buildCubieLookup(algorithm)
  const uTiles: string[] = []

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c
      const x = 18 + c * 28
      const y = 18 + r * 28
      const fill = pickStagedCellFill(byCoord, c - 1, 1, r - 1, 'py', stage, FACE_HEX)
      uTiles.push(
        `<rect x="${x}" y="${y}" width="26" height="26" rx="4" fill="${fill}" stroke="${STROKE_COLOR}" stroke-width="1.8" data-cell="U${idx}"/>`
      )
    }
  }

  const sideBars: string[] = []
  for (let i = 0; i < 3; i++) {
    // Top edge = B face top row (x: -1, 0, 1; y: 1; z: -1; dir: nz)
    const fillTop = pickStagedCellFill(byCoord, i - 1, 1, -1, 'nz', stage, FACE_HEX)
    sideBars.push(
      `<rect x="${20 + i * 28}" y="7" width="22" height="7" rx="2.5" fill="${fillTop}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="BT${i}"/>`
    )
    // Bottom edge = F face top row (x: -1, 0, 1; y: 1; z: 1; dir: pz)
    const fillBottom = pickStagedCellFill(byCoord, i - 1, 1, 1, 'pz', stage, FACE_HEX)
    sideBars.push(
      `<rect x="${20 + i * 28}" y="106" width="22" height="7" rx="2.5" fill="${fillBottom}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="FT${i}"/>`
    )
    // Left edge = L face top row (x: -1; y: 1; z: -1, 0, 1; dir: nx)
    const fillLeft = pickStagedCellFill(byCoord, -1, 1, i - 1, 'nx', stage, FACE_HEX)
    sideBars.push(
      `<rect x="7" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${fillLeft}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="LT${i}"/>`
    )
    // Right edge = R face top row (x: 1; y: 1; z: -1, 0, 1; dir: px)
    const fillRight = pickStagedCellFill(byCoord, 1, 1, i - 1, 'px', stage, FACE_HEX)
    sideBars.push(
      `<rect x="106" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${fillRight}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="RT${i}"/>`
    )
  }

  let defs = ''
  let arrowEls = ''
  if (arrows && arrows.length > 0) {
    const centerOf = (cell: number): [number, number] => {
      const r = Math.floor(cell / 3)
      const c = cell % 3
      return [31 + c * 28, 31 + r * 28]
    }
    defs = `<defs><marker id="pll-arrow-end" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto"><path d="M0,0.6 L5.2,3 L0,5.4 Z" fill="#0F172A"/></marker><marker id="pll-arrow-start" markerWidth="6" markerHeight="6" refX="1.5" refY="3" orient="auto"><path d="M6,0.6 L0.8,3 L6,5.4 Z" fill="#0F172A"/></marker></defs>`
    arrowEls = arrows
      .map(([from, to, bidir]) => {
        const [x1, y1] = centerOf(from)
        const [x2, y2] = centerOf(to)
        const dx = x2 - x1
        const dy = y2 - y1
        const len = Math.hypot(dx, dy) || 1
        const padStart = bidir ? 7 : 5
        const padEnd = 8
        const sx = (x1 + (dx / len) * padStart).toFixed(1)
        const sy = (y1 + (dy / len) * padStart).toFixed(1)
        const ex = (x2 - (dx / len) * padEnd).toFixed(1)
        const ey = (y2 - (dy / len) * padEnd).toFixed(1)
        const markerStart = bidir ? ' marker-start="url(#pll-arrow-start)"' : ''
        return `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="#0F172A" stroke-width="3.2" stroke-linecap="round"${markerStart} marker-end="url(#pll-arrow-end)"/>`
      })
      .join('')
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${defs}${sideBars.join('')}${uTiles.join('')}${arrowEls}</svg>`
}

/**
 * Generates an isometric 3x3 SVG for Beginner LBL Step 1 (Cross-on-Top):
 * Only 6 centers + 4 Top-face cross edges are colored; all corners and non-cross edges stay matte gray.
 */
export function generateCrossOnTopSvgFromAlg(algorithm: string): string {
  return generateStagedIsoSvgFromAlg(algorithm, 'cross-top')
}

/**
 * Generates an isometric 3x3 SVG for the Beginner Daisy Method (小花法):
 * Only 6 centers + 4 Bottom-face cross edges (White petals) are colored; all other pieces stay matte gray.
 */
export function generateDaisySvgFromAlg(algorithm: string): string {
  return generateStagedIsoSvgFromAlg(algorithm, 'cross-daisy')
}

function isoPointN(n: NxnSize, u: number, f: number, r: number): [number, number] {
  const scale = 3 / n
  return isoPoint(u * scale, f * scale, r * scale)
}

/**
 * Generates an exact isometric NxN SVG (U + F + R faces) from a solving algorithm using
 * strict WCA Western BOY colors (Yellow U, Green F, Orange R, Red L, Blue B, White D).
 */
export function generateNxnIsoSvgFromAlg(n: NxnSize, algorithm: string): string {
  const grids = extractNxnFaceGrids(getNxnCaseStateFromAlgorithm(n, algorithm), n)
  const polys: string[] = []
  const strokeW = n === 4 ? '1.15' : '1.6'

  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const p0 = isoPointN(n, 0, row, col)
      const p1 = isoPointN(n, 0, row, col + 1)
      const p2 = isoPointN(n, 0, row + 1, col + 1)
      const p3 = isoPointN(n, 0, row + 1, col)
      polys.push(
        `<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${FACE_HEX[grids.U[row][col]]}" stroke="${STROKE_COLOR}" stroke-width="${strokeW}" stroke-linejoin="round" data-cell="U${row * n + col}"/>`
      )
    }
  }

  for (let u = 0; u < n; u++) {
    for (let col = 0; col < n; col++) {
      const p0 = isoPointN(n, u, n, col)
      const p1 = isoPointN(n, u, n, col + 1)
      const p2 = isoPointN(n, u + 1, n, col + 1)
      const p3 = isoPointN(n, u + 1, n, col)
      polys.push(
        `<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${FACE_HEX[grids.F[u][col]]}" stroke="${STROKE_COLOR}" stroke-width="${strokeW}" stroke-linejoin="round" data-cell="F${u * n + col}"/>`
      )
    }
  }

  for (let u = 0; u < n; u++) {
    for (let col = 0; col < n; col++) {
      const fCoord = n - col
      const p0 = isoPointN(n, u, fCoord, n)
      const p1 = isoPointN(n, u, fCoord - 1, n)
      const p2 = isoPointN(n, u + 1, fCoord - 1, n)
      const p3 = isoPointN(n, u + 1, fCoord, n)
      polys.push(
        `<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${FACE_HEX[grids.R[u][col]]}" stroke="${STROKE_COLOR}" stroke-width="${strokeW}" stroke-linejoin="round" data-cell="R${u * n + col}"/>`
      )
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${polys.join('')}</svg>`
}

/**
 * Generates an exact top-view NxN SVG (U face + surrounding side bars, optional arrows).
 * When `ollOnly` is true, highlights only Yellow ('U') stickers for OLL recognition.
 */
export function generateNxnTopSvgFromAlg(
  n: NxnSize,
  algorithm: string,
  options?: { ollOnly?: boolean; arrows?: Array<[number, number, boolean?]> }
): string {
  const grids = extractNxnFaceGrids(getNxnCaseStateFromAlgorithm(n, algorithm), n)
  const ollOnly = Boolean(options?.ollOnly)
  const yellow = FACE_HEX.U

  const origin = 18
  const span = 84
  const step = span / n
  const tileSize = step - 2.5
  const barPad = 2
  const barLen = step - 5
  const rx = n === 2 ? '5' : n === 4 ? '3' : '4'

  const uTiles: string[] = []
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const x = (origin + c * step + 1.25).toFixed(1)
      const y = (origin + r * step + 1.25).toFixed(1)
      const color = grids.U[r][c]
      const fill = ollOnly ? (color === 'U' ? yellow : DARK_STICKER) : FACE_HEX[color]
      uTiles.push(
        `<rect x="${x}" y="${y}" width="${tileSize.toFixed(1)}" height="${tileSize.toFixed(1)}" rx="${rx}" fill="${fill}" stroke="${STROKE_COLOR}" stroke-width="${n === 4 ? '1.3' : '1.8'}" data-cell="U${r * n + c}"/>`
      )
    }
  }

  const sideBars: string[] = []
  for (let i = 0; i < n; i++) {
    const pos = (origin + i * step + barPad + 0.5).toFixed(1)
    const bCol = grids.B[0][n - 1 - i]
    const fCol = grids.F[0][i]
    const lCol = grids.L[0][i]
    const rCol = grids.R[0][n - 1 - i]

    const pick = (c: FaceColor) => (ollOnly ? (c === 'U' ? yellow : '#E2E8F0') : FACE_HEX[c])
    sideBars.push(
      `<rect x="${pos}" y="7" width="${barLen.toFixed(1)}" height="7" rx="2.5" fill="${pick(bCol)}" stroke="${STROKE_COLOR}" stroke-width="1.1" data-cell="BT${i}"/>`
    )
    sideBars.push(
      `<rect x="${pos}" y="106" width="${barLen.toFixed(1)}" height="7" rx="2.5" fill="${pick(fCol)}" stroke="${STROKE_COLOR}" stroke-width="1.1" data-cell="FT${i}"/>`
    )
    sideBars.push(
      `<rect x="7" y="${pos}" width="7" height="${barLen.toFixed(1)}" rx="2.5" fill="${pick(lCol)}" stroke="${STROKE_COLOR}" stroke-width="1.1" data-cell="LT${i}"/>`
    )
    sideBars.push(
      `<rect x="106" y="${pos}" width="7" height="${barLen.toFixed(1)}" rx="2.5" fill="${pick(rCol)}" stroke="${STROKE_COLOR}" stroke-width="1.1" data-cell="RT${i}"/>`
    )
  }

  let defs = ''
  let arrowEls = ''
  if (options?.arrows && options.arrows.length > 0) {
    const centerOf = (cell: number): [number, number] => {
      const r = Math.floor(cell / n)
      const c = cell % n
      return [origin + (c + 0.5) * step, origin + (r + 0.5) * step]
    }
    defs = `<defs><marker id="nxn-arrow-end" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto"><path d="M0,0.6 L5.2,3 L0,5.4 Z" fill="#0F172A"/></marker><marker id="nxn-arrow-start" markerWidth="6" markerHeight="6" refX="1.5" refY="3" orient="auto"><path d="M6,0.6 L0.8,3 L6,5.4 Z" fill="#0F172A"/></marker></defs>`
    arrowEls = options.arrows
      .map(([from, to, bidir]) => {
        const [x1, y1] = centerOf(from)
        const [x2, y2] = centerOf(to)
        const dx = x2 - x1
        const dy = y2 - y1
        const len = Math.hypot(dx, dy) || 1
        const padStart = bidir ? 7 : 5
        const padEnd = 8
        const sx = (x1 + (dx / len) * padStart).toFixed(1)
        const sy = (y1 + (dy / len) * padStart).toFixed(1)
        const ex = (x2 - (dx / len) * padEnd).toFixed(1)
        const ey = (y2 - (dy / len) * padEnd).toFixed(1)
        const markerStart = bidir ? ' marker-start="url(#nxn-arrow-start)"' : ''
        return `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="#0F172A" stroke-width="3" stroke-linecap="round"${markerStart} marker-end="url(#nxn-arrow-end)"/>`
      })
      .join('')
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${defs}${sideBars.join('')}${uTiles.join('')}${arrowEls}</svg>`
}

export function generateModuleIconSvg(
  moduleKey: 'LBL' | 'F2L' | 'OLL' | 'PLL' | 'ROUX' | 'ZBLS' | 'ZBLL' | 'COLL' | 'WV' | 'BLD' | 'ORTEGA' | 'CLL' | 'REDUX4' | 'PARITY4'
): string {
  if (moduleKey === 'LBL') {
    return generateF2lSvgFromAlg("U R U' R' U' F' U F")
  }
  if (moduleKey === 'ROUX') {
    return generateF2lSvgFromAlg("M' U2 M")
  }
  if (moduleKey === 'ZBLS') {
    return generateNxnIsoSvgFromAlg(3, "R' F R F'")
  }
  if (moduleKey === 'ZBLL') {
    return generateNxnTopSvgFromAlg(3, "R U2 R2 U' R2 U' R2 U2 R")
  }
  if (moduleKey === 'COLL') {
    return generateNxnTopSvgFromAlg(3, "R2 D R' U2 R D' R' U2 R'")
  }
  if (moduleKey === 'WV') {
    return generateNxnIsoSvgFromAlg(3, "R U R' U' R U' R'")
  }
  if (moduleKey === 'BLD') {
    return generateNxnIsoSvgFromAlg(3, "R' D' R U' R' D R U")
  }
  if (moduleKey === 'ORTEGA') {
    return generateNxnIsoSvgFromAlg(2, "R2 U' B2 U2 R2 U' R2")
  }
  if (moduleKey === 'CLL') {
    return generateNxnTopSvgFromAlg(2, "R U R' U R U2 R'")
  }
  if (moduleKey === 'REDUX4') {
    return generateNxnIsoSvgFromAlg(4, "Uw' R U R' F R' F' R Uw")
  }
  if (moduleKey === 'PARITY4') {
    return generateNxnTopSvgFromAlg(4, 'MR2 U2 MR2 Uw2 MR2 MU2')
  }
  if (moduleKey === 'F2L') {
    return generateF2lSvgFromAlg("U R U' R'")
  }
  if (moduleKey === 'OLL') {
    return generateOllSvgFromAlg("R U R' U R U2 R'")
  }
  return generatePllSvgFromAlg("R U R' U' R' F R2 U' R' U' R U R' F'", [
    [2, 8, true],
    [3, 5, true]
  ])
}

/**
 * Automatically generates a crisp colored SVG cube legend for any custom or AI-added formula
 * across 2x2 / 3x3 / 4x4, choosing the most readable view (OLL / PLL / F2L / Top / 3D Isometric).
 */
export function generateAutoLegendSvg(
  cubeMode: '2x2' | '3x3' | '4x4',
  algorithm: string,
  hint?: { moduleName?: string; code?: string; stateName?: string }
): string {
  const n: NxnSize = cubeMode === '2x2' ? 2 : cubeMode === '4x4' ? 4 : 3
  const label = `${hint?.moduleName ?? ''} ${hint?.code ?? ''} ${hint?.stateName ?? ''}`.toLowerCase()
  const alg = (algorithm || '').trim()

  try {
    if (n === 2) {
      if (/\boll\b/.test(label)) return generateNxnTopSvgFromAlg(2, alg, { ollOnly: true })
      if (/\b(cll|pll|pbl)\b/.test(label)) return generateNxnTopSvgFromAlg(2, alg)
      return generateNxnIsoSvgFromAlg(2, alg)
    }
    if (n === 4) {
      if (/\bpll\b/.test(label)) return generateNxnTopSvgFromAlg(4, alg)
      return generateNxnIsoSvgFromAlg(4, alg)
    }
    // 3x3
    if (/\bpll\b/.test(label)) return generatePllSvgFromAlg(alg, [])
    if (/\b(coll|zbll|cmll)\b/.test(label)) return generateNxnTopSvgFromAlg(3, alg)
    if (/\boll\b/.test(label)) return generateOllSvgFromAlg(alg)
    if (/\bf2l\b/.test(label)) return generateF2lSvgFromAlg(alg)
    return generateNxnIsoSvgFromAlg(3, alg)
  } catch {
    return generateNxnIsoSvgFromAlg(n, '')
  }
}

function generateBlank3x3TopTemplate(): string {
  const tiles: string[] = []
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c
      tiles.push(
        `<rect x="${18 + c * 28}" y="${18 + r * 28}" width="26" height="26" rx="4" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.8" data-cell="U${idx}"/>`
      )
    }
  }
  for (let i = 0; i < 3; i++) {
    tiles.push(`<rect x="${20 + i * 28}" y="7" width="22" height="7" rx="2.5" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="BT${i}"/>`)
    tiles.push(`<rect x="${20 + i * 28}" y="106" width="22" height="7" rx="2.5" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="FT${i}"/>`)
    tiles.push(`<rect x="7" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="LT${i}"/>`)
    tiles.push(`<rect x="106" y="${20 + i * 28}" width="7" height="22" rx="2.5" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.2" data-cell="RT${i}"/>`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${tiles.join('')}</svg>`
}

function generateBlank3x3GlobalTemplate(): string {
  const polys: string[] = []
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const p0 = isoPoint(0, row, col)
      const p1 = isoPoint(0, row, col + 1)
      const p2 = isoPoint(0, row + 1, col + 1)
      const p3 = isoPoint(0, row + 1, col)
      polys.push(`<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.5" stroke-linejoin="round" data-cell="U${row * 3 + col}"/>`)
    }
  }
  for (let u = 0; u < 3; u++) {
    for (let col = 0; col < 3; col++) {
      const p0 = isoPoint(u, 3, col)
      const p1 = isoPoint(u, 3, col + 1)
      const p2 = isoPoint(u + 1, 3, col + 1)
      const p3 = isoPoint(u + 1, 3, col)
      polys.push(`<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.5" stroke-linejoin="round" data-cell="F${u * 3 + col}"/>`)
    }
  }
  for (let u = 0; u < 3; u++) {
    for (let col = 0; col < 3; col++) {
      const fCoord = 3 - col
      const p0 = isoPoint(u, fCoord, 3)
      const p1 = isoPoint(u, fCoord - 1, 3)
      const p2 = isoPoint(u + 1, fCoord - 1, 3)
      const p3 = isoPoint(u + 1, fCoord, 3)
      polys.push(`<polygon points="${polyStr([p0, p1, p2, p3])}" fill="${GRAY_STICKER}" stroke="${STROKE_COLOR}" stroke-width="1.5" stroke-linejoin="round" data-cell="R${u * 3 + col}"/>`)
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${polys.join('')}</svg>`
}

export function getBlankLegendTemplate(mode: CubeMode, variant: 'top' | 'global'): string {
  if (mode === '2x2') return variant === 'top' ? template2x2Top : template2x2Global
  if (mode === '4x4') return variant === 'top' ? template4x4Top : template4x4Global
  return variant === 'top' ? generateBlank3x3TopTemplate() : generateBlank3x3GlobalTemplate()
}
