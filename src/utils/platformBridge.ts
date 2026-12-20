import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { isAndroidNative, isCapacitorNative } from '@/utils/mobileEnv'
import type {
  AiFetchModelsResult,
  AiGatewayPublicConfig,
  AiGatewaySavePayload,
  AiGatewayTestResult,
  AiLlmCompletionOptions,
  AiLlmCompletionResult,
  AiStreamChunkEvent,
  AppRuntimeInfo,
  BluetoothAdapterStatus,
  BluetoothDeviceSummary,
  CubebaseElectronAPI,
  PhoneGyroBridgeInfo,
  PhoneGyroPacket
} from '@/types/domain'

const WEB_FALLBACK_VERSION = '1.11.0'

const DEFAULT_WEB_AI_CONFIG: AiGatewayPublicConfig = {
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
}
let webFallbackAiConfig: AiGatewayPublicConfig = { ...DEFAULT_WEB_AI_CONFIG }

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export const platformBridge: CubebaseElectronAPI = {
  async exportJsonFile(suggestedName: string, content: string) {
    if (window.cubebaseAPI) {
      return window.cubebaseAPI.exportJsonFile(suggestedName, content)
    }

    const safeName = suggestedName.endsWith('.json') ? suggestedName : `${suggestedName}.json`
    if (isCapacitorNative()) {
      try {
        const res = await Filesystem.writeFile({
          path: safeName,
          data: content,
          directory: Directory.Cache,
          encoding: Encoding.UTF8
        })
        await Share.share({
          title: safeName,
          url: res.uri,
          dialogTitle: '保存或分享素魔公式备份'
        })
        return { canceled: false, filePath: res.uri }
      } catch {
        return { canceled: true }
      }
    }

    const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = safeName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    return { canceled: false, filePath: link.download }
  },

  async importJsonFile() {
    if (window.cubebaseAPI) {
      return window.cubebaseAPI.importJsonFile()
    }

    return new Promise((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.json,application/json'
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) {
          resolve({ canceled: true })
          return
        }
        const content = await file.text()
        resolve({ canceled: false, content, fileName: file.name })
      }
      input.oncancel = () => resolve({ canceled: true })
      input.click()
    })
  },

  async exportBinaryFile(suggestedName: string, data: Uint8Array, extension: 'webm' | 'mp4') {
    if (window.cubebaseAPI?.exportBinaryFile) {
      return window.cubebaseAPI.exportBinaryFile(suggestedName, data, extension)
    }

    const safeName = suggestedName.toLowerCase().endsWith(`.${extension}`) ? suggestedName : `${suggestedName}.${extension}`
    if (isCapacitorNative()) {
      try {
        const res = await Filesystem.writeFile({
          path: safeName,
          data: uint8ToBase64(data),
          directory: Directory.Cache
        })
        await Share.share({
          title: safeName,
          url: res.uri,
          dialogTitle: '保存或分享魔方复原录像'
        })
        return { canceled: false, filePath: res.uri }
      } catch {
        return { canceled: true }
      }
    }

    const mime = extension === 'mp4' ? 'video/mp4' : 'video/webm'
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    const blob = new Blob([copy], { type: mime })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = safeName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1500)
    return { canceled: false, filePath: link.download }
  },

  async checkBluetoothStatus(): Promise<BluetoothAdapterStatus> {
    if (window.cubebaseAPI?.checkBluetoothStatus) {
      return window.cubebaseAPI.checkBluetoothStatus()
    }
    if (isAndroidNative()) {
      return {
        available: false,
        hasAdapter: true,
        powered: false,
        blocked: false,
        message: 'Android 原生蓝牙直连将在阶段 2B 接入；当前可直接使用 3D 公式演练、WCA 计时与复盘回放。'
      }
    }
    const navBt = (navigator as Navigator & { bluetooth?: { getAvailability?: () => Promise<boolean> } }).bluetooth
    if (!navBt) {
      return {
        available: false,
        hasAdapter: false,
        powered: false,
        blocked: false,
        message: '当前环境不支持 Web Bluetooth，请使用桌面客户端或开启系统蓝牙。'
      }
    }
    if (typeof navBt.getAvailability === 'function') {
      try {
        const ok = await navBt.getAvailability()
        if (!ok) {
          return {
            available: false,
            hasAdapter: true,
            powered: false,
            blocked: false,
            message: '电脑蓝牙未开启：请先打开系统蓝牙开关，然后再点击连接。'
          }
        }
      } catch {
        // Ignore browser availability error
      }
    }
    return {
      available: true,
      hasAdapter: true,
      powered: true,
      blocked: false,
      message: '蓝牙可用'
    }
  },

  onBluetoothDeviceList(listener: (devices: BluetoothDeviceSummary[]) => void) {
    if (window.cubebaseAPI?.onBluetoothDeviceList) {
      return window.cubebaseAPI.onBluetoothDeviceList(listener)
    }
    return () => {}
  },

  async selectBluetoothDevice(deviceId: string) {
    if (window.cubebaseAPI?.selectBluetoothDevice) {
      await window.cubebaseAPI.selectBluetoothDevice(deviceId)
    }
  },

  async startPhoneGyroBridge(): Promise<PhoneGyroBridgeInfo> {
    if (window.cubebaseAPI?.startPhoneGyroBridge) {
      return window.cubebaseAPI.startPhoneGyroBridge()
    }
    throw new Error('手机陀螺仪本地服务仅在桌面客户端中可用')
  },

  async stopPhoneGyroBridge(): Promise<PhoneGyroBridgeInfo> {
    if (window.cubebaseAPI?.stopPhoneGyroBridge) {
      return window.cubebaseAPI.stopPhoneGyroBridge()
    }
    return { running: false, protocol: 'https', port: 0, urls: [], adbCommand: '' }
  },

  onPhoneGyroPacket(listener: (packet: PhoneGyroPacket) => void) {
    if (window.cubebaseAPI?.onPhoneGyroPacket) {
      return window.cubebaseAPI.onPhoneGyroPacket(listener)
    }
    return () => {}
  },

  async getAiConfig(): Promise<AiGatewayPublicConfig> {
    if (window.cubebaseAPI?.getAiConfig) {
      return window.cubebaseAPI.getAiConfig()
    }
    return { ...webFallbackAiConfig }
  },

  async saveAiConfig(payload: AiGatewaySavePayload): Promise<AiGatewayPublicConfig> {
    if (window.cubebaseAPI?.saveAiConfig) {
      return window.cubebaseAPI.saveAiConfig(payload)
    }
    const nextHasKey = payload.clearApiKey ? false : payload.apiKey ? true : webFallbackAiConfig.hasApiKey
    webFallbackAiConfig = {
      enabled: payload.enabled,
      presetId: payload.presetId,
      protocol: payload.protocol,
      baseUrl: payload.baseUrl,
      model: payload.model,
      thinkingDepth: payload.thinkingDepth,
      pauseThresholdMode: payload.pauseThresholdMode,
      customPauseThresholdMs: payload.customPauseThresholdMs,
      hasApiKey: nextHasKey,
      maskedApiKey: nextHasKey ? '••••' : ''
    }
    return { ...webFallbackAiConfig }
  },

  async fetchAiModels(override?: Partial<AiGatewaySavePayload>): Promise<AiFetchModelsResult> {
    if (window.cubebaseAPI?.fetchAiModels) {
      return window.cubebaseAPI.fetchAiModels(override)
    }
    return { ok: false, models: [], error: '拉取网关模型列表仅支持在桌面客户端中运行' }
  },

  async testAiConnection(override?: Partial<AiGatewaySavePayload>): Promise<AiGatewayTestResult> {
    if (window.cubebaseAPI?.testAiConnection) {
      return window.cubebaseAPI.testAiConnection(override)
    }
    return { ok: false, error: '外部大模型连通性测试仅支持在桌面客户端中运行' }
  },

  async runAiCompletion(
    systemPrompt: string,
    userPrompt: string,
    options?: AiLlmCompletionOptions
  ): Promise<AiLlmCompletionResult> {
    if (window.cubebaseAPI?.runAiCompletion) {
      return window.cubebaseAPI.runAiCompletion(systemPrompt, userPrompt, options)
    }
    return { ok: false, error: '当前预览环境不支持调用外部大模型接口，请在桌面客户端中使用。' }
  },

  onAiStreamChunk(listener: (event: AiStreamChunkEvent) => void) {
    if (window.cubebaseAPI?.onAiStreamChunk) {
      return window.cubebaseAPI.onAiStreamChunk(listener)
    }
    return () => {}
  },

  async cancelAiCompletion(requestId?: string): Promise<void> {
    if (window.cubebaseAPI?.cancelAiCompletion) {
      await window.cubebaseAPI.cancelAiCompletion(requestId)
    }
  },

  async getAppInfo(): Promise<AppRuntimeInfo> {
    if (window.cubebaseAPI) {
      return window.cubebaseAPI.getAppInfo()
    }
    return {
      appName: '素魔 (SuMo)',
      version: WEB_FALLBACK_VERSION,
      platform: isAndroidNative() ? 'android' : 'web-preview',
      isElectron: false
    }
  },

  async openExternalUrl(url: string) {
    if (window.cubebaseAPI) {
      return window.cubebaseAPI.openExternalUrl(url)
    }
    if (/^https:\/\/(github\.com\/Kidd-ing\/CubeBase|github\.com\/bazingamc\/cubebridge|opensource\.org\/licenses\/MIT)\/?$/.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer')
      return { ok: true }
    }
    return { ok: false, error: '该外部链接不在允许的开源致谢白名单内' }
  }
}
