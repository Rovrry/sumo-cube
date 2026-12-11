import { expandFormulaMoves, FACE_HEX, invertMoveToken, type FaceColor } from '@/core/cubeSimulator'
import type { CubeColorPalette } from '@/core/cubeColorScheme'
import { quatAngleBetween, quatRotateVec3, type Quat } from '@/core/quaternion3d'

export type Axis3D = 'x' | 'y' | 'z'
export type FaceDirKey = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Cubie3D {
  id: string
  x: number
  y: number
  z: number
  stickers: Partial<Record<FaceDirKey, FaceColor>>
}

export interface Move3DSpec {
  axis: Axis3D
  /** Target radians for one full execution (e.g. -PI/2, +PI/2, -PI, +PI) */
  angle: number
  /** Quarter turns signed (+1 = +90deg, -1 = -90deg, +2/-2 = 180deg) */
  quarterTurns: number
  match: (cubie: Cubie3D, size: 2 | 3) => boolean
}

export interface ProjectedQuad {
  points: Array<[number, number]>
  fill: string
  stroke: string
  strokeWidth: number
  depth: number
  isSticker: boolean
}

export interface ProjectedArrow3D {
  points: Array<[number, number]>
  head: Array<[number, number]>
  labelPos: [number, number]
  isDouble: boolean
  depth: number
}

export interface ProjectedReferenceBadge3D {
  face: 'F' | 'U' | 'R'
  label: string
  hex: string
  x: number
  y: number
  depth: number
  frontFacing: boolean
}

export interface ProjectedReferencePlane3D {
  /** 4 projected corners of the fixed canonical Front (+Z) reference frame */
  frontFrameQuad: Array<[number, number]>
  /** True when the canonical Front (+Z) face points toward the camera */
  frontFacing: boolean
  /** Camera-space Z depth of the front reference plane center */
  frontDepth: number
  /** 4 projected corners of the grounded reference platform beneath the cube */
  floorPlateQuad: Array<[number, number]>
  /** 3 projected vertices of the floor triangle pointing along +Z (Front) */
  floorPointer: Array<[number, number]>
  /** Projected 2D position for the Front floor reference label */
  floorLabelPos: [number, number]
  /** Projected 3D anchor badges for F (正面), U (顶面), and R (右面) */
  faceBadges: ProjectedReferenceBadge3D[]
}

export interface ProjectOptions {
  size: 2 | 3
  width: number
  height: number
  yaw: number
  pitch: number
  /** Optional camera/gyroscope roll in radians around viewing Z axis (default 0) */
  roll?: number
  /** Optional SO(3) unit quaternion [w,x,y,z] overriding yaw/pitch/roll for gimbal-lock-free 360° viewing */
  rotationQuat?: Quat
  /** Optional active formula color palette (defaults to canonical WCA White-bottom / Yellow-top / Green-front) */
  colorPalette?: CubeColorPalette
  zoom: number
  activeMove?: {
    token: string
    progress: number
  } | null
}

const FACE_NORMALS: Record<FaceDirKey, Vec3> = {
  px: { x: 1, y: 0, z: 0 },
  nx: { x: -1, y: 0, z: 0 },
  py: { x: 0, y: 1, z: 0 },
  ny: { x: 0, y: -1, z: 0 },
  pz: { x: 0, y: 0, z: 1 },
  nz: { x: 0, y: 0, z: -1 }
}

const FACE_BASIS: Record<FaceDirKey, { u: Vec3; v: Vec3 }> = {
  px: { u: { x: 0, y: 0, z: -1 }, v: { x: 0, y: 1, z: 0 } },
  nx: { u: { x: 0, y: 0, z: 1 }, v: { x: 0, y: 1, z: 0 } },
  py: { u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: -1 } },
  ny: { u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 } },
  pz: { u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } },
  nz: { u: { x: -1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 } }
}

export function easeInOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  return clamped < 0.5 ? 4 * clamped * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 3) / 2
}

export function rotateVec3(v: Vec3, axis: Axis3D, angle: number): Vec3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  if (axis === 'x') {
    return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c }
  }
  if (axis === 'y') {
    return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }
  }
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z }
}

