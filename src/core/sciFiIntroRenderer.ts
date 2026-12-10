import { applyMoveToCubies, createSolvedCubies, type Cubie3D, type FaceDirKey, type Vec3 } from '@/core/cube3dEngine'
import { invertMoveToken, type FaceColor } from '@/core/cubeSimulator'

export type SciFiIntroPhase = 'solve' | 'lock' | 'open' | 'reveal' | 'done'

export interface SciFiTimelineState {
  phase: SciFiIntroPhase
  elapsedMs: number
  totalMs: number
  /** Active solve move index 0..3 during 'solve', else -1 */
  moveIndex: number
  /** Local eased progress 0..1 of current solve move */
  moveProgress: number
  /** Orbital camera zoom-in progress 0..1 (far deep space -> hero close-up) */
  approachProgress: number
  /** Quantum seam energy charge 0..1 */
  chargeProgress: number
  /** 6-face mechanical petal opening progress 0..1 */
  openProgress: number
  /** Camera fly-through & fade reveal progress 0..1 */
  revealProgress: number
  /** Normalized overall progress 0..1 */
  overallProgress: number
}

export interface SciFiCameraPose {
  yaw: number
  pitch: number
  roll: number
  distance: number
  floatY: number
}

export interface SatelliteOrbitSpec {
  id: string
  orbitRadius: number
  tiltX: number
  tiltZ: number
  cubeHalf: number
  angularSpeed: number
  initialPhase: number
  spinSpeedX: number
  spinSpeedY: number
  trailRgb: readonly [number, number, number]
}

// Cinematic 3.8s timeline: Far orbital zoom-in + solve -> Lock -> 6-petal box open & moon flyby -> Core reveal
export const SCIFI_INTRO_DURATION_MS = 3800
export const SCIFI_SOLVE_MOVES = ['R', "U'", "F'", 'L'] as const
const MOVE_STEP_MS = 450 // 4 * 450 = 1800ms
const SOLVE_END_MS = SCIFI_SOLVE_MOVES.length * MOVE_STEP_MS // 1800ms
const LOCK_END_MS = 2250 // 450ms quantum lock & charge
const OPEN_END_MS = 3150 // 900ms 6-petal box opening & satellite slingshot

// Strict WCA Western BOY standard RGB values (Yellow U, White D, Green F, Blue B, Orange R, Red L)
export const WCA_SCIFI_RGB: Record<FaceColor, readonly [number, number, number]> = {
  U: [250, 204, 21], // #FACC15 Yellow
  D: [244, 248, 255], // #F8FAFC White
  F: [34, 197, 94], // #22C55E Green
  B: [59, 130, 246], // #3B82F6 Blue
  R: [249, 115, 22], // #F97316 Orange (right of Green)
  L: [239, 68, 68] // #EF4444 Red (left of Green)
}

// 3 inclined planetary orbits for miniature WCA satellite cubes (Earth & Moon system)
export const SATELLITE_ORBITS: readonly SatelliteOrbitSpec[] = [
  {
    id: 'moon-inner',
    orbitRadius: 3.35,
    tiltX: 0.34,
    tiltZ: 0.22,
    cubeHalf: 0.27,
    angularSpeed: 1.42,
    initialPhase: 0.55,
    spinSpeedX: 1.8,
    spinSpeedY: 2.3,
    trailRgb: [56, 189, 248] // Cyan
  },
  {
    id: 'moon-mid',
    orbitRadius: 4.55,
    tiltX: -0.5,
    tiltZ: 0.44,
    cubeHalf: 0.23,
    angularSpeed: -0.96,
    initialPhase: 2.7,
    spinSpeedX: -1.4,
    spinSpeedY: 1.9,
    trailRgb: [244, 114, 182] // Cosmic Magenta-Rose
  },
  {
    id: 'moon-outer',
    orbitRadius: 5.75,
    tiltX: 0.62,
    tiltZ: -0.38,
    cubeHalf: 0.2,
    angularSpeed: 0.72,
    initialPhase: 4.65,
    spinSpeedX: 1.1,
    spinSpeedY: -1.6,
    trailRgb: [250, 204, 21] // Stellar Gold
  }
]

interface Vec2 {
  x: number
  y: number
}

interface StarMote {
  x: number
  y: number
  z: number
  size: number
  twinklePhase: number
  hue: 'cyan' | 'amber' | 'rose' | 'violet' | 'white'
}

interface DrawItem {
  depth: number
  draw: (ctx: CanvasRenderingContext2D) => void
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function easeOutCubic(t: number): number {
  const x = clamp01(t)
  return 1 - Math.pow(1 - x, 3)
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

function easeOutQuart(t: number): number {
  const x = clamp01(t)
  return 1 - Math.pow(1 - x, 4)
}

function easeInOutQuart(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2
}

export function evaluateSciFiTimeline(elapsedMs: number): SciFiTimelineState {
  const t = Math.max(0, elapsedMs)
  const overallProgress = clamp01(t / SCIFI_INTRO_DURATION_MS)
  // Smooth cinematic camera approach from far deep space completes right as solve finishes
  const approachProgress = easeOutQuart(clamp01(t / SOLVE_END_MS))

  if (t < SOLVE_END_MS) {
    const moveIndex = Math.min(SCIFI_SOLVE_MOVES.length - 1, Math.floor(t / MOVE_STEP_MS))
    const localRaw = (t - moveIndex * MOVE_STEP_MS) / MOVE_STEP_MS
    const moveProgress = easeInOutCubic(localRaw)
    return {
      phase: 'solve',
      elapsedMs: t,
      totalMs: SCIFI_INTRO_DURATION_MS,
      moveIndex,
      moveProgress,
      approachProgress,
      chargeProgress: 0,
      openProgress: 0,
      revealProgress: 0,
      overallProgress
    }
  }

  if (t < LOCK_END_MS) {
    const chargeProgress = easeOutCubic((t - SOLVE_END_MS) / (LOCK_END_MS - SOLVE_END_MS))
    return {
      phase: 'lock',
      elapsedMs: t,
      totalMs: SCIFI_INTRO_DURATION_MS,
      moveIndex: -1,
      moveProgress: 1,
      approachProgress: 1,
      chargeProgress,
      openProgress: 0,
      revealProgress: 0,
      overallProgress
    }
  }

  if (t < OPEN_END_MS) {
    const openProgress = easeInOutQuart((t - LOCK_END_MS) / (OPEN_END_MS - LOCK_END_MS))
    return {
      phase: 'open',
      elapsedMs: t,
      totalMs: SCIFI_INTRO_DURATION_MS,
      moveIndex: -1,
      moveProgress: 1,
      approachProgress: 1,
      chargeProgress: 1,
      openProgress,
      revealProgress: 0,
      overallProgress
    }
  }

  if (t < SCIFI_INTRO_DURATION_MS) {
    const revealProgress = easeInOutCubic((t - OPEN_END_MS) / (SCIFI_INTRO_DURATION_MS - OPEN_END_MS))
    return {
      phase: 'reveal',
      elapsedMs: t,
      totalMs: SCIFI_INTRO_DURATION_MS,
      moveIndex: -1,
      moveProgress: 1,
      approachProgress: 1,
      chargeProgress: 1,
      openProgress: 1,
      revealProgress,
      overallProgress
    }
  }

  return {
    phase: 'done',
    elapsedMs: SCIFI_INTRO_DURATION_MS,
    totalMs: SCIFI_INTRO_DURATION_MS,
    moveIndex: -1,
    moveProgress: 1,
    approachProgress: 1,
    chargeProgress: 1,
    openProgress: 1,
    revealProgress: 1,
    overallProgress: 1
  }
}

/** Sweeping orbital camera diving in from distant space into close hero view, then flying through the open box */
export function evaluateSciFiCamera(state: SciFiTimelineState): SciFiCameraPose {
  const tSec = state.elapsedMs / 1000
  const ap = state.approachProgress
  const op = state.openProgress
  const rev = state.revealProgress

  // Sweeping ~115deg spiral orbit while zooming in from distance 19.2 -> 8.2, then pushing to 3.4 during reveal
  const yaw = -2.55 + ap * 1.98 + tSec * 0.24 + op * 0.3
  const pitch = 0.78 - ap * 0.42 - Math.sin(tSec * 0.75) * 0.04 - op * 0.14
  const roll = -0.16 * (1 - ap)
  const distance = 19.2 - ap * 11.0 - op * 0.85 - rev * 4.15
  const floatY = Math.sin(tSec * 1.85) * 0.055 * (1 - rev)

  return { yaw, pitch, roll, distance, floatY }
}

/** Compute satellite mini-cube 3D world position at a given phase offset (supports trail sampling & slingshot) */
export function evaluateSatellitePosition(spec: SatelliteOrbitSpec, state: SciFiTimelineState, phaseDelta = 0): Vec3 {
  const tSec = state.elapsedMs / 1000
  const slingshotAccel = 1 + state.openProgress * 0.75 + state.revealProgress * 1.15
  const radius = spec.orbitRadius * (1 + state.openProgress * 0.52 + state.revealProgress * 1.25)
  const angle = spec.initialPhase + tSec * spec.angularSpeed * slingshotAccel + phaseDelta
  const local: Vec3 = {
    x: Math.cos(angle) * radius,
    y: 0,
    z: Math.sin(angle) * radius
  }
  return rotateAxis(rotateAxis(local, 'x', spec.tiltX), 'z', spec.tiltZ)
}

/** Build the 5 discrete cubie snapshots (0 = scrambled, 4 = 100% solved) */
export function buildIntroSolveStates(): Cubie3D[][] {
  let state = createSolvedCubies(3)
  for (let i = SCIFI_SOLVE_MOVES.length - 1; i >= 0; i--) {
    state = applyMoveToCubies(state, invertMoveToken(SCIFI_SOLVE_MOVES[i]), 3)
  }
  const snapshots: Cubie3D[][] = [state]
  for (const mv of SCIFI_SOLVE_MOVES) {
    state = applyMoveToCubies(state, mv, 3)
    snapshots.push(state)
  }
  return snapshots
}

// ===== 3D Vector Math =====
function add3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}
function scale3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s }
}
function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}
function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  }
}
function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1
  return { x: v.x / len, y: v.y / len, z: v.z / len }
}

