/**
 * Exact 3D-coordinate NxN Rubik's Cube simulator (supports 2x2, 3x3, and 4x4).
 *
 * Uses right-handed 3D integer coordinates & exact 90° rotation matrices so
 * WCA Western (BOY) chirality and sticker adjacency are mathematically guaranteed:
 *   U (+y) = Yellow (#FACC15)
 *   D (-y) = White  (#F8FAFC)
 *   F (+z) = Green  (#22C55E)
 *   B (-z) = Blue   (#3B82F6)
 *   R (+x) = Orange (#F97316) — right of Green when Yellow is on top
 *   L (-x) = Red    (#EF4444) — left of Green when Yellow is on top
 */

import { tokenizeFormula } from '@/core/formulaValidator'
import type { FaceColor } from '@/core/cubeSimulator'
import type { CubeMode } from '@/types/domain'

export type NxnSize = 2 | 3 | 4

export interface NxnSticker {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  color: FaceColor
}

export interface NxnFaceGrids {
  U: FaceColor[][]
  D: FaceColor[][]
  F: FaceColor[][]
  B: FaceColor[][]
  R: FaceColor[][]
  L: FaceColor[][]
}

/**
 * Generates integer grid centers for an NxN cube:
 *   N=2 -> [-1, 1]
 *   N=3 -> [-2, 0, 2]
 *   N=4 -> [-3, -1, 1, 3]
 * Outer face planes sit at +/- N.
 */
function gridCoords(n: NxnSize): number[] {
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    out.push(-(n - 1) + i * 2)
  }
  return out
}

export function createSolvedNxnStickers(n: NxnSize): NxnSticker[] {
  const coords = gridCoords(n)
  const stickers: NxnSticker[] = []

  // U (+y): row back->front (z: - -> +), col left->right (x: - -> +)
  for (const z of coords) {
    for (const x of coords) {
      stickers.push({ x, y: n, z, nx: 0, ny: 1, nz: 0, color: 'U' })
    }
  }
  // D (-y): row front->back (z: + -> -), col left->right (x: - -> +)
  for (const z of [...coords].reverse()) {
    for (const x of coords) {
      stickers.push({ x, y: -n, z, nx: 0, ny: -1, nz: 0, color: 'D' })
    }
  }
  // F (+z): row top->bottom (y: + -> -), col left->right (x: - -> +)
  for (const y of [...coords].reverse()) {
    for (const x of coords) {
      stickers.push({ x, y, z: n, nx: 0, ny: 0, nz: 1, color: 'F' })
    }
  }
  // B (-z): row top->bottom (y: + -> -), col right->left (x: + -> -)
  for (const y of [...coords].reverse()) {
    for (const x of [...coords].reverse()) {
      stickers.push({ x, y, z: -n, nx: 0, ny: 0, nz: -1, color: 'B' })
    }
  }
  // R (+x): row top->bottom (y: + -> -), col front->back (z: + -> -)
  for (const y of [...coords].reverse()) {
    for (const z of [...coords].reverse()) {
      stickers.push({ x: n, y, z, nx: 1, ny: 0, nz: 0, color: 'R' })
    }
  }
  // L (-x): row top->bottom (y: + -> -), col back->front (z: - -> +)
  for (const y of [...coords].reverse()) {
    for (const z of coords) {
      stickers.push({ x: -n, y, z, nx: -1, ny: 0, nz: 0, color: 'L' })
    }
  }

  return stickers
}

/**
 * Right-handed 90° rotation around axis 'x' | 'y' | 'z'.
 * sign = +1 means +90° (counter-clockwise looking from +axis toward origin):
 *   x (+90°): (x, y, z) -> (x, -z, y)   | R CW (looking from +x) is -90° around x
 *   y (+90°): (x, y, z) -> (z, y, -x)   | U CW (looking from +y) is -90° around y
 *   z (+90°): (x, y, z) -> (-y, x, z)   | F CW (looking from +z) is -90° around z
 */
function rotVec(x: number, y: number, z: number, axis: 'x' | 'y' | 'z', sign: 1 | -1): [number, number, number] {
  if (axis === 'x') return sign === 1 ? [x, -z, y] : [x, z, -y]
  if (axis === 'y') return sign === 1 ? [z, y, -x] : [-z, y, x]
  return sign === 1 ? [-y, x, z] : [y, -x, z]
}

interface ParsedMoveSpec {
  axis: 'x' | 'y' | 'z'
  cwSign: 1 | -1
  predicate: (s: NxnSticker, n: NxnSize) => boolean
}

