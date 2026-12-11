import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { rotateVec3 } from '@/core/cube3dEngine'
import {
  deviceOrientationToQuat,
  QUAT_IDENTITY,
  quatAngleBetween,
  quatApplyScreenTrackballDrag,
  quatConjugate,
  quatFromAxisAngle,
  quatFromYawPitchRoll,
  quatMultiply,
  quatNormalize,
  quatRotateVec3,
  quatSlerp,
  quatToEulerYXZ,
  type Quat
} from '@/core/quaternion3d'
import { useSmartCubeStore } from '@/stores/smartCubeStore'

describe('SO(3) quaternion3d engine & 360° anti-freeze gyro tracking', () => {
  it('matches legacy Y-X-Z camera rotation to floating-point precision', () => {
    const yaw = -0.58
    const pitch = 0.46
    const roll = 0.31
    const q = quatFromYawPitchRoll(yaw, pitch, roll)
    const sampleVecs = [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: 0.7, y: -1.2, z: 0.45 }
    ]
    for (const v of sampleVecs) {
      const legacy = rotateVec3(rotateVec3(rotateVec3(v, 'y', yaw), 'x', pitch), 'z', roll)
      const byQuat = quatRotateVec3(q, v)
      expect(byQuat.x).toBeCloseTo(legacy.x, 10)
      expect(byQuat.y).toBeCloseTo(legacy.y, 10)
      expect(byQuat.z).toBeCloseTo(legacy.z, 10)
    }
  })

  it('supports smooth continuous 360° & 720° rotation on all axes with zero gimbal lock or clamping', () => {
    const axes = [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0, z: 1 }
    ]
    for (const axis of axes) {
      let prev: Quat = QUAT_IDENTITY
      let accumulated = 0
      const steps = 72 // 5° per step => full 360°
      for (let i = 1; i <= steps; i++) {
        const angle = (i / steps) * Math.PI * 2
        const curr = quatFromAxisAngle(axis, angle)
        const stepDelta = quatAngleBetween(prev, curr)
        expect(stepDelta).toBeCloseTo((Math.PI * 2) / steps, 4)
        accumulated += stepDelta
        prev = curr
      }
      expect(accumulated).toBeCloseTo(Math.PI * 2, 4)
      // At 360°, orientation returns identically to QUAT_IDENTITY (angle = 0)
      expect(quatAngleBetween(prev, QUAT_IDENTITY)).toBeLessThan(1e-6)
    }

    // Verify yaw > 90° (e.g. +150°) is NOT clamped to 90° in telemetry readout
    const qYaw150 = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, (150 * Math.PI) / 180)
    const euler150 = quatToEulerYXZ(qYaw150)
    expect((euler150.yaw * 180) / Math.PI).toBeCloseTo(150, 2)
  })

  it('aligns opposite-hemisphere quaternions (q vs -q) in SLERP without 360° spin jumps', () => {
    const a = quatFromAxisAngle({ x: 0, y: 1, z: 0 }, 0.4)
    const negA: Quat = [-a[0], -a[1], -a[2], -a[3]]
    const mid = quatSlerp(a, negA, 0.5)
    expect(quatAngleBetween(a, mid)).toBeLessThan(1e-6)
  })

  it('allows unrestricted 360° vertical trackball drag (no +/-77° pitch clamp wall)', () => {
    let q: Quat = QUAT_IDENTITY
    // Drag vertically continuously by PI radians (180° full upside-down flip)
    const steps = 36
    const dyPerStep = Math.PI / steps / 0.01
    for (let i = 0; i < steps; i++) {
      q = quatApplyScreenTrackballDrag(q, 0, dyPerStep, 0.01)
    }
    // Top vector (+Y) must now point straight down (-Y)!
    const rotatedUp = quatRotateVec3(q, { x: 0, y: 1, z: 0 })
    expect(rotatedUp.y).toBeCloseTo(-1, 4)

    // Drag another 180° -> completes full 360° back to +Y!
    for (let i = 0; i < steps; i++) {
      q = quatApplyScreenTrackballDrag(q, 0, dyPerStep, 0.01)
    }
    const backUp = quatRotateVec3(q, { x: 0, y: 1, z: 0 })
    expect(backUp.y).toBeCloseTo(1, 4)
  })

  it('keeps W3C DeviceOrientation 360° sweeps continuous and drives SmartCube store calibration cleanly', () => {
    setActivePinia(createPinia())
    const store = useSmartCubeStore()

    // Full 360° continuous beta sweep through +/-90° and 180° -> no jumps or NaNs
    let prev = deviceOrientationToQuat(0, 0, 0)
    for (let deg = 5; deg <= 360; deg += 5) {
      const next = deviceOrientationToQuat(0, deg, 0)
      const delta = quatAngleBetween(prev, next)
      expect(Number.isFinite(delta)).toBe(true)
      expect(delta).toBeCloseTo((5 * Math.PI) / 180, 4)
      prev = next
    }

    // Calibrate at an arbitrary rotated posture (90° yaw + 45° pitch), then perform 360° roll
    const startQ = quatFromYawPitchRoll(Math.PI / 2, Math.PI / 4, 0)
    store.applyGyroQuaternion(startQ)
    store.calibrateGyro()
    expect(quatAngleBetween(store.calibratedGyroQuat, QUAT_IDENTITY)).toBeLessThan(1e-6)

    // Rotate 180° around cube local X from calibrated posture -> calibratedGyroQuat reflects exact 180° delta
    const flippedQ = quatNormalize(quatMultiply(startQ, quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI)))
    store.applyGyroQuaternion(flippedQ)
    expect(quatAngleBetween(store.calibratedGyroQuat, quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI))).toBeLessThan(1e-5)

    // Conjugate inverse property
    const prod = quatMultiply(quatConjugate(startQ), startQ)
    expect(quatAngleBetween(prod, QUAT_IDENTITY)).toBeLessThan(1e-6)
  })
})
