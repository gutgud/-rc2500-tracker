import { useEffect, useRef, useState } from 'react'
import {
  applyPhoneCalibration,
  createOrientationSmoother,
  parsePhoneOrientation,
  preferredOrientationEvent,
  type PhoneCalibration,
  type PhoneMount,
  type PhoneOrientationReading,
} from '../utils/phoneOrientation.ts'

const STORAGE_KEY = 'rc2500.phone'

export type PhoneSensorStatus = 'idle' | 'running' | 'denied'

interface PhoneSettings extends PhoneCalibration {
  mount: PhoneMount
}

const DEFAULT_SETTINGS: PhoneSettings = {
  mount: 'flat',
  azimuthZeroDeg: 0,
  elevationZeroDeg: 0,
  azimuthTrimDeg: 0,
  elevationTrimDeg: 0,
}

export function usePhoneOrientation() {
  const [status, setStatus] = useState<PhoneSensorStatus>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [settings, setSettings] = useState<PhoneSettings>(readSettings)
  const [pose, setPose] = useState<{ azimuthDeg: number; elevationDeg: number } | null>(null)
  const [accuracyDeg, setAccuracyDeg] = useState<number | null>(null)
  const settingsRef = useRef(settings)
  const rawRef = useRef<PhoneCalibrationSample | null>(null)
  const smootherRef = useRef(createOrientationSmoother())
  const listenerRef = useRef<((event: Event) => void) | null>(null)
  const eventNameRef = useRef<string | null>(null)
  const lastPublishMs = useRef(0)

  useEffect(() => {
    settingsRef.current = settings
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // 校準仍留在這次工作階段。
    }
  }, [settings])

  useEffect(() => {
    return () => unbind(listenerRef, eventNameRef, smootherRef)
  }, [])

  const publish = (nextPose: { azimuthDeg: number; elevationDeg: number }, accuracy: number | null) => {
    const now = performance.now()
    if (now - lastPublishMs.current < 50) return
    lastPublishMs.current = now
    setPose(nextPose)
    setAccuracyDeg(accuracy)
  }

  const deny = (text: string) => {
    setStatus('denied')
    setMessage(text)
  }

  const listen = () => {
    if (listenerRef.current) return
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      deny('這個瀏覽器沒有方向感測器，無法讀取羅盤與仰角。')
      return
    }
    const eventName = preferredOrientationEvent()
    const onReading = (event: Event) => {
      const reading = event as DeviceOrientationEvent & PhoneOrientationReading
      const parsed = parsePhoneOrientation(reading, settingsRef.current.mount)
      if (!parsed) return
      const smoothed = smootherRef.current.apply(parsed)
      rawRef.current = smoothed
      publish(applyPhoneCalibration(smoothed, settingsRef.current), smoothed.compassAccuracyDeg)
    }
    window.addEventListener(eventName, onReading)
    listenerRef.current = onReading
    eventNameRef.current = eventName
    setStatus('running')
    setMessage(null)
  }

  const stop = () => {
    unbind(listenerRef, eventNameRef, smootherRef)
    rawRef.current = null
    setPose(null)
    setAccuracyDeg(null)
    setStatus('idle')
    setMessage(null)
  }

  const setMount = (mount: PhoneMount) => {
    smootherRef.current.reset()
    rawRef.current = null
    setPose(null)
    commitSettings((current) => ({ ...current, mount }))
  }

  const zeroAzimuth = () => {
    const raw = rawRef.current
    if (!raw) return
    commitSettings((current) => ({ ...current, azimuthZeroDeg: raw.azimuthDeg }))
  }

  const zeroElevation = () => {
    const raw = rawRef.current
    if (!raw) return
    commitSettings((current) => ({ ...current, elevationZeroDeg: raw.elevationDeg }))
  }

  const setTrim = (patch: Partial<Pick<PhoneCalibration, 'azimuthTrimDeg' | 'elevationTrimDeg'>>) => {
    commitSettings((current) => ({
      ...current,
      azimuthTrimDeg: clampTrim(patch.azimuthTrimDeg ?? current.azimuthTrimDeg, 180),
      elevationTrimDeg: clampTrim(patch.elevationTrimDeg ?? current.elevationTrimDeg, 90),
    }))
  }

  const clearCalibration = () => {
    commitSettings((current) => ({ ...DEFAULT_SETTINGS, mount: current.mount }))
  }

  const commitSettings = (recipe: (current: PhoneSettings) => PhoneSettings) => {
    setSettings((current) => {
      const next = recipe(current)
      settingsRef.current = next
      return next
    })
  }

  return {
    status,
    message,
    mount: settings.mount,
    setMount,
    pose,
    accuracyDeg,
    calibration: settings,
    setTrim,
    zeroAzimuth,
    zeroElevation,
    clearCalibration,
    listen,
    deny,
    stop,
  }
}

interface PhoneCalibrationSample {
  azimuthDeg: number
  elevationDeg: number
}

function unbind(
  listenerRef: { current: ((event: Event) => void) | null },
  eventNameRef: { current: string | null },
  smootherRef: { current: { reset: () => void } },
) {
  if (listenerRef.current && eventNameRef.current) window.removeEventListener(eventNameRef.current, listenerRef.current)
  listenerRef.current = null
  eventNameRef.current = null
  smootherRef.current.reset()
}

function readSettings(): PhoneSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<PhoneSettings>
    return {
      mount: parsed.mount === 'handheld' ? 'handheld' : 'flat',
      azimuthZeroDeg: finiteOrZero(parsed.azimuthZeroDeg),
      elevationZeroDeg: finiteOrZero(parsed.elevationZeroDeg),
      azimuthTrimDeg: clampTrim(finiteOrZero(parsed.azimuthTrimDeg), 180),
      elevationTrimDeg: clampTrim(finiteOrZero(parsed.elevationTrimDeg), 90),
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function finiteOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function clampTrim(value: number, limit: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(limit, Math.max(-limit, value))
}
