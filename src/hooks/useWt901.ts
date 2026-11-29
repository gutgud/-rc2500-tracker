import { useEffect, useMemo, useRef, useState } from 'react'
import {
  applyWt901,
  consumeWitPackets,
  DEFAULT_WT901_CALIBRATION,
  zeroOffset,
  type Wt901Calibration,
  type Wt901Sample,
} from '../hardware/wt901.ts'
import { bindWt901Notify, WT901_OPTIONAL_SERVICES } from '../utils/wt9011dcl.ts'

const STORAGE_KEY = 'rc2500.wt901'
const SAMPLE_INTERVAL_MS = 50

export type Wt901Status = 'idle' | 'connecting' | 'open' | 'error'

export function useWt901() {
  const [status, setStatus] = useState<Wt901Status>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [sample, setSample] = useState<Wt901Sample | null>(null)
  const [calibration, setCalibration] = useState<Wt901Calibration>(readCalibration)
  const sampleRef = useRef<Wt901Sample | null>(null)
  const deviceRef = useRef<BluetoothDevice | null>(null)
  const notifyRef = useRef<BluetoothRemoteGATTCharacteristic | null>(null)
  const bufferRef = useRef<number[]>([])
  const lastSampleMs = useRef(0)

  const pose = useMemo(() => (sample ? applyWt901(sample, calibration) : null), [calibration, sample])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(calibration))
    } catch {
      // 校準仍留在這次工作階段。
    }
  }, [calibration])

  useEffect(() => {
    return () => {
      void release(deviceRef.current, notifyRef.current)
      deviceRef.current = null
      notifyRef.current = null
    }
  }, [])

  const disconnect = async () => {
    const device = deviceRef.current
    const notify = notifyRef.current
    deviceRef.current = null
    notifyRef.current = null
    bufferRef.current = []
    sampleRef.current = null
    setSample(null)
    setStatus('idle')
    setMessage(null)
    await release(device, notify)
  }

  const connect = async () => {
    if (status === 'connecting' || status === 'open') return
    const bluetooth = navigator.bluetooth
    if (!bluetooth) {
      setStatus('error')
      setMessage('這個瀏覽器沒有 Web Bluetooth，請改用 Chrome 或 Edge')
      return
    }
    setStatus('connecting')
    setMessage(null)
    try {
      const device = await bluetooth.requestDevice({
        filters: [{ namePrefix: 'WT' }, ...WT901_OPTIONAL_SERVICES.map((service) => ({ services: [service] }))],
        optionalServices: [...WT901_OPTIONAL_SERVICES],
      })
      const server = await device.gatt?.connect()
      if (!server) throw new Error('裝置沒有 GATT')
      const notify = await bindWt901Notify(server)
      bufferRef.current = []
      const onValue = (event: Event) => {
        const view = characteristicValue(event.target)
        if (!view) return
        const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
        bufferRef.current.push(...bytes)
        if (bufferRef.current.length > 256) bufferRef.current.splice(0, bufferRef.current.length - 256)
        const samples = consumeWitPackets(bufferRef.current)
        const latest = samples[samples.length - 1]
        if (!latest) return
        const now = performance.now()
        if (now - lastSampleMs.current < SAMPLE_INTERVAL_MS) return
        lastSampleMs.current = now
        sampleRef.current = latest
        setSample(latest)
      }
      notify.addEventListener('characteristicvaluechanged', onValue)
      await notify.startNotifications()
      device.addEventListener('gattserverdisconnected', () => {
        if (deviceRef.current !== device) return
        deviceRef.current = null
        notifyRef.current = null
        sampleRef.current = null
        setSample(null)
        setStatus('idle')
        setMessage('藍牙已斷線')
      })
      deviceRef.current = device
      notifyRef.current = notify
      setStatus('open')
      setMessage(device.name ? `已連接 ${device.name}` : '已連接 WT9011DCL')
    } catch (error) {
      setStatus('error')
      setMessage(error instanceof DOMException && error.name === 'NotFoundError' ? '已取消選擇裝置' : `連線失敗：${errorText(error)}`)
    }
  }

  const updateCalibration = (patch: Partial<Wt901Calibration>) => {
    setCalibration((current) => ({ ...current, ...patch }))
  }

  const zeroAzimuth = () => {
    const current = sampleRef.current
    if (!current) return
    setCalibration((cal) => ({ ...cal, azimuthZeroDeg: zeroOffset(current, cal.azimuthAxis, cal.azimuthSign) }))
  }

  const zeroElevation = () => {
    const current = sampleRef.current
    if (!current) return
    setCalibration((cal) => ({ ...cal, elevationZeroDeg: zeroOffset(current, cal.elevationAxis, cal.elevationSign) }))
  }

  const clearCalibration = () => setCalibration(DEFAULT_WT901_CALIBRATION)

  return {
    supported: typeof navigator !== 'undefined' && !!navigator.bluetooth,
    status,
    message,
    sample,
    pose,
    calibration,
    connect,
    disconnect,
    updateCalibration,
    zeroAzimuth,
    zeroElevation,
    clearCalibration,
  }
}

async function release(device: BluetoothDevice | null, notify: BluetoothRemoteGATTCharacteristic | null) {
  try {
    await notify?.stopNotifications()
  } catch {
    // 斷線時通知可能已經停止。
  }
  try {
    device?.gatt?.disconnect()
  } catch {
    // 裝置已經離開。
  }
}

function readCalibration(): Wt901Calibration {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_WT901_CALIBRATION
    const parsed = JSON.parse(raw) as Partial<Wt901Calibration>
    return {
      azimuthAxis: parsed.azimuthAxis === 'pitch' || parsed.azimuthAxis === 'roll' ? parsed.azimuthAxis : 'yaw',
      elevationAxis: parsed.elevationAxis === 'yaw' || parsed.elevationAxis === 'pitch' || parsed.elevationAxis === 'roll' ? parsed.elevationAxis : 'roll',
      azimuthSign: parsed.azimuthSign === -1 ? -1 : 1,
      elevationSign: parsed.elevationSign === -1 ? -1 : 1,
      azimuthZeroDeg: numberOrZero(parsed.azimuthZeroDeg),
      elevationZeroDeg: numberOrZero(parsed.elevationZeroDeg),
    }
  } catch {
    return DEFAULT_WT901_CALIBRATION
  }
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function characteristicValue(target: EventTarget | null): DataView | null {
  if (!target || !('value' in target)) return null
  const value = (target as { value?: unknown }).value
  return value instanceof DataView ? value : null
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '未知錯誤'
}
