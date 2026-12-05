import type { AppRuntimeInfo, CubebaseElectronAPI } from '@/types/domain'

const WEB_FALLBACK_VERSION = '0.5.0'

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
    if (/^https:\/\/(github\.com\/Kidd-ing\/CubeBase|github\.com\/rdev\/liquid-glass-react|github\.com\/bazingamc\/cubebridge|opensource\.org\/licenses\/MIT)\/?$/.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer')
      return { ok: true }
    }
    return { ok: false, error: '该外部链接不在允许的开源致谢白名单内' }
  }
}
