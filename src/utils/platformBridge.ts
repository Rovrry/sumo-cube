import type { AppRuntimeInfo, BluetoothDeviceSummary, CubebaseElectronAPI } from '@/types/domain'

const WEB_FALLBACK_VERSION = '0.8.1'

export const platformBridge: CubebaseElectronAPI = {
  async exportJsonFile(suggestedName: string, content: string) {
    if (window.cubebaseAPI) {
      return window.cubebaseAPI.exportJsonFile(suggestedName, content)
    }

    const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = suggestedName.endsWith('.json') ? suggestedName : `${suggestedName}.json`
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

    const mime = extension === 'mp4' ? 'video/mp4' : 'video/webm'
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    const blob = new Blob([copy], { type: mime })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = suggestedName.toLowerCase().endsWith(`.${extension}`) ? suggestedName : `${suggestedName}.${extension}`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1500)
    return { canceled: false, filePath: link.download }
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

  async getAppInfo(): Promise<AppRuntimeInfo> {
    if (window.cubebaseAPI) {
      return window.cubebaseAPI.getAppInfo()
    }
    return {
      appName: 'CubeBase Linux',
      version: WEB_FALLBACK_VERSION,
      platform: 'web-preview',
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
