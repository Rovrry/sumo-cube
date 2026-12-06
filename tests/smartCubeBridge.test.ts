import { describe, expect, it } from 'vitest'
import {
  aes128DecryptBlock,
  aes128EncryptBlock,
  crc16Modbus,
  decodeCubePacket,
  deriveMacSaltedKeyIv,
  encodeCubePacket
} from '@/core/smartCubeCrypto'
import {
  GAN_GEN2_KEY_BASE,
  GAN_GEN2_IV_BASE,
  identifySmartCubeBrand,
  parseGanGen2Frame,
  parseMoyuMhcTurn,
  parseQiyiPayload,
  quaternionToEuler
} from '@/core/smartCubeProtocols'
import { WORLD_RECORD_PRESETS } from '@/data/presets/worldRecords'
import { applyMoveToCubies, createSolvedCubies, isCubiesSolved } from '@/core/cube3dEngine'
import { expandFormulaMoves, FACE_HEX } from '@/core/cubeSimulator'
import { generateQrDataUri, generateQrMatrix } from '@/core/qrCodeSvg'
import {
  computeLatencyMetrics,
  deviceOrientationToEuler,
  parsePhoneBleGyroPayload
} from '@/core/phoneGyroProtocol'
import {
  buildSolveTimeline,
  computeVideoCanvasLayout,
  getVideoDimensions
} from '@/core/solveVideoExporter'

describe('smartCubeCrypto (AES-128, MAC key derivation, CRC16)', () => {
  it('round-trips AES-128 ECB against NIST FIPS-197 Appendix B test vector', () => {
    const key = new Uint8Array([
      0x2b, 0x7e, 0x15, 0x16, 0x28, 0xae, 0xd2, 0xa6,
      0xab, 0xf7, 0x15, 0x88, 0x09, 0xcf, 0x4f, 0x3c
    ])
    const plain = new Uint8Array([
      0x32, 0x43, 0xf6, 0xa8, 0x88, 0x5a, 0x30, 0x8d,
      0x31, 0x31, 0x98, 0xa2, 0xe0, 0x37, 0x07, 0x34
    ])
    const expectedCipher = new Uint8Array([
      0x39, 0x25, 0x84, 0x1d, 0x02, 0xdc, 0x09, 0xfb,
      0xdc, 0x11, 0x85, 0x97, 0x19, 0x6a, 0x0b, 0x32
    ])

    const enc = aes128EncryptBlock(plain, key)
    expect(Array.from(enc)).toEqual(Array.from(expectedCipher))

    const dec = aes128DecryptBlock(enc, key)
    expect(Array.from(dec)).toEqual(Array.from(plain))
  })

  it('round-trips 20-byte GAN/MY3 overlapping CBC-XOR packet encryption & decryption', () => {
    const mac = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff])
    const derived = deriveMacSaltedKeyIv(GAN_GEN2_KEY_BASE, GAN_GEN2_IV_BASE, mac)
    const original = new Uint8Array([
      0x21, 0x05, 0x40, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77,
      0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x12, 0x34, 0x56
    ])

    const encrypted = encodeCubePacket(original, derived.key, derived.iv)
    expect(Array.from(encrypted)).not.toEqual(Array.from(original))
    const decrypted = decodeCubePacket(encrypted, derived.key, derived.iv)
    expect(Array.from(decrypted)).toEqual(Array.from(original))
  })

  it('computes standard CRC-16/Modbus ("123456789" === 0x4B37)', () => {
    const bytes = new TextEncoder().encode('123456789')
    expect(crc16Modbus(bytes)).toBe(0x4b37)
  })
})

