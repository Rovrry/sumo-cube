/**
 * Smart Cube Developer Extension Contract (Reserved Integration Slot)
 *
 * Designed for future integration with ESP32 / ESP32-S3 smart cube BLE gateways
 * such as https://github.com/bazingamc/cubebridge (converting MoYu MHC, MoYu WCU_MY3,
 * QiYi QY-QYSC into standard GAN Gen2 BLE protocol broadcasting as "GAN356iCarry").
 *
 * NOTE: Runtime hardware drivers are intentionally NOT activated yet; this module
 * pins the stable TypeScript interface contract for upcoming smart-cube support.
 */

export type CubeBridgeTransport = 'ble-gan-gen2' | 'usb-serial-uart' | 'local-ws-bridge'

export type CubeBridgeConnectionState = 'reserved' | 'disconnected' | 'scanning' | 'connected'

export type SupportedSmartCubeHardware = 'MoYu MHC' | 'MoYu WCU_MY3' | 'QiYi QY-QYSC' | 'GAN Gen2 Compatible'

export interface CubeBridgeConfig {
  transport: CubeBridgeTransport
  bleDeviceName: string
  serialBaudRate: number
  localWsUrl: string
  autoSyncTo3D: boolean
}

export interface SmartCubeMoveEvent {
  type: 'move'
  move: string
  timestamp: number
  source: CubeBridgeTransport | 'mock'
}

export interface SmartCubeStateEvent {
  type: 'state'
  facelets: string
  synced: boolean
  timestamp: number
}

export interface SmartCubeBatteryEvent {
  type: 'battery'
  level: number
  timestamp: number
}

export type SmartCubeBridgeEvent =
  | SmartCubeMoveEvent
  | SmartCubeStateEvent
  | SmartCubeBatteryEvent

export interface SmartCubeAdapter {
  readonly id: string
  readonly name: string
  readonly state: CubeBridgeConnectionState
  connect(config: CubeBridgeConfig): Promise<void>
  disconnect(): Promise<void>
  subscribe(listener: (event: SmartCubeBridgeEvent) => void): () => void
}

export const DEFAULT_CUBEBRIDGE_CONFIG: CubeBridgeConfig = {
  transport: 'ble-gan-gen2',
  bleDeviceName: 'GAN356iCarry',
  serialBaudRate: 115200,
  localWsUrl: 'ws://127.0.0.1:19830',
  autoSyncTo3D: true
}

export const SUPPORTED_CUBEBRIDGE_HARDWARE: readonly SupportedSmartCubeHardware[] = [
  'MoYu MHC',
  'MoYu WCU_MY3',
  'QiYi QY-QYSC',
  'GAN Gen2 Compatible'
]
