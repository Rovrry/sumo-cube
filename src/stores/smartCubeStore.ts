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
  analyzeSolveL1L3Local,
  buildL1L3SystemPrompt,
  mergeExternalLlmIntoReport,
  type AiSolveAnalysisReport
} from '@/core/aiSolveAnalyzer'
import { useCelebrationStore } from '@/stores/celebrationStore'
import { useSettingStore } from '@/stores/settingStore'
import {
  computeLatencyMetrics,
  type LatencyMetrics
} from '@/core/phoneGyroProtocol'
import {
  deviceOrientationToQuat,
  isFiniteQuat,
  QUAT_IDENTITY,
  quatConjugate,
  quatFromYawPitchRoll,
  quatMultiply,
  quatNormalize,
  quatToEulerYXZ,
  type Quat
} from '@/core/quaternion3d'
import { WORLD_RECORD_PRESETS, type WorldRecordPreset } from '@/data/presets/worldRecords'
import type {
  AiFetchModelsResult,
  AiGatewayPublicConfig,
  AiGatewaySavePayload,
  AiGatewayTestResult,
  AiThinkingDepth,
  BluetoothDeviceSummary,
  PhoneGyroBridgeInfo
} from '@/types/domain'
import { isAndroidNative } from '@/utils/mobileEnv'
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
  // Connection state
  const connectionStatus = ref<'disconnected' | 'scanning' | 'connecting' | 'connected' | 'error'>('disconnected')
  const connectionMode = ref<'none' | 'bluetooth' | 'phone-bridge' | 'virtual'>('none')
  const brandId = ref<SmartCubeBrandId>('virtual')
  const deviceName = ref('')
  const macAddress = ref('')
  const batteryLevel = ref<number | null>(null)
  const supportsGyro = ref(true)
  const errorMessage = ref('')
  const statusNotice = ref('')
  const discoveredBleDevices = ref<BluetoothDeviceSummary[]>([])
  const blePickerVisible = ref(false)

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

  // Live 3D / 54-sticker cube state
  const cubies = ref<Cubie3D[]>(createSolvedCubies(3))
  const lastMoveToken = ref('')
  const lastMoveSeq = ref(0)
  const moveLog = ref<SmartCubeMoveEvent[]>([])

  // Live 3-DOF gyroscope posture (SO(3) unit quaternion primary + Euler readout for telemetry HUD)
  const rawGyroQuat = ref<Quat>(QUAT_IDENTITY)
  const gyroOffsetQuat = ref<Quat>(QUAT_IDENTITY)
  const rawGyro = ref<EulerPosture>({ yaw: 0, pitch: 0, roll: 0 })
  const gyroOffset = ref<EulerPosture>({ yaw: 0, pitch: 0, roll: 0 })
  const gyroEnabled = ref(true)

  // Solve & Video Draft state (shared with TimerView; populated by live solves or Timer history replay)
  const selectedPresetId = ref<string>('')
  const draftTitle = ref('')
  const draftSubtitle = ref('')
  const draftDateLabel = ref('')
  const draftScramble = ref('')
  const draftInspection = ref('')
  const draftSolution = ref('')
  const draftDurationMs = ref(0)

  // Simulation playback state (default 1x normal real-time speed)
  const isSimulating = ref(false)
  const simulationSpeed = ref<number>(1)
  const activeSimMoveIndex = ref(-1)
  const simElapsedMs = ref(0)

  // Live recorded solve moves + per-move relative timestamps when turning connected smart cube
  const SMART_PB_STORAGE_KEY = 'cubebase-smartcube-best-ms'
  function readStoredSmartBestMs(): number | null {
    if (typeof localStorage === 'undefined') return null
    const val = Number(localStorage.getItem(SMART_PB_STORAGE_KEY))
    return Number.isFinite(val) && val > 0 ? val : null
  }
  const smartCubeBestMs = ref<number | null>(readStoredSmartBestMs())
  const stagePbFlash = ref(false)
  const stagePbLabel = ref('')
  let stagePbTimerId: ReturnType<typeof setTimeout> | null = null

  function flashStagePb(label: string): void {
    stagePbFlash.value = true
    stagePbLabel.value = label
    if (stagePbTimerId !== null) clearTimeout(stagePbTimerId)
    stagePbTimerId = setTimeout(() => {
      stagePbFlash.value = false
    }, 4200)
  }

  const recordedMoves = ref<string[]>([])
  const recordedMoveTimestamps = ref<number[]>([])
  const draftMoveTimestampsMs = ref<number[] | undefined>(undefined)

  // L1–L3 AI Solve Analysis & External LLM Gateway Config (External API required — no local offline fallback)
  const aiConfig = ref<AiGatewayPublicConfig>({
    enabled: false,
    presetId: 'deepseek',
    protocol: 'openai-compat',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    thinkingDepth: 'off',
    pauseThresholdMode: 'auto',
    customPauseThresholdMs: 400,
    hasApiKey: false,
    maskedApiKey: ''
  })
  const aiConfigLoaded = ref(false)
  const aiReport = ref<AiSolveAnalysisReport | null>(null)
  const aiAnalyzing = ref(false)
  const aiError = ref('')
  const aiModalOpen = ref(false)
  const aiStreamingText = ref('')
  const aiStreamingReasoning = ref('')
  const aiElapsedMs = ref(0)
  const aiCacheHit = ref(false)
  const aiReportCache = new Map<string, AiSolveAnalysisReport>()
  let activeAiRequestId: string | null = null
  let aiElapsedTimerId: ReturnType<typeof setInterval> | null = null
  let recordStartPerfMs = 0

  // Internal handles
  let activeBleDevice: WebBluetoothDeviceLike | null = null
  let activeNotifyChar: WebBluetoothCharacteristicLike | null = null
  let removeBleListListener: (() => void) | null = null
  let removeNativeBleNotifyListener: (() => void) | null = null
  let removeNativeBleDisconnectListener: (() => void) | null = null
  let pendingAndroidMacHint = ''
  let removePhonePacketListener: (() => void) | null = null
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
  const isAiConfigured = computed(() => {
    const c = aiConfig.value
    if (!c.enabled) return false
    if (!c.baseUrl.trim() || !c.model.trim()) return false
    if (c.protocol !== 'ollama' && !c.hasApiKey) return false
    return true
  })

  const calibratedGyroQuat = computed<Quat>(() => {
    if (!gyroEnabled.value || !supportsGyro.value) {
      return QUAT_IDENTITY
    }
    return quatNormalize(quatMultiply(quatConjugate(gyroOffsetQuat.value), rawGyroQuat.value))
  })

  const calibratedGyro = computed<EulerPosture>(() => {
    if (!gyroEnabled.value || !supportsGyro.value) {
      return { yaw: 0, pitch: 0, roll: 0 }
    }
    return quatToEulerYXZ(calibratedGyroQuat.value)
  })

  const brandLabel = computed(() => {
    if (connectionMode.value === 'virtual') return '虚拟智能魔方（本地仿真）'
    if (connectionMode.value === 'phone-bridge') return '手机网页陀螺仪通道'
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
    const wasSolved = isCubiesSolved(cubies.value)
    cubies.value = applyMoveToCubies(cubies.value, clean, 3)
    appendMoveLog(clean, source)
    if (recordInSession) {
      const nowMs = performance.now()
      if (recordedMoves.value.length === 0) {
        recordStartPerfMs = nowMs
      }
      const relMs = Math.max(20, Math.round(nowMs - recordStartPerfMs))
      recordedMoves.value = [...recordedMoves.value, clean]
      recordedMoveTimestamps.value = [...recordedMoveTimestamps.value, relMs]
    }
    const solvedNow = isCubiesSolved(cubies.value)
    for (const fn of subscribers) {
      try {
        fn(clean, solvedNow)
      } catch {
        // Isolate subscriber errors
      }
    }

    // Celebrate live smart-cube solve PB when transitioning from scrambled -> solved (outside simulation)
    if (!wasSolved && solvedNow && !isSimulating.value && recordInSession && recordedMoves.value.length >= 2) {
      const lastTs = recordedMoveTimestamps.value[recordedMoveTimestamps.value.length - 1] ?? 0
      const solveMs = lastTs > 120 ? lastTs : Math.max(400, recordedMoves.value.length * 140)
      const prevBest = smartCubeBestMs.value
      const isNewBest = prevBest === null || solveMs < prevBest
      if (isNewBest) {
        smartCubeBestMs.value = solveMs
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(SMART_PB_STORAGE_KEY, String(solveMs))
        }
        const isEn = useSettingStore().locale === 'en-US'
        const timeText = `${(solveMs / 1000).toFixed(2)}s`
        const deltaMs = prevBest !== null ? prevBest - solveMs : 0
        const deltaText = deltaMs > 0 ? `-${(deltaMs / 1000).toFixed(2)}s` : undefined
        flashStagePb(isEn ? `NEW SMART PB · ${timeText}` : `智能魔方新纪录 · ${timeText}`)
        useCelebrationStore().triggerRecordCelebration({
          source: 'smart-cube',
          kind: 'pb',
          cubeMode: '3x3',
          title: isEn ? 'Smart Cube Personal Best!' : '刷新智能魔方实测纪录！',
          subtitle:
            prevBest !== null
              ? isEn
                ? `${recordedMoves.value.length} moves · Beat ${(prevBest / 1000).toFixed(2)}s`
                : `${recordedMoves.value.length} 步复原 · 打破 ${(prevBest / 1000).toFixed(2)}s`
              : isEn
                ? `${recordedMoves.value.length} moves · First Smart Cube PB!`
                : `${recordedMoves.value.length} 步复原 · 首个智能魔方纪录！`,
          timeText,
          deltaText
        })
      }
    }
  }

  function applyGyroQuaternion(q: Quat): void {
    if (!isFiniteQuat(q)) return
    const norm = quatNormalize(q)
    rawGyroQuat.value = norm
    rawGyro.value = quatToEulerYXZ(norm)
  }

  function applyGyroPosture(euler: EulerPosture): void {
    const safeEuler: EulerPosture = {
      yaw: Number.isFinite(euler.yaw) ? euler.yaw : 0,
      pitch: Number.isFinite(euler.pitch) ? euler.pitch : 0,
      roll: Number.isFinite(euler.roll) ? euler.roll : 0
    }
    rawGyro.value = safeEuler
    rawGyroQuat.value = quatFromYawPitchRoll(safeEuler.yaw, safeEuler.pitch, safeEuler.roll)
  }

  function calibrateGyro(): void {
    gyroOffsetQuat.value = quatNormalize(rawGyroQuat.value)
    gyroOffset.value = { ...rawGyro.value }
  }

  function resetCubeToSolved(): void {
    stopVirtualSimulation()
    cubies.value = createSolvedCubies(3)
    recordedMoves.value = []
    recordedMoveTimestamps.value = []
    activeSimMoveIndex.value = -1
    simElapsedMs.value = 0
    lastMoveToken.value = ''
    rawGyroQuat.value = QUAT_IDENTITY
    gyroOffsetQuat.value = QUAT_IDENTITY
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
    recordedMoveTimestamps.value = []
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
    draftMoveTimestampsMs.value = undefined
    aiReport.value = null
    applyScrambleToCube(draftScramble.value, draftInspection.value)
  }

  function useRecordedMovesAsDraft(): void {
    if (recordedMoves.value.length === 0) return
    selectedPresetId.value = 'custom'
    draftTitle.value = '我的智能魔方实测复原'
    draftSubtitle.value = `${brandLabel.value} · ${recordedMoves.value.length} 步`
    draftDateLabel.value = new Date().toISOString().slice(0, 10)
    draftSolution.value = recordedMoves.value.join(' ')
    const lastTs = recordedMoveTimestamps.value[recordedMoveTimestamps.value.length - 1] ?? 0
    draftDurationMs.value = lastTs > 300 ? lastTs : Math.max(1200, recordedMoves.value.length * 160)
    draftMoveTimestampsMs.value =
      recordedMoveTimestamps.value.length === recordedMoves.value.length
        ? [...recordedMoveTimestamps.value]
        : undefined
    aiReport.value = null
  }

  async function loadAiConfig(): Promise<AiGatewayPublicConfig> {
    if (platformBridge.getAiConfig) {
      aiConfig.value = await platformBridge.getAiConfig()
    }
    aiConfigLoaded.value = true
    return aiConfig.value
  }

  async function saveAiGatewayConfig(payload: AiGatewaySavePayload): Promise<AiGatewayPublicConfig> {
    if (platformBridge.saveAiConfig) {
      aiConfig.value = await platformBridge.saveAiConfig(payload)
    }
    aiConfigLoaded.value = true
    aiError.value = ''
    return aiConfig.value
  }

  async function fetchAiGatewayModels(override?: Partial<AiGatewaySavePayload>): Promise<AiFetchModelsResult> {
    if (platformBridge.fetchAiModels) {
      return platformBridge.fetchAiModels(override)
    }
    return { ok: false, models: [], error: '当前环境不支持拉取网关模型列表' }
  }

  async function testAiGatewayConfig(override?: Partial<AiGatewaySavePayload>): Promise<AiGatewayTestResult> {
    if (platformBridge.testAiConnection) {
      return platformBridge.testAiConnection(override)
    }
    return { ok: false, error: '当前环境不支持连通性测试' }
  }

  function stopAiElapsedTimer(): void {
    if (aiElapsedTimerId !== null) {
      clearInterval(aiElapsedTimerId)
      aiElapsedTimerId = null
    }
  }

  async function cancelAiSolveAnalysis(): Promise<void> {
    const reqId = activeAiRequestId
    if (!reqId) return
    activeAiRequestId = null
    stopAiElapsedTimer()
    try {
      await platformBridge.cancelAiCompletion?.(reqId)
    } catch {
      // Ignore cancel IPC error
    }
  }

  async function runAiSolveAnalysis(opts?: {
    forceRefresh?: boolean
    thinkingDepthOverride?: AiThinkingDepth
  }): Promise<AiSolveAnalysisReport | null> {
    const settings = useSettingStore()
    const isEn = settings.locale === 'en-US'

    if (!aiConfigLoaded.value) {
      await loadAiConfig()
    }
    aiError.value = ''
    aiCacheHit.value = false

    // Strictly require configured external LLM API (no local offline fallback report)
    if (!isAiConfigured.value) {
      aiReport.value = null
      aiModalOpen.value = false
      if (!aiConfig.value.enabled) {
        aiError.value = isEn
          ? 'External LLM API is disabled. Configure a provider, fetch models, enable the toggle, and save first.'
          : '尚未开启外部大模型 API，无法使用 AI 分析。请先在下方配置接口、拉取模型并开启开关。'
      } else if (!aiConfig.value.baseUrl.trim() || !aiConfig.value.model.trim()) {
        aiError.value = isEn
          ? 'Base URL or Model name is empty. Please complete API settings first.'
          : '模型接口地址或模型名称为空，无法使用 AI 分析，请先完成配置。'
      } else {
        aiError.value = isEn
          ? 'API Key is missing (local Ollama does not require a key).'
          : '尚未填写 API Key，无法使用 AI 分析（本地 Ollama 可免 Key）。'
      }
      return null
    }

    if (!platformBridge.runAiCompletion) {
      aiError.value = isEn
        ? 'External LLM calls are unavailable in this runtime.'
        : '当前运行环境不支持调用外部大模型接口。'
      return null
    }

    if (expandFormulaMoves(draftSolution.value).length === 0) {
      aiReport.value = null
      aiModalOpen.value = false
      aiError.value = isEn
        ? 'No solve moves loaded yet. Complete a solve on your smart cube or paste/enter a solve below first.'
        : '当前复原步骤为空，请先连接智能魔方完成一次复原，或在下方手动录入还原步骤后再启动 AI 分析。'
      return null
    }

    const effectiveDepth: AiThinkingDepth = opts?.thinkingDepthOverride ?? aiConfig.value.thinkingDepth ?? 'off'
    const cacheKey = [
      draftScramble.value.trim(),
      draftInspection.value.trim(),
      draftSolution.value.trim(),
      draftDurationMs.value,
      aiConfig.value.activeChannelId || '',
      aiConfig.value.baseUrl.trim(),
      aiConfig.value.model.trim(),
      effectiveDepth,
      settings.locale
    ].join('|')

    // Instant 0ms cache hit for repeated views of the exact same solve/model/depth/language
    if (!opts?.forceRefresh && aiReportCache.has(cacheKey)) {
      const cached = aiReportCache.get(cacheKey)!
      const hitReport: AiSolveAnalysisReport = {
        ...cached,
        llmMeta: { ...cached.llmMeta, cached: true }
      }
      aiReport.value = hitReport
      aiCacheHit.value = true
      aiModalOpen.value = true
      return hitReport
    }

    // Cancel any previous in-flight analysis before launching a new one
    if (activeAiRequestId) {
      await cancelAiSolveAnalysis()
    }

    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    activeAiRequestId = requestId
    aiAnalyzing.value = true
    aiStreamingText.value = ''
    aiStreamingReasoning.value = ''
    aiElapsedMs.value = 0

    // Compute 0ms 3D telemetry immediately and open modal right away so user sees L1/L2 charts with 0 wait!
    const telemetryBase = analyzeSolveL1L3Local({
      title: draftTitle.value || (isEn ? 'Smart Cube Solve Analysis' : '智能魔方复原分析'),
      scramble: draftScramble.value,
      inspection: draftInspection.value,
      solution: draftSolution.value,
      totalDurationMs: draftDurationMs.value,
      moveTimestampsMs: draftMoveTimestampsMs.value,
      pauseThresholdMode: aiConfig.value.pauseThresholdMode,
      customPauseThresholdMs: aiConfig.value.customPauseThresholdMs
    })

    aiReport.value = {
      ...telemetryBase,
      l3: {
        ...telemetryBase.l3,
        summary: ''
      },
      llmMeta: {
        usedExternalLlm: true,
        providerLabel: aiConfig.value.model,
        protocol: aiConfig.value.protocol,
        model: aiConfig.value.model,
        thinkingDepth: effectiveDepth
      }
    }
    aiModalOpen.value = true

    const startPerf = performance.now()
    stopAiElapsedTimer()
    aiElapsedTimerId = setInterval(() => {
      aiElapsedMs.value = Math.max(0, Math.round(performance.now() - startPerf))
    }, 100)

    const unsubscribeStream = platformBridge.onAiStreamChunk?.((ev) => {
      if (ev.requestId !== requestId) return
      if (ev.deltaReasoning) {
        aiStreamingReasoning.value += ev.deltaReasoning
      }
      if (ev.deltaText) {
        aiStreamingText.value += ev.deltaText
      }
    })

    try {
      const res = await platformBridge.runAiCompletion(
        buildL1L3SystemPrompt(settings.locale),
        telemetryBase.llmPromptPayload,
        {
          requestId,
          thinkingDepthOverride: effectiveDepth
        }
      )

      if (activeAiRequestId !== requestId) {
        // Superseded or manually cancelled
        aiReport.value = null
        aiModalOpen.value = false
        return null
      }

      if (!res.ok || !res.content) {
        // Strict no-local-fallback: clear incomplete report & close modal on API error/cancel
        aiReport.value = null
        aiModalOpen.value = false
        aiError.value =
          res.error ||
          (isEn
            ? 'External LLM analysis failed. Check network, model name, and API Key.'
            : '外部大模型分析请求失败，请检查网络、模型名称与 API Key。')
        return null
      }

      const enriched = mergeExternalLlmIntoReport(telemetryBase, res.content, {
        protocol: res.protocol ?? aiConfig.value.protocol,
        model: res.model ?? aiConfig.value.model,
        thinkingDepth: res.thinkingDepth ?? effectiveDepth,
        latencyMs: res.latencyMs ?? Math.round(performance.now() - startPerf),
        reasoningContent: res.reasoningContent || aiStreamingReasoning.value.trim() || undefined
      })
      aiReport.value = enriched
      aiModalOpen.value = true

      // Keep LRU-capped 30-entry in-memory cache
      if (aiReportCache.size >= 30) {
        const oldestKey = aiReportCache.keys().next().value
        if (oldestKey) aiReportCache.delete(oldestKey)
      }
      aiReportCache.set(cacheKey, enriched)

      return enriched
    } finally {
      unsubscribeStream?.()
      stopAiElapsedTimer()
      if (activeAiRequestId === requestId) {
        activeAiRequestId = null
      }
      aiAnalyzing.value = false
      aiStreamingText.value = ''
      aiStreamingReasoning.value = ''
    }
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

  function setSimulationSpeed(speed: number): void {
    if (!Number.isFinite(speed) || speed <= 0) return
    simulationSpeed.value = Math.round(Math.max(0.25, Math.min(2, speed)) * 100) / 100
  }

  function startVirtualSimulation(speedOverride?: number): void {
    if (typeof speedOverride === 'number' && speedOverride > 0) {
      setSimulationSpeed(speedOverride)
    }
    if (!isConnected.value) {
      connectVirtualCube()
    }
    stopVirtualSimulation()

    const moves = expandFormulaMoves(draftSolution.value)
    if (moves.length === 0) {
      errorMessage.value = '当前还原步骤为空，请先连接智能魔方完成一次复原。'
      return
    }
    errorMessage.value = ''
    applyScrambleToCube(draftScramble.value, draftInspection.value)

    isSimulating.value = true
    activeSimMoveIndex.value = -1
    simElapsedMs.value = 0

    // Authentic 1x step pacing derived from actual solve duration, dynamically responding to live speed changes
    const rawStepMs = draftDurationMs.value / Math.max(1, moves.length)
    const getStepDelayMs = () => {
      const spd = Math.max(0.25, Math.min(2, simulationSpeed.value))
      return Math.max(35, Math.round(rawStepMs / spd))
    }
    let idx = 0

    const runStep = () => {
      if (!isSimulating.value || idx >= moves.length) {
        isSimulating.value = false
        simElapsedMs.value = draftDurationMs.value
        applyGyroQuaternion(QUAT_IDENTITY)
        return
      }

      const token = moves[idx]
      activeSimMoveIndex.value = idx
      simElapsedMs.value = Math.min(draftDurationMs.value, Math.round(((idx + 1) / moves.length) * draftDurationMs.value))

      // Subtle, realistic wrist tilt synced to turning axis so live gyro posture responds naturally
      const phase = (idx / Math.max(1, moves.length)) * Math.PI * 3
      const axisKick = token.startsWith('R') || token.startsWith('r') ? 0.14 : token.startsWith('L') ? -0.14 : 0
      applyGyroPosture({
        yaw: Math.sin(phase) * 0.14 + axisKick * 0.4,
        pitch: Math.cos(phase * 0.8) * 0.11,
        roll: Math.sin(phase * 1.15) * 0.09 + axisKick * 0.3
      })

      applyIncomingMove(token, '虚拟仿真', true)
      idx += 1

      if (idx < moves.length) {
        simTimerId = setTimeout(runStep, getStepDelayMs())
      } else {
        simTimerId = setTimeout(() => {
          isSimulating.value = false
          applyGyroQuaternion(QUAT_IDENTITY)
          if (isCubiesSolved(cubies.value)) {
            const isEn = useSettingStore().locale === 'en-US'
            const timeText = `${(draftDurationMs.value / 1000).toFixed(2)}s`
            flashStagePb(isEn ? `RECORD SOLVE · ${timeText}` : `破纪录复原演示完成 · ${timeText}`)
            useCelebrationStore().triggerRecordCelebration({
              source: 'smart-cube',
              kind: 'wr-demo',
              cubeMode: '3x3',
              title: draftTitle.value || (isEn ? 'Record Solve Complete!' : '纪录复原仿真完成！'),
              subtitle: isEn
                ? `${moves.length} moves simulated in real time`
                : `共 ${moves.length} 步实时复原完成`,
              timeText
            })
          }
        }, 280)
      }
    }

    simTimerId = setTimeout(runStep, 180)
  }

  function triggerManualMove(token: string): void {
    if (!isConnected.value) {
      connectVirtualCube()
    }
    applyIncomingMove(token, connectionMode.value === 'virtual' ? '手动测试' : '本地输入', true)
  }

  function formatBleUuidString(uuid: string | number): string {
    if (typeof uuid === 'number') {
      return uuid.toString(16).padStart(4, '0')
    }
    return uuid
  }

  function decodeAndDispatchSmartCubePacket(
    detectedBrand: Exclude<SmartCubeBrandId, 'virtual'>,
    raw: Uint8Array,
    ganCreds: { key: Uint8Array; iv: Uint8Array },
    my3Creds: { key: Uint8Array; iv: Uint8Array }
  ): void {
    if (raw.length === 0) return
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
        applyGyroQuaternion(parsed.quaternion)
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
      else if (parsed?.kind === 'gyro') applyGyroQuaternion(parsed.quaternion)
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

  async function connectAndroidNativeBleDevice(deviceId: string, knownName: string): Promise<void> {
    blePickerVisible.value = false
    removeBleListListener?.()
    removeBleListListener = null
    await platformBridge.stopNativeBleScan?.().catch(() => {})

    connectionStatus.value = 'connecting'
    errorMessage.value = ''
    statusNotice.value = ''

    const name = knownName || 'SmartCube'
    const detectedBrand = identifySmartCubeBrand(name) ?? 'gan-gen2'
    const profile = SMART_CUBE_PROFILES.find((p) => p.id === detectedBrand) ?? SMART_CUBE_PROFILES[0]

    try {
      const res = await platformBridge.connectNativeBleCube?.({
        deviceId,
        serviceUuid: formatBleUuidString(profile.serviceUuid),
        notifyUuid: formatBleUuidString(profile.notifyUuid)
      })
      if (!res?.connected) {
        throw new Error('安卓原生 BLE 建立连接失败')
      }

      const finalName = res.deviceName?.trim() || name
      deviceName.value = finalName
      brandId.value = detectedBrand
      supportsGyro.value = profile.supportsGyro
      // Android BLE exposes the real hardware MAC address directly, so GAN Gen2 / MoYu MY3 work out-of-the-box!
      const macSource = (pendingAndroidMacHint || deviceId || '').trim().toUpperCase()
      macAddress.value = macSource
      resetLatencyStats()
      lastGanMoveCounter = -1

      const parsedMac = parseMacAddressString(macSource)
      const fallbackMac = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06])
      const effectiveMac = parsedMac ?? fallbackMac
      const ganIsAi = /^AiCube/i.test(finalName)
      const ganCreds = deriveMacSaltedKeyIv(
        ganIsAi ? GAN_AICUBE_KEY_BASE : GAN_GEN2_KEY_BASE,
        ganIsAi ? GAN_AICUBE_IV_BASE : GAN_GEN2_IV_BASE,
        effectiveMac
      )
      const my3Creds = deriveMacSaltedKeyIv(MOYU_MY3_KEY_BASE, MOYU_MY3_IV_BASE, effectiveMac)

      removeNativeBleNotifyListener?.()
      removeNativeBleNotifyListener =
        platformBridge.onNativeBleNotification?.(({ bytes }) => {
          decodeAndDispatchSmartCubePacket(detectedBrand, bytes, ganCreds, my3Creds)
        }) ?? null

      removeNativeBleDisconnectListener?.()
      removeNativeBleDisconnectListener =
        platformBridge.onNativeBleDisconnected?.(() => {
          if (connectionMode.value === 'bluetooth') {
            connectionStatus.value = 'disconnected'
            connectionMode.value = 'none'
          }
        }) ?? null

      connectionStatus.value = 'connected'
      connectionMode.value = 'bluetooth'
      statusNotice.value = `已通过 Android 原生蓝牙直连 ${finalName}`
    } catch (err) {
      connectionStatus.value = 'error'
      errorMessage.value = `蓝牙连接失败：${err instanceof Error ? err.message : String(err)}`
    }
  }

  async function selectDiscoveredBleDevice(deviceId: string): Promise<void> {
    if (isAndroidNative() && platformBridge.connectNativeBleCube) {
      const picked = discoveredBleDevices.value.find((d) => d.deviceId === deviceId)
      await connectAndroidNativeBleDevice(deviceId, picked?.deviceName || '')
      return
    }
    blePickerVisible.value = false
    await platformBridge.selectBluetoothDevice?.(deviceId)
  }

  async function cancelBleScan(): Promise<void> {
    blePickerVisible.value = false
    discoveredBleDevices.value = []
    removeBleListListener?.()
    removeBleListListener = null
    if (isAndroidNative() && platformBridge.stopNativeBleScan) {
      await platformBridge.stopNativeBleScan().catch(() => {})
    } else {
      await platformBridge.selectBluetoothDevice?.('')
    }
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
        '当前运行环境未启用 Web Bluetooth：Linux 端请使用桌面客户端并开启系统蓝牙；安卓端受部分系统 WebView 限制时请查看「连接教程」切换桌面直连。'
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
    // Android Native BLE direct path (bypasses WebView's lack of navigator.bluetooth)
    if (isAndroidNative() && platformBridge.startNativeBleScan) {
      if (platformBridge.checkBluetoothStatus) {
        const btStatus = await platformBridge.checkBluetoothStatus()
        if (!btStatus.available) {
          connectionStatus.value = 'error'
          errorMessage.value = btStatus.message
          return
        }
      }
      await disconnect()
      errorMessage.value = ''
      statusNotice.value = ''
      pendingAndroidMacHint = (macHint || '').trim().toUpperCase()
      connectionStatus.value = 'scanning'
      discoveredBleDevices.value = []
      blePickerVisible.value = true
      lastGanMoveCounter = -1

      removeBleListListener?.()
      removeBleListListener =
        platformBridge.onBluetoothDeviceList?.((devices) => {
          discoveredBleDevices.value = devices
        }) ?? null

      try {
        await platformBridge.startNativeBleScan()
      } catch (err) {
        blePickerVisible.value = false
        removeBleListListener?.()
        removeBleListListener = null
        connectionStatus.value = 'error'
        errorMessage.value = err instanceof Error ? err.message : String(err)
      }
      return
    }

    const check = await ensureBluetoothReady()
    if (!check.ok || !check.navBt) return
    const navBt = check.navBt

    await disconnect()
    errorMessage.value = ''
    statusNotice.value = ''
    connectionStatus.value = 'scanning'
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
        decodeAndDispatchSmartCubePacket(detectedBrand, raw, ganCreds, my3Creds)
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
   * Starts the local on-demand Phone Gyroscope Bridge (supports Wi-Fi LAN, Bluetooth Tethering, or USB adb reverse)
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
          if (packet.quaternion && isFiniteQuat(packet.quaternion)) {
            applyGyroQuaternion(packet.quaternion)
          } else {
            applyGyroQuaternion(deviceOrientationToQuat(packet.alpha, packet.beta, packet.gamma))
          }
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
    blePickerVisible.value = false
    removeBleListListener?.()
    removeBleListListener = null
    removeNativeBleNotifyListener?.()
    removeNativeBleNotifyListener = null
    removeNativeBleDisconnectListener?.()
    removeNativeBleDisconnectListener = null
    removePhonePacketListener?.()
    removePhonePacketListener = null

    if (isAndroidNative() && platformBridge.disconnectNativeBleCube) {
      await platformBridge.disconnectNativeBleCube().catch(() => {})
    }

    const prevNotify = activeNotifyChar
    const prevDevice = activeBleDevice
    const wasBridge = phoneBridgeInfo.value.running
    activeNotifyChar = null
    activeBleDevice = null

    connectionStatus.value = 'disconnected'
    connectionMode.value = 'none'
    deviceName.value = ''
    batteryLevel.value = null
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
    phoneBridgeInfo,
    latencyMetrics,
    cubies,
    facesGrid,
    isSolved,
    isConnected,
    lastMoveToken,
    lastMoveSeq,
    moveLog,
    rawGyroQuat,
    gyroOffsetQuat,
    rawGyro,
    gyroOffset,
    gyroEnabled,
    calibratedGyroQuat,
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
    recordedMoveTimestamps,
    smartCubeBestMs,
    stagePbFlash,
    stagePbLabel,
    aiConfig,
    aiConfigLoaded,
    isAiConfigured,
    aiReport,
    aiAnalyzing,
    aiError,
    aiModalOpen,
    aiStreamingText,
    aiStreamingReasoning,
    aiElapsedMs,
    aiCacheHit,
    subscribeMoves,
    applyIncomingMove,
    applyGyroQuaternion,
    applyGyroPosture,
    calibrateGyro,
    resetCubeToSolved,
    resetLatencyStats,
    applyScrambleToCube,
    loadWorldRecordPreset,
    loadSolveDraft,
    useRecordedMovesAsDraft,
    loadAiConfig,
    saveAiGatewayConfig,
    fetchAiGatewayModels,
    testAiGatewayConfig,
    runAiSolveAnalysis,
    cancelAiSolveAnalysis,
    connectVirtualCube,
    setSimulationSpeed,
    startVirtualSimulation,
    stopVirtualSimulation,
    triggerManualMove,
    connectBluetooth,
    startPhoneGyroBridge,
    stopPhoneGyroBridge,
    selectDiscoveredBleDevice,
    cancelBleScan,
    disconnect
  }
})
