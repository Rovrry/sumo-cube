export type CubeMode = '2x2' | '3x3' | '4x4'

export type GripHand = 'top' | 'middle' | 'bottom' | ''

export type EntityType = 'builtIn' | 'custom'

export type ThemeMode = 'light' | 'dark'

export type ThemeTransitionStyle = 'wave' | 'band'

export type GlassEdgeEffect = 'clean' | 'accent'

export type AccentTheme = 'mono' | 'cobalt' | 'teal' | 'indigo' | 'amber' | 'custom'

export type GraphicScale = 'sm' | 'md' | 'lg' | 'xl'

export type CaseCardScale = 'compact' | 'comfortable' | 'large'

export type Cube3dStageSize = 'sm' | 'md' | 'lg'

export type FontFamilyPreset = 'system' | 'apple' | 'kaiti' | 'cursive' | 'songti'

export type AppLocale = 'zh-CN' | 'en-US'

export type WcaColorId = 'white' | 'yellow' | 'green' | 'blue' | 'orange' | 'red'

export type Cube3dFocusMode = 'full' | 'auto'

export type SolvePenalty = 'ok' | '+2' | 'DNF'

export interface SolveRecord {
  id?: number
  cubeMode: CubeMode
  timeMs: number
  penalty: SolvePenalty
  scramble: string
  /** Optional move sequence captured from smart cube or replay */
  solution?: string
  /** Source of the solve record */
  source?: 'manual' | 'smart-cube'
  createdAt: string
}

export interface ModuleRecord {
  id?: number
  name: string
  desc: string
  type: EntityType
  sort: number
  cubeMode: CubeMode
  color: string
  folder?: string
  iconSvg?: string
  createTime: string
}

export interface SetRecord {
  id?: number
  moduleId: number
  name: string
  desc: string
  type: EntityType
  sort: number
  cubeMode: CubeMode
  createTime: string
}

export interface StateRecord {
  id?: number
  code: string
  name: string
  desc: string
  image: string
  imageType: 'svg' | 'png' | 'jpeg' | 'webp' | ''
  cubeMode: CubeMode
  presetKey?: string
  createTime: string
}

export interface StateSetRelRecord {
  id?: number
  stateId: number
  setId: number
  sort: number
  cubeMode: CubeMode
}

export interface FormulaRecord {
  id?: number
  stateId: number
  content: string
  formatted: string
  hand: GripHand
  remark: string
  mastered: boolean
  isScramble: boolean
  sort: number
  cubeMode: CubeMode
  createTime: string
}

export interface LetterImageRecord {
  key: string
  mode: CubeMode
  letter: string
  image: string
  imageType: 'svg' | 'png' | 'jpeg' | 'webp'
  updateTime: string
}

export interface BackupRecord {
  id?: number
  name: string
  note: string
  dataJson: string
  createdAt: string
}

export interface SettingRecord {
  key: string
  value: string
}

export interface ExportPayloadV1 {
  schemaVersion: 1
  app: 'cubebase-linux'
  exportedAt: string
  data: {
    modules: ModuleRecord[]
    sets: SetRecord[]
    states: StateRecord[]
    stateSetRel: StateSetRelRecord[]
    formulas: FormulaRecord[]
    letterImages: LetterImageRecord[]
  }
}

export interface PresetFormulaSeed {
  content: string
  hand?: GripHand
  remark?: string
  isScramble?: boolean
}

export interface PresetStateSeed {
  presetKey: string
  code: string
  name: string
  desc: string
  group: string
  imageSvg: string
  formulas: PresetFormulaSeed[]
}

export interface PresetModuleSeed {
  key: 'LBL' | 'F2L' | 'OLL' | 'PLL' | 'ROUX' | 'ZBLS' | 'ZBLL' | 'COLL' | 'WV' | 'ORTEGA' | 'CLL' | 'REDUX4' | 'PARITY4'
  name: string
  desc: string
  color: string
  folder?: string
  iconSvg: string
  groups: string[]
  states: PresetStateSeed[]
}