function snapCoord(val: number): number {
  return Math.round(val * 2) / 2
}

function normalToFaceKey(n: Vec3): FaceDirKey {
  const rx = Math.round(n.x)
  const ry = Math.round(n.y)
  const rz = Math.round(n.z)
  if (rx === 1) return 'px'
  if (rx === -1) return 'nx'
  if (ry === 1) return 'py'
  if (ry === -1) return 'ny'
  if (rz === 1) return 'pz'
  return 'nz'
}

export function createSolvedCubies(size: 2 | 3 = 3): Cubie3D[] {
  const coords = size === 2 ? [-0.5, 0.5] : [-1, 0, 1]
  const maxC = coords[coords.length - 1]
  const minC = coords[0]
  const cubies: Cubie3D[] = []

  for (const x of coords) {
    for (const y of coords) {
      for (const z of coords) {
        const stickers: Partial<Record<FaceDirKey, FaceColor>> = {}
        if (x === maxC) stickers.px = 'R'
        if (x === minC) stickers.nx = 'L'
        if (y === maxC) stickers.py = 'U'
        if (y === minC) stickers.ny = 'D'
        if (z === maxC) stickers.pz = 'F'
        if (z === minC) stickers.nz = 'B'
        cubies.push({ id: `${x}_${y}_${z}`, x, y, z, stickers })
      }
    }
  }
  return cubies
}

export function cloneCubies(cubies: Cubie3D[]): Cubie3D[] {
  return cubies.map((c) => ({ ...c, stickers: { ...c.stickers } }))
}

export function parseMoveFor3D(token: string, size: 2 | 3 = 3): Move3DSpec | null {
  if (!token) return null
  const base = token[0]
  const suffix = token.slice(1)

  let axis: Axis3D
  let baseQuarter: number // +1 = +90deg around +axis, -1 = -90deg around +axis
  let match: (c: Cubie3D, s: 2 | 3) => boolean

  const hi = size === 2 ? 0.5 : 1
  const lo = -hi

  switch (base) {
    case 'R':
      axis = 'x'; baseQuarter = -1; match = (c) => c.x >= hi - 0.1; break
    case 'L':
      axis = 'x'; baseQuarter = 1; match = (c) => c.x <= lo + 0.1; break
    case 'U':
      axis = 'y'; baseQuarter = -1; match = (c) => c.y >= hi - 0.1; break
    case 'D':
      axis = 'y'; baseQuarter = 1; match = (c) => c.y <= lo + 0.1; break
    case 'F':
      axis = 'z'; baseQuarter = -1; match = (c) => c.z >= hi - 0.1; break
    case 'B':
      axis = 'z'; baseQuarter = 1; match = (c) => c.z <= lo + 0.1; break
    case 'M':
      if (size !== 3) return null
      axis = 'x'; baseQuarter = 1; match = (c) => Math.abs(c.x) < 0.1; break
    case 'E':
      if (size !== 3) return null
      axis = 'y'; baseQuarter = 1; match = (c) => Math.abs(c.y) < 0.1; break
    case 'S':
      if (size !== 3) return null
      axis = 'z'; baseQuarter = -1; match = (c) => Math.abs(c.z) < 0.1; break
    case 'r':
      if (size !== 3) return null
      axis = 'x'; baseQuarter = -1; match = (c) => c.x >= -0.1; break
    case 'l':
      if (size !== 3) return null
      axis = 'x'; baseQuarter = 1; match = (c) => c.x <= 0.1; break
    case 'u':
      if (size !== 3) return null
      axis = 'y'; baseQuarter = -1; match = (c) => c.y >= -0.1; break
    case 'd':
      if (size !== 3) return null
      axis = 'y'; baseQuarter = 1; match = (c) => c.y <= 0.1; break
    case 'f':
      if (size !== 3) return null
      axis = 'z'; baseQuarter = -1; match = (c) => c.z >= -0.1; break
    case 'b':
      if (size !== 3) return null
      axis = 'z'; baseQuarter = 1; match = (c) => c.z <= 0.1; break
    case 'x':
      axis = 'x'; baseQuarter = -1; match = () => true; break
    case 'y':
      axis = 'y'; baseQuarter = -1; match = () => true; break
    case 'z':
      axis = 'z'; baseQuarter = -1; match = () => true; break
    default:
      return null
  }

  let mult = 1
  if (suffix === "'") mult = -1
  else if (suffix === '2') mult = 2
  else if (suffix === "2'") mult = -2
  else if (suffix !== '') return null

  const quarterTurns = baseQuarter * mult
  return {
    axis,
    quarterTurns,
    angle: (quarterTurns * Math.PI) / 2,
    match
  }
}