describe('smartCubeProtocols (GAN Gen2, CubeBridge, MoYu MHC/MY3, QiYi QYSC)', () => {
  it('identifies brand profiles from BLE advertised names', () => {
    expect(identifySmartCubeBrand('GAN356iCarry')).toBe('gan-gen2')
    expect(identifySmartCubeBrand('GAN-12ui')).toBe('gan-gen2')
    expect(identifySmartCubeBrand('MHC-1234')).toBe('moyu-mhc')
    expect(identifySmartCubeBrand('WCU_MY3_ABCD')).toBe('moyu-my3')
    expect(identifySmartCubeBrand('QY-QYSC-S-0011')).toBe('qiyi-qysc')
  })

  it('parses GAN Gen2 move, battery, and gyro quaternion frames cleanly', () => {
    // Mode 9 (battery = 87%): bits[0:4] = 9, bits[8:16] = 87
    const batFrame = new Uint8Array(20)
    batFrame[0] = 0x90
    batFrame[1] = 87
    const batEvt = parseGanGen2Frame(batFrame)
    expect(batEvt).toEqual({ kind: 'battery', level: 87 })

    // Mode 2 (move): serial = 5, slot0 move = (face=1(R) << 1) | power=0(CW) => 2
    // bits[0:4]=2, bits[4:12]=5 => byte0 = 0x20, byte1 = 0x50 | (2 >> 1)...
    const moveFrame = new Uint8Array(20)
    // Helper: bit0..3 = 0010, bit4..11 = 00000101, bit12..16 = 00010 (face=1 R, power=0 CW)
    moveFrame[0] = 0b0010_0000
    moveFrame[1] = 0b0101_0001
    moveFrame[2] = 0b0000_0000
    const mvEvt = parseGanGen2Frame(moveFrame)
    expect(mvEvt?.kind).toBe('move')
    if (mvEvt?.kind === 'move') {
      expect(mvEvt.serial).toBe(5)
      expect(mvEvt.moves[0]).toBe('R')
    }

    // Mode 1 (gyro identity quaternion w=32767, x=0, y=0, z=0)
    const gyroFrame = new Uint8Array(20)
    gyroFrame[0] = 0x17
    gyroFrame[1] = 0xff
    gyroFrame[2] = 0xf0
    const gyroEvt = parseGanGen2Frame(gyroFrame)
    expect(gyroEvt?.kind).toBe('gyro')

    const euler = quaternionToEuler(1, 0, 0, 0)
    expect(Math.abs(euler.yaw)).toBeLessThan(0.001)
    expect(Math.abs(euler.pitch)).toBeLessThan(0.001)
  })

  it('parses MoYu MHC turn bytes and QiYi QY-QYSC state/move packets', () => {
    expect(parseMoyuMhcTurn(new Uint8Array([0, 1]))).toBe('D')
    expect(parseMoyuMhcTurn(new Uint8Array([5, 0xff]))).toBe("U'")

    // QiYi opcode 0x03 move byte: raw=1 -> axis=QY_AXIS_MAP[0]=4(L), odd -> CCW (L')
    const qyPayload = new Uint8Array(40)
    qyPayload[0] = 0xfe
    qyPayload[2] = 0x03
    qyPayload[34] = 1
    qyPayload[35] = 92
    const qyEvt = parseQiyiPayload(qyPayload)
    expect(qyEvt?.move).toBe("L'")
    expect(qyEvt?.battery).toBe(92)
  })
})

describe('World Record 3x3 presets mathematical verification', () => {
  it('mathematically proves every bundled World Record scramble + inspection + solution solves the 3D cube', () => {
    expect(WORLD_RECORD_PRESETS.length).toBeGreaterThanOrEqual(3)
    for (const preset of WORLD_RECORD_PRESETS) {
      let cubies = createSolvedCubies(3)
      for (const mv of expandFormulaMoves(preset.scramble)) {
        cubies = applyMoveToCubies(cubies, mv, 3)
      }
      expect(isCubiesSolved(cubies)).toBe(false)

      const fullSolveMoves = expandFormulaMoves(`${preset.inspection} ${preset.solution}`)
      expect(fullSolveMoves.length).toBeGreaterThanOrEqual(20)
      for (const mv of fullSolveMoves) {
        cubies = applyMoveToCubies(cubies, mv, 3)
      }
      expect(isCubiesSolved(cubies), `WR preset "${preset.id}" must solve cleanly`).toBe(true)
    }
  })
})

describe('solveVideoExporter timeline & layout engine', () => {
  it('computes distinct 16:9 landscape and 9:16 portrait dimensions and non-overlapping layout regions', () => {
    const land = getVideoDimensions('landscape')
    const port = getVideoDimensions('portrait')
    expect(land).toEqual({ width: 1280, height: 720 })
    expect(port).toEqual({ width: 720, height: 1280 })

    const landLayout = computeVideoCanvasLayout('landscape')
    const portLayout = computeVideoCanvasLayout('portrait')
    expect(landLayout.captionBox.y).toBeGreaterThanOrEqual(landLayout.stageBox.y + landLayout.stageBox.height)
    expect(portLayout.captionBox.y).toBeGreaterThanOrEqual(portLayout.stageBox.y + portLayout.stageBox.height)
  })

  it('builds a monotonic solve animation timeline scaled by playback speed', () => {
    const tl1x = buildSolveTimeline("R U R' U'", 2000, 1)
    const tlHalf = buildSolveTimeline("R U R' U'", 2000, 0.5)
    expect(tl1x.moves.length).toBe(4)
    expect(tlHalf.totalDurationMs).toBeGreaterThan(tl1x.totalDurationMs)
    for (let i = 1; i < tl1x.segments.length; i++) {
      expect(tl1x.segments[i].startMs).toBeGreaterThanOrEqual(tl1x.segments[i - 1].endMs)
    }
  })
})