function rotateAxis(v: Vec3, axis: 'x' | 'y' | 'z', angle: number): Vec3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  if (axis === 'x') return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c }
  if (axis === 'y') return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c }
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z }
}

function rotateAroundUnitAxis(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const d = dot3(axis, v)
  const cr = cross3(axis, v)
  return {
    x: v.x * c + cr.x * s + axis.x * d * (1 - c),
    y: v.y * c + cr.y * s + axis.y * d * (1 - c),
    z: v.z * c + cr.z * s + axis.z * d * (1 - c)
  }
}

function getMoveAxisSpec(token: string): { axis: 'x' | 'y' | 'z'; angle: number; match: (c: Cubie3D) => boolean } {
  switch (token) {
    case 'R':
      return { axis: 'x', angle: -Math.PI / 2, match: (c) => c.x === 1 }
    case "U'":
      return { axis: 'y', angle: Math.PI / 2, match: (c) => c.y === 1 }
    case "F'":
      return { axis: 'z', angle: Math.PI / 2, match: (c) => c.z === 1 }
    case 'L':
      return { axis: 'x', angle: Math.PI / 2, match: (c) => c.x === -1 }
    default:
      return { axis: 'y', angle: -Math.PI / 2, match: (c) => c.y === 1 }
  }
}

const FACE_BASIS: Record<FaceDirKey, { normal: Vec3; u: Vec3; v: Vec3; faceColor: FaceColor; hingeAxis: Vec3; hingePivot: Vec3 }> = {
  pz: {
    normal: { x: 0, y: 0, z: 1 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 1, z: 0 },
    faceColor: 'F',
    hingeAxis: { x: 1, y: 0, z: 0 },
    hingePivot: { x: 0, y: -1.48, z: 1.48 }
  },
  nz: {
    normal: { x: 0, y: 0, z: -1 },
    u: { x: -1, y: 0, z: 0 },
    v: { x: 0, y: 1, z: 0 },
    faceColor: 'B',
    hingeAxis: { x: -1, y: 0, z: 0 },
    hingePivot: { x: 0, y: -1.48, z: -1.48 }
  },
  px: {
    normal: { x: 1, y: 0, z: 0 },
    u: { x: 0, y: 0, z: -1 },
    v: { x: 0, y: 1, z: 0 },
    faceColor: 'R',
    hingeAxis: { x: 0, y: 0, z: -1 },
    hingePivot: { x: 1.48, y: -1.48, z: 0 }
  },
  nx: {
    normal: { x: -1, y: 0, z: 0 },
    u: { x: 0, y: 0, z: 1 },
    v: { x: 0, y: 1, z: 0 },
    faceColor: 'L',
    hingeAxis: { x: 0, y: 0, z: 1 },
    hingePivot: { x: -1.48, y: -1.48, z: 0 }
  },
  py: {
    normal: { x: 0, y: 1, z: 0 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 0, z: -1 },
    faceColor: 'U',
    hingeAxis: { x: -1, y: 0, z: 0 },
    hingePivot: { x: 0, y: 1.48, z: -1.48 }
  },
  ny: {
    normal: { x: 0, y: -1, z: 0 },
    u: { x: 1, y: 0, z: 0 },
    v: { x: 0, y: 0, z: 1 },
    faceColor: 'D',
    hingeAxis: { x: 1, y: 0, z: 0 },
    hingePivot: { x: 0, y: -1.48, z: -1.48 }
  }
}

const ALL_FACE_KEYS: FaceDirKey[] = ['pz', 'nz', 'px', 'nx', 'py', 'ny']

// Physical 3-point sci-fi lighting rig in camera space
const KEY_LIGHT_DIR = norm3({ x: -0.48, y: 0.72, z: 0.68 })
const RIM_LIGHT_DIR = norm3({ x: 0.74, y: -0.34, z: -0.56 })
const HALF_KEY = norm3(add3(KEY_LIGHT_DIR, { x: 0, y: 0, z: 1 }))

function shadeTitaniumColor(normalCam: Vec3, chargeBoost: number, innerSide = false): {
  fill: string
  edge: string
  specular: number
} {
  const n = norm3(normalCam)
  const diffKey = Math.max(0, dot3(n, KEY_LIGHT_DIR))
  const diffRim = Math.max(0, dot3(n, RIM_LIGHT_DIR))
  const spec = Math.pow(Math.max(0, dot3(n, HALF_KEY)), 24)
  const fresnel = Math.pow(1 - Math.max(0, Math.abs(n.z)), 2.4)

  if (innerSide) {
    const r = Math.min(255, Math.round(16 + diffKey * 24 + chargeBoost * 24 + spec * 70))
    const g = Math.min(255, Math.round(32 + diffKey * 46 + chargeBoost * 68 + spec * 115))
    const b = Math.min(255, Math.round(52 + diffKey * 62 + chargeBoost * 92 + spec * 140))
    const edgeAlpha = (0.36 + fresnel * 0.44 + chargeBoost * 0.2).toFixed(2)
    return {
      fill: `rgb(${r},${g},${b})`,
      edge: `rgba(56, 189, 248, ${edgeAlpha})`,
      specular: spec
    }
  }

  const r = Math.min(255, Math.round(14 + diffKey * 26 + diffRim * 14 + spec * 100 + fresnel * 16))
  const g = Math.min(255, Math.round(19 + diffKey * 32 + diffRim * 34 + spec * 124 + fresnel * (32 + chargeBoost * 34)))
  const b = Math.min(255, Math.round(30 + diffKey * 46 + diffRim * 56 + spec * 150 + fresnel * (56 + chargeBoost * 46)))

  const edgeR = Math.min(255, Math.round(68 + fresnel * 54 + chargeBoost * 45))
  const edgeG = Math.min(255, Math.round(148 + fresnel * 66 + chargeBoost * 62))
  const edgeB = Math.min(255, Math.round(205 + fresnel * 50 + chargeBoost * 48))
  const edgeAlpha = Math.min(0.95, 0.26 + fresnel * 0.46 + chargeBoost * 0.3).toFixed(2)

  return {
    fill: `rgb(${r},${g},${b})`,
    edge: `rgba(${edgeR}, ${edgeG}, ${edgeB}, ${edgeAlpha})`,
    specular: spec
  }
}

