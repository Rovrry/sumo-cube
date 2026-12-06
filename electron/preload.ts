import { contextBridge, ipcRenderer } from 'electron'
import type { BluetoothDeviceSummary, CubebaseElectronAPI } from '../src/types/domain'

const api: CubebaseElectronAPI = {
  exportJsonFile: (suggestedName, content) => ipcRenderer.invoke('cubebase:export-json', suggestedName, content),
  importJsonFile: () => ipcRenderer.invoke('cubebase:import-json'),
  exportBinaryFile: (suggestedName, data, extension) =>
    ipcRenderer.invoke('cubebase:export-binary-file', suggestedName, data, extension),
  onBluetoothDeviceList: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, devices: BluetoothDeviceSummary[]) => {
      listener(Array.isArray(devices) ? devices : [])
    }
    ipcRenderer.on('cubebase:ble-devices', wrapped)
    return () => {
      ipcRenderer.removeListener('cubebase:ble-devices', wrapped)
    }
  },
  selectBluetoothDevice: (deviceId) => ipcRenderer.invoke('cubebase:ble-select', deviceId),
  getAppInfo: () => ipcRenderer.invoke('cubebase:get-app-info'),
  openExternalUrl: (url) => ipcRenderer.invoke('cubebase:open-external', url)
}

contextBridge.exposeInMainWorld('cubebaseAPI', api)
