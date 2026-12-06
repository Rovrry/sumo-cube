/**
 * Clean-room TypeScript BLE interoperability profiles and packet parsers for
 * multi-brand smart cubes and CubeBridge ESP32 gateways.
 *
 * Supported hardware protocols:
 * - GAN Gen2 & CubeBridge Gateway ("GAN356iCarry", "GAN*", "MG*", "AiCube*")
 * - MoYu MHC (Service 0x1000)
 * - MoYu WCU_MY3 / WeiLong AI (Service 0783b03e-...)
 * - QiYi QY-QYSC (Service 0xFFF0, Char 0xFFF6)
 */

export type SmartCubeBrandId = 'virtual' | 'gan-gen2' | 'moyu-mhc' | 'moyu-my3' | 'qiyi-qysc'

export interface SmartCubeBrandProfile {
  id: Exclude<SmartCubeBrandId, 'virtual'>
  label: string
  shortLabel: string
  serviceUuid: string | number
  notifyUuid: string | number
  writeUuid: string | number
  namePrefixes: string[]
  supportsGyro: boolean
  notes: string
}

// Publicly documented interoperability protocol constants
export const GAN_GEN2_KEY_BASE = new Uint8Array([1, 2, 66, 40, 49, 145, 22, 7, 32, 5, 24, 84, 66, 17, 18, 83])
export const GAN_GEN2_IV_BASE = new Uint8Array([17, 3, 50, 40, 33, 1, 118, 39, 32, 149, 120, 20, 50, 18, 2, 67])

export const GAN_AICUBE_KEY_BASE = new Uint8Array([5, 18, 2, 69, 2, 1, 41, 86, 18, 120, 18, 118, 129, 1, 8, 3])
export const GAN_AICUBE_IV_BASE = new Uint8Array([1, 68, 40, 6, 134, 33, 34, 40, 81, 5, 8, 49, 130, 2, 33, 6])

export const MOYU_MY3_KEY_BASE = new Uint8Array([21, 119, 58, 92, 103, 14, 45, 31, 23, 103, 42, 19, 155, 103, 82, 87])
export const MOYU_MY3_IV_BASE = new Uint8Array([17, 35, 38, 37, 134, 42, 44, 59, 85, 6, 127, 49, 126, 103, 33, 87])

export const QIYI_AES_KEY = new Uint8Array([87, 177, 249, 171, 205, 90, 232, 167, 156, 185, 140, 231, 87, 140, 81, 8])

export const SMART_CUBE_PROFILES: readonly SmartCubeBrandProfile[] = [
  {
    id: 'gan-gen2',
    label: 'GAN Gen2 / CubeBridge 网关',
    shortLabel: 'GAN / CubeBridge',
    serviceUuid: '6e400001-b5a3-f393-e0a9-e50e24dc4179',
    notifyUuid: '28be4cb6-cd67-11e9-a32f-2a2ae2dbcce4',
    writeUuid: '28be4a4a-cd67-11e9-a32f-2a2ae2dbcce4',
    namePrefixes: ['GAN', 'MG', 'AiCube'],
    supportsGyro: true,
    notes: '兼容 GAN 356 iCarry / i3 / 12ui 及 ESP32 CubeBridge 广播的 GAN356iCarry'
  },
  {
    id: 'moyu-mhc',
    label: '魔域 MoYu MHC',
    shortLabel: '魔域 MHC',
    serviceUuid: 0x1000,
    notifyUuid: 0x1003,
    writeUuid: 0x1001,
    namePrefixes: ['MHC'],
    supportsGyro: false,
    notes: '服务 0x1000，明文转动上报（经典魔域智能魔方）'
  },
  {
    id: 'moyu-my3',
    label: '魔域 MoYu WCU_MY3 / 威龙 AI',
    shortLabel: '魔域 MY3',
    serviceUuid: '0783b03e-7735-b5a0-1760-a305d2795cb0',
    notifyUuid: '0783b03e-7735-b5a0-1760-a305d2795cb1',
    writeUuid: '0783b03e-7735-b5a0-1760-a305d2795cb2',
    namePrefixes: ['WCU_MY3', 'MY3'],
    supportsGyro: true,
    notes: '支持 MAC 派生 AES 加密、54 贴纸同步与陀螺仪姿态上报'
  },
  {
    id: 'qiyi-qysc',
    label: '奇艺 QiYi QY-QYSC',
    shortLabel: '奇艺 QYSC',
    serviceUuid: 0xfff0,
    notifyUuid: 0xfff6,
    writeUuid: 0xfff6,
    namePrefixes: ['QY-QYSC'],
    supportsGyro: false,
    notes: '服务 0xFFF0，AES-128-ECB + CRC16-Modbus 协议'
  }
]

