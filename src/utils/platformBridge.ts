import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { NativeAiBridge, SmartCubeBle } from '@/utils/androidNativePlugins'
import {
  cancelLocalAiCompletion,
  fetchLocalAiModels,
  getLocalAiConfig,
  hydrateAndroidKeystoreSecrets,
  onLocalAiStreamChunk,
  persistAndroidKeystoreSecrets,
  runLocalAiCompletion,
  saveLocalAiConfig,
  testLocalAiConnection,
  transcribeAndroidAudioFile
} from '@/utils/mobileAiGateway'
import { isAndroidNative, isCapacitorNative } from '@/utils/mobileEnv'
import type {
  AiFetchModelsResult,
  AiGatewayPublicConfig,
  AiGatewaySavePayload,
  AiGatewayTestResult,
  AiLlmCompletionOptions,
  AiLlmCompletionResult,
  AiStreamChunkEvent,
  AiVoiceRecognitionResult,
  AppRuntimeInfo,
  BluetoothAdapterStatus,
  BluetoothDeviceSummary,
  CubebaseElectronAPI,
  PhoneGyroBridgeInfo,
  PhoneGyroPacket
} from '@/types/domain'

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

interface BrowserSpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  continuous: boolean
  onresult: ((ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

const WEB_FALLBACK_VERSION = '1.11.0'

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
      try {
        return await SmartCubeBle.checkStatus()
      } catch (err) {
        return {
          available: false,
          hasAdapter: true,
          powered: false,
          blocked: false,
          message: `检测 Android 蓝牙状态失败：${err instanceof Error ? err.message : String(err)}`
        }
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
    if (isAndroidNative()) {
      let active = true
      const handlePromise = SmartCubeBle.addListener('bleDevices', (payload) => {
        if (!active) return
        listener(Array.isArray(payload?.devices) ? payload.devices : [])
      })
      return () => {
        active = false
        void handlePromise.then((h) => h.remove()).catch(() => {})
      }
    }
    return () => {}
  },

  async selectBluetoothDevice(deviceId: string) {
    if (window.cubebaseAPI?.selectBluetoothDevice) {
      await window.cubebaseAPI.selectBluetoothDevice(deviceId)
    }
  },

  async startNativeBleScan() {
    if (isAndroidNative()) {
      await SmartCubeBle.startScan()
    }
  },

  async stopNativeBleScan() {
    if (isAndroidNative()) {
      await SmartCubeBle.stopScan()
    }
  },

  async connectNativeBleCube(options: { deviceId: string; serviceUuid: string; notifyUuid: string }) {
    if (!isAndroidNative()) {
      throw new Error('原生 BLE 连接仅支持 Android 端')
    }
    return SmartCubeBle.connect(options)
  },

  async disconnectNativeBleCube() {
    if (isAndroidNative()) {
      await SmartCubeBle.disconnect()
    }
  },

  onNativeBleNotification(listener: (payload: { deviceId: string; bytes: Uint8Array }) => void) {
    if (!isAndroidNative()) return () => {}
    let active = true
    const handlePromise = SmartCubeBle.addListener('bleNotification', (payload) => {
      if (!active || !payload?.base64) return
      try {
        listener({ deviceId: payload.deviceId, bytes: base64ToUint8Array(payload.base64) })
      } catch {
        // Ignore malformed base64 packet
      }
    })
    return () => {
      active = false
      void handlePromise.then((h) => h.remove()).catch(() => {})
    }
  },

  onNativeBleDisconnected(listener: (deviceId: string) => void) {
    if (!isAndroidNative()) return () => {}
    let active = true
    const handlePromise = SmartCubeBle.addListener('bleDisconnected', (payload) => {
      if (!active) return
      listener(payload?.deviceId || '')
    })
    return () => {
      active = false
      void handlePromise.then((h) => h.remove()).catch(() => {})
    }
  },

  async startVoiceInput(options?: { locale?: string; prompt?: string }): Promise<AiVoiceRecognitionResult> {
    const locale = options?.locale || 'zh-CN'
    if (isAndroidNative()) {
      try {
        return await NativeAiBridge.startVoiceRecognition({
          locale,
          prompt: options?.prompt || (locale.startsWith('en') ? 'Speak your cubing question or formula request...' : '请说出你的魔方问题或想添加的公式...')
        })
      } catch (err) {
        return {
          ok: false,
          error: `调起系统语音识别失败：${err instanceof Error ? err.message : String(err)}`
        }
      }
    }

    if (typeof window === 'undefined') {
      return { ok: false, error: '当前运行环境不支持语音输入，请使用键盘输入。' }
    }
    const SpeechCtor = (
      window as Window & {
        SpeechRecognition?: new () => BrowserSpeechRecognitionLike
        webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike
      }
    ).SpeechRecognition ||
      (
        window as Window & {
          webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike
        }
      ).webkitSpeechRecognition

    if (!SpeechCtor) {
      return {
        ok: false,
        noSystemEngine: true,
        error: locale.startsWith('en')
          ? 'System speech recognition is unavailable in this runtime.'
          : '当前运行环境未内置系统语音识别引擎。'
      }
    }

    return new Promise<AiVoiceRecognitionResult>((resolve) => {
      let settled = false
      const finish = (res: AiVoiceRecognitionResult) => {
        if (settled) return
        settled = true
        resolve(res)
      }
      try {
        const rec = new SpeechCtor()
        rec.lang = locale
        rec.interimResults = false
        rec.maxAlternatives = 1
        rec.continuous = false
        rec.onresult = (ev) => {
          const text = ev?.results?.[0]?.[0]?.transcript?.trim() || ''
          if (text) {
            finish({ ok: true, transcript: text })
          } else {
            finish({ ok: false, error: locale.startsWith('en') ? 'No speech detected.' : '未识别到清晰语音，请重试。' })
          }
        }
        rec.onerror = (ev) => {
          const code = ev?.error || ''
          if (code === 'aborted' || code === 'no-speech') {
            finish({ ok: false, cancelled: code === 'aborted', error: code === 'no-speech' ? '未检测到语音输入' : undefined })
          } else if (code === 'not-allowed' || code === 'service-not-allowed') {
            finish({ ok: false, error: '麦克风权限被拒绝，请在系统设置中授予权限。' })
          } else {
            finish({ ok: false, error: `语音识别出错（${code || 'network'}），请改用键盘输入。` })
          }
        }
        rec.onend = () => {
          finish({ ok: false, cancelled: true })
        }
        rec.start()
      } catch (err) {
        finish({ ok: false, error: `无法启动语音识别：${err instanceof Error ? err.message : String(err)}` })
      }
    })
  },

  async stopVoiceInput(): Promise<void> {
    if (isAndroidNative()) {
      await NativeAiBridge.stopVoiceRecognition().catch(() => {})
    }
  },

  async startVoiceRecording(): Promise<{ ok: boolean; error?: string }> {
    if (!isAndroidNative()) {
      return { ok: false, error: '当前桌面环境请直接使用键盘输入。' }
    }
    try {
      const res = await NativeAiBridge.startAudioRecording()
      return { ok: Boolean(res?.recording) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  async stopVoiceRecordingAndTranscribe(options?: { locale?: string }): Promise<AiVoiceRecognitionResult> {
    if (!isAndroidNative()) {
      return { ok: false, error: '当前环境不支持原生录音转写。' }
    }
    try {
      const rec = await NativeAiBridge.stopAudioRecording()
      if (!rec?.ok || !rec.filePath) {
        return { ok: false, error: rec?.error || '录音失败，请重试。' }
      }
      return await transcribeAndroidAudioFile(rec.filePath, options?.locale || 'zh-CN')
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  async cancelVoiceRecording(): Promise<void> {
    if (isAndroidNative()) {
      await NativeAiBridge.cancelAudioRecording().catch(() => {})
    }
  },

  onVoicePartial(listener: (text: string) => void) {
    if (!isAndroidNative()) return () => {}
    let active = true
    const p = NativeAiBridge.addListener('aiVoicePartial', (ev) => {
      if (!active) return
      if (typeof ev?.text === 'string') listener(ev.text)
    })
    return () => {
      active = false
      void p.then((h) => h.remove()).catch(() => {})
    }
  },

  onVoiceRms(listener: (rms: number) => void) {
    if (!isAndroidNative()) return () => {}
    let active = true
    const p = NativeAiBridge.addListener('aiVoiceRms', (ev) => {
      if (!active) return
      if (typeof ev?.rms === 'number') listener(ev.rms)
    })
    return () => {
      active = false
      void p.then((h) => h.remove()).catch(() => {})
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
    await hydrateAndroidKeystoreSecrets()
    return getLocalAiConfig()
  },

  async saveAiConfig(payload: AiGatewaySavePayload): Promise<AiGatewayPublicConfig> {
    if (window.cubebaseAPI?.saveAiConfig) {
      return window.cubebaseAPI.saveAiConfig(payload)
    }
    const saved = saveLocalAiConfig(payload)
    await persistAndroidKeystoreSecrets()
    return saved
  },

  async fetchAiModels(override?: Partial<AiGatewaySavePayload>): Promise<AiFetchModelsResult> {
    if (window.cubebaseAPI?.fetchAiModels) {
      return window.cubebaseAPI.fetchAiModels(override)
    }
    return fetchLocalAiModels(override)
  },

  async testAiConnection(override?: Partial<AiGatewaySavePayload>): Promise<AiGatewayTestResult> {
    if (window.cubebaseAPI?.testAiConnection) {
      return window.cubebaseAPI.testAiConnection(override)
    }
    return testLocalAiConnection(override)
  },

  async runAiCompletion(
    systemPrompt: string,
    userPrompt: string,
    options?: AiLlmCompletionOptions
  ): Promise<AiLlmCompletionResult> {
    if (window.cubebaseAPI?.runAiCompletion) {
      return window.cubebaseAPI.runAiCompletion(systemPrompt, userPrompt, options)
    }
    return runLocalAiCompletion(systemPrompt, userPrompt, options)
  },

  onAiStreamChunk(listener: (event: AiStreamChunkEvent) => void) {
    if (window.cubebaseAPI?.onAiStreamChunk) {
      return window.cubebaseAPI.onAiStreamChunk(listener)
    }
    return onLocalAiStreamChunk(listener)
  },

  async cancelAiCompletion(requestId?: string): Promise<void> {
    if (window.cubebaseAPI?.cancelAiCompletion) {
      await window.cubebaseAPI.cancelAiCompletion(requestId)
      return
    }
    cancelLocalAiCompletion(requestId)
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
