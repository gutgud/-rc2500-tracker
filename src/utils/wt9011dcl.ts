import { Capacitor } from '@capacitor/core'
import { BleClient } from '@capacitor-community/bluetooth-le'

/** WitMotion BLE 5.0 主服務，基底是 5f9a。 */
const WIT_BLE5_SERVICE = '0000ffe5-0000-1000-8000-00805f9a34fb'
const WIT_BLE5_NOTIFY = '0000ffe4-0000-1000-8000-00805f9a34fb'
const WIT_BLE5B_SERVICE = '0000ffe5-0000-1000-8000-00805f9b34fb'
const WIT_BLE5B_NOTIFY = '0000ffe4-0000-1000-8000-00805f9b34fb'

export const WT901_OPTIONAL_SERVICES = [
  WIT_BLE5_SERVICE,
  '0000ffe5-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
] as const

export async function bindWt901Notify(server: BluetoothRemoteGATTServer): Promise<BluetoothRemoteGATTCharacteristic> {
  try {
    const service = await server.getPrimaryService(WIT_BLE5_SERVICE)
    const characteristic = await service.getCharacteristic(WIT_BLE5_NOTIFY)
    logBinding(service.uuid, characteristic.uuid)
    return characteristic
  } catch {
    // 這台感測器沒有公告 BLE 5.0 的 ffe5/ffe4，改掃已授權服務。
  }

  const services = await server.getPrimaryServices()
  for (const service of services) {
    const characteristics = await service.getCharacteristics()
    for (const characteristic of characteristics) {
      const uuid = characteristic.uuid.toLowerCase()
      if (uuid.includes('ffe4') || characteristic.properties.notify) {
        logBinding(service.uuid, characteristic.uuid)
        return characteristic
      }
    }
  }

  throw new Error('找不到 WT901 的通知特徵，請確認是 WitMotion 藍牙感測器')
}

function logBinding(serviceUuid: string, characteristicUuid: string) {
  console.log('WT901 Service UUID', serviceUuid, 'Characteristic UUID', characteristicUuid)
}

export type Wt901Connection = {
  label: string
  close(): Promise<void>
}

export function wt901Available(): boolean {
  return Capacitor.isNativePlatform() || (typeof navigator !== 'undefined' && !!navigator.bluetooth)
}

export async function openWt901(handlers: {
  onValue: (value: DataView) => void
  onDisconnect: () => void
}): Promise<Wt901Connection> {
  if (Capacitor.isNativePlatform()) return openNativeWt901(handlers)
  return openWebWt901(handlers)
}

async function openWebWt901(handlers: {
  onValue: (value: DataView) => void
  onDisconnect: () => void
}): Promise<Wt901Connection> {
  const bluetooth = navigator.bluetooth
  if (!bluetooth) throw new Error('這個瀏覽器沒有 Web Bluetooth，請改用 Chrome 或 Edge')
  const device = await bluetooth.requestDevice({
    filters: [{ namePrefix: 'WT' }, ...WT901_OPTIONAL_SERVICES.map((service) => ({ services: [service] }))],
    optionalServices: [...WT901_OPTIONAL_SERVICES],
  })
  const server = await device.gatt?.connect()
  if (!server) throw new Error('裝置沒有 GATT')
  const notify = await bindWt901Notify(server)
  const onValue = (event: Event) => {
    const view = characteristicValue(event.target)
    if (view) handlers.onValue(view)
  }
  notify.addEventListener('characteristicvaluechanged', onValue)
  await notify.startNotifications()
  device.addEventListener('gattserverdisconnected', () => {
    handlers.onDisconnect()
  })
  return {
    label: device.name ? `已連接 ${device.name}` : '已連接 WT9011DCL',
    async close() {
      try {
        await notify.stopNotifications()
      } catch {
        // 斷線時通知可能已經停止。
      }
      try {
        device.gatt?.disconnect()
      } catch {
        // 裝置已經離開。
      }
    },
  }
}

async function openNativeWt901(handlers: {
  onValue: (value: DataView) => void
  onDisconnect: () => void
}): Promise<Wt901Connection> {
  await BleClient.initialize()
  const device = await BleClient.requestDevice({
    optionalServices: [WIT_BLE5_SERVICE, WIT_BLE5B_SERVICE],
  })
  let closed = false
  await BleClient.connect(device.deviceId, () => {
    if (closed) return
    handlers.onDisconnect()
  })
  const binding = await startNativeNotify(device.deviceId, handlers.onValue)
  return {
    label: device.name ? `已連接 ${device.name}` : '已連接 WT9011DCL',
    async close() {
      closed = true
      try {
        await BleClient.stopNotifications(device.deviceId, binding.service, binding.characteristic)
      } catch {
        // 斷線時通知可能已經停止。
      }
      try {
        await BleClient.disconnect(device.deviceId)
      } catch {
        // 裝置已經離開。
      }
    },
  }
}

async function startNativeNotify(deviceId: string, onValue: (value: DataView) => void): Promise<{ service: string; characteristic: string }> {
  const targets = [
    { service: WIT_BLE5_SERVICE, characteristic: WIT_BLE5_NOTIFY },
    { service: WIT_BLE5B_SERVICE, characteristic: WIT_BLE5B_NOTIFY },
  ]
  let lastError: unknown
  for (const target of targets) {
    try {
      await BleClient.startNotifications(deviceId, target.service, target.characteristic, (value: DataView) => {
        onValue(value)
      })
      logBinding(target.service, target.characteristic)
      return target
    } catch (error) {
      lastError = error
    }
  }
  await settleDisconnect(deviceId)
  throw lastError instanceof Error ? lastError : new Error('找不到 WT901 的通知特徵，請確認是 WitMotion 藍牙感測器')
}

async function settleDisconnect(deviceId: string): Promise<void> {
  try {
    await BleClient.disconnect(deviceId)
  } catch {
    // 通知特徵綁定失敗時，連線可能已經關閉。
  }
}

function characteristicValue(target: EventTarget | null): DataView | null {
  if (!target || !('value' in target)) return null
  const value = (target as { value?: unknown }).value
  return value instanceof DataView ? value : null
}
