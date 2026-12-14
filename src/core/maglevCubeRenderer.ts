import { parseMoveFor3D, type Cubie3D, type FaceDirKey, type ProjectOptions, type Vec3 } from '@/core/cube3dEngine'
import { FACE_HEX, type FaceColor } from '@/core/cubeSimulator'
import { isStickerVisibleInStage, type CubeStageMask } from '@/core/cubeStageMask'
import { quatRotateVec3, type Quat } from '@/core/quaternion3d'

export type MaglevViewMode = 'solid' | 'xray'
export type MaglevFocusKind = 'none' | 'oll' | 'll' | 'f2l'

export interface MaglevRenderOptions extends ProjectOptions {
  /** 'solid' = flagship stickerless UV MagLev exterior (internal mechanics visible on turns & Florian holes); 'xray' = crystal translucent outer shells revealing full live Ball-Core + Dual MagLev Rings + 8 Corner Struts */
  viewMode?: MaglevViewMode
  /** True cubie-identity stage mask: hides irrelevant pieces/stickers as matte dark-slate gray plastic */
  stageMask?: CubeStageMask
  /** Optional recognition spotlight mask (legacy fallback when stageMask is not set) */
  focusKind?: MaglevFocusKind
  isDark?: boolean
}

interface Vec2 {
  x: number
  y: number
}

interface DrawItem {
  depth: number
  draw: (ctx: CanvasRenderingContext2D) => void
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

const ALL_DIRS: FaceDirKey[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz']

// Strict WCA BOY RGB bases for UV-coated stickerless flagship speedcubes
const WCA_UV_RGB: Record<FaceColor, readonly [number, number, number]> = {
  U: [250, 204, 21], // #FACC15 Yellow
  D: [248, 250, 252], // #F8FAFC White
  F: [34, 197, 94], // #22C55E Green
  B: [59, 130, 246], // #3B82F6 Blue
  R: [249, 115, 22], // #F97316 Orange (right of Green)
  L: [239, 68, 68] // #EF4444 Red (left of Green)
}

// Natural primary POM plastic internal color (like GAN / WeiLong WRM Primary MagLev!)
const PRIMARY_PLASTIC_RGB: readonly [number, number, number] = [235, 229, 216]
// Matte dark-slate neutral plastic for stage-masked irrelevant cubies (high contrast vs White & all 6 WCA colors)
const MASKED_SLATE_DARK_RGB: readonly [number, number, number] = [74, 85, 104]
const MASKED_SLATE_LIGHT_RGB: readonly [number, number, number] = [100, 114, 134]

// 3-point flagship studio lighting rig
function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1
  return { x: v.x / len, y: v.y / len, z: v.z / len }
}
function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}
function scale3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s }
}
function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

const KEY_LIGHT = norm3({ x: -0.42, y: 0.76, z: 0.65 })
const FILL_LIGHT = norm3({ x: 0.65, y: -0.25, z: 0.55 })
const HALF_KEY = norm3(add3(KEY_LIGHT, { x: 0, y: 0, z: 1 }))

function rotateVec3(v: Vec3, axis: 'x' | 'y' | 'z', angle: number): Vec3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  if (axis === 'x') return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c }
  if (axis === 'y') return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z }
}

function applyCameraRotation(v: Vec3, yaw: number, pitch: number, roll = 0, rotationQuat?: Quat): Vec3 {
  if (rotationQuat) {
    return quatRotateVec3(rotationQuat, v)
  }
  const ry = rotateVec3(v, 'y', yaw)
  const rx = rotateVec3(ry, 'x', pitch)
  return roll !== 0 ? rotateVec3(rx, 'z', roll) : rx
}

function shouldMuteStickerForFocus(
  cubie: Cubie3D,
  stickerColor: FaceColor,
  size: 2 | 3,
  focusKind: MaglevFocusKind
): boolean {
  if (focusKind === 'none') return false
  const topY = size === 2 ? 0.45 : 0.9
  if (focusKind === 'oll') {
    // Highlight only Top (U) orientation color so shape recognition is instant under any bottom color
    return stickerColor !== 'U'
  }
  if (focusKind === 'll') {
    // Keep Last Layer cubies vivid; softly mute solved F2L/bottom layers
    return cubie.y < topY
  }
  if (focusKind === 'f2l') {
    // Keep Bottom (D) + Front-Right target slot colors vivid; softly mute U-face yellow/top & opposite solved pieces
    if (stickerColor === 'U') return true
    if (cubie.y < topY && (cubie.x < 0 || cubie.z < 0)) return true
    return false
  }
  return false
}

