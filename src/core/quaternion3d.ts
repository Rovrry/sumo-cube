/**
 * Gimbal-lock-free SO(3) unit quaternion math for omnidirectional 360° 3D cube rendering,
 * Arcball pointer dragging, and real-time smart cube / phone gyroscope SLERP tracking.
 */

export type Quat = readonly [number, number, number, number] // [w, x, y, z]

export interface QuatVec3 {
  x: number
  y: number
  z: number
}

export const QUAT_IDENTITY: Quat = [1, 0, 0, 0]

export function isFiniteQuat(q: readonly number[] | null | undefined): q is Quat {
  return (
    Array.isArray(q) &&
    q.length === 4 &&
    Number.isFinite(q[0]) &&
    Number.isFinite(q[1]) &&
    Number.isFinite(q[2]) &&
    Number.isFinite(q[3])
  )
}

export function quatNormalize(q: Quat): Quat {
  if (!isFiniteQuat(q)) return QUAT_IDENTITY
  const len = Math.hypot(q[0], q[1], q[2], q[3])
  if (!Number.isFinite(len) || len < 1e-10) return QUAT_IDENTITY
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len]
}

export function quatConjugate(q: Quat): Quat {
  const n = quatNormalize(q)
  return [n[0], -n[1], -n[2], -n[3]]
}

export function quatDot(a: Quat, b: Quat): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  const [aw, ax, ay, az] = a
  const [bw, bx, by, bz] = b
  return [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw
  ]
}

export function quatFromAxisAngle(axis: QuatVec3, angleRad: number): Quat {
  if (!Number.isFinite(angleRad)) return QUAT_IDENTITY
  const len = Math.hypot(axis.x, axis.y, axis.z)
  if (!Number.isFinite(len) || len < 1e-10) return QUAT_IDENTITY
  const half = angleRad * 0.5
  const s = Math.sin(half) / len
  return quatNormalize([Math.cos(half), axis.x * s, axis.y * s, axis.z * s])
}

/**
 * Exact unit-quaternion equivalent of legacy `applyCameraRotation(v, yaw, pitch, roll)`
 * which applies `rotY(yaw)`, then `rotX(pitch)`, then `rotZ(roll)` => `qZ * qX * qY`.
 */
export function quatFromYawPitchRoll(yaw: number, pitch: number, roll = 0): Quat {
  const qy = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw)
  const qx = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, pitch)
  if (!roll) return quatNormalize(quatMultiply(qx, qy))
  const qz = quatFromAxisAngle({ x: 0, y: 0, z: 1 }, roll)
  return quatNormalize(quatMultiply(qz, quatMultiply(qx, qy)))
}

/**
 * Rotates a 3D vector by a unit quaternion without constructing a full 3x3 matrix.
 */
export function quatRotateVec3(q: Quat, v: QuatVec3): QuatVec3 {
  const [w, qx, qy, qz] = q
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (qy * v.z - qz * v.y)
  const ty = 2 * (qz * v.x - qx * v.z)
  const tz = 2 * (qx * v.y - qy * v.x)
  // v' = v + w * t + cross(q.xyz, t)
  return {
    x: v.x + w * tx + (qy * tz - qz * ty),
    y: v.y + w * ty + (qz * tx - qx * tz),
    z: v.z + w * tz + (qx * ty - qy * tx)
  }
}

/**
 * Shortest-arc Spherical Linear Interpolation (SLERP) with automatic hemisphere alignment
 * so quaternion double-cover sign flips (`q` vs `-q`) NEVER trigger 360° spin jumps or stalls.
 */
