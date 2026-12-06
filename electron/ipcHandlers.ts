import fs from 'node:fs/promises'
import path from 'node:path'
import type { App, Dialog, IpcMain, Shell } from 'electron'
import {
  cancelExternalLlmCompletion,
  fetchGatewayModels,
  getPublicAiConfig,
  runExternalLlmCompletion,
  saveAiConfig,
  testAiGatewayConnection
} from './aiGateway'
import { checkLinuxBluetoothStatus } from './bluetoothHelper'
import type { AiGatewaySavePayload, AiLlmCompletionOptions } from '../src/types/domain'

const ALLOWED_EXTERNAL_URLS = new Set([
  'https://github.com/Kidd-ing/CubeBase',
  'https://github.com/bazingamc/cubebridge',
  'https://opensource.org/licenses/MIT'
])

export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') return false
    const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/$/, '')
    return ALLOWED_EXTERNAL_URLS.has(normalized)
  } catch {
    return false
  }
}

export function registerIpcHandlers(
  ipcMain: IpcMain,
  dialog: Dialog,
  shell: Shell,
  app: App
): void {
  ipcMain.handle('cubebase:get-app-info', () => ({
    appName: 'CubeBase Linux',
    version: app.getVersion(),
    platform: process.platform,
    electronVersion: process.versions.electron,
    isElectron: true
  }))

  ipcMain.handle('cubebase:export-json', async (_event, suggestedName: string, content: string) => {
    const safeName = path.basename(String(suggestedName || 'cubebase-backup.json')).replace(/[^a-zA-Z0-9._-]/g, '_')
    const defaultPath = path.join(app.getPath('documents'), safeName.endsWith('.json') ? safeName : `${safeName}.json`)

    const res = await dialog.showSaveDialog({
      title: '导出 CubeBase 备份文件',
      defaultPath,
      filters: [{ name: 'JSON Backup', extensions: ['json'] }]
    })

    if (res.canceled || !res.filePath) {
      return { canceled: true }
    }

    await fs.writeFile(res.filePath, String(content ?? ''), 'utf8')
    return { canceled: false, filePath: res.filePath }
  })

  ipcMain.handle('cubebase:import-json', async () => {
    const res = await dialog.showOpenDialog({
      title: '导入 CubeBase 备份文件',
      properties: ['openFile'],
      filters: [{ name: 'JSON Backup', extensions: ['json'] }]
    })

    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true }
    }

    const filePath = res.filePaths[0]
    const content = await fs.readFile(filePath, 'utf8')
    return {
      canceled: false,
      content,
      fileName: path.basename(filePath)
    }
  })

  ipcMain.handle(
    'cubebase:export-binary-file',
    async (_event, suggestedName: string, data: Uint8Array | ArrayBuffer, extension: string) => {
      const ext = extension === 'mp4' ? 'mp4' : 'webm'
      const rawBase = path.basename(String(suggestedName || `cubebase-solve.${ext}`)).replace(/[^a-zA-Z0-9._-]/g, '_')
      const fileName = rawBase.toLowerCase().endsWith(`.${ext}`) ? rawBase : `${rawBase}.${ext}`
      let baseDir = app.getPath('documents')
      try {
        baseDir = app.getPath('videos')
      } catch {
        // Fallback to documents if videos folder is unavailable
      }
      const defaultPath = path.join(baseDir, fileName)

      const res = await dialog.showSaveDialog({
        title: '保存魔方复原高清视频',
        defaultPath,
        filters: [
          {
            name: ext === 'mp4' ? 'MP4 Video' : 'WebM Video',
            extensions: [ext]
          }
        ]
      })

      if (res.canceled || !res.filePath) {
        return { canceled: true }
      }

      const buffer = data instanceof Uint8Array ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : Buffer.from(data)
      await fs.writeFile(res.filePath, buffer)
      return { canceled: false, filePath: res.filePath }
    }
  )

  ipcMain.handle('cubebase:check-bluetooth-status', async () => {
    return checkLinuxBluetoothStatus()
  })

  ipcMain.handle('cubebase:ai-get-config', async () => {
    return getPublicAiConfig(app)
  })

  ipcMain.handle('cubebase:ai-save-config', async (_event, payload: AiGatewaySavePayload) => {
    return saveAiConfig(app, payload)
  })

  ipcMain.handle('cubebase:ai-fetch-models', async (_event, override?: Partial<AiGatewaySavePayload>) => {
    return fetchGatewayModels(app, override)
  })

  ipcMain.handle('cubebase:ai-test-connection', async (_event, override?: Partial<AiGatewaySavePayload>) => {
    return testAiGatewayConnection(app, override)
  })

  ipcMain.handle(
    'cubebase:ai-complete',
    async (event, systemPrompt: string, userPrompt: string, options?: AiLlmCompletionOptions) => {
      return runExternalLlmCompletion(app, String(systemPrompt ?? ''), String(userPrompt ?? ''), {
        ...options,
        onChunk: (chunk) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send('cubebase:ai-stream-chunk', chunk)
          }
        }
      })
    }
  )

  ipcMain.handle('cubebase:ai-cancel', async (_event, requestId?: string) => {
    cancelExternalLlmCompletion(requestId)
  })

  ipcMain.handle('cubebase:open-external', async (_event, url: string) => {
    if (!isAllowedExternalUrl(url)) {
      return { ok: false, error: '该外部链接不在允许的开源致谢白名单内' }
    }
    await shell.openExternal(url)
    return { ok: true }
  })
}