const URFDLB = ['U', 'R', 'F', 'D', 'L', 'B'] as const
const MHC_AXIS_MAP = [3, 4, 5, 1, 2, 0] as const // -> D L B R F U
const QY_AXIS_MAP = [4, 1, 3, 0, 2, 5] as const // -> L R D U F B

export function identifySmartCubeBrand(deviceName: string): Exclude<SmartCubeBrandId, 'virtual'> | null {
  const name = deviceName.trim()
  if (!name) return null
  if (/^(GAN|MG|AiCube)/i.test(name)) return 'gan-gen2'
  if (/^MHC/i.test(name)) return 'moyu-mhc'
  if (/^(WCU_MY3|MY3)/i.test(name)) return 'moyu-my3'
  if (/^QY-QYSC/i.test(name)) return 'qiyi-qysc'
  return null
}

export function buildWebBluetoothRequestOptions(): {
  filters: Array<{ namePrefix?: string; services?: Array<string | number> }>
  optionalServices: Array<string | number>
} {
  const filters: Array<{ namePrefix?: string; services?: Array<string | number> }> = []
  const optionalServices: Array<string | number> = [0x180a]

  for (const profile of SMART_CUBE_PROFILES) {
    optionalServices.push(profile.serviceUuid)
    for (const prefix of profile.namePrefixes) {
      filters.push({ namePrefix: prefix })
    }
  }
  return { filters, optionalServices }
}

function readBitsMsb(buf: Uint8Array, startBit: number, bitLen: number): number {
  let val = 0
  for (let i = 0; i < bitLen; i++) {
    const bp = startBit + i
    const byteIdx = bp >> 3
    const bitInByte = 7 - (bp & 7)
    const bit = byteIdx < buf.length ? (buf[byteIdx] >> bitInByte) & 1 : 0
    val = (val << 1) | bit
  }
  return val
}

function toSignedInt16(u16: number): number {
  return u16 >= 0x8000 ? u16 - 0x10000 : u16
}

export interface EulerPosture {
  yaw: number
  pitch: number
  roll: number
}

/**
 * Converts a normalized unit quaternion (w, x, y, z) to camera-compatible Euler angles (radians).
 */
export function quaternionToEuler(w: number, x: number, y: number, z: number): EulerPosture {
  const norm = Math.hypot(w, x, y, z) || 1
  const qw = w / norm
  const qx = x / norm
  const qy = y / norm
  const qz = z / norm

  const sinrCosp = 2 * (qw * qx + qy * qz)
  const cosrCosp = 1 - 2 * (qx * qx + qy * qy)
  const pitch = Math.atan2(sinrCosp, cosrCosp)

  const sinp = Math.max(-1, Math.min(1, 2 * (qw * qy - qz * qx)))
  const yaw = Math.asin(sinp)

  const sinyCosp = 2 * (qw * qz + qx * qy)
  const cosyCosp = 1 - 2 * (qy * qy + qz * qz)
  const roll = Math.atan2(sinyCosp, cosyCosp)

  return { yaw, pitch, roll }
}

