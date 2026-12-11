import { deviceOrientationToQuat, quatFromYawPitchRoll, quatNormalize, type Quat } from '@/core/quaternion3d'
import { quaternionToEuler, type EulerPosture } from '@/core/smartCubeProtocols'

export interface PhoneGyroSample {
  posture: EulerPosture
  /** Continuous SO(3) unit quaternion [w, x, y, z] for gimbal-lock-free 360° tracking */
  quaternion: Quat
  /** Optional sender timestamp (ms) or measured RTT latency (ms) */
  latencyMs?: number
  move?: string
  source: 'phone-ble' | 'phone-bridge'
}

export interface LatencyMetrics {
  currentMs: number | null
  avgMs: number | null
  minMs: number | null
  maxMs: number | null
  jitterMs: number | null
  sampleRateHz: number
  sampleCount: number
}

const DEG_TO_RAD = Math.PI / 180

/**
 * Converts standard browser DeviceOrientationEvent Euler degrees (alpha, beta, gamma)
 * into cube-stage camera radians { yaw, pitch, roll }.
 */
export function deviceOrientationToEuler(alphaDeg: number, betaDeg: number, gammaDeg: number): EulerPosture {
  const safe = (n: number) => (Number.isFinite(n) ? n : 0)
  // Normalize alpha from [0, 360) to [-180, 180) so initial heading stays continuous around 0
  let a = safe(alphaDeg) % 360
  if (a > 180) a -= 360
  if (a < -180) a += 360

  const b = Math.max(-180, Math.min(180, safe(betaDeg)))
  const g = Math.max(-90, Math.min(90, safe(gammaDeg)))

  return {
    yaw: a * DEG_TO_RAD,
    pitch: (b - 45) * DEG_TO_RAD,
    roll: g * DEG_TO_RAD
  }
}

/**
 * Parses a BLE GATT notification payload sent by a phone peripheral app (e.g. nRF Connect, LightBlue,
 * or custom Nordic UART / 0xFFE0 IMU sender) into Euler posture + optional latency/move.
 *
 * Supported formats:
 * 1. UTF-8 JSON: {"yaw":0.2,"pitch":-0.1,"roll":0.05} or {"alpha":30,"beta":45,"gamma":-10,"ts":...}
 * 2. UTF-8 CSV: "yaw,pitch,roll" or "alpha,beta,gamma" (auto-detects degrees when |v| > 6.3)
 * 3. Binary 12-byte little-endian Float32Array [yaw, pitch, roll]
 * 4. Binary 16-byte little-endian Float32Array quaternion [qw, qx, qy, qz]
 */
