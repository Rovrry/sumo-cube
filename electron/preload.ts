import { contextBridge, ipcRenderer } from 'electron'
import type { CubebaseElectronAPI } from '../src/types/domain'

const api: CubebaseElectronAPI = {
  exportJsonFile: (suggestedName, content) => ipcRenderer.invoke('cubebase:export-json', suggestedName, content),
  importJsonFile: () => ipcRenderer.invoke('cubebase:import-json'),
  getAppInfo: () => ipcRenderer.invoke('cubebase:get-app-info'),
  openExternalUrl: (url) => ipcRenderer.invoke('cubebase:open-external', url)
}

contextBridge.exposeInMainWorld('cubebaseAPI', api)