export function applyMoveToCubies(cubies: Cubie3D[], token: string, size: 2 | 3 = 3): Cubie3D[] {
  const spec = parseMoveFor3D(token, size)
  if (!spec) return cloneCubies(cubies)

  return cubies.map((cubie) => {
    if (!spec.match(cubie, size)) {
      return { ...cubie, stickers: { ...cubie.stickers } }
    }
    const pos = rotateVec3({ x: cubie.x, y: cubie.y, z: cubie.z }, spec.axis, spec.angle)
    const nextStickers: Partial<Record<FaceDirKey, FaceColor>> = {}
    for (const [dirKey, color] of Object.entries(cubie.stickers) as Array<[FaceDirKey, FaceColor]>) {
      const rotatedNormal = rotateVec3(FACE_NORMALS[dirKey], spec.axis, spec.angle)
      nextStickers[normalToFaceKey(rotatedNormal)] = color
    }
    return {
      id: cubie.id,
      x: snapCoord(pos.x),
      y: snapCoord(pos.y),
      z: snapCoord(pos.z),
      stickers: nextStickers
    }
  })
}

/**
 * Normalizes whole-cube rotation on 3x3 Cubie3D state so the Down center ('0_-1_0') sits at (0,-1,0)
 * and the Front center ('0_0_1') sits at (0,0,1), while preserving every cubie's permanent home `id`.
 */
export function normalizeCubiesOrientation(cubies: Cubie3D[]): Cubie3D[] {
  let state = cloneCubies(cubies)
  const dCenter = state.find((c) => c.id === '0_-1_0')
  if (dCenter) {
    if (dCenter.y === 1) state = applyMoveToCubies(state, 'x2', 3)
    else if (dCenter.z === 1) state = applyMoveToCubies(state, "x'", 3)
    else if (dCenter.z === -1) state = applyMoveToCubies(state, 'x', 3)
    else if (dCenter.x === 1) state = applyMoveToCubies(state, 'z', 3)
    else if (dCenter.x === -1) state = applyMoveToCubies(state, "z'", 3)
  }
  for (let i = 0; i < 4; i++) {
    const fCenter = state.find((c) => c.id === '0_0_1')
    if (!fCenter || (fCenter.z === 1 && fCenter.x === 0 && fCenter.y === 0)) break
    state = applyMoveToCubies(state, 'y', 3)
  }
  return state
}

/**
 * Returns the initial pre-algorithm case state (inverse of formula applied to solved cube)
 * so playing the formula forward solves the cube step-by-step.
 */
export function buildCaseCubiesFromFormula(formula: string, size: 2 | 3 = 3): Cubie3D[] {
  const moves = expandFormulaMoves(formula)
  const inverted = moves.slice().reverse().map(invertMoveToken)
  let state = createSolvedCubies(size)
  for (const m of inverted) {
    state = applyMoveToCubies(state, m, size)
  }
  return state
}

/**
 * Checks whether every exterior face has a single uniform sticker color
 * (orientation-invariant, so algorithms containing x/y/z or wide turns still verify cleanly).
 */