function getLayerMoveSpec(base: string, n: NxnSize): ParsedMoveSpec | null {
  const outer = n - 1
  const inner = n === 4 ? 1 : 0

  // Outer single layers (includes face stickers at +/-n and adjacent stickers at +/-(n-1))
  switch (base) {
    case 'R':
      return { axis: 'x', cwSign: -1, predicate: (s) => s.x >= outer }
    case 'L':
      return { axis: 'x', cwSign: 1, predicate: (s) => s.x <= -outer }
    case 'U':
      return { axis: 'y', cwSign: -1, predicate: (s) => s.y >= outer }
    case 'D':
      return { axis: 'y', cwSign: 1, predicate: (s) => s.y <= -outer }
    case 'F':
      return { axis: 'z', cwSign: -1, predicate: (s) => s.z >= outer }
    case 'B':
      return { axis: 'z', cwSign: 1, predicate: (s) => s.z <= -outer }

    // 2-layer wide moves (Rw/r, Lw/l, Uw/u, Dw/d, Fw/f, Bw/b)
    case 'Rw':
    case 'r':
      return { axis: 'x', cwSign: -1, predicate: (s) => s.x >= (n === 4 ? inner : 0) }
    case 'Lw':
    case 'l':
      return { axis: 'x', cwSign: 1, predicate: (s) => s.x <= (n === 4 ? -inner : 0) }
    case 'Uw':
    case 'u':
      return { axis: 'y', cwSign: -1, predicate: (s) => s.y >= (n === 4 ? inner : 0) }
    case 'Dw':
    case 'd':
      return { axis: 'y', cwSign: 1, predicate: (s) => s.y <= (n === 4 ? -inner : 0) }
    case 'Fw':
    case 'f':
      return { axis: 'z', cwSign: -1, predicate: (s) => s.z >= (n === 4 ? inner : 0) }
    case 'Bw':
    case 'b':
      return { axis: 'z', cwSign: 1, predicate: (s) => s.z <= (n === 4 ? -inner : 0) }

    // 4x4 inner slice moves (MR/2R, ML/2L, MU/2U, MD/2D, MF/2F, MB/2B)
    case 'MR':
    case '2R':
      return { axis: 'x', cwSign: -1, predicate: (s) => s.x === inner }
    case 'ML':
    case '2L':
      return { axis: 'x', cwSign: 1, predicate: (s) => s.x === -inner }
    case 'MU':
    case '2U':
      return { axis: 'y', cwSign: -1, predicate: (s) => s.y === inner }
    case 'MD':
    case '2D':
      return { axis: 'y', cwSign: 1, predicate: (s) => s.y === -inner }
    case 'MF':
    case '2F':
      return { axis: 'z', cwSign: -1, predicate: (s) => s.z === inner }
    case 'MB':
    case '2B':
      return { axis: 'z', cwSign: 1, predicate: (s) => s.z === -inner }

    // 3x3 middle slices & 4x4 double-middle slices
    case 'M':
      return { axis: 'x', cwSign: 1, predicate: (s) => Math.abs(s.x) < outer }
    case 'E':
      return { axis: 'y', cwSign: 1, predicate: (s) => Math.abs(s.y) < outer }
    case 'S':
      return { axis: 'z', cwSign: -1, predicate: (s) => Math.abs(s.z) < outer }

    // 4x4 3-layer wide moves
    case '3Rw':
      return { axis: 'x', cwSign: -1, predicate: (s) => s.x >= -inner }
    case '3Lw':
      return { axis: 'x', cwSign: 1, predicate: (s) => s.x <= inner }
    case '3Uw':
      return { axis: 'y', cwSign: -1, predicate: (s) => s.y >= -inner }
    case '3Dw':
      return { axis: 'y', cwSign: 1, predicate: (s) => s.y <= inner }
    case '3Fw':
      return { axis: 'z', cwSign: -1, predicate: (s) => s.z >= -inner }
    case '3Bw':
      return { axis: 'z', cwSign: 1, predicate: (s) => s.z <= inner }

    // Whole-cube rotations
    case 'x':
      return { axis: 'x', cwSign: -1, predicate: () => true }
    case 'y':
      return { axis: 'y', cwSign: -1, predicate: () => true }
    case 'z':
      return { axis: 'z', cwSign: -1, predicate: () => true }

    default:
      return null
  }
}

function splitNxnToken(token: string): { base: string; quarterTurns: number } {
  const m = token.match(/^([A-Za-z0-9]+?)(2'|2|')?$/)
  if (!m) return { base: token, quarterTurns: 1 }
  const base = m[1]
  const suf = m[2] ?? ''
  if (suf === "'") return { base, quarterTurns: 3 }
  if (suf === '2' || suf === "2'") return { base, quarterTurns: 2 }
  return { base, quarterTurns: 1 }
}

