import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { BluetoothAdapterStatus, BluetoothDeviceSummary } from '@/types/domain'

export interface SmartCubeBlePluginInterface {
  checkStatus(): Promise<BluetoothAdapterStatus>
  startScan(): Promise<{ scanning: boolean }>
  stopScan(): Promise<void>
  connect(options: {
    deviceId: string
    serviceUuid: string
    notifyUuid: string
  }): Promise<{ connected: boolean; deviceId: string; deviceName?: string }>
  disconnect(): Promise<void>
  addListener(
    eventName: 'bleDevices',
    listenerFunc: (data: { devices: Array<BluetoothDeviceSummary & { rssi?: number }> }) => void
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: 'bleNotification',
    listenerFunc: (data: { deviceId: string; base64: string }) => void
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: 'bleDisconnected',
    listenerFunc: (data: { deviceId: string }) => void
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: 'bleScanError',
    listenerFunc: (data: { code: number; message: string }) => void
  ): Promise<PluginListenerHandle>
}

export interface NativeAiBridgePluginInterface {
  encryptSecret(options: { plainText: string }): Promise<{ cipherBase64: string }>
  decryptSecret(options: { cipherBase64: string }): Promise<{ plainText: string }>
  streamRequest(options: {
    requestId: string
    url: string
    method: 'GET' | 'POST'
    headers?: Record<string, string>
    body?: string
    timeoutMs?: number
    stream?: boolean
  }): Promise<{ status: number; ok: boolean; text: string; streamed: boolean; cancelled?: boolean }>
  cancelRequest(options: { requestId?: string }): Promise<void>
  startVoiceRecognition(options: {
    locale?: string
    prompt?: string
  }): Promise<{
    ok: boolean
    transcript?: string
    cancelled?: boolean
    noSystemEngine?: boolean
    mode?: 'system' | 'cloud-stt'
    error?: string
  }>
  stopVoiceRecognition(): Promise<void>
  startAudioRecording(): Promise<{ recording: boolean }>
  stopAudioRecording(): Promise<{ ok: boolean; filePath?: string; durationMs?: number; error?: string }>
  cancelAudioRecording(): Promise<void>
  transcribeAudio(options: {
    filePath: string
    url: string
    headers?: Record<string, string>
    model?: string
    language?: string
    timeoutMs?: number
  }): Promise<{ ok: boolean; status?: number; transcript?: string; mode?: 'cloud-stt'; error?: string }>
  addListener(
    eventName: 'aiStreamLine',
    listenerFunc: (data: { requestId: string; line: string }) => void
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: 'aiVoicePartial',
    listenerFunc: (data: { text?: string; ready?: boolean }) => void
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: 'aiVoiceRms',
    listenerFunc: (data: { rms: number }) => void
  ): Promise<PluginListenerHandle>
}

export const SmartCubeBle = registerPlugin<SmartCubeBlePluginInterface>('SmartCubeBle')
export const NativeAiBridge = registerPlugin<NativeAiBridgePluginInterface>('NativeAiBridge')