export function quatSlerp(from: Quat, to: Quat, t: number): Quat {
  const a = quatNormalize(from)
  let b = quatNormalize(to)
  const clampedT = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 1

  let dot = quatDot(a, b)
  if (dot < 0) {
    dot = -dot
    b = [-b[0], -b[1], -b[2], -b[3]]
  }

  if (dot > 0.9995) {
    return quatNormalize([
      a[0] + (b[0] - a[0]) * clampedT,
      a[1] + (b[1] - a[1]) * clampedT,
      a[2] + (b[2] - a[2]) * clampedT,
      a[3] + (b[3] - a[3]) * clampedT
    ])
  }

  const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)))
  const sinTheta0 = Math.sin(theta0)
  if (sinTheta0 < 1e-8) return b
  const theta = theta0 * clampedT
  const s0 = Math.sin(theta0 - theta) / sinTheta0
  const s1 = Math.sin(theta) / sinTheta0
  return quatNormalize([
    a[0] * s0 + b[0] * s1,
    a[1] * s0 + b[1] * s1,
    a[2] * s0 + b[2] * s1,
    a[3] * s0 + b[3] * s1
  ])
}

/**
 * Returns the exact geodesic angle in radians [0, PI] between two 3D orientations.
 */
export function quatAngleBetween(a: Quat, b: Quat): number {
  const dot = Math.abs(quatDot(quatNormalize(a), quatNormalize(b)))
  return 2 * Math.acos(Math.min(1, Math.max(0, dot)))
}

/**
 * Omnidirectional screen-space trackball drag update:
 * Applies incremental horizontal/vertical rotations around camera Y/X axes so dragging
 * always feels natural regardless of current upside-down / 360° tumbled orientation.
 */
export function quatApplyScreenTrackballDrag(
  current: Quat,
  dxPx: number,
  dyPx: number,
  sensitivity = 0.01
): Quat {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx)) return quatNormalize(current)
  if (Math.abs(dxPx) < 1e-6 && Math.abs(dyPx) < 1e-6) return quatNormalize(current)
  const qy = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, dxPx * sensitivity)
  const qx = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, dyPx * sensitivity)
  return quatNormalize(quatMultiply(quatMultiply(qx, qy), current))
}

const DEG_TO_RAD = Math.PI / 180
const Q_EARTH_TO_STAGE: Quat = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, -Math.PI / 2)

/**
 * Converts W3C DeviceOrientation intrinsic Z-X'-Y'' degrees (alpha, beta, gamma) directly
 * into a continuous SO(3) unit quaternion in cube stage coordinates (+X right, +Y up, +Z front).
 * Completely immune to Euler ±90° gimbal flip and 0°/360° wrap discontinuities!
 */
export function deviceOrientationToQuat(alphaDeg: number, betaDeg: number, gammaDeg: number): Quat {
  const a = Number.isFinite(alphaDeg) ? alphaDeg * DEG_TO_RAD : 0
  const b = Number.isFinite(betaDeg) ? betaDeg * DEG_TO_RAD : 0
  const g = Number.isFinite(gammaDeg) ? gammaDeg * DEG_TO_RAD : 0

  const qZ = quatFromAxisAngle({ x: 0, y: 0, z: 1 }, a)
  const qX = quatFromAxisAngle({ x: 1, y: 0, z: 0 }, b)
  const qY = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, g)
  const qDevice = quatMultiply(qZ, quatMultiply(qX, qY))
  return quatNormalize(quatMultiply(Q_EARTH_TO_STAGE, qDevice))
}

/**
 * Extracts human-readable Y-X-Z Tait-Bryan angles (radians) for telemetry HUD display ONLY.
 * Yaw and Roll span the full [-PI, +PI] range (never clamped at +/-90°).
 */
export function quatToEulerYXZ(q: Quat): { yaw: number; pitch: number; roll: number } {
  const [w, x, y, z] = quatNormalize(q)
  const r21 = Math.max(-1, Math.min(1, 2 * (y * z + w * x)))
  const pitch = Math.asin(r21)

  const r20 = 2 * (x * z - w * y)
  const r22 = 1 - 2 * (x * x + y * y)
  const yaw = Math.atan2(-r20, r22)

  const r01 = 2 * (x * y - w * z)
  const r11 = 1 - 2 * (x * x + z * z)
  const roll = Math.atan2(-r01, r11)

  return { yaw, pitch, roll }
}
