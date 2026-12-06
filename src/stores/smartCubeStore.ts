import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  applyMoveToCubies,
  createSolvedCubies,
  extractCubieFacesGrid,
  isCubiesSolved,
  type Cubie3D
} from '@/core/cube3dEngine'
import { expandFormulaMoves } from '@/core/cubeSimulator'
import { aes128DecryptBlock, decodeCubePacket, deriveMacSaltedKeyIv } from '@/core/smartCubeCrypto'
import {
  buildWebBluetoothRequestOptions,
  GAN_AICUBE_IV_BASE,
  GAN_AICUBE_KEY_BASE,
  GAN_GEN2_IV_BASE,
  GAN_GEN2_KEY_BASE,
  identifySmartCubeBrand,
  MOYU_MY3_IV_BASE,
  MOYU_MY3_KEY_BASE,
  parseGanGen2Frame,
  parseMacAddressString,
  parseMoyuMhcTurn,
  parseQiyiPayload,
  QIYI_AES_KEY,
  SMART_CUBE_PROFILES,
  type EulerPosture,
  type SmartCubeBrandId
} from '@/core/smartCubeProtocols'
import {
  computeLatencyMetrics,
  deviceOrientationToEuler,
  parsePhoneBleGyroPayload,
  type LatencyMetrics
} from '@/core/phoneGyroProtocol'
import { WORLD_RECORD_PRESETS, type WorldRecordPreset } from '@/data/presets/worldRecords'
import type { BluetoothDeviceSummary, PhoneGyroBridgeInfo } from '@/types/domain'
import { platformBridge } from '@/utils/platformBridge'

export interface SmartCubeMoveEvent {
  seq: number
  move: string
  source: string
  timestamp: string
}

export interface SolveVideoDraftPayload {
  title: string
  subtitle?: string
  dateLabel?: string
  scramble: string
  inspection?: string
  solution: string
  durationMs: number
  presetId?: string
}

type MoveSubscriber = (move: string, isSolvedAfter: boolean) => void

interface WebBluetoothCharacteristicLike extends EventTarget {
  startNotifications: () => Promise<WebBluetoothCharacteristicLike>
  stopNotifications?: () => Promise<void>
  readValue?: () => Promise<DataView>
  writeValue?: (value: BufferSource) => Promise<void>
  value?: DataView
}

interface WebBluetoothServiceLike {
  getCharacteristic: (uuid: string | number) => Promise<WebBluetoothCharacteristicLike>
}

interface WebBluetoothServerLike {
  connected: boolean
  connect: () => Promise<WebBluetoothServerLike>
  disconnect: () => void
  getPrimaryService: (uuid: string | number) => Promise<WebBluetoothServiceLike>
}

interface WebBluetoothDeviceLike extends EventTarget {
  id: string
  name?: string
  gatt?: WebBluetoothServerLike
}