export function isCubiesSolved(cubies: Cubie3D[]): boolean {
  const dirs: FaceDirKey[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz']
  for (const dir of dirs) {
    let expected: FaceColor | null = null
    for (const c of cubies) {
      const col = c.stickers[dir]
      if (!col) continue
      if (expected === null) expected = col
      else if (col !== expected) return false
    }
  }
  return true
}

export interface CubeFacesGrid {
  U: FaceColor[]
  D: FaceColor[]
  F: FaceColor[]
  B: FaceColor[]
  L: FaceColor[]
  R: FaceColor[]
}

/**
 * Extracts all 54 stickers (6 faces x 9 cells in standard top-to-bottom, left-to-right reading order)
 * from 3x3 Cubie3D state so a live 2D unfolded net can stay in lockstep with the 3D posture stage.
 */
export function extractCubieFacesGrid(cubies: Cubie3D[]): CubeFacesGrid {
  const byCoord = new Map<string, Cubie3D>()
  for (const c of cubies) {
    byCoord.set(`${Math.round(c.x)},${Math.round(c.y)},${Math.round(c.z)}`, c)
  }
  const pick = (x: number, y: number, z: number, dir: FaceDirKey, fallback: FaceColor): FaceColor =>
    byCoord.get(`${x},${y},${z}`)?.stickers[dir] ?? fallback

  const U: FaceColor[] = []
  for (const z of [-1, 0, 1]) {
    for (const x of [-1, 0, 1]) U.push(pick(x, 1, z, 'py', 'U'))
  }
  const D: FaceColor[] = []
  for (const z of [1, 0, -1]) {
    for (const x of [-1, 0, 1]) D.push(pick(x, -1, z, 'ny', 'D'))
  }
  const F: FaceColor[] = []
  for (const y of [1, 0, -1]) {
    for (const x of [-1, 0, 1]) F.push(pick(x, y, 1, 'pz', 'F'))
  }
  const B: FaceColor[] = []
  for (const y of [1, 0, -1]) {
    for (const x of [1, 0, -1]) B.push(pick(x, y, -1, 'nz', 'B'))
  }
  const L: FaceColor[] = []
  for (const y of [1, 0, -1]) {
    for (const z of [-1, 0, 1]) L.push(pick(-1, y, z, 'nx', 'L'))
  }
  const R: FaceColor[] = []
  for (const y of [1, 0, -1]) {
    for (const z of [1, 0, -1]) R.push(pick(1, y, z, 'px', 'R'))
  }
  return { U, D, F, B, L, R }
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '')
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor)))
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor)))
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor)))
  return `rgb(${r}, ${g}, ${b})`
}

function applyCameraRotation(v: Vec3, yaw: number, pitch: number, roll = 0, rotationQuat?: Quat): Vec3 {
  if (rotationQuat) {
    return quatRotateVec3(rotationQuat, v)
  }
  const afterYaw = rotateVec3(v, 'y', yaw)
  const afterPitch = rotateVec3(afterYaw, 'x', pitch)
  return roll !== 0 ? rotateVec3(afterPitch, 'z', roll) : afterPitch
}

const LIGHT_DIR: Vec3 = (() => {
  const lx = 0.45
  const ly = 0.72
  const lz = 0.53
  const len = Math.hypot(lx, ly, lz)
  return { x: lx / len, y: ly / len, z: lz / len }
})()

const PLASTIC_HEX = '#1E2028'
const PLASTIC_STROKE = '#09090B'

/**
 * Project all visible cubie body faces and stickers to sorted 2D canvas quads.
 */
