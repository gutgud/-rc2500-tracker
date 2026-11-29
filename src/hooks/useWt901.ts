import { useEffect, useMemo, useRef, useState } from 'react'
import {
  applyWt901,
  consumeWitPackets,
  DEFAULT_WT901_CALIBRATION,
  zeroOffset,
  type Wt901Calibration,
  type Wt901Sample,
} from '../hardware/wt901.ts'
import { openWt901, wt901Available, type Wt901Connection } from '../utils/wt9011dcl.ts'

const STORAGE_KEY = 'rc2500.wt901'
const SAMPLE_INTERVAL_MS = 50

export type Wt901Status = 'idle' | 'connecting' | 'open' | 'error'

export function useWt901() {
  const [status, setStatus] = useState<Wt901Status>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [sample, setSample] = useState<Wt901Sample | null>(null)
  const [calibration, setCalibration] = useState<Wt901Calibration>(readCalibration)
  const sampleRef = useRef<Wt901Sample | null>(null)
  const connectionRef = useRef<Wt901Connection | null>(null)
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
      const connection = connectionRef.current
      connectionRef.current = null
      void connection?.close()
    }
  }, [])

  const disconnect = async () => {
    const connection = connectionRef.current
    connectionRef.current = null
    bufferRef.current = []
    sampleRef.current = null
    setSample(null)
    setStatus('idle')
    setMessage(null)
    await connection?.close()
  }

  const connect = async () => {
    if (status === 'connecting' || status === 'open') return
    if (!wt901Available()) {
      setStatus('error')
      setMessage('這個瀏覽器沒有 Web Bluetooth，請改用 Chrome 或 Edge')
      return
    }
    setStatus('connecting')
    setMessage(null)
    let connection: Wt901Connection | null = null
    try {
      bufferRef.current = []
      connection = await openWt901({
        onValue: (view) => {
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
        },
        onDisconnect: () => {
          if (connectionRef.current !== connection) return
          connectionRef.current = null
          sampleRef.current = null
          setSample(null)
          setStatus('idle')
          setMessage('藍牙已斷線')
        },
      })
      connectionRef.current = connection
      setStatus('open')
      setMessage(connection.label)
    } catch (error) {
      connectionRef.current = null
      await connection?.close()
      setStatus('error')
      setMessage(isWt901Cancelled(error) ? '已取消選擇裝置' : `連線失敗：${errorText(error)}`)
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
    supported: wt901Available(),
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

function isWt901Cancelled(error: unknown): boolean {
  if (error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'AbortError')) return true
  const message = error instanceof Error ? error.message : ''
  return /cancel/i.test(message)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '未知錯誤'
}