function blendRgbTowardSlate(
  rgb: readonly [number, number, number],
  amount: number,
  isDark: boolean
): readonly [number, number, number] {
  const slate = isDark ? [68, 78, 96] : [148, 160, 178]
  const k = Math.max(0, Math.min(1, amount))
  return [
    Math.round(rgb[0] * (1 - k) + slate[0] * k),
    Math.round(rgb[1] * (1 - k) + slate[1] * k),
    Math.round(rgb[2] * (1 - k) + slate[2] * k)
  ]
}

/** Smooth MagLev magnetic auto-alignment snap curve (brisk turn + subtle magnetic detent lock at end) */
export function easeMaglevSnap(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  if (x < 0.78) {
    const u = x / 0.78
    return 0.92 * (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)
  }
  const u = (x - 0.78) / 0.22
  return 0.92 + 0.08 * (1 - Math.pow(1 - u, 3))
}

function shadeRgb(
  rgb: readonly [number, number, number],
  normalCam: Vec3,
  options?: { uvGloss?: boolean; alpha?: number }
): { fill: string; spec: number } {
  const n = norm3(normalCam)
  const diffKey = Math.max(0, dot3(n, KEY_LIGHT))
  const diffFill = Math.max(0, dot3(n, FILL_LIGHT))
  const spec = options?.uvGloss ? Math.pow(Math.max(0, dot3(n, HALF_KEY)), 26) : 0
  const shade = 0.64 + diffKey * 0.34 + diffFill * 0.1
  const specLift = spec * 115
  const r = Math.min(255, Math.max(0, Math.round(rgb[0] * shade + specLift)))
  const g = Math.min(255, Math.max(0, Math.round(rgb[1] * shade + specLift)))
  const b = Math.min(255, Math.max(0, Math.round(rgb[2] * shade + specLift)))
  const fill =
    options?.alpha !== undefined && options.alpha < 1
      ? `rgba(${r},${g},${b},${options.alpha.toFixed(3)})`
      : `rgb(${r},${g},${b})`
  return { fill, spec }
}

/**
 * Draw a 4-point projected polygon with independent per-corner fractional rounding
 * so flagship Florian inner corners (pointing toward center cap) round smoothly!
 */
function traceRoundedQuad(ctx: CanvasRenderingContext2D, pts: Vec2[], cornerFracs: [number, number, number, number]): void {
  if (pts.length !== 4) return
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4]
    const curr = pts[i]
    const next = pts[(i + 1) % 4]
    const f = Math.max(0.04, Math.min(0.42, cornerFracs[i]))
    const pInX = curr.x + (prev.x - curr.x) * f
    const pInY = curr.y + (prev.y - curr.y) * f
    const pOutX = curr.x + (next.x - curr.x) * f
    const pOutY = curr.y + (next.y - curr.y) * f
    if (i === 0) {
      ctx.moveTo(pInX, pInY)
    } else {
      ctx.lineTo(pInX, pInY)
    }
    ctx.quadraticCurveTo(curr.x, curr.y, pOutX, pOutY)
  }
  ctx.closePath()
}

/**
 * Compute authentic flagship Florian rounding per corner of a cubie's exterior face.
 * Corners closest to the face center (0,0 on the u,v plane) receive larger Florian corner-cutting radii!
 */