export interface PresetPackDefinition {
  id: string
  version: string
  cubeMode: CubeMode
  modules: PresetModuleSeed[]
}

export interface AppRuntimeInfo {
  appName: string
  version: string
  platform: string
  electronVersion?: string
  isElectron: boolean
}

export interface BluetoothDeviceSummary {
  deviceId: string
  deviceName: string
  rssi?: number
}

export interface BluetoothAdapterStatus {
  available: boolean
  hasAdapter: boolean
  powered: boolean
  blocked: boolean
  adapterName?: string
  message: string
}

export interface PhoneGyroBridgeInfo {
  running: boolean
  protocol: 'https' | 'http'
  port: number
  urls: string[]
  adbCommand: string
}

export interface PhoneGyroPacket {
  alpha: number
  beta: number
  gamma: number
  /** Optional direct 3D unit quaternion [w, x, y, z] for gimbal-lock-free 360° tracking */
  quaternion?: [number, number, number, number]
  move?: string
  rttMs?: number
  receivedAt: number
}

export type AiApiProtocol = 'openai-compat' | 'anthropic' | 'ollama'

export type AiThinkingDepth = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'

export interface AiFetchedModelItem {
  id: string
  label?: string
  ownedBy?: string
  /** Optional thinking/reasoning levels advertised by the gateway for this model */
  thinkingLevels?: AiThinkingDepth[]
}

export interface AiFetchModelsResult {
  ok: boolean
  models: AiFetchedModelItem[]
  error?: string
}

export interface AiApiKeyPublicItem {
  id: string
  label: string
  maskedKey: string
}

export interface AiApiKeySaveItem {
  id: string
  label: string
  /** Provide when adding or replacing this key's secret; omit to keep existing stored secret */
  apiKey?: string
}

export interface AiChannelPublicConfig {
  id: string
  name: string
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  /** Optional gateway-advertised thinking levels for the selected model; omitted means use all 6 defaults */
  supportedThinkingLevels?: AiThinkingDepth[]
  keys: AiApiKeyPublicItem[]
  activeKeyId: string | null
  hasApiKey: boolean
  maskedApiKey: string
}

export interface AiChannelSavePayload {
  id: string
  name: string
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  supportedThinkingLevels?: AiThinkingDepth[]
  keys?: AiApiKeySaveItem[]
  activeKeyId?: string | null
  apiKey?: string
  apiKeyLabel?: string
  clearApiKey?: boolean
}

export interface AiGatewayPublicConfig {
  enabled: boolean
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  supportedThinkingLevels?: AiThinkingDepth[]
  pauseThresholdMode: 'auto' | 'manual'
  customPauseThresholdMs: number
  hasApiKey: boolean
  maskedApiKey: string
  activeChannelId?: string
  channels?: AiChannelPublicConfig[]
}

export interface AiGatewaySavePayload {
  enabled: boolean
  presetId: string
  protocol: AiApiProtocol
  baseUrl: string
  model: string
  thinkingDepth: AiThinkingDepth
  pauseThresholdMode: 'auto' | 'manual'
  customPauseThresholdMs: number
  apiKey?: string
  clearApiKey?: boolean
  activeChannelId?: string
  channels?: AiChannelSavePayload[]
  /** Optional target channel/key when fetching models or testing connection */
  channelId?: string
  keyId?: string
}

export interface AiGatewayTestResult {
  ok: boolean
  latencyMs?: number
  replyPreview?: string
  error?: string
}

export interface AiChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface AiLlmCompletionOptions {
  requestId?: string
  thinkingDepthOverride?: AiThinkingDepth
  /** Optional multi-turn conversation history; when provided, overrides single userPrompt */
  messages?: AiChatTurn[]
  /** Optional response token cap override (e.g. larger budget for multi-formula assistant replies) */
  maxTokens?: number
}

export interface AiVoiceRecognitionResult {
  ok: boolean
  transcript?: string
  cancelled?: boolean
  noSystemEngine?: boolean
  mode?: 'system' | 'cloud-stt'
  error?: string
}

