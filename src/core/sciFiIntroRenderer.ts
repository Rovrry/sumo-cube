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
  /** Quantum seam energy charge 0..1 */
  chargeProgress: number
  /** 6-face mechanical petal opening progress 0..1 */
  openProgress: number
  /** Camera fly-through & fade reveal progress 0..1 */
  revealProgress: number
  /** Normalized overall progress 0..1 */
  overallProgress: number
}

export const SCIFI_INTRO_DURATION_MS = 3250
export const SCIFI_SOLVE_MOVES = ['R', "U'", "F'", 'L'] as const
const MOVE_STEP_MS = 350 // 4 * 350 = 1400ms
const SOLVE_END_MS = SCIFI_SOLVE_MOVES.length * MOVE_STEP_MS // 1400ms
const LOCK_END_MS = 1850
const OPEN_END_MS = 2680

// Restrained high-contrast WCA nano-strip emissive palette (WCA BOY standard!)
const WCA_NANO_HEX: Record<FaceColor, string> = {
  U: '#FACC15', // Yellow
  D: '#E2E8F0', // Cool Titanium White
  F: '#22C55E', // Green
  B: '#3B82F6', // Blue
  R: '#F97316', // Orange (right of Green)
  L: '#EF4444' // Red (left of Green)
}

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
  hue: 'cyan' | 'amber' | 'white'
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

  if (t < SOLVE_END_MS) {
    const moveIndex = Math.min(SCIFI_SOLVE_MOVES.length - 1, Math.floor(t / MOVE_STEP_MS))
    const localRaw = (t - moveIndex * MOVE_STEP_MS) / MOVE_STEP_MS
    // Crisp mechanical acceleration with clean magnetic lock settle
    const moveProgress = easeInOutCubic(localRaw)
    return {
      phase: 'solve',
      elapsedMs: t,
      totalMs: SCIFI_INTRO_DURATION_MS,
      moveIndex,
      moveProgress,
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
    chargeProgress: 1,
    openProgress: 1,
    revealProgress: 1,
    overallProgress: 1
  }
}