export function parsePhoneBleGyroPayload(bytes: Uint8Array, nowMs = Date.now()): PhoneGyroSample | null {
  if (!bytes || bytes.length === 0) return null

  // Binary float32 fast paths if non-printable or exact 12/16 bytes without '{'
  const first = bytes[0]
  const looksText = first === 0x7b || (first >= 0x2b && first <= 0x39) || (first >= 0x41 && first <= 0x7a)

  if (!looksText && (bytes.length === 12 || bytes.length === 16)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (bytes.length === 12) {
      const a = view.getFloat32(0, true)
      const b = view.getFloat32(4, true)
      const c = view.getFloat32(8, true)
      if ([a, b, c].every(Number.isFinite)) {
        const isDeg = Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) > Math.PI * 2 + 0.1
        const posture: EulerPosture = isDeg
          ? { yaw: a * DEG_TO_RAD, pitch: b * DEG_TO_RAD, roll: c * DEG_TO_RAD }
          : { yaw: a, pitch: b, roll: c }
        return {
          posture,
          quaternion: quatFromYawPitchRoll(posture.yaw, posture.pitch, posture.roll),
          source: 'phone-ble'
        }
      }
    } else if (bytes.length === 16) {
      const qw = view.getFloat32(0, true)
      const qx = view.getFloat32(4, true)
      const qy = view.getFloat32(8, true)
      const qz = view.getFloat32(12, true)
      if ([qw, qx, qy, qz].every(Number.isFinite)) {
        const quaternion = quatNormalize([qw, qx, qy, qz])
        return { posture: quaternionToEuler(qw, qx, qy, qz), quaternion, source: 'phone-ble' }
      }
    }
  }

  let text = ''
  try {
    text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim()
  } catch {
    return null
  }
  if (!text) return null

  // JSON format
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>
      let posture: EulerPosture | null = null
      let quaternion: Quat | null = null

      if (typeof obj.qw === 'number' && typeof obj.qx === 'number' && typeof obj.qy === 'number' && typeof obj.qz === 'number') {
        quaternion = quatNormalize([obj.qw, obj.qx, obj.qy, obj.qz])
        posture = quaternionToEuler(obj.qw, obj.qx, obj.qy, obj.qz)
      } else if (typeof obj.alpha === 'number' || typeof obj.beta === 'number' || typeof obj.gamma === 'number') {
        const alpha = Number(obj.alpha ?? 0)
        const beta = Number(obj.beta ?? 45)
        const gamma = Number(obj.gamma ?? 0)
        posture = deviceOrientationToEuler(alpha, beta, gamma)
        quaternion = deviceOrientationToQuat(alpha, beta, gamma)
      } else if (typeof obj.yaw === 'number' || typeof obj.pitch === 'number' || typeof obj.roll === 'number') {
        const y = Number(obj.yaw ?? 0)
        const p = Number(obj.pitch ?? 0)
        const r = Number(obj.roll ?? 0)
        const isDeg = Math.max(Math.abs(y), Math.abs(p), Math.abs(r)) > Math.PI * 2 + 0.1
        posture = isDeg ? { yaw: y * DEG_TO_RAD, pitch: p * DEG_TO_RAD, roll: r * DEG_TO_RAD } : { yaw: y, pitch: p, roll: r }
        quaternion = quatFromYawPitchRoll(posture.yaw, posture.pitch, posture.roll)
      }

      if (!posture || !quaternion) return null
      let latencyMs: number | undefined
      if (typeof obj.rttMs === 'number' && Number.isFinite(obj.rttMs) && obj.rttMs >= 0) {
        latencyMs = Math.round(obj.rttMs * 10) / 10
      } else if (typeof obj.ts === 'number' && Number.isFinite(obj.ts)) {
        const diff = nowMs - obj.ts
        if (diff >= 0 && diff < 10000) latencyMs = Math.round(diff * 10) / 10
      }
      const move = typeof obj.move === 'string' && obj.move.trim() ? obj.move.trim() : undefined
      return { posture, quaternion, latencyMs, move, source: 'phone-ble' }
    } catch {
      return null
    }
  }

  // CSV format: "yaw,pitch,roll" or "Y:10,P:20,R:-5"
  const parts = text.split(/[,\s;]+/).filter(Boolean)
  if (parts.length >= 3) {
    const nums = parts.slice(0, 3).map((seg) => Number(seg.replace(/^[a-zA-Z]+:/, '')))
    if (nums.every((n) => Number.isFinite(n))) {
      const isDeg = Math.max(Math.abs(nums[0]), Math.abs(nums[1]), Math.abs(nums[2])) > Math.PI * 2 + 0.1
      const posture: EulerPosture = isDeg
        ? { yaw: nums[0] * DEG_TO_RAD, pitch: nums[1] * DEG_TO_RAD, roll: nums[2] * DEG_TO_RAD }
        : { yaw: nums[0], pitch: nums[1], roll: nums[2] }
      return {
        posture,
        quaternion: quatFromYawPitchRoll(posture.yaw, posture.pitch, posture.roll),
        source: 'phone-ble'
      }
    }
  }

  return null
}

/**
 * Computes rolling latency (ms), jitter (ms), and packet sampling frequency (Hz).
 */
export function computeLatencyMetrics(
  latencySamplesMs: readonly number[],
  packetTimestampsMs: readonly number[]
): LatencyMetrics {
  const validLat = latencySamplesMs.filter((n) => Number.isFinite(n) && n >= 0)
  let sampleRateHz = 0
  if (packetTimestampsMs.length >= 2) {
    const spanMs = packetTimestampsMs[packetTimestampsMs.length - 1] - packetTimestampsMs[0]
    if (spanMs > 0) {
      sampleRateHz = Math.round(((packetTimestampsMs.length - 1) / (spanMs / 1000)) * 10) / 10
    }
  }

  if (validLat.length === 0) {
    return {
      currentMs: null,
      avgMs: null,
      minMs: null,
      maxMs: null,
      jitterMs: null,
      sampleRateHz,
      sampleCount: packetTimestampsMs.length
    }
  }

  const currentMs = Math.round(validLat[validLat.length - 1] * 10) / 10
  const sum = validLat.reduce((acc, v) => acc + v, 0)
  const avgRaw = sum / validLat.length
  const minMs = Math.round(Math.min(...validLat) * 10) / 10
  const maxMs = Math.round(Math.max(...validLat) * 10) / 10

  // Mean absolute consecutive delta = standard network/BLE jitter metric
  let jitterRaw = 0
  if (validLat.length >= 2) {
    let diffSum = 0
    for (let i = 1; i < validLat.length; i++) {
      diffSum += Math.abs(validLat[i] - validLat[i - 1])
    }
    jitterRaw = diffSum / (validLat.length - 1)
  }

  return {
    currentMs,
    avgMs: Math.round(avgRaw * 10) / 10,
    minMs,
    maxMs,
    jitterMs: Math.round(jitterRaw * 10) / 10,
    sampleRateHz,
    sampleCount: Math.max(validLat.length, packetTimestampsMs.length)
  }
}
