/** WitMotion BLE 5.0 主服務，基底是 5f9a。 */
const WIT_BLE5_SERVICE = '0000ffe5-0000-1000-8000-00805f9a34fb'
const WIT_BLE5_NOTIFY = '0000ffe4-0000-1000-8000-00805f9a34fb'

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