function nowTimeText(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export const useSmartCubeStore = defineStore('smartCube', () => {
  const defaultPreset = WORLD_RECORD_PRESETS[0]

  // Connection state
  const connectionStatus = ref<'disconnected' | 'scanning' | 'connecting' | 'connected' | 'error'>('disconnected')
  const connectionMode = ref<'none' | 'bluetooth' | 'phone-ble' | 'phone-bridge' | 'virtual'>('none')
  const brandId = ref<SmartCubeBrandId>('virtual')
  const deviceName = ref('')
  const macAddress = ref('')
  const batteryLevel = ref<number | null>(null)
  const supportsGyro = ref(true)
  const errorMessage = ref('')
  const statusNotice = ref('')
  const discoveredBleDevices = ref<BluetoothDeviceSummary[]>([])
  const blePickerVisible = ref(false)
  const blePickerMode = ref<'cube' | 'phone'>('cube')

  // Phone Gyro Bridge + Latency Telemetry
  const phoneBridgeInfo = ref<PhoneGyroBridgeInfo>({
    running: false,
    protocol: 'https',
    port: 0,
    urls: [],
    adbCommand: ''
  })
  const latencySamples = ref<number[]>([])
  const packetTimestamps = ref<number[]>([])
  const phoneBleGyroActive = ref(false)

  // Live 3D / 54-sticker cube state
  const cubies = ref<Cubie3D[]>(createSolvedCubies(3))
  const lastMoveToken = ref('')
  const lastMoveSeq = ref(0)
  const moveLog = ref<SmartCubeMoveEvent[]>([])

  // Live 3-DOF gyroscope posture (radians)
  const rawGyro = ref<EulerPosture>({ yaw: 0, pitch: 0, roll: 0 })
  const gyroOffset = ref<EulerPosture>({ yaw: 0, pitch: 0, roll: 0 })
  const gyroEnabled = ref(true)

  // Solve & Video Draft state (shared with TimerView)
  const selectedPresetId = ref<string>(defaultPreset.id)
  const draftTitle = ref(defaultPreset.title)
  const draftSubtitle = ref(`${defaultPreset.competition} · ${defaultPreset.date}`)
  const draftDateLabel = ref(defaultPreset.date)
  const draftScramble = ref(defaultPreset.scramble)
  const draftInspection = ref(defaultPreset.inspection)
  const draftSolution = ref(defaultPreset.solution)
  const draftDurationMs = ref(defaultPreset.timeMs)

  // Simulation playback state
  const isSimulating = ref(false)
  const simulationSpeed = ref<number>(0.5)
  const activeSimMoveIndex = ref(-1)
  const simElapsedMs = ref(0)

  // Live recorded solve moves when user turns connected smart cube
  const recordedMoves = ref<string[]>([])

  // Internal handles
  let activeBleDevice: WebBluetoothDeviceLike | null = null
  let activeNotifyChar: WebBluetoothCharacteristicLike | null = null
  let removeBleListListener: (() => void) | null = null
  let removePhonePacketListener: (() => void) | null = null
  let blePingIntervalId: ReturnType<typeof setInterval> | null = null
  let simTimerId: ReturnType<typeof setTimeout> | null = null
  let lastGanMoveCounter = -1
  let moveSeqCounter = 0
  const subscribers = new Set<MoveSubscriber>()

  const isConnected = computed(() => connectionStatus.value === 'connected')
  const isSolved = computed(() => isCubiesSolved(cubies.value))
  const facesGrid = computed(() => extractCubieFacesGrid(cubies.value))
  const latencyMetrics = computed<LatencyMetrics>(() =>
    computeLatencyMetrics(latencySamples.value, packetTimestamps.value)
  )

  const calibratedGyro = computed<EulerPosture>(() => {
    if (!gyroEnabled.value || !supportsGyro.value) {
      return { yaw: 0, pitch: 0, roll: 0 }
    }
    return {
      yaw: rawGyro.value.yaw - gyroOffset.value.yaw,
      pitch: rawGyro.value.pitch - gyroOffset.value.pitch,
      roll: rawGyro.value.roll - gyroOffset.value.roll
    }
  })

  const brandLabel = computed(() => {
    if (connectionMode.value === 'virtual') return '虚拟智能魔方（本地仿真）'
    if (connectionMode.value === 'phone-ble') return `蓝牙手机 · ${deviceName.value || 'BLE'}`
    if (connectionMode.value === 'phone-bridge') return '手机真机陀螺仪通道'
    const profile = SMART_CUBE_PROFILES.find((p) => p.id === brandId.value)
    return profile?.label ?? '未连接'
  })

  function recordPacketTelemetry(latencyMs?: number): void {
    const now = performance.now()
    packetTimestamps.value = [...packetTimestamps.value.slice(-59), now]
    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0) {
      latencySamples.value = [...latencySamples.value.slice(-59), Math.round(latencyMs * 10) / 10]
    }
  }

  function resetLatencyStats(): void {
    latencySamples.value = []
    packetTimestamps.value = []
  }

  function stopBlePingLoop(): void {
    if (blePingIntervalId !== null) {
      clearInterval(blePingIntervalId)
      blePingIntervalId = null
    }
  }

  function subscribeMoves(fn: MoveSubscriber): () => void {
    subscribers.add(fn)
    return () => {
      subscribers.delete(fn)
    }
  }

  function appendMoveLog(move: string, source: string): void {
    moveSeqCounter += 1
    lastMoveSeq.value = moveSeqCounter
    lastMoveToken.value = move
    moveLog.value = [
      {
        seq: moveSeqCounter,
        move,
        source,
        timestamp: nowTimeText()
      },
      ...moveLog.value.slice(0, 59)
    ]
  }

  function applyIncomingMove(token: string, source = 'smart-cube', recordInSession = true): void {
    const clean = token.trim()
    if (!clean) return
    cubies.value = applyMoveToCubies(cubies.value, clean, 3)
    appendMoveLog(clean, source)
    if (recordInSession) {
      recordedMoves.value = [...recordedMoves.value, clean]
    }
    const solvedNow = isCubiesSolved(cubies.value)
    for (const fn of subscribers) {
      try {
        fn(clean, solvedNow)
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  function applyGyroPosture(euler: EulerPosture): void {
    rawGyro.value = {
      yaw: Number.isFinite(euler.yaw) ? euler.yaw : 0,
      pitch: Number.isFinite(euler.pitch) ? euler.pitch : 0,
      roll: Number.isFinite(euler.roll) ? euler.roll : 0
    }
  }

  function calibrateGyro(): void {
    gyroOffset.value = { ...rawGyro.value }
  }

  function resetCubeToSolved(): void {
    stopVirtualSimulation()
    cubies.value = createSolvedCubies(3)
    recordedMoves.value = []
    activeSimMoveIndex.value = -1
    simElapsedMs.value = 0
    lastMoveToken.value = ''
    rawGyro.value = { yaw: 0, pitch: 0, roll: 0 }
    gyroOffset.value = { yaw: 0, pitch: 0, roll: 0 }
  }

  function applyScrambleToCube(scramble: string, inspection = ''): void {
    stopVirtualSimulation()
    let next = createSolvedCubies(3)
    for (const mv of expandFormulaMoves(scramble)) {
      next = applyMoveToCubies(next, mv, 3)
    }
    for (const mv of expandFormulaMoves(inspection)) {
      next = applyMoveToCubies(next, mv, 3)
    }
    cubies.value = next
    recordedMoves.value = []
    activeSimMoveIndex.value = -1
    simElapsedMs.value = 0
    lastMoveToken.value = ''
  }

  function loadWorldRecordPreset(presetId: string): WorldRecordPreset | null {
    const preset = WORLD_RECORD_PRESETS.find((p) => p.id === presetId)
    if (!preset) return null
    loadSolveDraft({
      presetId: preset.id,
      title: preset.title,
      subtitle: `${preset.competition} · ${preset.date}`,
      dateLabel: preset.date,
      scramble: preset.scramble,
      inspection: preset.inspection,
      solution: preset.solution,
      durationMs: preset.timeMs
    })
    return preset
  }

  function loadSolveDraft(payload: SolveVideoDraftPayload): void {
    stopVirtualSimulation()
    selectedPresetId.value = payload.presetId ?? 'custom'
    draftTitle.value = payload.title
    draftSubtitle.value = payload.subtitle ?? ''
    draftDateLabel.value = payload.dateLabel ?? ''
    draftScramble.value = payload.scramble
    draftInspection.value = payload.inspection ?? ''
    draftSolution.value = payload.solution
    draftDurationMs.value = Math.max(500, Math.round(payload.durationMs || 3000))
    applyScrambleToCube(draftScramble.value, draftInspection.value)
  }

  function useRecordedMovesAsDraft(): void {
    if (recordedMoves.value.length === 0) return
    selectedPresetId.value = 'custom'
    draftTitle.value = '我的智能魔方实测复原'
    draftSubtitle.value = `${brandLabel.value} · ${recordedMoves.value.length} 步`
    draftDateLabel.value = new Date().toISOString().slice(0, 10)
    draftSolution.value = recordedMoves.value.join(' ')
    draftDurationMs.value = Math.max(1200, recordedMoves.value.length * 160)
  }

  function connectVirtualCube(): void {
    void disconnect()
    connectionStatus.value = 'connected'
    connectionMode.value = 'virtual'
    brandId.value = 'virtual'
    deviceName.value = 'CubeBridge-Virtual-3x3'
    macAddress.value = 'CB:00:00:00:08:00'
    batteryLevel.value = 100
    supportsGyro.value = true
    errorMessage.value = ''
    applyScrambleToCube(draftScramble.value, draftInspection.value)
  }

  function stopVirtualSimulation(): void {
    if (simTimerId !== null) {
      clearTimeout(simTimerId)
      simTimerId = null
    }
    isSimulating.value = false
  }

  function startVirtualSimulation(speedOverride?: number): void {
    if (typeof speedOverride === 'number' && speedOverride > 0) {
      simulationSpeed.value = speedOverride
    }
    if (!isConnected.value) {
      connectVirtualCube()
    }
    stopVirtualSimulation()

    const moves = expandFormulaMoves(draftSolution.value)
    if (moves.length === 0) {
      errorMessage.value = '当前还原步骤为空，请先选择世界纪录或输入还原步骤。'
      return
    }
    errorMessage.value = ''
    applyScrambleToCube(draftScramble.value, draftInspection.value)

    isSimulating.value = true
    activeSimMoveIndex.value = -1
    simElapsedMs.value = 0

    const speed = Math.max(0.2, Math.min(2, simulationSpeed.value))
    const baseStepMs = Math.max(85, Math.round(draftDurationMs.value / moves.length))
    const stepDelayMs = Math.max(70, Math.round(baseStepMs / speed))
    let idx = 0

    const runStep = () => {
      if (!isSimulating.value || idx >= moves.length) {
        isSimulating.value = false
        simElapsedMs.value = draftDurationMs.value
        rawGyro.value = { yaw: 0, pitch: 0, roll: 0 }
        return
      }

      const token = moves[idx]
      activeSimMoveIndex.value = idx
      simElapsedMs.value = Math.min(draftDurationMs.value, Math.round(((idx + 1) / moves.length) * draftDurationMs.value))

      // Subtle, realistic wrist tilt synced to turning axis so live gyro posture responds naturally
      const phase = (idx / Math.max(1, moves.length)) * Math.PI * 3
      const axisKick = token.startsWith('R') || token.startsWith('r') ? 0.14 : token.startsWith('L') ? -0.14 : 0
      rawGyro.value = {
        yaw: Math.sin(phase) * 0.14 + axisKick * 0.4,
        pitch: Math.cos(phase * 0.8) * 0.11,
        roll: Math.sin(phase * 1.15) * 0.09 + axisKick * 0.3
      }

      applyIncomingMove(token, '虚拟仿真', true)
      idx += 1

      if (idx < moves.length) {
        simTimerId = setTimeout(runStep, stepDelayMs)
      } else {
        simTimerId = setTimeout(() => {
          isSimulating.value = false
          rawGyro.value = { yaw: 0, pitch: 0, roll: 0 }
        }, 280)
      }
    }

    simTimerId = setTimeout(runStep, 220)
  }

  function triggerManualMove(token: string): void {
    if (!isConnected.value) {
      connectVirtualCube()
    }
    applyIncomingMove(token, connectionMode.value === 'virtual' ? '手动测试' : '本地输入', true)
  }

  async function selectDiscoveredBleDevice(deviceId: string): Promise<void> {
    blePickerVisible.value = false
    await platformBridge.selectBluetoothDevice?.(deviceId)
  }

  async function cancelBleScan(): Promise<void> {
    blePickerVisible.value = false
    discoveredBleDevices.value = []
    await platformBridge.selectBluetoothDevice?.('')
    if (connectionStatus.value === 'scanning') {
      connectionStatus.value = 'disconnected'
    }
  }

  async function ensureBluetoothReady(): Promise<{
    ok: boolean
    navBt?: { requestDevice: (opts: unknown) => Promise<WebBluetoothDeviceLike>; getAvailability?: () => Promise<boolean> }
  }> {
    const navBt = (navigator as Navigator & {
      bluetooth?: {
        requestDevice: (opts: unknown) => Promise<WebBluetoothDeviceLike>
        getAvailability?: () => Promise<boolean>
      }
    }).bluetooth

    // 1. Check real Linux BlueZ adapter power & rfkill state via Electron main process
    if (platformBridge.checkBluetoothStatus) {
      const btStatus = await platformBridge.checkBluetoothStatus()
      if (!btStatus.available) {
        connectionStatus.value = 'error'
        errorMessage.value = btStatus.message
        return { ok: false }
      }
    }

    // 2. Check Web Bluetooth API presence and browser adapter availability
    if (!navBt) {
      connectionStatus.value = 'error'
      errorMessage.value =
        '当前运行环境未启用 Web Bluetooth：请使用 Linux 桌面客户端并确认系统蓝牙已开启，或先点击“启动虚拟智能魔方”测试。'
      return { ok: false }
    }

    if (typeof navBt.getAvailability === 'function') {
      try {
        const available = await navBt.getAvailability()
        if (!available) {
          connectionStatus.value = 'error'
          errorMessage.value = '电脑蓝牙未开启：请先在系统顶部状态栏或系统设置中打开蓝牙开关，再重新点击连接。'
          return { ok: false }
        }
      } catch {
        // Proceed if browser throws on getAvailability
      }
    }

    return { ok: true, navBt }
  }

  async function connectBluetooth(macHint?: string): Promise<void> {
    const check = await ensureBluetoothReady()
    if (!check.ok || !check.navBt) return
    const navBt = check.navBt

    await disconnect()
    errorMessage.value = ''
    statusNotice.value = ''
    connectionStatus.value = 'scanning'
    blePickerMode.value = 'cube'
    discoveredBleDevices.value = []
    blePickerVisible.value = Boolean(window.cubebaseAPI?.onBluetoothDeviceList)
    lastGanMoveCounter = -1

    removeBleListListener?.()
    removeBleListListener =
      platformBridge.onBluetoothDeviceList?.((devices) => {
        discoveredBleDevices.value = devices
        blePickerVisible.value = true
      }) ?? null

    try {
      const options = buildWebBluetoothRequestOptions()
      const device = await navBt.requestDevice(options)
      blePickerVisible.value = false
      connectionStatus.value = 'connecting'

      const name = device.name || 'SmartCube'
      const detectedBrand = identifySmartCubeBrand(name) ?? 'gan-gen2'
      const profile = SMART_CUBE_PROFILES.find((p) => p.id === detectedBrand) ?? SMART_CUBE_PROFILES[0]

      if (!device.gatt) {
        throw new Error('蓝牙设备不支持 GATT 协议服务')
      }

      const server = await device.gatt.connect()
      const service = await server.getPrimaryService(profile.serviceUuid)
      const notifyChar = await service.getCharacteristic(profile.notifyUuid)

      activeBleDevice = device
      activeNotifyChar = notifyChar
      deviceName.value = name
      brandId.value = detectedBrand
      supportsGyro.value = profile.supportsGyro
      macAddress.value = (macHint || '').trim().toUpperCase()
      resetLatencyStats()

      const parsedMac = parseMacAddressString(macAddress.value)
      const fallbackMac = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06])
      const effectiveMac = parsedMac ?? fallbackMac

      const ganIsAi = /^AiCube/i.test(name)
      const ganCreds = deriveMacSaltedKeyIv(
        ganIsAi ? GAN_AICUBE_KEY_BASE : GAN_GEN2_KEY_BASE,
        ganIsAi ? GAN_AICUBE_IV_BASE : GAN_GEN2_IV_BASE,
        effectiveMac
      )
      const my3Creds = deriveMacSaltedKeyIv(MOYU_MY3_KEY_BASE, MOYU_MY3_IV_BASE, effectiveMac)

      const onNotify = (ev: Event) => {
        const target = ev.target as WebBluetoothCharacteristicLike | null
        const dv = target?.value
        if (!dv || dv.byteLength === 0) return
        const raw = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength)
        recordPacketTelemetry()

        if (detectedBrand === 'moyu-mhc') {
          const mv = parseMoyuMhcTurn(raw)
          if (mv) applyIncomingMove(mv, 'MoYu MHC', true)
          return
        }

        if (detectedBrand === 'gan-gen2' && raw.length >= 20) {
          const plain = decodeCubePacket(raw.slice(0, 20), ganCreds.key, ganCreds.iv)
          const parsed = parseGanGen2Frame(plain)
          if (!parsed) return
          if (parsed.kind === 'battery') {
            batteryLevel.value = parsed.level
          } else if (parsed.kind === 'gyro') {
            applyGyroPosture(parsed.posture)
          } else if (parsed.kind === 'move') {
            if (lastGanMoveCounter < 0) {
              lastGanMoveCounter = parsed.serial
              if (parsed.moves[0]) applyIncomingMove(parsed.moves[0], 'GAN Gen2', true)
            } else {
              const delta = (parsed.serial - lastGanMoveCounter + 256) & 0xff
              lastGanMoveCounter = parsed.serial
              const toReplay = parsed.moves.slice(0, Math.min(delta, parsed.moves.length)).reverse()
              for (const mv of toReplay) {
                applyIncomingMove(mv, 'GAN Gen2', true)
              }
            }
          }
          return
        }

        if (detectedBrand === 'moyu-my3' && raw.length >= 20) {
          const plain = decodeCubePacket(raw.slice(0, 20), my3Creds.key, my3Creds.iv)
          const parsed = parseGanGen2Frame(plain)
          if (parsed?.kind === 'battery') batteryLevel.value = parsed.level
          else if (parsed?.kind === 'gyro') applyGyroPosture(parsed.posture)
          else if (parsed?.kind === 'move' && parsed.moves[0]) {
            applyIncomingMove(parsed.moves[0], 'MoYu MY3', true)
          }
          return
        }

        if (detectedBrand === 'qiyi-qysc' && raw.length >= 16) {
          const plain = new Uint8Array(raw.length)
          for (let off = 0; off + 16 <= raw.length; off += 16) {
            plain.set(aes128DecryptBlock(raw.slice(off, off + 16), QIYI_AES_KEY), off)
          }
          const parsed = parseQiyiPayload(plain)
          if (parsed) {
            if (typeof parsed.battery === 'number') batteryLevel.value = parsed.battery
            if (parsed.move) {
              applyIncomingMove(parsed.move, 'QiYi QYSC', true)
            }
          }
        }
      }

      notifyChar.addEventListener('characteristicvaluechanged', onNotify)
      await notifyChar.startNotifications()

      device.addEventListener('gattserverdisconnected', () => {
        if (connectionMode.value === 'bluetooth') {
          connectionStatus.value = 'disconnected'
          connectionMode.value = 'none'
        }
      })

      connectionStatus.value = 'connected'
      connectionMode.value = 'bluetooth'
    } catch (err) {
      blePickerVisible.value = false
      const msg = err instanceof Error ? err.message : String(err)
      if (/User cancelled|cancelled the|canceled/i.test(msg)) {
        connectionStatus.value = 'disconnected'
        errorMessage.value = ''
      } else if (/adapter not available|globally disabled|Bluetooth turned off/i.test(msg)) {
        connectionStatus.value = 'error'
        errorMessage.value = '电脑蓝牙未开启或不可用：请先在系统右上角打开蓝牙开关，然后再重试连接。'
      } else {
        connectionStatus.value = 'error'
        errorMessage.value = `蓝牙连接失败：${msg}`
      }
    } finally {
      removeBleListListener?.()
      removeBleListListener = null
    }
  }

  /**
   * Connects to a nearby smartphone over Bluetooth (BLE) to test real Bluetooth link RTT latency
   * and (if a BLE IMU/UART peripheral app is running on the phone) live 3-axis gyroscope posture.
   */
  async function connectBluetoothPhone(): Promise<void> {
    const check = await ensureBluetoothReady()
    if (!check.ok || !check.navBt) return
    const navBt = check.navBt

    await disconnect()
    errorMessage.value = ''
    statusNotice.value = ''
    connectionStatus.value = 'scanning'
    blePickerMode.value = 'phone'
    discoveredBleDevices.value = []
    blePickerVisible.value = Boolean(window.cubebaseAPI?.onBluetoothDeviceList)
    phoneBleGyroActive.value = false

    removeBleListListener?.()
    removeBleListListener =
      platformBridge.onBluetoothDeviceList?.((devices) => {
        discoveredBleDevices.value = devices
        blePickerVisible.value = true
      }) ?? null

    try {
      const device = await navBt.requestDevice({
        acceptAllDevices: true,
        optionalServices: [
          0x1800,
          0x180f,
          0xffe0,
          '6e400001-b5a3-f393-e0a9-e50e24dc4179',
          '0000ffe0-0000-1000-8000-00805f9b34fb'
        ]
      })
      blePickerVisible.value = false
      connectionStatus.value = 'connecting'

      if (!device.gatt) {
        throw new Error('所选手机蓝牙设备不支持 GATT 连接')
      }

      const server = await device.gatt.connect()
      activeBleDevice = device
      deviceName.value = device.name || '蓝牙手机'
      supportsGyro.value = true
      resetLatencyStats()

      // 1. Try subscribing to standard BLE UART / IMU peripheral notification characteristic
      const gyroCandidates: Array<{ svc: string | number; ch: string | number }> = [
        { svc: '6e400001-b5a3-f393-e0a9-e50e24dc4179', ch: '6e400003-b5a3-f393-e0a9-e50e24dc4179' },
        { svc: 0xffe0, ch: 0xffe1 },
        { svc: '0000ffe0-0000-1000-8000-00805f9b34fb', ch: '0000ffe1-0000-1000-8000-00805f9b34fb' }
      ]
      for (const cand of gyroCandidates) {
        try {
          const svc = await server.getPrimaryService(cand.svc)
          const ch = await svc.getCharacteristic(cand.ch)
          ch.addEventListener('characteristicvaluechanged', (ev: Event) => {
            const dv = (ev.target as WebBluetoothCharacteristicLike | null)?.value
            if (!dv || dv.byteLength === 0) return
            const raw = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength)
            const parsed = parsePhoneBleGyroPayload(raw)
            if (!parsed) return
            phoneBleGyroActive.value = true
            applyGyroPosture(parsed.posture)
            recordPacketTelemetry(parsed.latencyMs)
            if (parsed.move) applyIncomingMove(parsed.move, '手机蓝牙', true)
          })
          await ch.startNotifications()
          activeNotifyChar = ch
          phoneBleGyroActive.value = true
          break
        } catch {
          // Service not advertised on this phone; continue probing
        }
      }

      // 2. Find a readable GATT characteristic (Battery 0x2A19 or Device Name 0x2A00) to measure real BLE RTT latency
      let pingChar: WebBluetoothCharacteristicLike | null = null
      try {
        const battSvc = await server.getPrimaryService(0x180f)
        const battChar = await battSvc.getCharacteristic(0x2a19)
        if (typeof battChar.readValue === 'function') {
          const dv = await battChar.readValue()
          if (dv.byteLength > 0) batteryLevel.value = dv.getUint8(0)
          pingChar = battChar
        }
      } catch {
        // Battery service unavailable
      }
      if (!pingChar) {
        try {
          const gapSvc = await server.getPrimaryService(0x1800)
          const nameChar = await gapSvc.getCharacteristic(0x2a00)
          if (typeof nameChar.readValue === 'function') {
            pingChar = nameChar
          }
        } catch {
          // Generic access read unavailable
        }
      }

      if (pingChar && typeof pingChar.readValue === 'function') {
        const readable = pingChar
        const runPing = async () => {
          if (!activeBleDevice?.gatt?.connected || connectionMode.value !== 'phone-ble') {
            stopBlePingLoop()
            return
          }
          const t0 = performance.now()
          try {
            await readable.readValue?.()
            const rtt = performance.now() - t0
            recordPacketTelemetry(rtt)
          } catch {
            // Skip single failed read
          }
        }
        void runPing()
        blePingIntervalId = setInterval(() => void runPing(), 450)
      }

      device.addEventListener('gattserverdisconnected', () => {
        if (connectionMode.value === 'phone-ble') {
          stopBlePingLoop()
          connectionStatus.value = 'disconnected'
          connectionMode.value = 'none'
          phoneBleGyroActive.value = false
        }
      })

      connectionStatus.value = 'connected'
      connectionMode.value = 'phone-ble'
      statusNotice.value = phoneBleGyroActive.value
        ? `已通过蓝牙连接 ${deviceName.value}，正在实时接收 BLE 陀螺仪数据并测算延迟。`
        : `已通过蓝牙连接 ${deviceName.value}（正在持续测量 BLE GATT 往返延迟）。普通手机系统默认不通过 BLE 广播陀螺仪，若需实测真机陀螺仪姿态同步，请开启下方“手机陀螺仪通道”并在手机浏览器打开链接。`
    } catch (err) {
      blePickerVisible.value = false
      const msg = err instanceof Error ? err.message : String(err)
      if (/User cancelled|cancelled the|canceled/i.test(msg)) {
        connectionStatus.value = 'disconnected'
        errorMessage.value = ''
      } else if (/adapter not available|globally disabled|Bluetooth turned off/i.test(msg)) {
        connectionStatus.value = 'error'
        errorMessage.value = '电脑蓝牙未开启或不可用：请先打开系统蓝牙开关，再尝试连接手机。'
      } else {
        connectionStatus.value = 'error'
        errorMessage.value = `蓝牙连接手机失败：${msg}`
      }
    } finally {
      removeBleListListener?.()
      removeBleListListener = null
    }
  }

  /**
   * Starts the local on-demand Phone Gyroscope Bridge (supports Bluetooth Tethering, Wi-Fi LAN, or USB adb reverse)
   * so any Android/iOS smartphone can drive the 3D cube's real-time gyroscope posture at 60Hz and report RTT latency.
   */
  async function startPhoneGyroBridge(): Promise<void> {
    if (!platformBridge.startPhoneGyroBridge) {
      errorMessage.value = '手机陀螺仪测试通道仅支持在 Linux 桌面客户端中启动。'
      return
    }
    await disconnect()
    errorMessage.value = ''
    statusNotice.value = ''
    try {
      const info = await platformBridge.startPhoneGyroBridge()
      phoneBridgeInfo.value = info
      resetLatencyStats()
      deviceName.value = '手机陀螺仪实测端'
      supportsGyro.value = true
      connectionMode.value = 'phone-bridge'
      connectionStatus.value = 'connected'
      statusNotice.value = '手机陀螺仪测试通道已就绪：请用手机浏览器访问下方地址（支持蓝牙网络共享 / 同一 Wi-Fi / USB），旋转手机即可实时驱动 3D 魔方。'

      removePhonePacketListener?.()
      removePhonePacketListener =
        platformBridge.onPhoneGyroPacket?.((packet) => {
          const euler = deviceOrientationToEuler(packet.alpha, packet.beta, packet.gamma)
          applyGyroPosture(euler)
          recordPacketTelemetry(packet.rttMs)
          if (packet.move) {
            applyIncomingMove(packet.move, '手机实测', true)
          }
        }) ?? null
    } catch (err) {
      connectionStatus.value = 'error'
      errorMessage.value = `无法启动手机陀螺仪测试通道：${err instanceof Error ? err.message : String(err)}`
    }
  }

  async function stopPhoneGyroBridge(): Promise<void> {
    removePhonePacketListener?.()
    removePhonePacketListener = null
    if (platformBridge.stopPhoneGyroBridge) {
      phoneBridgeInfo.value = await platformBridge.stopPhoneGyroBridge()
    } else {
      phoneBridgeInfo.value = { running: false, protocol: 'https', port: 0, urls: [], adbCommand: '' }
    }
    if (connectionMode.value === 'phone-bridge') {
      connectionStatus.value = 'disconnected'
      connectionMode.value = 'none'
      deviceName.value = ''
      statusNotice.value = ''
    }
  }

  async function disconnect(): Promise<void> {
    stopVirtualSimulation()
    stopBlePingLoop()
    blePickerVisible.value = false
    removeBleListListener?.()
    removeBleListListener = null
    removePhonePacketListener?.()
    removePhonePacketListener = null

    const prevNotify = activeNotifyChar
    const prevDevice = activeBleDevice
    const wasBridge = phoneBridgeInfo.value.running
    activeNotifyChar = null
    activeBleDevice = null

    connectionStatus.value = 'disconnected'
    connectionMode.value = 'none'
    deviceName.value = ''
    batteryLevel.value = null
    phoneBleGyroActive.value = false
    errorMessage.value = ''
    statusNotice.value = ''
    if (wasBridge) {
      phoneBridgeInfo.value = { running: false, protocol: 'https', port: 0, urls: [], adbCommand: '' }
    }

    try {
      await prevNotify?.stopNotifications?.()
    } catch {
      // Ignore GATT teardown errors
    }
    try {
      if (prevDevice?.gatt?.connected) {
        prevDevice.gatt.disconnect()
      }
    } catch {
      // Ignore disconnect errors
    }
    if (wasBridge && platformBridge.stopPhoneGyroBridge) {
      try {
        await platformBridge.stopPhoneGyroBridge()
      } catch {
        // Ignore bridge teardown errors
      }
    }
  }

  return {
    connectionStatus,
    connectionMode,
    brandId,
    brandLabel,
    deviceName,
    macAddress,
    batteryLevel,
    supportsGyro,
    errorMessage,
    statusNotice,
    discoveredBleDevices,
    blePickerVisible,
    blePickerMode,
    phoneBridgeInfo,
    phoneBleGyroActive,
    latencyMetrics,
    cubies,
    facesGrid,
    isSolved,
    isConnected,
    lastMoveToken,
    lastMoveSeq,
    moveLog,
    rawGyro,
    gyroOffset,
    gyroEnabled,
    calibratedGyro,
    selectedPresetId,
    draftTitle,
    draftSubtitle,
    draftDateLabel,
    draftScramble,
    draftInspection,
    draftSolution,
    draftDurationMs,
    isSimulating,
    simulationSpeed,
    activeSimMoveIndex,
    simElapsedMs,
    recordedMoves,
    subscribeMoves,
    applyIncomingMove,
    applyGyroPosture,
    calibrateGyro,
    resetCubeToSolved,
    resetLatencyStats,
    applyScrambleToCube,
    loadWorldRecordPreset,
    loadSolveDraft,
    useRecordedMovesAsDraft,
    connectVirtualCube,
    startVirtualSimulation,
    stopVirtualSimulation,
    triggerManualMove,
    connectBluetooth,
    connectBluetoothPhone,
    startPhoneGyroBridge,
    stopPhoneGyroBridge,
    selectDiscoveredBleDevice,
    cancelBleScan,
    disconnect
  }
})
