import { azimuthDelta, normalizeAzimuth } from '../lib/angles.ts'

export type PhoneMount = 'flat' | 'handheld'

/** 愈小愈平滑。0.2 約在數個樣本內跟上，同時壓住羅盤抖動。 */
export const ORIENTATION_SMOOTHING = 0.2

export interface PhoneOrientationReading {
  alpha: number | null
  beta: number | null
  webkitCompassHeading?: number | null
  webkitCompassAccuracy?: number | null
}

export interface PhoneAngles {
  azimuthDeg: number
  elevationDeg: number
  compassAccuracyDeg: number | null
}

export interface PhoneCalibration {
  azimuthZeroDeg: number
  elevationZeroDeg: number
  azimuthTrimDeg: number
  elevationTrimDeg: number
}

export function preferredOrientationEvent(): 'deviceorientationabsolute' | 'deviceorientation' {
  if (typeof window !== 'undefined' && 'ondeviceorientationabsolute' in window) return 'deviceorientationabsolute'
  return 'deviceorientation'
}

/** iOS 用順時針羅盤角；其他裝置把逆時針的 alpha 轉成順時針方位角。 */
export function parsePhoneOrientation(reading: PhoneOrientationReading, mount: PhoneMount): PhoneAngles | null {
  const azimuthDeg = azimuthFromReading(reading)
  const elevationDeg = elevationFromBeta(reading.beta, mount)
  if (azimuthDeg == null || elevationDeg == null) return null
  return {
    azimuthDeg,
    elevationDeg,
    compassAccuracyDeg: finiteAccuracy(reading.webkitCompassAccuracy),
  }
}

export function lowPassAzimuth(previous: number | null, next: number, factor = ORIENTATION_SMOOTHING): number {
  if (previous == null || !Number.isFinite(previous)) return normalizeAzimuth(next)
  return normalizeAzimuth(previous + factor * azimuthDelta(previous, next))
}

export function lowPassElevation(previous: number | null, next: number, factor = ORIENTATION_SMOOTHING): number {
  if (previous == null || !Number.isFinite(previous)) return next
  return previous + factor * (next - previous)
}

export function createOrientationSmoother(factor = ORIENTATION_SMOOTHING) {
  let azimuth: number | null = null
  let elevation: number | null = null
  return {
    reset() {
      azimuth = null
      elevation = null
    },
    apply(sample: PhoneAngles): PhoneAngles {
      azimuth = lowPassAzimuth(azimuth, sample.azimuthDeg, factor)
      elevation = lowPassElevation(elevation, sample.elevationDeg, factor)
      return { azimuthDeg: azimuth, elevationDeg: elevation, compassAccuracyDeg: sample.compassAccuracyDeg }
    },
  }
}

export function applyPhoneCalibration(sample: PhoneAngles, calibration: PhoneCalibration): { azimuthDeg: number; elevationDeg: number } {
  return {
    azimuthDeg: normalizeAzimuth(sample.azimuthDeg - calibration.azimuthZeroDeg + calibration.azimuthTrimDeg),
    elevationDeg: clamp(sample.elevationDeg - calibration.elevationZeroDeg + calibration.elevationTrimDeg, -90, 90),
  }
}

function azimuthFromReading(reading: PhoneOrientationReading): number | null {
  const heading = reading.webkitCompassHeading
  if (typeof heading === 'number' && Number.isFinite(heading)) return normalizeAzimuth(heading)
  if (reading.alpha == null || !Number.isFinite(reading.alpha)) return null
  return normalizeAzimuth((360 - reading.alpha) % 360)
}

function elevationFromBeta(beta: number | null, mount: PhoneMount): number | null {
  if (beta == null || !Number.isFinite(beta)) return null
  return mount === 'flat' ? beta : beta - 90
}

function finiteAccuracy(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