function computeFlorianCornerFracs(cubie: Cubie3D, dir: FaceDirKey, size: 2 | 3): [number, number, number, number] {
  const { u, v } = FACE_BASIS[dir]
  const uCoord = cubie.x * u.x + cubie.y * u.y + cubie.z * u.z
  const vCoord = cubie.x * v.x + cubie.y * v.y + cubie.z * v.z

  if (size === 2) {
    // Inner corner pointing toward (0,0) gets stronger Florian bevel
    const signs: Array<[number, number]> = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1]
    ]
    return signs.map(([su, sv]) => {
      const towardCenter = su * Math.sign(uCoord) < 0 && sv * Math.sign(vCoord) < 0
      return towardCenter ? 0.24 : 0.14
    }) as [number, number, number, number]
  }

  // 3x3 Center cap: all 4 corners generously rounded like a modern flagship center cap
  if (Math.abs(uCoord) < 0.1 && Math.abs(vCoord) < 0.1) {
    return [0.25, 0.25, 0.25, 0.25]
  }

  // 3x3 Edge or Corner: corners pointing toward the center cap get deep Florian rounding!
  const signs: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ]
  return signs.map(([su, sv]) => {
    const nextU = uCoord + su * 0.45
    const nextV = vCoord + sv * 0.45
    const distToFaceCenter = Math.hypot(nextU, nextV)
    if (distToFaceCenter < 0.82) return 0.3 // Deep Florian corner-cutting cutout!
    if (distToFaceCenter < 1.25) return 0.17
    return 0.12 // Crisp outer ergonomic bevel
  }) as [number, number, number, number]
}

/** Structural summary for tests & UI badges */
export function inspectMaglevStructure(size: 2 | 3): {
  ballCoreAxes: number
  opposingMaglevRings: number
  cornerMagneticStruts: number
  edgeMagnetPairs: number
} {
  return {
    ballCoreAxes: 6,
    opposingMaglevRings: 12, // 2 opposing repulsion rings (N/S) per axis × 6 axes
    cornerMagneticStruts: 8, // 8 corners anchored to spherical ball-core
    edgeMagnetPairs: size === 3 ? 24 : 12
  }
}

/**
 * Render a physically grounded Flagship Primary-Internal Stickerless UV MagLev 3D Cube:
 * - Rounded stickerless UV-coated outer caps with authentic Florian inner-corner cutouts
 * - Natural primary POM plastic internal chassis with subtle honeycomb anti-stick grooves
 * - Embedded neodymium edge/corner positioning magnet capsules visible on turns & X-ray
 * - True 3D 6-axis Ball-Core spider + 6× Dual Opposing MagLev Repulsion Rings + 8 Corner-to-Core Magnetic Struts
 */