export type GanGen2ParsedFrame =
  | { kind: 'gyro'; posture: EulerPosture; quaternion: [number, number, number, number] }
  | { kind: 'move'; serial: number; moves: string[] }
  | { kind: 'facelets'; serial: number }
  | { kind: 'battery'; level: number }

/**
 * Parses a decrypted 20-byte GAN Gen2 (and CubeBridge virtual GAN356iCarry) notification frame.
 */
export function parseGanGen2Frame(frame: Uint8Array): GanGen2ParsedFrame | null {
  if (frame.length < 16) return null
  const mode = readBitsMsb(frame, 0, 4)

  if (mode === 1) {
    // Gyro quaternion (Q15 signed 16-bit)
    const qw = toSignedInt16(readBitsMsb(frame, 4, 16)) / 32767
    const qx = toSignedInt16(readBitsMsb(frame, 20, 16)) / 32767
    const qy = toSignedInt16(readBitsMsb(frame, 36, 16)) / 32767
    const qz = toSignedInt16(readBitsMsb(frame, 52, 16)) / 32767
    return {
      kind: 'gyro',
      quaternion: [qw, qx, qy, qz],
      posture: quaternionToEuler(qw, qx, qy, qz)
    }
  }

  if (mode === 2) {
    const serial = readBitsMsb(frame, 4, 8)
    const moves: string[] = []
    for (let slot = 0; slot < 7; slot++) {
      const code = readBitsMsb(frame, 12 + slot * 5, 5)
      const faceIdx = code >> 1
      const power = code & 1
      if (faceIdx >= 0 && faceIdx < 6) {
        moves.push(power === 1 ? `${URFDLB[faceIdx]}'` : URFDLB[faceIdx])
      }
    }
    return { kind: 'move', serial, moves }
  }

  if (mode === 4) {
    const serial = readBitsMsb(frame, 4, 8)
    return { kind: 'facelets', serial }
  }

  if (mode === 9) {
    const level = Math.min(100, Math.max(0, readBitsMsb(frame, 8, 8)))
    return { kind: 'battery', level }
  }

  return null
}

/**
 * Parses a MoYu MHC plaintext turn notification (characteristic 0x1003).
 */
export function parseMoyuMhcTurn(bytes: Uint8Array): string | null {
  if (bytes.length < 2) return null
  const rawFace = bytes[0]
  if (rawFace > 5) return null
  const faceIdx = MHC_AXIS_MAP[rawFace]
  const dirByte = bytes[1]
  // 0x01 = CW, 0xFF (-1 signed) = CCW
  const isCcw = dirByte >= 0x80
  return isCcw ? `${URFDLB[faceIdx]}'` : URFDLB[faceIdx]
}

/**
 * Parses a decrypted QiYi QY-QYSC notification payload (opcode 0x03 state+move).
 */
export function parseQiyiPayload(payload: Uint8Array): {
  opcode: number
  move: string | null
  battery: number | null
} | null {
  if (payload.length < 36 || payload[0] !== 0xfe) return null
  const opcode = payload[2]
  if (opcode !== 0x03 && opcode !== 0x02) return null

  const rawMove = payload[34]
  let move: string | null = null
  if (rawMove >= 1 && rawMove <= 12) {
    const faceIdx = QY_AXIS_MAP[(rawMove - 1) >> 1]
    const isCcw = rawMove % 2 === 1
    move = isCcw ? `${URFDLB[faceIdx]}'` : URFDLB[faceIdx]
  }
  const battery = payload[35] <= 100 ? payload[35] : null
  return { opcode, move, battery }
}

export function parseMacAddressString(macStr: string): Uint8Array | null {
  const parts = macStr
    .trim()
    .split(/[:-]/)
    .filter(Boolean)
  if (parts.length !== 6) return null
  const bytes = new Uint8Array(6)
  for (let i = 0; i < 6; i++) {
    const val = Number.parseInt(parts[i], 16)
    if (!Number.isFinite(val) || val < 0 || val > 255) return null
    bytes[i] = val
  }
  return bytes
}