/** Physically lit glazed/crystal sci-fi WCA tile shader (vibrant pure WCA colors + directional light + specular + rim!) */
function shadeWcaTileColor(faceColor: FaceColor, normalCam: Vec3, chargeBoost: number): {
  fill: string
  border: string
  sheenAlpha: number
} {
  const [br, bg, bb] = WCA_SCIFI_RGB[faceColor]
  const n = norm3(normalCam)
  const diffKey = Math.max(0, dot3(n, KEY_LIGHT_DIR))
  const diffRim = Math.max(0, dot3(n, RIM_LIGHT_DIR))
  const spec = Math.pow(Math.max(0, dot3(n, HALF_KEY)), 28)
  const fresnel = Math.pow(1 - Math.max(0, Math.abs(n.z)), 2.2)

  // Maintain vivid WCA hue identity while giving unmistakable 3D form & glossy sci-fi glaze!
  const shade = 0.44 + diffKey * 0.56 + chargeBoost * 0.08
  const specAdd = spec * 135
  const r = Math.min(255, Math.round(br * shade + diffRim * 16 + fresnel * 18 + specAdd))
  const g = Math.min(255, Math.round(bg * shade + diffRim * 34 + fresnel * 32 + specAdd))
  const b = Math.min(255, Math.round(bb * shade + diffRim * 52 + fresnel * 44 + specAdd))

  const borderAlpha = Math.min(0.9, 0.28 + spec * 0.5 + fresnel * 0.25 + chargeBoost * 0.16).toFixed(2)
  return {
    fill: `rgb(${r},${g},${b})`,
    border: `rgba(255, 255, 255, ${borderAlpha})`,
    sheenAlpha: Math.min(0.45, 0.08 + spec * 0.38)
  }
}

function drawPolygon(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
  if (pts.length < 3) return
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y)
  }
  ctx.closePath()
}