export function projectCubiesToQuads(cubies: Cubie3D[], opts: ProjectOptions): ProjectedQuad[] {
  const { size, width, height, yaw, pitch, roll = 0, rotationQuat, colorPalette, zoom, activeMove } = opts
  const faceHexMap = colorPalette?.faceHex ?? FACE_HEX
  const spec = activeMove ? parseMoveFor3D(activeMove.token, size) : null
  const animAngle = spec && activeMove ? spec.angle * easeInOutCubic(activeMove.progress) : 0

  const cameraDist = size === 2 ? 6.4 : 8.2
  const baseScale = Math.min(width, height) * (size === 2 ? 1.55 : 1.38) * Math.max(0.5, Math.min(2.2, zoom))
  const cx = width / 2
  const cy = height / 2
  const half = 0.485
  const stickerHalf = 0.405

  const quads: ProjectedQuad[] = []
  const dirs: FaceDirKey[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz']

  const projectPoint = (p: Vec3): { sx: number; sy: number; z: number } => {
    const denom = Math.max(1.2, cameraDist - p.z)
    const f = baseScale / denom
    return {
      sx: cx + p.x * f,
      sy: cy - p.y * f,
      z: p.z
    }
  }

  for (const cubie of cubies) {
    const isMoving = Boolean(spec && spec.match(cubie, size) && Math.abs(animAngle) > 0.0001)
    const transformWorld = (local: Vec3): Vec3 => {
      const world = {
        x: cubie.x + local.x,
        y: cubie.y + local.y,
        z: cubie.z + local.z
      }
      const moved = isMoving && spec ? rotateVec3(world, spec.axis, animAngle) : world
      return applyCameraRotation(moved, yaw, pitch, roll, rotationQuat)
    }

    const transformNormal = (n: Vec3): Vec3 => {
      const moved = isMoving && spec ? rotateVec3(n, spec.axis, animAngle) : n
      return applyCameraRotation(moved, yaw, pitch, roll, rotationQuat)
    }

    for (const dir of dirs) {
      const normalCam = transformNormal(FACE_NORMALS[dir])
      // Back-face culling in camera space (camera looks toward -Z from +cameraDist)
      const faceCenterWorld = {
        x: FACE_NORMALS[dir].x * half,
        y: FACE_NORMALS[dir].y * half,
        z: FACE_NORMALS[dir].z * half
      }
      const centerCam = transformWorld(faceCenterWorld)
      const viewVec = { x: -centerCam.x, y: -centerCam.y, z: cameraDist - centerCam.z }
      const dotView = normalCam.x * viewVec.x + normalCam.y * viewVec.y + normalCam.z * viewVec.z
      if (dotView <= 0) continue

      const { u, v } = FACE_BASIS[dir]
      const n = FACE_NORMALS[dir]
      const lightDot = Math.max(0, normalCam.x * LIGHT_DIR.x + normalCam.y * LIGHT_DIR.y + normalCam.z * LIGHT_DIR.z)
      const shadeFactor = 0.72 + lightDot * 0.34

      // 1. Dark plastic cubie body face
      const cornersLocal: Vec3[] = [
        { x: n.x * half - u.x * half - v.x * half, y: n.y * half - u.y * half - v.y * half, z: n.z * half - u.z * half - v.z * half },
        { x: n.x * half + u.x * half - v.x * half, y: n.y * half + u.y * half - v.y * half, z: n.z * half + u.z * half - v.z * half },
        { x: n.x * half + u.x * half + v.x * half, y: n.y * half + u.y * half + v.y * half, z: n.z * half + u.z * half + v.z * half },
        { x: n.x * half - u.x * half + v.x * half, y: n.y * half - u.y * half + v.y * half, z: n.z * half - u.z * half + v.z * half }
      ]
      const projectedBody = cornersLocal.map((pt) => projectPoint(transformWorld(pt)))
      const bodyDepth = (projectedBody[0].z + projectedBody[1].z + projectedBody[2].z + projectedBody[3].z) / 4

      quads.push({
        points: projectedBody.map((p) => [p.sx, p.sy]),
        fill: shadeHex(PLASTIC_HEX, 0.8 + lightDot * 0.35),
        stroke: PLASTIC_STROKE,
        strokeWidth: 1,
        depth: bodyDepth,
        isSticker: false
      })

      // 2. Inset colored sticker (if exterior face)
      const stickerColor = cubie.stickers[dir]
      if (stickerColor) {
        const sLift = half + 0.008
        const sLocal: Vec3[] = [
          { x: n.x * sLift - u.x * stickerHalf - v.x * stickerHalf, y: n.y * sLift - u.y * stickerHalf - v.y * stickerHalf, z: n.z * sLift - u.z * stickerHalf - v.z * stickerHalf },
          { x: n.x * sLift + u.x * stickerHalf - v.x * stickerHalf, y: n.y * sLift + u.y * stickerHalf - v.y * stickerHalf, z: n.z * sLift + u.z * stickerHalf - v.z * stickerHalf },
          { x: n.x * sLift + u.x * stickerHalf + v.x * stickerHalf, y: n.y * sLift + u.y * stickerHalf + v.y * stickerHalf, z: n.z * sLift + u.z * stickerHalf + v.z * stickerHalf },
          { x: n.x * sLift - u.x * stickerHalf + v.x * stickerHalf, y: n.y * sLift - u.y * stickerHalf + v.y * stickerHalf, z: n.z * sLift - u.z * stickerHalf + v.z * stickerHalf }
        ]
        const projectedSticker = sLocal.map((pt) => projectPoint(transformWorld(pt)))
        quads.push({
          points: projectedSticker.map((p) => [p.sx, p.sy]),
          fill: shadeHex(faceHexMap[stickerColor], shadeFactor),
          stroke: 'rgba(15, 23, 42, 0.32)',
          strokeWidth: 0.75,
          depth: bodyDepth + 0.015,
          isSticker: true
        })
      }
    }
  }

  // Painter's algorithm: draw farthest quads first (lowest camera Z -> highest camera Z)
  quads.sort((a, b) => a.depth - b.depth)
  return quads
}

function getSliceOffsetForMove(token: string, size: 2 | 3): number {
  const base = token[0]
  const hi = size === 2 ? 0.52 : 1.02
  switch (base) {
    case 'R':
    case 'U':
    case 'F':
      return hi
    case 'L':
    case 'D':
    case 'B':
      return -hi
    case 'r':
    case 'u':
    case 'f':
      return 0.5
    case 'l':
    case 'd':
    case 'b':
      return -0.5
    default:
      return 0
  }
}

/**
 * Project 3D curved directional turn arrows orbiting outside the rotating slice
 * on the camera-facing side, pointing in the exact WCA rotation direction.
 */
export function projectMoveArrows3D(token: string, opts: ProjectOptions): ProjectedArrow3D[] {
  const spec = parseMoveFor3D(token, opts.size)
  if (!spec) return []

  const { size, width, height, yaw, pitch, roll = 0, rotationQuat, zoom, activeMove } = opts
  const cameraDist = size === 2 ? 6.4 : 8.2
  const baseScale = Math.min(width, height) * (size === 2 ? 1.55 : 1.38) * Math.max(0.5, Math.min(2.2, zoom))
  const cx = width / 2
  const cy = height / 2

  const axisVec: Vec3 =
    spec.axis === 'x' ? { x: 1, y: 0, z: 0 } : spec.axis === 'y' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 }

  // Right-handed orthogonal pair where increasing alpha rotates by +alpha around +axisVec
  const b1: Vec3 =
    spec.axis === 'x' ? { x: 0, y: 1, z: 0 } : spec.axis === 'y' ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }
  const b2: Vec3 =
    spec.axis === 'x' ? { x: 0, y: 0, z: 1 } : spec.axis === 'y' ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }

  const sliceOffset = getSliceOffsetForMove(token, size)
  const radius = size === 2 ? 1.48 : 2.12
  const sign = spec.angle >= 0 ? 1 : -1
  const isDouble = Math.abs(spec.quarterTurns) >= 2
  const animShift = activeMove ? spec.angle * easeInOutCubic(activeMove.progress) * 0.25 : 0

  const pointOnRing = (alpha: number): Vec3 => {
    const ca = Math.cos(alpha)
    const sa = Math.sin(alpha)
    return {
      x: axisVec.x * sliceOffset + radius * (ca * b1.x + sa * b2.x),
      y: axisVec.y * sliceOffset + radius * (ca * b1.y + sa * b2.y),
      z: axisVec.z * sliceOffset + radius * (ca * b1.z + sa * b2.z)
    }
  }

  const projectWorld = (w: Vec3): { sx: number; sy: number; z: number } => {
    const cam = applyCameraRotation(w, yaw, pitch, roll, rotationQuat)
    const denom = Math.max(1.2, cameraDist - cam.z)
    const f = baseScale / denom
    return { sx: cx + cam.x * f, sy: cy - cam.y * f, z: cam.z }
  }

  // Pick the most camera-facing angle on the ring so the arrow is always unobscured
  let bestAlpha = 0
  let bestDepth = -Infinity
  const probeCount = 24
  for (let i = 0; i < probeCount; i++) {
    const alpha = (i / probeCount) * Math.PI * 2
    const cam = applyCameraRotation(pointOnRing(alpha), yaw, pitch, roll, rotationQuat)
    if (cam.z > bestDepth) {
      bestDepth = cam.z
      bestAlpha = alpha
    }
  }

  const span = isDouble ? 1.18 : 0.92
  const steps = 14
  const startAlpha = bestAlpha - (sign * span) / 2 + animShift
  const endAlpha = bestAlpha + (sign * span) / 2 + animShift

  const pts: Array<[number, number]> = []
  let depthSum = 0
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const alpha = startAlpha + (endAlpha - startAlpha) * t
    const p = projectWorld(pointOnRing(alpha))
    pts.push([p.sx, p.sy])
    depthSum += p.z
  }

  const tip = pts[pts.length - 1]
  const prev = pts[pts.length - 2]
  const tx = tip[0] - prev[0]
  const ty = tip[1] - prev[1]
  const tLen = Math.hypot(tx, ty) || 1
  const ux = tx / tLen
  const uy = ty / tLen
  const px = -uy
  const py = ux
  const headLen = Math.max(10, Math.min(18, Math.min(width, height) * 0.048 * zoom))
  const headHalfW = headLen * 0.62

  const head: Array<[number, number]> = [
    [tip[0] + ux * 3, tip[1] + uy * 3],
    [tip[0] - ux * headLen + px * headHalfW, tip[1] - uy * headLen + py * headHalfW],
    [tip[0] - ux * headLen - px * headHalfW, tip[1] - uy * headLen - py * headHalfW]
  ]

  const mid = pts[Math.floor(pts.length / 2)]
  return [
    {
      points: pts,
      head,
      labelPos: [mid[0], mid[1] - 12],
      isDouble,
      depth: depthSum / pts.length
    }
  ]
}