/** Build the 5 discrete cubie snapshots (0 = scrambled, 4 = 100% solved) */
export function buildIntroSolveStates(): Cubie3D[][] {
  let state = createSolvedCubies(3)
  // Scramble cleanly using exact inverse of SCIFI_SOLVE_MOVES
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
  // Each petal hinges around its bottom/outer mechanical joint away from the center!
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

// Physical lighting directions in camera space
const KEY_LIGHT_DIR = norm3({ x: -0.52, y: 0.72, z: 0.65 })
const RIM_LIGHT_DIR = norm3({ x: 0.72, y: -0.32, z: -0.58 })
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
  // Fresnel edge highlight: stronger when grazing camera view vector (0, 0, 1)
  const fresnel = Math.pow(1 - Math.max(0, Math.abs(n.z)), 2.4)

  if (innerSide) {
    // Inner armored vault plate bathed in warm cyan/amber energy core bounce
    const r = Math.min(255, Math.round(16 + diffKey * 24 + chargeBoost * 24 + spec * 70))
    const g = Math.min(255, Math.round(30 + diffKey * 46 + chargeBoost * 68 + spec * 115))
    const b = Math.min(255, Math.round(48 + diffKey * 62 + chargeBoost * 92 + spec * 140))
    const edgeAlpha = (0.35 + fresnel * 0.45 + chargeBoost * 0.2).toFixed(2)
    return {
      fill: `rgb(${r},${g},${b})`,
      edge: `rgba(56, 189, 248, ${edgeAlpha})`,
      specular: spec
    }
  }

  // Brushed dark titanium outer armor with cool directional key + electric cyan rim light
  const r = Math.min(255, Math.round(14 + diffKey * 30 + diffRim * 12 + spec * 118 + fresnel * 14))
  const g = Math.min(255, Math.round(20 + diffKey * 38 + diffRim * 36 + spec * 146 + fresnel * (36 + chargeBoost * 34)))
  const b = Math.min(255, Math.round(32 + diffKey * 52 + diffRim * 58 + spec * 172 + fresnel * (58 + chargeBoost * 48)))

  const edgeR = Math.min(255, Math.round(62 + fresnel * 54 + chargeBoost * 45))
  const edgeG = Math.min(255, Math.round(140 + fresnel * 70 + chargeBoost * 65))
  const edgeB = Math.min(255, Math.round(195 + fresnel * 55 + chargeBoost * 50))
  const edgeAlpha = Math.min(0.95, 0.24 + fresnel * 0.48 + chargeBoost * 0.32).toFixed(2)

  return {
    fill: `rgb(${r},${g},${b})`,
    edge: `rgba(${edgeR}, ${edgeG}, ${edgeB}, ${edgeAlpha})`,
    specular: spec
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

export class SciFiIntroScene {
  private readonly snapshots: Cubie3D[][]
  private readonly stars: StarMote[]

  constructor() {
    this.snapshots = buildIntroSolveStates()
    // Deterministic starfield/dust distribution (no flicker across frames)
    this.stars = Array.from({ length: 68 }, (_, i) => {
      const seed1 = Math.sin(i * 12.9898 + 4.1414) * 43758.5453
      const seed2 = Math.sin(i * 78.233 + 1.618) * 24634.6345
      const seed3 = Math.sin(i * 39.425 + 9.213) * 19191.1919
      const f1 = seed1 - Math.floor(seed1)
      const f2 = seed2 - Math.floor(seed2)
      const f3 = seed3 - Math.floor(seed3)
      return {
        x: (f1 - 0.5) * 2.2,
        y: (f2 - 0.5) * 1.8,
        z: 0.25 + f3 * 0.95,
        size: 0.8 + f3 * 1.9,
        twinklePhase: f1 * Math.PI * 2,
        hue: i % 5 === 0 ? 'amber' : i % 2 === 0 ? 'cyan' : 'white'
      }
    })
  }

  render(ctx: CanvasRenderingContext2D, width: number, height: number, elapsedMs: number): SciFiTimelineState {
    const state = evaluateSciFiTimeline(elapsedMs)
    const cx = width * 0.5
    const cy = height * 0.48
    const minDim = Math.min(width, height)

    // Smooth camera choreography across all 4 phases (continuous derivatives, zero jumps)
    const tSec = state.elapsedMs / 1000
    const yaw = -0.62 + tSec * 0.34 + state.openProgress * 0.28
    const pitch = 0.42 - Math.sin(tSec * 0.7) * 0.06 - state.openProgress * 0.14
    const floatY = Math.sin(tSec * 1.9) * 0.06 * (1 - state.revealProgress)
    const cameraDist = 8.4 - state.openProgress * 0.95 - state.revealProgress * 3.85
    const focal = minDim * (0.95 + state.revealProgress * 0.42)

    const toCamera = (p: Vec3): Vec3 => {
      const shifted = { x: p.x, y: p.y + floatY, z: p.z }
      const ry = rotateAxis(shifted, 'y', yaw)
      return rotateAxis(ry, 'x', pitch)
    }

    const normalToCamera = (n: Vec3): Vec3 => {
      const ry = rotateAxis(n, 'y', yaw)
      return rotateAxis(ry, 'x', pitch)
    }

    const project = (camP: Vec3): Vec2 | null => {
      const denom = cameraDist - camP.z
      if (denom <= 0.35) return null
      const scale = focal / denom
      return {
        x: cx + camP.x * scale,
        y: cy - camP.y * scale
      }
    }

    // ===== LAYER 0: Deep Space Void + Perspective Floor Horizon Grid =====
    ctx.clearRect(0, 0, width, height)
    const bgGrad = ctx.createRadialGradient(cx, cy, minDim * 0.04, cx, cy, Math.max(width, height) * 0.78)
    const ambientLift = state.openProgress * 0.35 + state.chargeProgress * 0.15
    bgGrad.addColorStop(0, `rgba(${Math.round(13 + ambientLift * 14)}, ${Math.round(28 + ambientLift * 30)}, ${Math.round(48 + ambientLift * 44)}, 1)`)
    bgGrad.addColorStop(0.45, '#070C18')
    bgGrad.addColorStop(1, '#03060D')
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, width, height)

    this.drawDepthFloorGrid(ctx, toCamera, project, state)
    this.drawParallaxStars(ctx, width, height, cx, cy, state)

    // ===== Collect All 3D Depth-Sorted Scene Items =====
    const items: DrawItem[] = []

    // Subtle soft atmospheric core ambient halo behind geometry (strictly bounded opacity — never washed out)
    const coreEnergy =
      state.phase === 'solve'
        ? 0.16
        : state.phase === 'lock'
          ? 0.16 + state.chargeProgress * 0.48
          : 0.64 + state.openProgress * 0.36

    // 1) Orbital Telemetry HUD Rings (split into arc segments so each segment Z-sorts accurately around the cube!)
    this.queueOrbitalRings(items, toCamera, project, tSec, state)

    // 2) Expanding 3D Quantum Shockwaves on Lock (1400ms) & Vault Unseal (1850ms)
    if (state.elapsedMs >= SOLVE_END_MS && state.elapsedMs < SOLVE_END_MS + 900) {
      const waveP = (state.elapsedMs - SOLVE_END_MS) / 900
      this.queueShockwaveRing(items, toCamera, project, waveP, '#38BDF8', 1.4, 5.2)
    }
    if (state.elapsedMs >= LOCK_END_MS && state.elapsedMs < LOCK_END_MS + 950) {
      const waveP = (state.elapsedMs - LOCK_END_MS) / 950
      this.queueShockwaveRing(items, toCamera, project, waveP, '#F59E0B', 1.6, 5.8)
    }

    // 3) Central Floating Energy Core & Volumetric Light Shafts (revealed smoothly during lock -> open -> reveal)
    this.queueEnergyCore(items, toCamera, project, cx, cy, minDim, tSec, coreEnergy, state)

    // 4) Cube Geometry:
    //    - Phases 'solve' & 'lock': Exact 3x3 rotating titanium cubies (with seam glow)
    //    - Phases 'open' & 'reveal': 6 Armored Mechanical Box Face-Petals unlatching & hinging open!
    if (state.phase === 'solve' || state.phase === 'lock') {
      this.queueSolvingCube(items, toCamera, normalToCamera, project, state)
    } else {
      this.queueOpeningBoxPetals(items, toCamera, normalToCamera, project, state)
    }

    // Strict back-to-front painter's sort by camera-space Z (smaller Z = farther from camera)
    items.sort((a, b) => a.depth - b.depth)
    for (const item of items) {
      item.draw(ctx)
    }

    // Subtle cinematic edge vignette for deep focus framing
    const vig = ctx.createRadialGradient(cx, cy, minDim * 0.28, cx, cy, Math.max(width, height) * 0.72)
    vig.addColorStop(0, 'rgba(0,0,0,0)')
    vig.addColorStop(1, 'rgba(2, 4, 10, 0.56)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, width, height)

    return state
  }

  private drawDepthFloorGrid(
    ctx: CanvasRenderingContext2D,
    toCamera: (p: Vec3) => Vec3,
    project: (c: Vec3) => Vec2 | null,
    state: SciFiTimelineState
  ): void {
    const floorY = -2.45
    const span = 7
    const alphaBase = (0.14 + state.openProgress * 0.08) * (1 - state.revealProgress * 0.85)
    if (alphaBase <= 0.01) return

    ctx.save()
    ctx.lineWidth = 1
    for (let i = -span; i <= span; i++) {
      const distFactor = 1 - Math.abs(i) / (span + 1.5)
      const alpha = alphaBase * distFactor * distFactor
      ctx.strokeStyle = i === 0 ? `rgba(56, 189, 248, ${(alpha * 1.9).toFixed(3)})` : `rgba(56, 189, 248, ${alpha.toFixed(3)})`

      const pA = project(toCamera({ x: i * 0.9, y: floorY, z: -span * 0.9 }))
      const pB = project(toCamera({ x: i * 0.9, y: floorY, z: span * 0.9 }))
      if (pA && pB) {
        ctx.beginPath()
        ctx.moveTo(pA.x, pA.y)
        ctx.lineTo(pB.x, pB.y)
        ctx.stroke()
      }

      const pC = project(toCamera({ x: -span * 0.9, y: floorY, z: i * 0.9 }))
      const pD = project(toCamera({ x: span * 0.9, y: floorY, z: i * 0.9 }))
      if (pC && pD) {
        ctx.beginPath()
        ctx.moveTo(pC.x, pC.y)
        ctx.lineTo(pD.x, pD.y)
        ctx.stroke()
      }
    }
    ctx.restore()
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
    const warp = 1 + state.revealProgress * 0.85
    ctx.save()
    for (const s of this.stars) {
      const px = cx + s.x * width * 0.52 * warp + Math.sin(tSec * 0.3 + s.twinklePhase) * 6 * s.z
      const py = cy + s.y * height * 0.52 * warp + Math.cos(tSec * 0.25 + s.twinklePhase) * 4 * s.z
      const twinkle = 0.45 + 0.55 * Math.sin(tSec * 2.4 + s.twinklePhase)
      const alpha = (0.14 + s.z * 0.42) * twinkle * (1 - state.revealProgress * 0.65)
      if (alpha <= 0.02) continue

      const color =
        s.hue === 'amber'
          ? `rgba(250, 204, 21, ${alpha.toFixed(3)})`
          : s.hue === 'cyan'
            ? `rgba(125, 211, 252, ${alpha.toFixed(3)})`
            : `rgba(226, 232, 240, ${alpha.toFixed(3)})`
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
    const rings = [
      { radius: 3.15 + state.openProgress * 0.45, tiltX: 0.42, tiltZ: 0.25, speed: 0.42, color: [56, 189, 248] as const, alpha: 0.24 },
      { radius: 3.85 + state.openProgress * 0.65, tiltX: -0.58, tiltZ: -0.35, speed: -0.28, color: [245, 158, 11] as const, alpha: 0.16 }
    ]
    const segments = 32
    const fade = 1 - state.revealProgress * 0.9
    if (fade <= 0.02) return

    for (const r of rings) {
      for (let i = 0; i < segments; i++) {
        // Dashed tech telemetry ring pattern
        if (i % 4 === 3) continue
        const a0 = (i / segments) * Math.PI * 2 + tSec * r.speed
        const a1 = ((i + 0.82) / segments) * Math.PI * 2 + tSec * r.speed
        let p0: Vec3 = { x: Math.cos(a0) * r.radius, y: 0, z: Math.sin(a0) * r.radius }
        let p1: Vec3 = { x: Math.cos(a1) * r.radius, y: 0, z: Math.sin(a1) * r.radius }
        p0 = rotateAxis(rotateAxis(p0, 'x', r.tiltX), 'z', r.tiltZ)
        p1 = rotateAxis(rotateAxis(p1, 'x', r.tiltX), 'z', r.tiltZ)

        const c0 = toCamera(p0)
        const c1 = toCamera(p1)
        const s0 = project(c0)
        const s1 = project(c1)
        if (!s0 || !s1) continue
        const depth = (c0.z + c1.z) * 0.5
        const segAlpha = r.alpha * fade * clamp01((depth + 5.5) / 8)
        items.push({
          depth,
          draw: (ctx) => {
            ctx.strokeStyle = `rgba(${r.color[0]}, ${r.color[1]}, ${r.color[2]}, ${segAlpha.toFixed(3)})`
            ctx.lineWidth = i % 8 === 0 ? 2 : 1.15
            ctx.beginPath()
            ctx.moveTo(s0.x, s0.y)
            ctx.lineTo(s1.x, s1.y)
            ctx.stroke()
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
    _cx: number,
    _cy: number,
    minDim: number,
    tSec: number,
    coreEnergy: number,
    state: SciFiTimelineState
  ): void {
    const centerCam = toCamera({ x: 0, y: 0, z: 0 })
    const center2D = project(centerCam)
    if (!center2D) return

    // Soft Volumetric Light Shafts + Balanced Core Bloom (positioned at exact camera-space depth z = centerCam.z)
    const rayIntensity = state.openProgress * (1 - state.revealProgress * 0.55)
    const coreRadius = minDim * (0.045 + state.chargeProgress * 0.025 + state.openProgress * 0.055 + state.revealProgress * 0.14)

    items.push({
      depth: centerCam.z - 0.04,
      draw: (ctx) => {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'

        // Controlled radial glow (tight bright heart, rapid inverse-square falloff so scene keeps rich depth contrast!)
        const outerR = coreRadius * (2.6 + state.openProgress * 1.5)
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

        // Volumetric tapered light shafts radiating cleanly through the opened box seams
        if (rayIntensity > 0.03) {
          const rayCount = 10
          for (let i = 0; i < rayCount; i++) {
            const baseAngle = (i / rayCount) * Math.PI * 2 + tSec * 0.22
            const spread = 0.08 + (i % 3) * 0.035
            const rayLen = minDim * (0.32 + (i % 2) * 0.16) * (0.45 + rayIntensity * 0.75)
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

    // 3D Faceted Octahedron Plasma Crystal + Inner Gyroscopic Rings (visible inside opened vault!)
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
            ctx.globalAlpha = vis * 0.88
            const r = Math.round(90 + lum * 130)
            const g = Math.round(195 + lum * 55)
            const b = Math.round(235 + lum * 20)
            ctx.fillStyle = `rgb(${r},${g},${b})`
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)'
            ctx.lineWidth = 1.1
            drawPolygon(ctx, [pa, pb, pc])
            ctx.fill()
            ctx.stroke()
            ctx.restore()
          }
        })
      }

      // Inner Precision Gyro Ring around the plasma core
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
            ctx.strokeStyle = `rgba(250, 204, 21, ${(vis * 0.78).toFixed(3)})`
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

    // Slight seam breathing during quantum lock so cyan core light peeks through seams
    const spacing = 1.0 + state.chargeProgress * 0.032
    const half = 0.468
    const inset = 0.378

    for (const cubie of cubies) {
      const isRotating = activeSpec ? activeSpec.match(cubie) : false
      const rotPoint = (p: Vec3): Vec3 => (isRotating && activeSpec ? rotateAxis(p, activeSpec.axis, activeAngle) : p)
      const baseCenter: Vec3 = { x: cubie.x * spacing, y: cubie.y * spacing, z: cubie.z * spacing }

      for (const faceKey of ALL_FACE_KEYS) {
        const basis = FACE_BASIS[faceKey]
        const worldNormal = rotPoint(basis.normal)
        const camNormal = normalToCamera(worldNormal)
        // Backface culling (smooth front-facing faces only)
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

        // Precompute recessed armor pad & sleek WCA nano-light strip if outer sticker exists
        let padPts: Vec2[] | null = null
        let stripPts: Vec2[] | null = null
        if (stickerColor) {
          const padCenter = add3(baseCenter, scale3(basis.normal, half + 0.005))
          const padProj = [
            add3(add3(padCenter, scale3(basis.u, -inset)), scale3(basis.v, -inset)),
            add3(add3(padCenter, scale3(basis.u, inset)), scale3(basis.v, -inset)),
            add3(add3(padCenter, scale3(basis.u, inset)), scale3(basis.v, inset)),
            add3(add3(padCenter, scale3(basis.u, -inset)), scale3(basis.v, inset))
          ]
            .map(rotPoint)
            .map(toCamera)
            .map(project)
          if (!padProj.some((p) => p === null)) {
            padPts = padProj as Vec2[]
          }

          // Restrained horizontal WCA nano-light strip embedded inside the dark titanium pad
          const stripCenter = add3(baseCenter, scale3(basis.normal, half + 0.009))
          const sw = 0.26
          const sh = 0.068
          const stripProj = [
            add3(add3(stripCenter, scale3(basis.u, -sw)), scale3(basis.v, -sh)),
            add3(add3(stripCenter, scale3(basis.u, sw)), scale3(basis.v, -sh)),
            add3(add3(stripCenter, scale3(basis.u, sw)), scale3(basis.v, sh)),
            add3(add3(stripCenter, scale3(basis.u, -sw)), scale3(basis.v, sh))
          ]
            .map(rotPoint)
            .map(toCamera)
            .map(project)
          if (!stripProj.some((p) => p === null)) {
            stripPts = stripProj as Vec2[]
          }
        }

        const nanoHex = stickerColor ? WCA_NANO_HEX[stickerColor] : ''
        const chargeBoost = state.chargeProgress

        items.push({
          depth,
          draw: (ctx) => {
            // Outer titanium bevel housing
            drawPolygon(ctx, pts)
            ctx.fillStyle = shaded.fill
            ctx.fill()
            ctx.strokeStyle = shaded.edge
            ctx.lineWidth = 1.05
            ctx.stroke()

            // Recessed dark carbon-titanium armor plate + subtle specular sheen
            if (padPts && stickerColor) {
              drawPolygon(ctx, padPts)
              ctx.fillStyle = `rgba(9, 13, 22, ${(0.76 - shaded.specular * 0.22).toFixed(2)})`
              ctx.fill()
              ctx.strokeStyle = `rgba(148, 163, 184, ${(0.22 + shaded.specular * 0.45).toFixed(2)})`
              ctx.lineWidth = 0.85
              ctx.stroke()

              // Restrained WCA Nano-Light Emissive Bar (gives unmistakable Rubik's Cube identity inside hardcore sci-fi!)
              if (stripPts) {
                ctx.save()
                drawPolygon(ctx, stripPts)
                ctx.fillStyle = nanoHex
                ctx.globalAlpha = 0.72 + chargeBoost * 0.28
                ctx.fill()
                // Crisp inner core highlight line
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
                ctx.lineWidth = 0.6
                ctx.stroke()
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
    // Phase 3a (0..0.22): pneumatic linear unlatch along normal
    // Phase 3b (0.14..1.0): armored petal hinges outward 0 -> 78 degrees & glides radially away
    const unsealOffset = easeOutCubic(clamp01(op / 0.28)) * 0.36 + easeInOutCubic(op) * 1.25 + rev * 2.1
    const hingeRad = easeInOutQuart(clamp01((op - 0.12) / 0.88)) * (Math.PI * 0.44) + rev * 0.22
    const petalAlpha = clamp01(1 - rev * 1.15)
    if (petalAlpha <= 0.02) return

    const panelHalf = 1.495
    const panelThickness = 0.15
    const tileStep = 1.032
    const tileHalf = 0.378
    const nanoHexMap = WCA_NANO_HEX

    for (const faceKey of ALL_FACE_KEYS) {
      const basis = FACE_BASIS[faceKey]
      const outerCenterLocal = scale3(basis.normal, 1.5)
      const innerCenterLocal = scale3(basis.normal, 1.5 - panelThickness)
      const shift = scale3(basis.normal, unsealOffset)

      // Transform any point on this 3x3 armored lid through radial unseal + mechanical hinge rotation!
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

      // 4 Solid 3D Armor Edge Side-Walls (gives heavy metallic box thickness as lids hinge open!)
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

      // Active visible broad face (outer armor or inner cyan circuit bay)
      const activeCam = isOuterFacing ? outerCam : innerCam
      const slabPts = isOuterFacing ? oPts : iPts
      const slabDepth = (activeCam[0].z + activeCam[1].z + activeCam[2].z + activeCam[3].z) * 0.25
      const activeCenterLocal = isOuterFacing ? outerCenterLocal : innerCenterLocal

      // Project 3x3 detail grid (outer: 9 titanium armor tiles + WCA nano-bars; inner: glowing cyan circuit matrix)
      const tileQuads: Array<{ pad: Vec2[]; strip: Vec2[] }> = []
      const nanoColor = nanoHexMap[basis.faceColor]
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

          const sw = isOuterFacing ? 0.26 : 0.17
          const sh = isOuterFacing ? 0.068 : 0.17
          const stripP = [
            add3(add3(tc, scale3(basis.u, -sw)), scale3(basis.v, -sh)),
            add3(add3(tc, scale3(basis.u, sw)), scale3(basis.v, -sh)),
            add3(add3(tc, scale3(basis.u, sw)), scale3(basis.v, sh)),
            add3(add3(tc, scale3(basis.u, -sw)), scale3(basis.v, sh))
          ]
            .map(transformPetalPoint)
            .map(toCamera)
            .map(project)
          if (stripP.some((p) => p === null)) continue

          tileQuads.push({ pad: padP as Vec2[], strip: stripP as Vec2[] })
        }
      }

      items.push({
        depth: slabDepth,
        draw: (ctx) => {
          ctx.save()
          ctx.globalAlpha = petalAlpha

          // Main titanium panel chassis
          drawPolygon(ctx, slabPts)
          ctx.fillStyle = shaded.fill
          ctx.fill()
          ctx.strokeStyle = shaded.edge
          ctx.lineWidth = 1.6
          ctx.stroke()

          // 3x3 detail pads
          for (const tq of tileQuads) {
            drawPolygon(ctx, tq.pad)
            ctx.fillStyle = isOuterFacing ? 'rgba(9, 13, 22, 0.72)' : 'rgba(12, 24, 42, 0.65)'
            ctx.fill()
            ctx.strokeStyle = isOuterFacing ? 'rgba(148, 163, 184, 0.28)' : 'rgba(56, 189, 248, 0.38)'
            ctx.lineWidth = 0.85
            ctx.stroke()

            drawPolygon(ctx, tq.strip)
            if (isOuterFacing) {
              ctx.fillStyle = nanoColor
              ctx.fill()
            } else {
              // Glowing cyan internal core circuit cells on the inside of opened box lids!
              ctx.fillStyle = 'rgba(56, 189, 248, 0.42)'
              ctx.fill()
              ctx.strokeStyle = 'rgba(125, 211, 252, 0.75)'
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
