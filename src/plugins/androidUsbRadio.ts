import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export interface UsbCivDevice {
  deviceId: number
  vendorId: number
  productId: number
  deviceName: string
  portCount: number
  ic705: boolean
  ic7300?: boolean
  radio?: boolean
}

export interface UsbCivConnectResult {
  deviceId: number
  vendorId: number
  productId: number
  deviceName: string
  portIndex: number
  baudRate: number
}

export interface UsbCivPlugin {
  listDevices(): Promise<{ devices: UsbCivDevice[] }>
  connect(options?: { deviceId?: number; portIndex?: number; baudRate?: number }): Promise<UsbCivConnectResult>
  write(options: { hex: string }): Promise<void>
  disconnect(): Promise<void>
  addListener(eventName: 'usbData', listenerFunc: (event: { hex: string }) => void): Promise<PluginListenerHandle>
  addListener(eventName: 'usbDisconnected', listenerFunc: (event: { message: string }) => void): Promise<PluginListenerHandle>
}

export interface UsbAudioDevices {
  usbInput: boolean
  usbOutput: boolean
  builtinSpeaker: boolean
  builtinMic: boolean
}

export interface UsbAudioBridgePlugin {
  getAudioDevices(): Promise<UsbAudioDevices>
  startMonitor(options?: { volume?: number }): Promise<void>
  stopMonitor(): Promise<void>
  setMonitorVolume(options: { volume: number }): Promise<void>
  startTxAudio(): Promise<void>
  stopTxAudio(): Promise<void>
}

export const UsbCiv = registerPlugin<UsbCivPlugin>('UsbCiv')
export const UsbAudioBridge = registerPlugin<UsbAudioBridgePlugin>('UsbAudioBridge')