/**
 * Checks whether the current camera orientation matches the canonical algorithm starting view.
 */
export function isReferenceOrientationAligned(
  yaw: number,
  pitch: number,
  defaultYaw: number,
  defaultPitch: number,
  tolerance = 0.06
): boolean {
  let deltaYaw = (yaw - defaultYaw) % (Math.PI * 2)
  if (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2
  if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2
  return Math.abs(deltaYaw) <= tolerance && Math.abs(pitch - defaultPitch) <= tolerance
}

/**
 * Checks whether a quaternion camera orientation matches the canonical algorithm starting view.
 */
export function isQuatOrientationAligned(current: Quat, target: Quat, toleranceRad = 0.06): boolean {
  return quatAngleBetween(current, target) <= toleranceRad
}

/**
 * Projects a fixed world-space reference plane anchored to the canonical algorithm orientation
 * so users never lose Step 1's direction even after 360° tumbling the 3D cube freely.
 */
export function projectReferencePlane3D(opts: ProjectOptions): ProjectedReferencePlane3D {
  const { size, width, height, yaw, pitch, roll = 0, rotationQuat, colorPalette, zoom } = opts
  const cameraDist = size === 2 ? 6.4 : 8.2
  const baseScale = Math.min(width, height) * (size === 2 ? 1.55 : 1.38) * Math.max(0.5, Math.min(2.2, zoom))
  const cx = width / 2
  const cy = height / 2
  const ext = size === 2 ? 0.99 : 1.49

  const projectWorld = (w: Vec3): { sx: number; sy: number; z: number } => {
    const cam = applyCameraRotation(w, yaw, pitch, roll, rotationQuat)
    const denom = Math.max(1.2, cameraDist - cam.z)
    const f = baseScale / denom
    return { sx: cx + cam.x * f, sy: cy - cam.y * f, z: cam.z }
  }

  const isDirFacingCamera = (normal: Vec3, anchor: Vec3): boolean => {
    const nCam = applyCameraRotation(normal, yaw, pitch, roll, rotationQuat)
    const pCam = applyCameraRotation(anchor, yaw, pitch, roll, rotationQuat)
    const viewVec = { x: -pCam.x, y: -pCam.y, z: cameraDist - pCam.z }
    return nCam.x * viewVec.x + nCam.y * viewVec.y + nCam.z * viewVec.z > 0
  }

  // 1. Canonical Front (+Z) reference viewfinder frame hovering cleanly outside the Front face
  const frameZ = ext + 0.14
  const frameHalf = ext + 0.08
  const frontCornersWorld: Vec3[] = [
    { x: -frameHalf, y: frameHalf, z: frameZ },
    { x: frameHalf, y: frameHalf, z: frameZ },
    { x: frameHalf, y: -frameHalf, z: frameZ },
    { x: -frameHalf, y: -frameHalf, z: frameZ }
  ]
  const frontProjected = frontCornersWorld.map(projectWorld)
  const frontCenterCam = applyCameraRotation({ x: 0, y: 0, z: frameZ }, yaw, pitch, roll, rotationQuat)
  const frontFacing = isDirFacingCamera({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: frameZ })

  // 2. Grounded reference platform beneath the cube with a forward (+Z) direction arrow
  const floorY = -ext - 0.34
  const plateHalf = ext + 0.16
  const floorPlateQuad: Array<[number, number]> = [
    { x: -plateHalf, y: floorY, z: -plateHalf },
    { x: plateHalf, y: floorY, z: -plateHalf },
    { x: plateHalf, y: floorY, z: plateHalf },
    { x: -plateHalf, y: floorY, z: plateHalf }
  ].map((p) => {
    const pr = projectWorld(p)
    return [pr.sx, pr.sy]
  })

  const ptrBaseZ = plateHalf + 0.06
  const ptrTipZ = plateHalf + (size === 2 ? 0.56 : 0.68)
  const ptrHalfW = size === 2 ? 0.34 : 0.44
  const floorPointer: Array<[number, number]> = [
    { x: 0, y: floorY, z: ptrTipZ },
    { x: -ptrHalfW, y: floorY, z: ptrBaseZ },
    { x: ptrHalfW, y: floorY, z: ptrBaseZ }
  ].map((p) => {
    const pr = projectWorld(p)
    return [pr.sx, pr.sy]
  })

  const labelPr = projectWorld({ x: 0, y: floorY, z: ptrTipZ + 0.32 })

  // 3. World-space 3D reference badges for F (正面), U (顶面), R (右面) placed cleanly outside stickers
  const outOffset = ext + (size === 2 ? 0.68 : 0.86)
  const fHex = colorPalette?.faceBadgeHex.F ?? FACE_HEX.F
  const uHex = colorPalette?.faceBadgeHex.U ?? '#CA8A04'
  const rHex = colorPalette?.faceBadgeHex.R ?? FACE_HEX.R
  const fLabel = colorPalette ? `F ${colorPalette.faceLabelsZh.F}` : 'F 正面'
  const uLabel = colorPalette ? `U ${colorPalette.faceLabelsZh.U}` : 'U 顶面'
  const rLabel = colorPalette ? `R ${colorPalette.faceLabelsZh.R}` : 'R 右面'
  const badgeDefs: Array<{ face: 'F' | 'U' | 'R'; label: string; hex: string; pos: Vec3; normal: Vec3 }> = [
    {
      face: 'F',
      label: fLabel,
      hex: fHex,
      pos: { x: -ext * 0.42, y: -ext * 0.55, z: outOffset },
      normal: { x: 0, y: 0, z: 1 }
    },
    { face: 'U', label: uLabel, hex: uHex, pos: { x: 0, y: outOffset, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
    { face: 'R', label: rLabel, hex: rHex, pos: { x: outOffset, y: 0, z: 0 }, normal: { x: 1, y: 0, z: 0 } }
  ]

  const faceBadges: ProjectedReferenceBadge3D[] = badgeDefs.map((b) => {
    const pr = projectWorld(b.pos)
    return {
      face: b.face,
      label: b.label,
      hex: b.hex,
      x: pr.sx,
      y: pr.sy,
      depth: pr.z,
      frontFacing: isDirFacingCamera(b.normal, b.pos)
    }
  })

  return {
    frontFrameQuad: frontProjected.map((p) => [p.sx, p.sy]),
    frontFacing,
    frontDepth: frontCenterCam.z,
    floorPlateQuad,
    floorPointer,
    floorLabelPos: [labelPr.sx, labelPr.sy],
    faceBadges
  }
}