export function drawMaglevCube3D(ctx: CanvasRenderingContext2D, cubies: Cubie3D[], opts: MaglevRenderOptions): void {
  const {
    size,
    width,
    height,
    yaw,
    pitch,
    roll = 0,
    rotationQuat,
    colorPalette,
    zoom,
    activeMove,
    viewMode = 'solid',
    stageMask = 'full',
    focusKind = 'none',
    isDark = false
  } = opts
  const faceRgbMap = colorPalette?.faceRgb ?? WCA_UV_RGB
  const faceHexMap = colorPalette?.faceHex ?? FACE_HEX
  const spec = activeMove ? parseMoveFor3D(activeMove.token, size) : null
  const animAngle = spec && activeMove ? spec.angle * easeMaglevSnap(activeMove.progress) : 0
  const isTurning = Boolean(spec && Math.abs(animAngle) > 0.001)
  const isXray = viewMode === 'xray'

  const cameraDist = size === 2 ? 6.4 : 8.2
  const baseScale = Math.min(width, height) * (size === 2 ? 1.55 : 1.38) * Math.max(0.5, Math.min(2.2, zoom))
  const cx = width / 2
  const cy = height / 2
  const half = 0.486
  const uvHalf = 0.462

  const projectPoint = (camP: Vec3): { sx: number; sy: number; z: number; scale: number } => {
    const denom = Math.max(1.2, cameraDist - camP.z)
    const f = baseScale / denom
    return {
      sx: cx + camP.x * f,
      sy: cy - camP.y * f,
      z: camP.z,
      scale: f
    }
  }

  const items: DrawItem[] = []

  // ===== 1. INTERNAL MAGLEV BALL-CORE + 6× DUAL OPPOSING REPULSION RINGS + 8 CORNER STRUTS =====
  const coreVisibility = isXray ? 1.0 : isTurning ? 0.96 : 0.72
  const coreCenterCam = applyCameraRotation({ x: 0, y: 0, z: 0 }, yaw, pitch, roll, rotationQuat)
  const coreCenter2D = projectPoint(coreCenterCam)
  const coreRadiusWorld = size === 3 ? 0.46 : 0.34

  // Central Spherical Ball-Core Hub (球心轴)
  items.push({
    depth: coreCenterCam.z,
    draw: (c) => {
      const rPx = Math.max(4, coreRadiusWorld * coreCenter2D.scale)
      c.save()
      c.globalAlpha = coreVisibility
      const grad = c.createRadialGradient(
        coreCenter2D.sx - rPx * 0.32,
        coreCenter2D.sy - rPx * 0.32,
        rPx * 0.08,
        coreCenter2D.sx,
        coreCenter2D.sy,
        rPx
      )
      grad.addColorStop(0, '#FFFFFF')
      grad.addColorStop(0.35, '#EAE4D7')
      grad.addColorStop(0.75, '#B8AFA0')
      grad.addColorStop(1, '#64748B')
      c.fillStyle = grad
      c.beginPath()
      c.arc(coreCenter2D.sx, coreCenter2D.sy, rPx, 0, Math.PI * 2)
      c.fill()
      c.strokeStyle = isXray ? 'rgba(56, 189, 248, 0.72)' : 'rgba(71, 85, 105, 0.55)'
      c.lineWidth = isXray ? 1.4 : 0.9
      c.stroke()
      c.restore()
    }
  })

  // 6 Axis Center Stalks + Dual Opposing MagLev Repulsion Rings (双斥力磁悬浮环)
  const stalkLen = size === 3 ? 1.12 : 0.72
  const ringInnerDist = size === 3 ? 0.64 : 0.44
  const ringOuterDist = size === 3 ? 0.84 : 0.58
  const ringRadius = size === 3 ? 0.25 : 0.19

  for (const dir of ALL_DIRS) {
    const axisNormal = FACE_NORMALS[dir]
    const { u, v } = FACE_BASIS[dir]
    // Rotate center stalk with its face if that face is currently turning
    const fakeCenterCubie: Cubie3D = {
      id: `core-${dir}`,
      x: axisNormal.x * (size === 3 ? 1 : 0.5),
      y: axisNormal.y * (size === 3 ? 1 : 0.5),
      z: axisNormal.z * (size === 3 ? 1 : 0.5),
      stickers: {}
    }
    const stalkMoving = Boolean(spec && spec.match(fakeCenterCubie, size) && isTurning)
    const xformStalk = (pt: Vec3): Vec3 => {
      const moved = stalkMoving && spec ? rotateVec3(pt, spec.axis, animAngle) : pt
      return applyCameraRotation(moved, yaw, pitch, roll, rotationQuat)
    }

    const basePtCam = xformStalk(scale3(axisNormal, coreRadiusWorld * 0.7))
    const tipPtCam = xformStalk(scale3(axisNormal, stalkLen))
    const base2D = projectPoint(basePtCam)
    const tip2D = projectPoint(tipPtCam)

    // Metallic titanium center stalk screw/rod
    items.push({
      depth: (basePtCam.z + tipPtCam.z) * 0.5,
      draw: (c) => {
        c.save()
        c.globalAlpha = coreVisibility
        c.strokeStyle = '#94A3B8'
        c.lineWidth = Math.max(2, (size === 3 ? 0.1 : 0.08) * base2D.scale)
        c.lineCap = 'round'
        c.beginPath()
        c.moveTo(base2D.sx, base2D.sy)
        c.lineTo(tip2D.sx, tip2D.sy)
        c.stroke()
        c.strokeStyle = '#F8FAFC'
        c.lineWidth = Math.max(1, c.lineWidth * 0.35)
        c.stroke()
        c.restore()
      }
    })

    // Draw Dual Opposing Coaxial MagLev Rings (Blue North Fixed Ring + Crimson South Floating Ring!)
    const ringSpecs = [
      { dist: ringInnerDist, stroke: '#2563EB', innerGlow: 'rgba(59, 130, 246, 0.25)' },
      { dist: ringOuterDist, stroke: '#EF4444', innerGlow: 'rgba(239, 68, 68, 0.25)' }
    ]
    const ringSteps = 16
    for (const rSpec of ringSpecs) {
      const ringPts: Vec2[] = []
      let zSum = 0
      for (let k = 0; k < ringSteps; k++) {
        const ang = (k / ringSteps) * Math.PI * 2
        const localPt = add3(
          scale3(axisNormal, rSpec.dist),
          add3(scale3(u, Math.cos(ang) * ringRadius), scale3(v, Math.sin(ang) * ringRadius))
        )
        const cam = xformStalk(localPt)
        const p2 = projectPoint(cam)
        ringPts.push({ x: p2.sx, y: p2.sy })
        zSum += cam.z
      }
      const avgZ = zSum / ringSteps
      items.push({
        depth: avgZ + 0.005,
        draw: (c) => {
          c.save()
          c.globalAlpha = coreVisibility
          c.beginPath()
          c.moveTo(ringPts[0].x, ringPts[0].y)
          for (let k = 1; k < ringPts.length; k++) c.lineTo(ringPts[k].x, ringPts[k].y)
          c.closePath()
          c.fillStyle = rSpec.innerGlow
          c.fill()
          c.strokeStyle = rSpec.stroke
          c.lineWidth = isXray ? 2.4 : 1.7
          c.stroke()
          // Subtle metallic chrome rim glint on ring magnet
          c.strokeStyle = 'rgba(248, 250, 252, 0.55)'
          c.lineWidth = 0.7
          c.stroke()
          c.restore()
        }
      })
    }

    // Subtle Cyan Magnetic Levitation Air-Gap Glow between opposing rings in X-ray mode
    if (isXray) {
      const midGapCam = xformStalk(scale3(axisNormal, (ringInnerDist + ringOuterDist) * 0.5))
      const mid2D = projectPoint(midGapCam)
      items.push({
        depth: midGapCam.z + 0.01,
        draw: (c) => {
          const rPx = Math.max(3, 0.16 * mid2D.scale)
          c.save()
          const g = c.createRadialGradient(mid2D.sx, mid2D.sy, 0.5, mid2D.sx, mid2D.sy, rPx)
          g.addColorStop(0, 'rgba(56, 189, 248, 0.78)')
          g.addColorStop(1, 'rgba(56, 189, 248, 0)')
          c.fillStyle = g
          c.beginPath()
          c.arc(mid2D.sx, mid2D.sy, rPx, 0, Math.PI * 2)
          c.fill()
          c.restore()
        }
      })
    }
  }

  // 8 Corner-to-Core Magnetic Struts & Golden Ball-Core Magnet Nodes (角块轴磁支柱)
  const cornerSigns = [-1, 1] as const
  const cornerCoord = size === 3 ? 1 : 0.5
  for (const sx of cornerSigns) {
    for (const sy of cornerSigns) {
      for (const sz of cornerSigns) {
        const fakeCorner: Cubie3D = {
          id: `strut-${sx}${sy}${sz}`,
          x: sx * cornerCoord,
          y: sy * cornerCoord,
          z: sz * cornerCoord,
          stickers: {}
        }
        const strutMoving = Boolean(spec && spec.match(fakeCorner, size) && isTurning)
        const dirUnit = norm3({ x: sx, y: sy, z: sz })
        const innerAnchor = scale3(dirUnit, coreRadiusWorld + 0.08)
        const outerFoot = scale3(dirUnit, size === 3 ? 1.18 : 0.74)

        const xformStrut = (pt: Vec3): Vec3 => {
          const moved = strutMoving && spec ? rotateVec3(pt, spec.axis, animAngle) : pt
          return applyCameraRotation(moved, yaw, pitch, roll, rotationQuat)
        }

        const cIn = xformStrut(innerAnchor)
        const cOut = xformStrut(outerFoot)
        const pIn = projectPoint(cIn)
        const pOut = projectPoint(cOut)

        items.push({
          depth: (cIn.z + cOut.z) * 0.5,
          draw: (c) => {
            c.save()
            c.globalAlpha = isXray ? 0.95 : coreVisibility * 0.85
            // Primary-plastic anti-pop torpedo leg
            c.strokeStyle = isXray ? '#CBD5E1' : '#DDD6C7'
            c.lineWidth = Math.max(1.5, (size === 3 ? 0.065 : 0.055) * pIn.scale)
            c.lineCap = 'round'
            c.beginPath()
            c.moveTo(pOut.sx, pOut.sy)
            c.lineTo(pIn.sx, pIn.sy)
            c.stroke()

            // Golden Neodymium Corner-Core Positioning Magnet Capsule!
            const capR = Math.max(2.2, (size === 3 ? 0.095 : 0.075) * pIn.scale)
            c.fillStyle = '#F59E0B'
            c.strokeStyle = '#FEF3C7'
            c.lineWidth = 0.85
            c.beginPath()
            c.arc(pIn.sx, pIn.sy, capR, 0, Math.PI * 2)
            c.fill()
            c.stroke()
            c.restore()
          }
        })
      }
    }
  }

  // ===== 2. CUBIES: PRIMARY-PLASTIC INTERNAL CHASSIS + STICKERLESS UV FLORIAN CAPS =====
  for (const cubie of cubies) {
    const isMoving = Boolean(spec && spec.match(cubie, size) && isTurning)
    const transformWorld = (local: Vec3): Vec3 => {
      const world = { x: cubie.x + local.x, y: cubie.y + local.y, z: cubie.z + local.z }
      const moved = isMoving && spec ? rotateVec3(world, spec.axis, animAngle) : world
      return applyCameraRotation(moved, yaw, pitch, roll, rotationQuat)
    }
    const transformNormal = (n: Vec3): Vec3 => {
      const moved = isMoving && spec ? rotateVec3(n, spec.axis, animAngle) : n
      return applyCameraRotation(moved, yaw, pitch, roll, rotationQuat)
    }

    const isCornerOrEdge =
      size === 2 || Math.abs(cubie.x) + Math.abs(cubie.y) + Math.abs(cubie.z) >= 2

    for (const dir of ALL_DIRS) {
      const n = FACE_NORMALS[dir]
      const normalCam = transformNormal(n)
      const faceCenterCam = transformWorld(scale3(n, half))
      const viewVec = { x: -faceCenterCam.x, y: -faceCenterCam.y, z: cameraDist - faceCenterCam.z }
      if (dot3(normalCam, viewVec) <= 0) continue

      const { u, v } = FACE_BASIS[dir]
      const stickerColor = cubie.stickers[dir]

      const bodyCorners = [
        add3(scale3(n, half), add3(scale3(u, -half), scale3(v, -half))),
        add3(scale3(n, half), add3(scale3(u, half), scale3(v, -half))),
        add3(scale3(n, half), add3(scale3(u, half), scale3(v, half))),
        add3(scale3(n, half), add3(scale3(u, -half), scale3(v, half)))
      ].map((pt) => projectPoint(transformWorld(pt)))

      const bodyDepth = (bodyCorners[0].z + bodyCorners[1].z + bodyCorners[2].z + bodyCorners[3].z) / 4
      const bodyPts: Vec2[] = bodyCorners.map((p) => ({ x: p.sx, y: p.sy }))

      // Case A: Internal Cut Face (no exterior color -> Primary POM Plastic + Honeycomb Texture + Edge Magnet Capsules!)
      if (!stickerColor) {
        if (isXray) {
          // Keep X-ray crystal clean: faint internal structural contour + visible magnet capsule dots only!
          const showMagnet = isCornerOrEdge
          const magPt = showMagnet ? projectPoint(transformWorld(scale3(n, half + 0.004))) : null
          items.push({
            depth: bodyDepth,
            draw: (c) => {
              c.save()
              c.strokeStyle = isDark ? 'rgba(203, 213, 225, 0.1)' : 'rgba(100, 116, 139, 0.12)'
              c.lineWidth = 0.6
              traceRoundedQuad(c, bodyPts, [0.1, 0.1, 0.1, 0.1])
              c.stroke()
              if (magPt) {
                c.fillStyle = 'rgba(56, 189, 248, 0.52)'
                c.beginPath()
                c.arc(magPt.sx, magPt.sy, Math.max(1.5, 0.045 * magPt.scale), 0, Math.PI * 2)
                c.fill()
              }
              c.restore()
            }
          })
          continue
        }

        // Solid mode internal face (revealed during turns & Florian corner-cutting cutouts!)
        const primaryShade = shadeRgb(PRIMARY_PLASTIC_RGB, normalCam)
        const hLines: Array<[Vec2, Vec2]> = []
        // Subtle GAN-style honeycomb anti-stick diagonal grooves
        for (const offset of [-0.22, 0, 0.22]) {
          const pA = projectPoint(transformWorld(add3(scale3(n, half + 0.002), add3(scale3(u, -0.34), scale3(v, offset)))))
          const pB = projectPoint(transformWorld(add3(scale3(n, half + 0.002), add3(scale3(u, 0.34), scale3(v, offset)))))
          hLines.push([
            { x: pA.sx, y: pA.sy },
            { x: pB.sx, y: pB.sy }
          ])
        }
        const magPod = isCornerOrEdge
          ? projectPoint(transformWorld(add3(scale3(n, half + 0.005), add3(scale3(u, 0.22), scale3(v, 0.22)))))
          : null

        items.push({
          depth: bodyDepth,
          draw: (c) => {
            c.save()
            traceRoundedQuad(c, bodyPts, [0.1, 0.1, 0.1, 0.1])
            c.fillStyle = primaryShade.fill
            c.fill()
            c.strokeStyle = 'rgba(120, 113, 108, 0.45)'
            c.lineWidth = 0.85
            c.stroke()

            // Subtle honeycomb friction-reduction lines
            c.strokeStyle = 'rgba(148, 138, 122, 0.36)'
            c.lineWidth = 0.65
            c.beginPath()
            for (const [a, b] of hLines) {
              c.moveTo(a.x, a.y)
              c.lineTo(b.x, b.y)
            }
            c.stroke()

            // Recessed Corner-Edge Neodymium Magnet Capsule (visible when layer rotates!)
            if (magPod) {
              const mr = Math.max(1.8, 0.058 * magPod.scale)
              c.fillStyle = '#38BDF8'
              c.strokeStyle = '#0F172A'
              c.lineWidth = 0.65
              c.beginPath()
              c.arc(magPod.sx, magPod.sy, mr, 0, Math.PI * 2)
              c.fill()
              c.stroke()
            }
            c.restore()
          }
        })
        continue
      }

      // Case B: Exterior Stickerless UV-Coated Face with Florian Rounding!
      const cornerFracs = computeFlorianCornerFracs(cubie, dir, size)
      const uvLift = half + 0.004
      const uvCorners = [
        add3(scale3(n, uvLift), add3(scale3(u, -uvHalf), scale3(v, -uvHalf))),
        add3(scale3(n, uvLift), add3(scale3(u, uvHalf), scale3(v, -uvHalf))),
        add3(scale3(n, uvLift), add3(scale3(u, uvHalf), scale3(v, uvHalf))),
        add3(scale3(n, uvLift), add3(scale3(u, -uvHalf), scale3(v, uvHalf)))
      ].map((pt) => projectPoint(transformWorld(pt)))
      const uvPts: Vec2[] = uvCorners.map((p) => ({ x: p.sx, y: p.sy }))

      // Subtle glossy UV specular highlight ribbon along upper-left bevel
      const sheenLift = half + 0.008
      const sheenCorners = [
        add3(scale3(n, sheenLift), add3(scale3(u, -0.34), scale3(v, 0.16))),
        add3(scale3(n, sheenLift), add3(scale3(u, 0.34), scale3(v, 0.16))),
        add3(scale3(n, sheenLift), add3(scale3(u, 0.3), scale3(v, 0.34))),
        add3(scale3(n, sheenLift), add3(scale3(u, -0.3), scale3(v, 0.34)))
      ].map((pt) => projectPoint(transformWorld(pt)))
      const sheenPts: Vec2[] = sheenCorners.map((p) => ({ x: p.sx, y: p.sy }))

      const isStageMasked = stageMask !== 'full' && !isStickerVisibleInStage(cubie.id, stickerColor, stageMask, size)
      const isMuted = !isXray && !isStageMasked && shouldMuteStickerForFocus(cubie, stickerColor, size, focusKind)
      const baseRgb = isStageMasked
        ? isDark
          ? MASKED_SLATE_DARK_RGB
          : MASKED_SLATE_LIGHT_RGB
        : isMuted
          ? blendRgbTowardSlate(faceRgbMap[stickerColor], 0.72, isDark)
          : faceRgbMap[stickerColor]
      const primaryBaseShade = shadeRgb(PRIMARY_PLASTIC_RGB, normalCam, { alpha: isXray ? 0.1 : 1 })
      const uvShade = shadeRgb(baseRgb, normalCam, {
        uvGloss: !isStageMasked && !isMuted,
        alpha: isXray ? (isStageMasked ? 0.1 : 0.22) : 1
      })
      const rawHex = isStageMasked ? '#64748B' : faceHexMap[stickerColor]
      const isWhiteCap =
        !isStageMasked &&
        (colorPalette?.faceColorId[stickerColor] ?? (stickerColor === 'D' ? 'white' : 'other')) === 'white'

      items.push({
        depth: bodyDepth + 0.012,
        draw: (c) => {
          c.save()
          // Subtle recessed primary-plastic Florian underlay peeking cleanly around rounded corners
          if (!isXray) {
            traceRoundedQuad(c, bodyPts, [0.16, 0.16, 0.16, 0.16])
            c.fillStyle = primaryBaseShade.fill
            c.fill()
            c.strokeStyle = isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(100, 116, 139, 0.36)'
            c.lineWidth = 0.85
            c.stroke()
          }

          // Rounded Flagship Stickerless UV-Coated WCA Cap!
          traceRoundedQuad(c, uvPts, cornerFracs)
          c.fillStyle = uvShade.fill
          c.fill()
          c.strokeStyle = isXray
            ? rawHex
            : isWhiteCap && !isMuted
              ? 'rgba(148, 163, 184, 0.65)'
              : 'rgba(15, 23, 42, 0.28)'
          c.lineWidth = isXray ? 1.15 : 0.8
          c.stroke()

          // Glossy UV Coating Specular Reflection Sheen (suppressed on stage-masked matte gray pieces)
          if (!isXray && !isStageMasked && uvShade.spec > 0.06) {
            traceRoundedQuad(c, sheenPts, [0.22, 0.22, 0.22, 0.22])
            c.fillStyle = `rgba(255, 255, 255, ${Math.min(0.36, 0.08 + uvShade.spec * 0.34).toFixed(3)})`
            c.fill()
          }
          c.restore()
        }
      })
    }
  }

  // Strict back-to-front Z-sorting across outer UV caps, primary internal walls, ball-core, MagLev dual rings, and corner struts!
  items.sort((a, b) => a.depth - b.depth)
  for (const item of items) {
    item.draw(ctx)
  }

  // Crisp subtle hardware legend badge in X-ray mode (positioned cleanly above bottom-left HUD hint / reset banner)
  if (isXray) {
    ctx.save()
    const padX = 8
    const badgeY = Math.max(46, height - 48)
    const label = 'MagLev 球轴 · 双斥力磁环 · 轴磁定位'
    ctx.font = '600 10px "Noto Sans SC", "Inter", system-ui, sans-serif'
    const tw = ctx.measureText(label).width
    const bw = tw + padX * 2 + 26
    ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.84)' : 'rgba(255, 255, 255, 0.9)'
    ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(14, 165, 233, 0.45)'
    ctx.lineWidth = 1
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(10, badgeY - 10, bw, 20, 6)
    else ctx.rect(10, badgeY - 10, bw, 20)
    ctx.fill()
    ctx.stroke()

    // Dual N/S ring dots + gold corner magnet dot
    ctx.fillStyle = '#2563EB'
    ctx.beginPath()
    ctx.arc(19, badgeY, 2.7, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#EF4444'
    ctx.beginPath()
    ctx.arc(26, badgeY, 2.7, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#F59E0B'
    ctx.beginPath()
    ctx.arc(33, badgeY, 2.7, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = isDark ? '#E2E8F0' : '#0F172A'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 40, badgeY + 0.5)
    ctx.restore()
  }
}