describe('phoneGyroProtocol (phone BLE gyro parser & latency telemetry)', () => {
  it('converts DeviceOrientation degrees to continuous radians and parses JSON, CSV, and binary payloads', () => {
    const neutral = deviceOrientationToEuler(0, 45, 0)
    expect(neutral.yaw).toBeCloseTo(0, 5)
    expect(neutral.pitch).toBeCloseTo(0, 5)
    expect(neutral.roll).toBeCloseTo(0, 5)

    const enc = new TextEncoder()
    const jsonSample = parsePhoneBleGyroPayload(
      enc.encode(JSON.stringify({ alpha: 90, beta: 60, gamma: -15, rttMs: 14.5, move: "R'" }))
    )
    expect(jsonSample).not.toBeNull()
    expect(jsonSample!.posture.yaw).toBeCloseTo(Math.PI / 2, 3)
    expect(jsonSample!.latencyMs).toBe(14.5)
    expect(jsonSample!.move).toBe("R'")

    const csvSample = parsePhoneBleGyroPayload(enc.encode('45,-30,15'))
    expect(csvSample).not.toBeNull()
    expect(csvSample!.posture.yaw).toBeCloseTo(Math.PI / 4, 3)

    const binBuf = new ArrayBuffer(12)
    const f32 = new Float32Array(binBuf)
    f32[0] = 0.5
    f32[1] = -0.25
    f32[2] = 0.1
    const binSample = parsePhoneBleGyroPayload(new Uint8Array(binBuf))
    expect(binSample).not.toBeNull()
    expect(binSample!.posture.yaw).toBeCloseTo(0.5, 4)
    expect(binSample!.posture.pitch).toBeCloseTo(-0.25, 4)
  })

  it('computes RTT current/avg/min/max/jitter and sampling rate Hz accurately', () => {
    const metrics = computeLatencyMetrics([10, 14, 12, 16], [1000, 1020, 1040, 1060])
    expect(metrics.currentMs).toBe(16)
    expect(metrics.avgMs).toBe(13)
    expect(metrics.minMs).toBe(10)
    expect(metrics.maxMs).toBe(16)
    expect(metrics.jitterMs).toBe(3.3)
    expect(metrics.sampleRateHz).toBe(50)
  })
})

describe('WCA standard Rubik cube color scheme & offline QR code generator', () => {
  it('enforces real Western WCA BOY chirality (Yellow top + Green front => Orange right, Red left)', () => {
    expect(FACE_HEX.U).toBe('#FACC15') // Yellow
    expect(FACE_HEX.D).toBe('#F8FAFC') // White
    expect(FACE_HEX.F).toBe('#22C55E') // Green
    expect(FACE_HEX.B).toBe('#3B82F6') // Blue
    expect(FACE_HEX.R).toBe('#F97316') // Orange (right of Green when Yellow is on top)
    expect(FACE_HEX.L).toBe('#EF4444') // Red (left of Green when Yellow is on top)
  })

  it('generates a valid ISO/IEC 18004 offline QR matrix and SVG data URI for LAN URLs', () => {
    const url = 'https://192.168.1.105:48291'
    const qr = generateQrMatrix(url)
    expect(qr.version).toBeGreaterThanOrEqual(2)
    expect(qr.size).toBe(qr.version * 4 + 17)
    // Verify 3 corner finder centers (3,3), (3, size-4), (size-4, 3) and dark module (size-8, 8)
    expect(qr.modules[3][3]).toBe(true)
    expect(qr.modules[3][qr.size - 4]).toBe(true)
    expect(qr.modules[qr.size - 4][3]).toBe(true)
    expect(qr.modules[qr.size - 8][8]).toBe(true)

    const uri = generateQrDataUri(url)
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
  })
})