/** Pre-bake lush multi-color deep-space sci-fi nebula onto a reusable offscreen canvas for 60–120fps performance */
function createNebulaBackdropCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  try {
    const w = 720
    const h = 450
    const off = document.createElement('canvas')
    off.width = w
    off.height = h
    const ctx = off.getContext('2d')
    if (!ctx) return null

    // Base deep cosmic space void
    const base = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.04, w * 0.5, h * 0.5, w * 0.78)
    base.addColorStop(0, '#0B1328')
    base.addColorStop(0.55, '#060A18')
    base.addColorStop(1, '#02040A')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    // Multi-hue volumetric cosmic nebula clouds (deep violet, sapphire, electric cyan, rose-magenta, stellar gold)
    const clouds: Array<{
      x: number
      y: number
      rx: number
      ry: number
      rot: number
      stops: Array<[number, string]>
      composite: GlobalCompositeOperation
    }> = [
      // Large diagonal deep violet-indigo galactic arm
      {
        x: 0.32,
        y: 0.36,
        rx: 0.52,
        ry: 0.3,
        rot: -0.35,
        composite: 'screen',
        stops: [
          [0, 'rgba(109, 40, 217, 0.34)'],
          [0.45, 'rgba(76, 29, 149, 0.18)'],
          [1, 'rgba(0, 0, 0, 0)']
        ]
      },
      // Luminous cosmic rose-magenta nebula pocket (upper-right)
      {
        x: 0.72,
        y: 0.3,
        rx: 0.42,
        ry: 0.28,
        rot: 0.28,
        composite: 'screen',
        stops: [
          [0, 'rgba(219, 39, 119, 0.30)'],
          [0.45, 'rgba(157, 23, 77, 0.14)'],
          [1, 'rgba(0, 0, 0, 0)']
        ]
      },
      // Electric sci-fi cyan-teal nebula plume (lower-left to center)
      {
        x: 0.26,
        y: 0.68,
        rx: 0.46,
        ry: 0.26,
        rot: -0.22,
        composite: 'screen',
        stops: [
          [0, 'rgba(6, 182, 212, 0.28)'],
          [0.48, 'rgba(14, 116, 144, 0.15)'],
          [1, 'rgba(0, 0, 0, 0)']
        ]
      },
      // Deep sapphire blue nebula halo (right-bottom)
      {
        x: 0.74,
        y: 0.72,
        rx: 0.44,
        ry: 0.28,
        rot: -0.18,
        composite: 'screen',
        stops: [
          [0, 'rgba(37, 99, 235, 0.28)'],
          [0.5, 'rgba(29, 78, 216, 0.12)'],
          [1, 'rgba(0, 0, 0, 0)']
        ]
      },
      // Warm stellar amber-gold nursery dust filament (off-center right)
      {
        x: 0.62,
        y: 0.56,
        rx: 0.28,
        ry: 0.16,
        rot: -0.45,
        composite: 'lighter',
        stops: [
          [0, 'rgba(245, 158, 11, 0.20)'],
          [0.5, 'rgba(217, 119, 6, 0.08)'],
          [1, 'rgba(0, 0, 0, 0)']
        ]
      },
      // Soft aqua-violet core mist behind hero cube
      {
        x: 0.48,
        y: 0.46,
        rx: 0.34,
        ry: 0.24,
        rot: 0.15,
        composite: 'screen',
        stops: [
          [0, 'rgba(56, 189, 248, 0.18)'],
          [0.55, 'rgba(124, 58, 237, 0.09)'],
          [1, 'rgba(0, 0, 0, 0)']
        ]
      },
      // Subtle dark interstellar dust rift for realistic cosmic contrast & depth!
      {
        x: 0.44,
        y: 0.62,
        rx: 0.35,
        ry: 0.11,
        rot: -0.32,
        composite: 'source-over',
        stops: [
          [0, 'rgba(3, 5, 13, 0.42)'],
          [0.65, 'rgba(3, 5, 13, 0.14)'],
          [1, 'rgba(3, 5, 13, 0)']
        ]
      }
    ]

    for (const c of clouds) {
      ctx.save()
      ctx.globalCompositeOperation = c.composite
      ctx.translate(c.x * w, c.y * h)
      ctx.rotate(c.rot)
      ctx.scale(1, c.ry / c.rx)
      const r = c.rx * w
      const grad = ctx.createRadialGradient(0, 0, r * 0.04, 0, 0, r)
      for (const [stop, color] of c.stops) {
        grad.addColorStop(stop, color)
      }
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    // Subtle distant stellar dust pinpoints baked into nebula backdrop
    ctx.save()
    for (let i = 0; i < 120; i++) {
      const s1 = Math.sin(i * 19.19 + 1.37) * 43758.5453
      const s2 = Math.sin(i * 47.73 + 6.13) * 24634.6345
      const fx = s1 - Math.floor(s1)
      const fy = s2 - Math.floor(s2)
      const rad = 0.45 + (i % 4) * 0.28
      const alpha = 0.18 + (i % 5) * 0.11
      ctx.fillStyle =
        i % 7 === 0
          ? `rgba(250, 204, 21, ${alpha.toFixed(2)})`
          : i % 5 === 0
            ? `rgba(244, 114, 182, ${alpha.toFixed(2)})`
            : i % 3 === 0
              ? `rgba(125, 211, 252, ${alpha.toFixed(2)})`
              : `rgba(241, 245, 249, ${alpha.toFixed(2)})`
      ctx.beginPath()
      ctx.arc(fx * w, fy * h, rad, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()

    return off
  } catch {
    return null
  }
}

export class SciFiIntroScene {
  private readonly snapshots: Cubie3D[][]
  private readonly stars: StarMote[]
  private nebulaCanvas: HTMLCanvasElement | null | undefined = undefined

  constructor() {
    this.snapshots = buildIntroSolveStates()
    this.stars = Array.from({ length: 84 }, (_, i) => {
      const seed1 = Math.sin(i * 12.9898 + 4.1414) * 43758.5453
      const seed2 = Math.sin(i * 78.233 + 1.618) * 24634.6345
      const seed3 = Math.sin(i * 39.425 + 9.213) * 19191.1919
      const f1 = seed1 - Math.floor(seed1)
      const f2 = seed2 - Math.floor(seed2)
      const f3 = seed3 - Math.floor(seed3)
      const hues: StarMote['hue'][] = ['cyan', 'white', 'rose', 'violet', 'amber']
      return {
        x: (f1 - 0.5) * 2.3,
        y: (f2 - 0.5) * 1.9,
        z: 0.2 + f3 * 1.0,
        size: 0.75 + f3 * 2.1,
        twinklePhase: f1 * Math.PI * 2,
        hue: hues[i % hues.length]
      }
    })
  }

  private ensureNebulaCanvas(): HTMLCanvasElement | null {
    if (this.nebulaCanvas === undefined) {
      this.nebulaCanvas = createNebulaBackdropCanvas()
    }
    return this.nebulaCanvas
  }

  render(ctx: CanvasRenderingContext2D, width: number, height: number, elapsedMs: number): SciFiTimelineState {
    const state = evaluateSciFiTimeline(elapsedMs)
    const cam = evaluateSciFiCamera(state)
    const cx = width * 0.5
    const cy = height * 0.48
    const minDim = Math.min(width, height)
    const tSec = state.elapsedMs / 1000
    const focal = minDim * (0.98 + state.revealProgress * 0.45)

    const toCamera = (p: Vec3): Vec3 => {
      const shifted = { x: p.x, y: p.y + cam.floatY, z: p.z }
      const ry = rotateAxis(shifted, 'y', cam.yaw)
      const rx = rotateAxis(ry, 'x', cam.pitch)
      return cam.roll !== 0 ? rotateAxis(rx, 'z', cam.roll) : rx
    }

    const normalToCamera = (n: Vec3): Vec3 => {
      const ry = rotateAxis(n, 'y', cam.yaw)
      const rx = rotateAxis(ry, 'x', cam.pitch)
      return cam.roll !== 0 ? rotateAxis(rx, 'z', cam.roll) : rx
    }

    const project = (camP: Vec3): Vec2 | null => {
      const denom = cam.distance - camP.z
      if (denom <= 0.35) return null
      const scale = focal / denom
      return {
        x: cx + camP.x * scale,
        y: cy - camP.y * scale
      }
    }

    // ===== LAYER 0: Multi-Hue Cosmic Sci-Fi Nebula Backdrop + Dynamic Parallax Veils + Starfield =====
    this.drawCosmicNebulaBackdrop(ctx, width, height, cx, cy, minDim, state)
    this.drawParallaxStars(ctx, width, height, cx, cy, state)

    // ===== Collect All 3D Depth-Sorted Scene Items =====
    const items: DrawItem[] = []

    const coreEnergy =
      state.phase === 'solve'
        ? 0.14 + state.approachProgress * 0.08
        : state.phase === 'lock'
          ? 0.22 + state.chargeProgress * 0.5
          : 0.72 + state.openProgress * 0.28

    // 1) Faint 3D Planetary Reference Rings (behind & in front of hero cube)
    this.queueOrbitalRings(items, toCamera, project, tSec, state)

    // 2) 3 Orbiting 3D WCA Satellite Mini-Cubes + Curved Glowing Orbital Trails (Earth & Moon system!)
    this.queueSatelliteMiniCubes(items, toCamera, normalToCamera, project, tSec, state)

    // 3) Expanding 3D Quantum Shockwaves on Lock & Vault Unseal
    if (state.elapsedMs >= SOLVE_END_MS && state.elapsedMs < SOLVE_END_MS + 900) {
      const waveP = (state.elapsedMs - SOLVE_END_MS) / 900
      this.queueShockwaveRing(items, toCamera, project, waveP, '#38BDF8', 1.5, 5.8)
    }
    if (state.elapsedMs >= LOCK_END_MS && state.elapsedMs < LOCK_END_MS + 950) {
      const waveP = (state.elapsedMs - LOCK_END_MS) / 950
      this.queueShockwaveRing(items, toCamera, project, waveP, '#FACC15', 1.7, 6.4)
    }

    // 4) Central Floating Energy Core & Controlled Volumetric Light Shafts
    this.queueEnergyCore(items, toCamera, project, minDim, tSec, coreEnergy, state)

    // 5) Central Hero WCA Cube (Solving 3x3 -> 6 Armored Mechanical Box Petals Opening!)
    if (state.phase === 'solve' || state.phase === 'lock') {
      this.queueSolvingCube(items, toCamera, normalToCamera, project, state)
    } else {
      this.queueOpeningBoxPetals(items, toCamera, normalToCamera, project, state)
    }

    // Strict back-to-front painter's sort across hero cube, 3 orbiting moon cubes, trails, rings, and core!
    items.sort((a, b) => a.depth - b.depth)
    for (const item of items) {
      item.draw(ctx)
    }

    // Subtle deep-space edge vignette for strong depth contrast
    const vig = ctx.createRadialGradient(cx, cy, minDim * 0.3, cx, cy, Math.max(width, height) * 0.74)
    vig.addColorStop(0, 'rgba(0,0,0,0)')
    vig.addColorStop(1, 'rgba(2, 4, 12, 0.52)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, width, height)

    return state
  }

  private drawCosmicNebulaBackdrop(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    cx: number,
    cy: number,
    minDim: number,
    state: SciFiTimelineState
  ): void {
    ctx.clearRect(0, 0, width, height)
    const nebula = this.ensureNebulaCanvas()
    const zoomScale = 1.04 + state.approachProgress * 0.1 + state.openProgress * 0.06 + state.revealProgress * 0.16
    const driftX = (state.approachProgress - 0.5) * -28
    const driftY = (state.approachProgress - 0.5) * 14

    if (nebula) {
      const dw = width * zoomScale
      const dh = height * zoomScale
      ctx.drawImage(nebula, cx - dw * 0.5 + driftX, cy - dh * 0.5 + driftY, dw, dh)
    } else {
      // Fallback multi-hue gradient (e.g. headless jsdom test environment)
      const fallback = ctx.createRadialGradient(cx, cy, minDim * 0.05, cx, cy, Math.max(width, height) * 0.78)
      fallback.addColorStop(0, '#171C3B')
      fallback.addColorStop(0.45, '#0B1026')
      fallback.addColorStop(1, '#03060E')
      ctx.fillStyle = fallback
      ctx.fillRect(0, 0, width, height)
    }

    // Dynamic mid-ground volumetric nebula color veils drifting gently with camera orbit (adds living depth!)
    const veilAlpha = 1 - state.revealProgress * 0.65
    if (veilAlpha > 0.02) {
      ctx.save()
      ctx.globalCompositeOperation = 'screen'

      const v1x = cx - width * 0.24 + state.approachProgress * 46
      const v1y = cy - height * 0.18 + state.openProgress * 22
      const g1 = ctx.createRadialGradient(v1x, v1y, minDim * 0.02, v1x, v1y, minDim * 0.52)
      g1.addColorStop(0, `rgba(139, 92, 246, ${(0.22 * veilAlpha).toFixed(3)})`)
      g1.addColorStop(0.5, `rgba(56, 189, 248, ${(0.1 * veilAlpha).toFixed(3)})`)
      g1.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = g1
      ctx.fillRect(0, 0, width, height)

      const v2x = cx + width * 0.26 - state.approachProgress * 40
      const v2y = cy + height * 0.16 - state.openProgress * 26
      const g2 = ctx.createRadialGradient(v2x, v2y, minDim * 0.02, v2x, v2y, minDim * 0.48)
      g2.addColorStop(0, `rgba(236, 72, 153, ${(0.19 * veilAlpha).toFixed(3)})`)
      g2.addColorStop(0.48, `rgba(245, 158, 11, ${(0.09 * veilAlpha).toFixed(3)})`)
      g2.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = g2
      ctx.fillRect(0, 0, width, height)

      ctx.restore()
    }
  }

  private drawParallaxStars(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    cx: number,
    cy: number,
    state: SciFiTimelineState
  ): void {
    const tSec = state.elapsedMs / 1000
    // Stars stream subtly outward as camera zooms from far space into the cube, then warp during reveal
    const zoomParallax = 0.88 + state.approachProgress * 0.22 + state.revealProgress * 0.85
    const swirlX = (state.approachProgress - 0.5) * -42
    ctx.save()
    for (const s of this.stars) {
      const px = cx + s.x * width * 0.52 * (1 + (zoomParallax - 1) * s.z) + swirlX * s.z + Math.sin(tSec * 0.32 + s.twinklePhase) * 5 * s.z
      const py = cy + s.y * height * 0.52 * (1 + (zoomParallax - 1) * s.z) + Math.cos(tSec * 0.27 + s.twinklePhase) * 3.5 * s.z
      const twinkle = 0.48 + 0.52 * Math.sin(tSec * 2.5 + s.twinklePhase)
      const alpha = (0.18 + s.z * 0.48) * twinkle * (1 - state.revealProgress * 0.55)
      if (alpha <= 0.02) continue

      const color =
        s.hue === 'amber'
          ? `rgba(250, 204, 21, ${alpha.toFixed(3)})`
          : s.hue === 'rose'
            ? `rgba(244, 114, 182, ${alpha.toFixed(3)})`
            : s.hue === 'violet'
              ? `rgba(192, 132, 252, ${alpha.toFixed(3)})`
              : s.hue === 'cyan'
                ? `rgba(125, 211, 252, ${alpha.toFixed(3)})`
                : `rgba(241, 245, 249, ${alpha.toFixed(3)})`
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(px, py, s.size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private queueOrbitalRings(
    items: DrawItem[],
    toCamera: (p: Vec3) => Vec3,
    project: (c: Vec3) => Vec2 | null,
    tSec: number,
    state: SciFiTimelineState
  ): void {
    const fade = 1 - state.revealProgress * 0.9
    if (fade <= 0.02) return

    const segments = 36
    for (const spec of SATELLITE_ORBITS) {
      const radius = spec.orbitRadius * (1 + state.openProgress * 0.52 + state.revealProgress * 1.25)
      for (let i = 0; i < segments; i++) {
        if (i % 3 === 2) continue
        const a0 = (i / segments) * Math.PI * 2 + tSec * spec.angularSpeed * 0.12
        const a1 = ((i + 0.78) / segments) * Math.PI * 2 + tSec * spec.angularSpeed * 0.12
        let p0: Vec3 = { x: Math.cos(a0) * radius, y: 0, z: Math.sin(a0) * radius }
        let p1: Vec3 = { x: Math.cos(a1) * radius, y: 0, z: Math.sin(a1) * radius }
        p0 = rotateAxis(rotateAxis(p0, 'x', spec.tiltX), 'z', spec.tiltZ)
        p1 = rotateAxis(rotateAxis(p1, 'x', spec.tiltX), 'z', spec.tiltZ)

        const c0 = toCamera(p0)
        const c1 = toCamera(p1)
        const s0 = project(c0)
        const s1 = project(c1)
        if (!s0 || !s1) continue
        const depth = (c0.z + c1.z) * 0.5
        const segAlpha = 0.16 * fade * clamp01((depth + 8) / 11)
        items.push({
          depth,
          draw: (ctx) => {
            ctx.strokeStyle = `rgba(${spec.trailRgb[0]}, ${spec.trailRgb[1]}, ${spec.trailRgb[2]}, ${segAlpha.toFixed(3)})`
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(s0.x, s0.y)
            ctx.lineTo(s1.x, s1.y)
            ctx.stroke()
          }
        })
      }
    }
  }

  /** Render 3 real 3D WCA satellite mini-cubes orbiting the hero cube like moons around Earth, with glowing curved orbital trails! */
  private queueSatelliteMiniCubes(
    items: DrawItem[],
    toCamera: (p: Vec3) => Vec3,
    normalToCamera: (n: Vec3) => Vec3,
    project: (c: Vec3) => Vec2 | null,
    tSec: number,
    state: SciFiTimelineState
  ): void {
    const satAlpha = clamp01(1 - state.revealProgress * 1.15)
    if (satAlpha <= 0.02) return

    for (const spec of SATELLITE_ORBITS) {
      // 1) Luminous Curved Orbital Trail behind each moon cube
      const trailSteps = 16
      const dirSign = spec.angularSpeed >= 0 ? -1 : 1
      for (let i = 0; i < trailSteps; i++) {
        const f0 = i / trailSteps
        const f1 = (i + 1) / trailSteps
        const w0 = evaluateSatellitePosition(spec, state, dirSign * f0 * 0.72)
        const w1 = evaluateSatellitePosition(spec, state, dirSign * f1 * 0.72)
        const c0 = toCamera(w0)
        const c1 = toCamera(w1)
        const s0 = project(c0)
        const s1 = project(c1)
        if (!s0 || !s1) continue
        const alpha = (1 - f0) * (1 - f0) * 0.52 * satAlpha
        const lw = (1 - f0) * 2.4 + 0.5
        items.push({
          depth: (c0.z + c1.z) * 0.5,
          draw: (ctx) => {
            ctx.strokeStyle = `rgba(${spec.trailRgb[0]}, ${spec.trailRgb[1]}, ${spec.trailRgb[2]}, ${alpha.toFixed(3)})`
            ctx.lineWidth = lw
            ctx.beginPath()
            ctx.moveTo(s0.x, s0.y)
            ctx.lineTo(s1.x, s1.y)
            ctx.stroke()
          }
        })
      }

      // 2) Full 3D Self-Spinning WCA Mini-Cube at current orbital coordinate
      const centerWorld = evaluateSatellitePosition(spec, state, 0)
      const centerCam = toCamera(centerWorld)
      const center2D = project(centerCam)
      if (!center2D) continue

      const spinX = tSec * spec.spinSpeedX
      const spinY = tSec * spec.spinSpeedY
      const rotLocal = (v: Vec3): Vec3 => rotateAxis(rotateAxis(v, 'y', spinY), 'x', spinX)
      const h = spec.cubeHalf
      const stickerInset = h * 0.8

      // Subtle atmospheric orbital halo around each satellite cube
      items.push({
        depth: centerCam.z - h * 1.15,
        draw: (ctx) => {
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          const rPx = Math.max(8, (h * 420) / Math.max(2, 12 - centerCam.z))
          const g = ctx.createRadialGradient(center2D.x, center2D.y, rPx * 0.1, center2D.x, center2D.y, rPx)
          g.addColorStop(0, `rgba(${spec.trailRgb[0]}, ${spec.trailRgb[1]}, ${spec.trailRgb[2]}, ${(0.28 * satAlpha).toFixed(3)})`)
          g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.arc(center2D.x, center2D.y, rPx, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
        }
      })

      for (const faceKey of ALL_FACE_KEYS) {
        const basis = FACE_BASIS[faceKey]
        const worldNormal = rotLocal(basis.normal)
        const camNormal = normalToCamera(worldNormal)
        if (camNormal.z <= -0.05) continue

        const faceCenter = add3(centerWorld, scale3(worldNormal, h))
        const uW = rotLocal(basis.u)
        const vW = rotLocal(basis.v)

        const bodyCornersCam = [
          add3(add3(faceCenter, scale3(uW, -h)), scale3(vW, -h)),
          add3(add3(faceCenter, scale3(uW, h)), scale3(vW, -h)),
          add3(add3(faceCenter, scale3(uW, h)), scale3(vW, h)),
          add3(add3(faceCenter, scale3(uW, -h)), scale3(vW, h))
        ].map(toCamera)
        const bodyProj = bodyCornersCam.map(project)
        if (bodyProj.some((p) => p === null)) continue
        const bodyPts = bodyProj as Vec2[]

        const stickerCenter = add3(faceCenter, scale3(worldNormal, 0.004))
        const stickerProj = [
          add3(add3(stickerCenter, scale3(uW, -stickerInset)), scale3(vW, -stickerInset)),
          add3(add3(stickerCenter, scale3(uW, stickerInset)), scale3(vW, -stickerInset)),
          add3(add3(stickerCenter, scale3(uW, stickerInset)), scale3(vW, stickerInset)),
          add3(add3(stickerCenter, scale3(uW, -stickerInset)), scale3(vW, stickerInset))
        ]
          .map(toCamera)
          .map(project)
        if (stickerProj.some((p) => p === null)) continue
        const stickerPts = stickerProj as Vec2[]

        // 2x2 cross-seam midpoints so even small satellite cubes read clearly as mini Rubik's Cubes!
        const mTop = project(toCamera(add3(stickerCenter, scale3(vW, stickerInset))))
        const mBot = project(toCamera(add3(stickerCenter, scale3(vW, -stickerInset))))
        const mLeft = project(toCamera(add3(stickerCenter, scale3(uW, -stickerInset))))
        const mRight = project(toCamera(add3(stickerCenter, scale3(uW, stickerInset))))

        const depth = (bodyCornersCam[0].z + bodyCornersCam[1].z + bodyCornersCam[2].z + bodyCornersCam[3].z) * 0.25
        const housing = shadeTitaniumColor(camNormal, state.chargeProgress * 0.5, false)
        const tile = shadeWcaTileColor(basis.faceColor, camNormal, state.chargeProgress * 0.5)

        items.push({
          depth,
          draw: (ctx) => {
            ctx.save()
            ctx.globalAlpha = satAlpha
            drawPolygon(ctx, bodyPts)
            ctx.fillStyle = housing.fill
            ctx.fill()
            ctx.strokeStyle = housing.edge
            ctx.lineWidth = 0.85
            ctx.stroke()

            drawPolygon(ctx, stickerPts)
            ctx.fillStyle = tile.fill
            ctx.fill()
            ctx.strokeStyle = tile.border
            ctx.lineWidth = 0.55
            ctx.stroke()

            if (mTop && mBot && mLeft && mRight) {
              ctx.strokeStyle = 'rgba(10, 14, 24, 0.72)'
              ctx.lineWidth = 0.9
              ctx.beginPath()
              ctx.moveTo(mTop.x, mTop.y)
              ctx.lineTo(mBot.x, mBot.y)
              ctx.moveTo(mLeft.x, mLeft.y)
              ctx.lineTo(mRight.x, mRight.y)
              ctx.stroke()
            }
            ctx.restore()
          }
        })
      }
    }
  }

  private queueShockwaveRing(
    items: DrawItem[],
    toCamera: (p: Vec3) => Vec3,
    project: (c: Vec3) => Vec2 | null,
    progress: number,
    hex: string,
    startRadius: number,
    endRadius: number
  ): void {
    const p = easeOutQuart(progress)
    const radius = startRadius + (endRadius - startRadius) * p
    const alpha = (1 - p) * 0.55
    if (alpha <= 0.02) return

    const pts: Vec2[] = []
    let depthSum = 0
    const steps = 40
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2
      const c = toCamera({ x: Math.cos(ang) * radius, y: 0, z: Math.sin(ang) * radius })
      const s = project(c)
      if (!s) return
      pts.push(s)
      depthSum += c.z
    }
    items.push({
      depth: depthSum / pts.length,
      draw: (ctx) => {
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.strokeStyle = hex
        ctx.lineWidth = 2.4 * (1 - p * 0.6)
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
        ctx.stroke()
        ctx.restore()
      }
    })
  }

  private queueEnergyCore(
    items: DrawItem[],
    toCamera: (p: Vec3) => Vec3,
    project: (c: Vec3) => Vec2 | null,
    minDim: number,
    tSec: number,
    coreEnergy: number,
    state: SciFiTimelineState
  ): void {
    const centerCam = toCamera({ x: 0, y: 0, z: 0 })
    const center2D = project(centerCam)
    if (!center2D) return

    const rayIntensity = state.openProgress * (1 - state.revealProgress * 0.55)
    const coreRadius = minDim * (0.042 + state.chargeProgress * 0.026 + state.openProgress * 0.056 + state.revealProgress * 0.14)

    items.push({
      depth: centerCam.z - 0.04,
      draw: (ctx) => {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'

        const outerR = coreRadius * (2.6 + state.openProgress * 1.55)
        const glow = ctx.createRadialGradient(center2D.x, center2D.y, coreRadius * 0.08, center2D.x, center2D.y, outerR)
        glow.addColorStop(0, `rgba(224, 249, 255, ${(0.55 * coreEnergy).toFixed(3)})`)
        glow.addColorStop(0.24, `rgba(56, 189, 248, ${(0.34 * coreEnergy).toFixed(3)})`)
        glow.addColorStop(0.55, `rgba(14, 165, 233, ${(0.12 * coreEnergy).toFixed(3)})`)
        glow.addColorStop(0.8, `rgba(245, 158, 11, ${(0.05 * coreEnergy).toFixed(3)})`)
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(center2D.x, center2D.y, outerR, 0, Math.PI * 2)
        ctx.fill()

        if (rayIntensity > 0.03) {
          const rayCount = 10
          for (let i = 0; i < rayCount; i++) {
            const baseAngle = (i / rayCount) * Math.PI * 2 + tSec * 0.22
            const spread = 0.08 + (i % 3) * 0.035
            const rayLen = minDim * (0.34 + (i % 2) * 0.16) * (0.45 + rayIntensity * 0.75)
            const rayGrad = ctx.createLinearGradient(
              center2D.x,
              center2D.y,
              center2D.x + Math.cos(baseAngle) * rayLen,
              center2D.y + Math.sin(baseAngle) * rayLen
            )
            const isAmber = i % 3 === 0
            const peakAlpha = (isAmber ? 0.095 : 0.13) * rayIntensity
            rayGrad.addColorStop(0, isAmber ? `rgba(251, 191, 36, ${peakAlpha.toFixed(3)})` : `rgba(125, 211, 252, ${peakAlpha.toFixed(3)})`)
            rayGrad.addColorStop(0.55, isAmber ? `rgba(245, 158, 11, ${(peakAlpha * 0.35).toFixed(3)})` : `rgba(56, 189, 248, ${(peakAlpha * 0.35).toFixed(3)})`)
            rayGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')

            ctx.fillStyle = rayGrad
            ctx.beginPath()
            ctx.moveTo(center2D.x, center2D.y)
            ctx.lineTo(
              center2D.x + Math.cos(baseAngle - spread) * rayLen,
              center2D.y + Math.sin(baseAngle - spread) * rayLen
            )
            ctx.lineTo(
              center2D.x + Math.cos(baseAngle + spread) * rayLen,
              center2D.y + Math.sin(baseAngle + spread) * rayLen
            )
            ctx.closePath()
            ctx.fill()
          }
        }
        ctx.restore()
      }
    })

    if (state.openProgress > 0.02 || state.chargeProgress > 0.3) {
      const vis = clamp01(Math.max(state.openProgress * 1.4, (state.chargeProgress - 0.3) * 0.8)) * (1 - state.revealProgress * 0.55)
      const octScale = 0.52 + state.openProgress * 0.32
      const rawVerts: Vec3[] = [
        { x: 0, y: octScale, z: 0 },
        { x: 0, y: -octScale, z: 0 },
        { x: octScale, y: 0, z: 0 },
        { x: -octScale, y: 0, z: 0 },
        { x: 0, y: 0, z: octScale },
        { x: 0, y: 0, z: -octScale }
      ]
      const spinA = tSec * 1.8
      const spinB = tSec * 1.15
      const camVerts = rawVerts.map((v) => toCamera(rotateAxis(rotateAxis(v, 'y', spinA), 'x', spinB)))
      const projVerts = camVerts.map(project)
      const faces: Array<[number, number, number]> = [
        [0, 4, 2],
        [0, 2, 5],
        [0, 5, 3],
        [0, 3, 4],
        [1, 2, 4],
        [1, 5, 2],
        [1, 3, 5],
        [1, 4, 3]
      ]

      for (const [ia, ib, ic] of faces) {
        const pa = projVerts[ia]
        const pb = projVerts[ib]
        const pc = projVerts[ic]
        if (!pa || !pb || !pc) continue
        const ca = camVerts[ia]
        const cb = camVerts[ib]
        const cc = camVerts[ic]
        const n = norm3(cross3({ x: cb.x - ca.x, y: cb.y - ca.y, z: cb.z - ca.z }, { x: cc.x - ca.x, y: cc.y - ca.y, z: cc.z - ca.z }))
        const lum = 0.45 + 0.55 * Math.abs(dot3(n, KEY_LIGHT_DIR))
        const depth = (ca.z + cb.z + cc.z) / 3
        items.push({
          depth,
          draw: (ctx) => {
            ctx.save()
            ctx.globalAlpha = vis * 0.9
            const r = Math.round(95 + lum * 130)
            const g = Math.round(200 + lum * 50)
            const b = Math.round(238 + lum * 17)
            ctx.fillStyle = `rgb(${r},${g},${b})`
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.74)'
            ctx.lineWidth = 1.1
            drawPolygon(ctx, [pa, pb, pc])
            ctx.fill()
            ctx.stroke()
            ctx.restore()
          }
        })
      }

      const innerR = 0.92 + state.openProgress * 0.35
      const ringSteps = 28
      const ringPts: Array<{ p: Vec2; z: number }> = []
      for (let i = 0; i <= ringSteps; i++) {
        const ang = (i / ringSteps) * Math.PI * 2
        const local = rotateAxis(rotateAxis({ x: Math.cos(ang) * innerR, y: 0, z: Math.sin(ang) * innerR }, 'z', tSec * 1.4), 'x', 0.65)
        const cam = toCamera(local)
        const sp = project(cam)
        if (sp) ringPts.push({ p: sp, z: cam.z })
      }
      for (let i = 0; i < ringPts.length - 1; i++) {
        const a = ringPts[i]
        const b = ringPts[i + 1]
        items.push({
          depth: (a.z + b.z) * 0.5,
          draw: (ctx) => {
            ctx.save()
            ctx.strokeStyle = `rgba(250, 204, 21, ${(vis * 0.8).toFixed(3)})`
            ctx.lineWidth = 1.75
            ctx.beginPath()
            ctx.moveTo(a.p.x, a.p.y)
            ctx.lineTo(b.p.x, b.p.y)
            ctx.stroke()
            ctx.restore()
          }
        })
      }
    }
  }

  private queueSolvingCube(
    items: DrawItem[],
    toCamera: (p: Vec3) => Vec3,
    normalToCamera: (n: Vec3) => Vec3,
    project: (c: Vec3) => Vec2 | null,
    state: SciFiTimelineState
  ): void {
    const cubies = state.phase === 'solve' ? this.snapshots[state.moveIndex] : this.snapshots[this.snapshots.length - 1]
    const activeSpec = state.phase === 'solve' ? getMoveAxisSpec(SCIFI_SOLVE_MOVES[state.moveIndex]) : null
    const activeAngle = activeSpec ? activeSpec.angle * state.moveProgress : 0

    const spacing = 1.0 + state.chargeProgress * 0.032
    const half = 0.468
    const tileInset = 0.395
    const glazeInset = 0.31

    for (const cubie of cubies) {
      const isRotating = activeSpec ? activeSpec.match(cubie) : false
      const rotPoint = (p: Vec3): Vec3 => (isRotating && activeSpec ? rotateAxis(p, activeSpec.axis, activeAngle) : p)
      const baseCenter: Vec3 = { x: cubie.x * spacing, y: cubie.y * spacing, z: cubie.z * spacing }

      for (const faceKey of ALL_FACE_KEYS) {
        const basis = FACE_BASIS[faceKey]
        const worldNormal = rotPoint(basis.normal)
        const camNormal = normalToCamera(worldNormal)
        if (camNormal.z <= -0.04) continue

        const faceCenter = add3(baseCenter, scale3(basis.normal, half))
        const cornersWorld = [
          add3(add3(faceCenter, scale3(basis.u, -half)), scale3(basis.v, -half)),
          add3(add3(faceCenter, scale3(basis.u, half)), scale3(basis.v, -half)),
          add3(add3(faceCenter, scale3(basis.u, half)), scale3(basis.v, half)),
          add3(add3(faceCenter, scale3(basis.u, -half)), scale3(basis.v, half))
        ].map(rotPoint)

        const camCorners = cornersWorld.map(toCamera)
        const projCorners = camCorners.map(project)
        if (projCorners.some((p) => p === null)) continue
        const pts = projCorners as Vec2[]

        const depth = (camCorners[0].z + camCorners[1].z + camCorners[2].z + camCorners[3].z) * 0.25
        const stickerColor = cubie.stickers[faceKey]
        const shaded = shadeTitaniumColor(camNormal, state.chargeProgress, false)

        let tilePts: Vec2[] | null = null
        let glazePts: Vec2[] | null = null
        let tileShading: { fill: string; border: string; sheenAlpha: number } | null = null

        if (stickerColor) {
          tileShading = shadeWcaTileColor(stickerColor, camNormal, state.chargeProgress)
          const tileCenter = add3(baseCenter, scale3(basis.normal, half + 0.006))
          const tileProj = [
            add3(add3(tileCenter, scale3(basis.u, -tileInset)), scale3(basis.v, -tileInset)),
            add3(add3(tileCenter, scale3(basis.u, tileInset)), scale3(basis.v, -tileInset)),
            add3(add3(tileCenter, scale3(basis.u, tileInset)), scale3(basis.v, tileInset)),
            add3(add3(tileCenter, scale3(basis.u, -tileInset)), scale3(basis.v, tileInset))
          ]
            .map(rotPoint)
            .map(toCamera)
            .map(project)
          if (!tileProj.some((p) => p === null)) {
            tilePts = tileProj as Vec2[]
          }

          // Subtle glossy upper-bevel crystal glint facet inside each full WCA tile
          const glazeCenter = add3(baseCenter, scale3(basis.normal, half + 0.01))
          const glazeProj = [
            add3(add3(glazeCenter, scale3(basis.u, -glazeInset)), scale3(basis.v, 0.14)),
            add3(add3(glazeCenter, scale3(basis.u, glazeInset)), scale3(basis.v, 0.14)),
            add3(add3(glazeCenter, scale3(basis.u, glazeInset)), scale3(basis.v, glazeInset)),
            add3(add3(glazeCenter, scale3(basis.u, -glazeInset)), scale3(basis.v, glazeInset))
          ]
            .map(rotPoint)
            .map(toCamera)
            .map(project)
          if (!glazeProj.some((p) => p === null)) {
            glazePts = glazeProj as Vec2[]
          }
        }

        items.push({
          depth,
          draw: (ctx) => {
            // Dark brushed titanium cubie chassis frame
            drawPolygon(ctx, pts)
            ctx.fillStyle = shaded.fill
            ctx.fill()
            ctx.strokeStyle = shaded.edge
            ctx.lineWidth = 1.05
            ctx.stroke()

            // Full-size glazed WCA standard 6-color tile
            if (tilePts && tileShading) {
              drawPolygon(ctx, tilePts)
              ctx.fillStyle = tileShading.fill
              ctx.fill()
              ctx.strokeStyle = tileShading.border
              ctx.lineWidth = 0.85
              ctx.stroke()

              // Crystalline directional sheen strip
              if (glazePts && tileShading.sheenAlpha > 0.05) {
                ctx.save()
                drawPolygon(ctx, glazePts)
                ctx.fillStyle = `rgba(255, 255, 255, ${tileShading.sheenAlpha.toFixed(3)})`
                ctx.fill()
                ctx.restore()
              }
            }
          }
        })
      }
    }
  }

  private queueOpeningBoxPetals(
    items: DrawItem[],
    toCamera: (p: Vec3) => Vec3,
    normalToCamera: (n: Vec3) => Vec3,
    project: (c: Vec3) => Vec2 | null,
    state: SciFiTimelineState
  ): void {
    const op = state.openProgress
    const rev = state.revealProgress
    const unsealOffset = easeOutCubic(clamp01(op / 0.28)) * 0.36 + easeInOutCubic(op) * 1.25 + rev * 2.15
    const hingeRad = easeInOutQuart(clamp01((op - 0.12) / 0.88)) * (Math.PI * 0.44) + rev * 0.22
    const petalAlpha = clamp01(1 - rev * 1.15)
    if (petalAlpha <= 0.02) return

    const panelHalf = 1.495
    const panelThickness = 0.15
    const tileStep = 1.032
    const tileHalf = 0.395
    const glazeHalf = 0.31

    for (const faceKey of ALL_FACE_KEYS) {
      const basis = FACE_BASIS[faceKey]
      const outerCenterLocal = scale3(basis.normal, 1.5)
      const innerCenterLocal = scale3(basis.normal, 1.5 - panelThickness)
      const shift = scale3(basis.normal, unsealOffset)

      const transformPetalPoint = (localPt: Vec3): Vec3 => {
        const rel = {
          x: localPt.x - basis.hingePivot.x,
          y: localPt.y - basis.hingePivot.y,
          z: localPt.z - basis.hingePivot.z
        }
        const hinged = rotateAroundUnitAxis(rel, basis.hingeAxis, hingeRad)
        return add3(add3(hinged, basis.hingePivot), shift)
      }

      const rotatedNormal = rotateAroundUnitAxis(basis.normal, basis.hingeAxis, hingeRad)
      const camNormal = normalToCamera(rotatedNormal)
      const isOuterFacing = camNormal.z >= 0
      const shadingNormal = isOuterFacing ? camNormal : scale3(camNormal, -1)
      const shaded = shadeTitaniumColor(shadingNormal, 1, !isOuterFacing)
      const outerWcaShade = shadeWcaTileColor(basis.faceColor, shadingNormal, 0.9)

      const outerCornersWorld = [
        add3(add3(outerCenterLocal, scale3(basis.u, -panelHalf)), scale3(basis.v, -panelHalf)),
        add3(add3(outerCenterLocal, scale3(basis.u, panelHalf)), scale3(basis.v, -panelHalf)),
        add3(add3(outerCenterLocal, scale3(basis.u, panelHalf)), scale3(basis.v, panelHalf)),
        add3(add3(outerCenterLocal, scale3(basis.u, -panelHalf)), scale3(basis.v, panelHalf))
      ].map(transformPetalPoint)

      const innerCornersWorld = [
        add3(add3(innerCenterLocal, scale3(basis.u, -panelHalf)), scale3(basis.v, -panelHalf)),
        add3(add3(innerCenterLocal, scale3(basis.u, panelHalf)), scale3(basis.v, -panelHalf)),
        add3(add3(innerCenterLocal, scale3(basis.u, panelHalf)), scale3(basis.v, panelHalf)),
        add3(add3(innerCenterLocal, scale3(basis.u, -panelHalf)), scale3(basis.v, panelHalf))
      ].map(transformPetalPoint)

      const outerCam = outerCornersWorld.map(toCamera)
      const innerCam = innerCornersWorld.map(toCamera)
      const outerProj = outerCam.map(project)
      const innerProj = innerCam.map(project)
      if (outerProj.some((p) => p === null) || innerProj.some((p) => p === null)) continue
      const oPts = outerProj as Vec2[]
      const iPts = innerProj as Vec2[]

      // 4 Solid 3D Titanium Armor Thickness Edge Walls
      const edgeNormalsLocal: Vec3[] = [
        scale3(basis.v, -1),
        basis.u,
        basis.v,
        scale3(basis.u, -1)
      ]
      for (let edgeIdx = 0; edgeIdx < 4; edgeIdx++) {
        const nextIdx = (edgeIdx + 1) % 4
        const sideNormWorld = rotateAroundUnitAxis(edgeNormalsLocal[edgeIdx], basis.hingeAxis, hingeRad)
        const sideNormCam = normalToCamera(sideNormWorld)
        if (sideNormCam.z <= -0.05) continue
        const sideShaded = shadeTitaniumColor(sideNormCam, 0.85, false)
        const sidePts: Vec2[] = [oPts[edgeIdx], oPts[nextIdx], iPts[nextIdx], iPts[edgeIdx]]
        const sideDepth = (outerCam[edgeIdx].z + outerCam[nextIdx].z + innerCam[nextIdx].z + innerCam[edgeIdx].z) * 0.25
        items.push({
          depth: sideDepth,
          draw: (ctx) => {
            ctx.save()
            ctx.globalAlpha = petalAlpha
            drawPolygon(ctx, sidePts)
            ctx.fillStyle = sideShaded.fill
            ctx.fill()
            ctx.strokeStyle = sideShaded.edge
            ctx.lineWidth = 1.1
            ctx.stroke()
            ctx.restore()
          }
        })
      }

      const activeCam = isOuterFacing ? outerCam : innerCam
      const slabPts = isOuterFacing ? oPts : iPts
      const slabDepth = (activeCam[0].z + activeCam[1].z + activeCam[2].z + activeCam[3].z) * 0.25
      const activeCenterLocal = isOuterFacing ? outerCenterLocal : innerCenterLocal

      const tileQuads: Array<{ pad: Vec2[]; accent: Vec2[] }> = []
      const normalBias = isOuterFacing ? 0.008 : -0.008

      for (let gx = -1; gx <= 1; gx++) {
        for (let gy = -1; gy <= 1; gy++) {
          const tc = add3(add3(add3(activeCenterLocal, scale3(basis.u, gx * tileStep)), scale3(basis.v, gy * tileStep)), scale3(basis.normal, normalBias))
          const padP = [
            add3(add3(tc, scale3(basis.u, -tileHalf)), scale3(basis.v, -tileHalf)),
            add3(add3(tc, scale3(basis.u, tileHalf)), scale3(basis.v, -tileHalf)),
            add3(add3(tc, scale3(basis.u, tileHalf)), scale3(basis.v, tileHalf)),
            add3(add3(tc, scale3(basis.u, -tileHalf)), scale3(basis.v, tileHalf))
          ]
            .map(transformPetalPoint)
            .map(toCamera)
            .map(project)
          if (padP.some((p) => p === null)) continue

          const accentP = isOuterFacing
            ? [
                add3(add3(tc, scale3(basis.u, -glazeHalf)), scale3(basis.v, 0.14)),
                add3(add3(tc, scale3(basis.u, glazeHalf)), scale3(basis.v, 0.14)),
                add3(add3(tc, scale3(basis.u, glazeHalf)), scale3(basis.v, glazeHalf)),
                add3(add3(tc, scale3(basis.u, -glazeHalf)), scale3(basis.v, glazeHalf))
              ]
                .map(transformPetalPoint)
                .map(toCamera)
                .map(project)
            : [
                add3(add3(tc, scale3(basis.u, -0.17)), scale3(basis.v, -0.17)),
                add3(add3(tc, scale3(basis.u, 0.17)), scale3(basis.v, -0.17)),
                add3(add3(tc, scale3(basis.u, 0.17)), scale3(basis.v, 0.17)),
                add3(add3(tc, scale3(basis.u, -0.17)), scale3(basis.v, 0.17))
              ]
                .map(transformPetalPoint)
                .map(toCamera)
                .map(project)
          if (accentP.some((p) => p === null)) continue

          tileQuads.push({ pad: padP as Vec2[], accent: accentP as Vec2[] })
        }
      }

      items.push({
        depth: slabDepth,
        draw: (ctx) => {
          ctx.save()
          ctx.globalAlpha = petalAlpha

          drawPolygon(ctx, slabPts)
          ctx.fillStyle = shaded.fill
          ctx.fill()
          ctx.strokeStyle = shaded.edge
          ctx.lineWidth = 1.6
          ctx.stroke()

          for (const tq of tileQuads) {
            drawPolygon(ctx, tq.pad)
            if (isOuterFacing) {
              // Full glazed WCA 6-color outer armor tiles!
              ctx.fillStyle = outerWcaShade.fill
              ctx.fill()
              ctx.strokeStyle = outerWcaShade.border
              ctx.lineWidth = 0.85
              ctx.stroke()

              if (outerWcaShade.sheenAlpha > 0.05) {
                drawPolygon(ctx, tq.accent)
                ctx.fillStyle = `rgba(255, 255, 255, ${outerWcaShade.sheenAlpha.toFixed(3)})`
                ctx.fill()
              }
            } else {
              // Glowing cyan internal core circuit cells on inner lid bay!
              ctx.fillStyle = 'rgba(12, 24, 44, 0.7)'
              ctx.fill()
              ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)'
              ctx.lineWidth = 0.85
              ctx.stroke()

              drawPolygon(ctx, tq.accent)
              ctx.fillStyle = 'rgba(56, 189, 248, 0.44)'
              ctx.fill()
              ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)'
              ctx.lineWidth = 0.8
              ctx.stroke()
            }
          }
          ctx.restore()
        }
      })
    }
  }
}
