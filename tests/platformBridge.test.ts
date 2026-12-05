import { describe, expect, it } from 'vitest'
import { isAllowedExternalUrl } from '../electron/ipcHandlers'
import { platformBridge } from '@/utils/platformBridge'

describe('Electron IPC security and platformBridge', () => {
  it('allows only approved HTTPS open-source attribution URLs', () => {
    expect(isAllowedExternalUrl('https://github.com/Kidd-ing/CubeBase')).toBe(true)
    expect(isAllowedExternalUrl('https://github.com/bazingamc/cubebridge')).toBe(true)
    expect(isAllowedExternalUrl('https://github.com/rdev/liquid-glass-react')).toBe(true)
    expect(isAllowedExternalUrl('https://opensource.org/licenses/MIT')).toBe(true)

    expect(isAllowedExternalUrl('http://github.com/Kidd-ing/CubeBase')).toBe(false)
    expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false)
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedExternalUrl('https://evil.example/phish')).toBe(false)
  })

  it('returns clean Web fallback runtime info outside Electron', async () => {
    delete window.cubebaseAPI
    const info = await platformBridge.getAppInfo()
    expect(info.isElectron).toBe(false)
    expect(info.appName).toBe('CubeBase Linux')
  })

  it('delegates to window.cubebaseAPI when running inside Electron', async () => {
    window.cubebaseAPI = {
      exportJsonFile: async () => ({ canceled: false, filePath: 'backup.json' }),
      importJsonFile: async () => ({ canceled: false, content: '{}', fileName: 'backup.json' }),
      getAppInfo: async () => ({
        appName: 'CubeBase Linux',
        version: '0.1.0',
        platform: 'linux',
        electronVersion: '33.4.11',
        isElectron: true
      }),
      openExternalUrl: async () => ({ ok: true })
    }

    const info = await platformBridge.getAppInfo()
    expect(info.isElectron).toBe(true)
    expect(info.platform).toBe('linux')
    delete window.cubebaseAPI
  })
})