export function invertNxnMoveToken(token: string): string {
  const m = token.match(/^([A-Za-z0-9]+?)(2'|2|')?$/)
  if (!m) return token
  const base = m[1]
  const suf = m[2] ?? ''
  if (suf === "'") return base
  if (suf === '2' || suf === "2'") return `${base}2`
  return `${base}'`
}

export function expandNxnFormulaMoves(formula: string, mode: CubeMode): string[] {
  const tokens = tokenizeFormula(formula, mode)
  const stack: string[][] = [[]]

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === '(') {
      stack.push([])
    } else if (t === ')') {
      const group = stack.pop() ?? []
      let mult = 1
      if (i + 1 < tokens.length && /^[0-9]+$/.test(tokens[i + 1])) {
        mult = Number(tokens[i + 1])
        i++
      }
      const target = stack[stack.length - 1]
      for (let m = 0; m < mult; m++) target.push(...group)
    } else if (/^[0-9]+$/.test(t)) {
      const target = stack[stack.length - 1]
      const prev = target[target.length - 1]
      if (prev) {
        const mult = Number(t)
        for (let m = 1; m < mult; m++) target.push(prev)
      }
    } else {
      stack[stack.length - 1].push(t)
    }
  }
  return stack[0]
}

export function applyNxnMove(stickers: NxnSticker[], token: string, n: NxnSize): NxnSticker[] {
  const { base, quarterTurns } = splitNxnToken(token)
  const spec = getLayerMoveSpec(base, n)
  if (!spec) return stickers

  return stickers.map((s) => {
    if (!spec.predicate(s, n)) return s
    let { x, y, z, nx, ny, nz } = s
    for (let q = 0; q < quarterTurns; q++) {
      ;[x, y, z] = rotVec(x, y, z, spec.axis, spec.cwSign)
      ;[nx, ny, nz] = rotVec(nx, ny, nz, spec.axis, spec.cwSign)
    }
    return { x, y, z, nx, ny, nz, color: s.color }
  })
}

export function applyNxnMoves(stickers: NxnSticker[], moves: string[], n: NxnSize): NxnSticker[] {
  let state = stickers
  for (const mv of moves) {
    state = applyNxnMove(state, mv, n)
  }
  return state
}

/**
 * Given a solving algorithm for an NxN cube, applies its exact inverse to a solved cube
 * to obtain the mathematically true initial case state.
 */
export function getNxnCaseStateFromAlgorithm(n: NxnSize, algorithm: string): NxnSticker[] {
  const mode: CubeMode = n === 2 ? '2x2' : n === 4 ? '4x4' : '3x3'
  const moves = expandNxnFormulaMoves(algorithm, mode)
  const inverse = moves.slice().reverse().map(invertNxnMoveToken)
  return applyNxnMoves(createSolvedNxnStickers(n), inverse, n)
}

export function extractNxnFaceGrids(stickers: NxnSticker[], n: NxnSize): NxnFaceGrids {
  const coords = gridCoords(n)
  const idxAsc = (val: number) => coords.indexOf(val)
  const idxDesc = (val: number) => n - 1 - coords.indexOf(val)

  const blank = (): FaceColor[][] => Array.from({ length: n }, () => Array<FaceColor>(n).fill('U'))
  const grids: NxnFaceGrids = {
    U: blank(),
    D: blank(),
    F: blank(),
    B: blank(),
    R: blank(),
    L: blank()
  }

  for (const s of stickers) {
    if (s.ny === 1) grids.U[idxAsc(s.z)][idxAsc(s.x)] = s.color
    else if (s.ny === -1) grids.D[idxDesc(s.z)][idxAsc(s.x)] = s.color
    else if (s.nz === 1) grids.F[idxDesc(s.y)][idxAsc(s.x)] = s.color
    else if (s.nz === -1) grids.B[idxDesc(s.y)][idxDesc(s.x)] = s.color
    else if (s.nx === 1) grids.R[idxDesc(s.y)][idxDesc(s.z)] = s.color
    else if (s.nx === -1) grids.L[idxDesc(s.y)][idxAsc(s.z)] = s.color
  }

  return grids
}

export function isNxnStickersSolved(stickers: NxnSticker[]): boolean {
  const faceMap = new Map<string, FaceColor>()
  for (const s of stickers) {
    const key = `${s.nx},${s.ny},${s.nz}`
    const prev = faceMap.get(key)
    if (prev === undefined) faceMap.set(key, s.color)
    else if (prev !== s.color) return false
  }
  return faceMap.size === 6
}