export interface AiVoiceSttConfig {
  mode: 'auto' | 'custom'
  baseUrl: string
  model: string
  hasApiKey: boolean
  maskedApiKey: string
}

export interface AiVoiceSttSavePayload {
  mode: 'auto' | 'custom'
  baseUrl: string
  model: string
  apiKey?: string
  clearApiKey?: boolean
}

export interface AiStreamChunkEvent {
  requestId: string
  deltaText?: string
  deltaReasoning?: string
  done?: boolean
}

export interface AiLlmCompletionResult {
  ok: boolean
  content?: string
  reasoningContent?: string
  latencyMs?: number
  model?: string
  protocol?: AiApiProtocol
  thinkingDepth?: AiThinkingDepth
  cancelled?: boolean
  error?: string
}

export interface CubebaseElectronAPI {
  exportJsonFile: (suggestedName: string, content: string) => Promise<{ canceled: boolean; filePath?: string }>
  importJsonFile: () => Promise<{ canceled: boolean; content?: string; fileName?: string }>
  exportBinaryFile: (
    suggestedName: string,
    data: Uint8Array,
    extension: 'webm' | 'mp4'
  ) => Promise<{ canceled: boolean; filePath?: string }>
  checkBluetoothStatus?: () => Promise<BluetoothAdapterStatus>
  onBluetoothDeviceList?: (listener: (devices: BluetoothDeviceSummary[]) => void) => () => void
  selectBluetoothDevice?: (deviceId: string) => Promise<void>
  startNativeBleScan?: () => Promise<void>
  stopNativeBleScan?: () => Promise<void>
  connectNativeBleCube?: (options: {
    deviceId: string
    serviceUuid: string
    notifyUuid: string
  }) => Promise<{ connected: boolean; deviceId: string; deviceName?: string }>
  disconnectNativeBleCube?: () => Promise<void>
  onNativeBleNotification?: (listener: (payload: { deviceId: string; bytes: Uint8Array }) => void) => () => void
  onNativeBleDisconnected?: (listener: (deviceId: string) => void) => () => void
  startVoiceInput?: (options?: { locale?: string; prompt?: string }) => Promise<AiVoiceRecognitionResult>
  stopVoiceInput?: () => Promise<void>
  startVoiceRecording?: () => Promise<{ ok: boolean; error?: string }>
  stopVoiceRecordingAndTranscribe?: (options?: { locale?: string }) => Promise<AiVoiceRecognitionResult>
  cancelVoiceRecording?: () => Promise<void>
  onVoicePartial?: (listener: (text: string) => void) => () => void
  onVoiceRms?: (listener: (rms: number) => void) => () => void
  startPhoneGyroBridge?: () => Promise<PhoneGyroBridgeInfo>
  stopPhoneGyroBridge?: () => Promise<PhoneGyroBridgeInfo>
  onPhoneGyroPacket?: (listener: (packet: PhoneGyroPacket) => void) => () => void
  getAiConfig?: () => Promise<AiGatewayPublicConfig>
  saveAiConfig?: (payload: AiGatewaySavePayload) => Promise<AiGatewayPublicConfig>
  fetchAiModels?: (override?: Partial<AiGatewaySavePayload>) => Promise<AiFetchModelsResult>
  testAiConnection?: (override?: Partial<AiGatewaySavePayload>) => Promise<AiGatewayTestResult>
  runAiCompletion?: (
    systemPrompt: string,
    userPrompt: string,
    options?: AiLlmCompletionOptions
  ) => Promise<AiLlmCompletionResult>
  onAiStreamChunk?: (listener: (event: AiStreamChunkEvent) => void) => () => void
  cancelAiCompletion?: (requestId?: string) => Promise<void>
  getAppInfo: () => Promise<AppRuntimeInfo>
  openExternalUrl: (url: string) => Promise<{ ok: boolean; error?: string }>
}

declare global {
  interface Window {
    cubebaseAPI?: CubebaseElectronAPI
  }
}
