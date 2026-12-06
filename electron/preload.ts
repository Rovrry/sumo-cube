import { contextBridge, ipcRenderer } from 'electron'
import type { BluetoothDeviceSummary, CubebaseElectronAPI, PhoneGyroPacket } from '../src/types/domain'

const api: CubebaseElectronAPI = {
  exportJsonFile: (suggestedName, content) => ipcRenderer.invoke('cubebase:export-json', suggestedName, content),
  importJsonFile: () => ipcRenderer.invoke('cubebase:import-json'),
  exportBinaryFile: (suggestedName, data, extension) =>
    ipcRenderer.invoke('cubebase:export-binary-file', suggestedName, data, extension),
  checkBluetoothStatus: () => ipcRenderer.invoke('cubebase:check-bluetooth-status'),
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
  startPhoneGyroBridge: () => ipcRenderer.invoke('cubebase:phone-gyro-start'),
  stopPhoneGyroBridge: () => ipcRenderer.invoke('cubebase:phone-gyro-stop'),
  onPhoneGyroPacket: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, packet: PhoneGyroPacket) => {
      if (packet) listener(packet)
    }
    ipcRenderer.on('cubebase:phone-gyro-packet', wrapped)
    return () => {
      ipcRenderer.removeListener('cubebase:phone-gyro-packet', wrapped)
    }
  },
  getAiConfig: () => ipcRenderer.invoke('cubebase:ai-get-config'),
  saveAiConfig: (payload) => ipcRenderer.invoke('cubebase:ai-save-config', payload),
  fetchAiModels: (override) => ipcRenderer.invoke('cubebase:ai-fetch-models', override),
  testAiConnection: (override) => ipcRenderer.invoke('cubebase:ai-test-connection', override),
  runAiCompletion: (systemPrompt, userPrompt) => ipcRenderer.invoke('cubebase:ai-complete', systemPrompt, userPrompt),
  getAppInfo: () => ipcRenderer.invoke('cubebase:get-app-info'),
  openExternalUrl: (url) => ipcRenderer.invoke('cubebase:open-external', url)
}

contextBridge.exposeInMainWorld('cubebaseAPI', api)
