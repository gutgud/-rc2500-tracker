import {
  degreesToRadians,
  ecfToLookAngles,
  eciToEcf,
  gstime,
  propagate,
  type SatRec,
} from '../lib/satelliteApi.ts'
import type { ObserverSite } from '../types/tracking.ts'

/** Speed of light in km/s. Frequencies stay in whatever unit the base uses. */
export const SPEED_OF_LIGHT_KM_S = 299792.458

const SAMPLE_OFFSET_MS = 500

export interface DopplerBases {
  downlinkMhz: number | null
  uplinkMhz: number | null
}

export interface DopplerReading {
  rangeRateKmS: number
  rxFreqMhz: number | null
  rxShiftMhz: number | null
  txFreqMhz: number | null
  txShiftMhz: number | null
}

function rangeKmAt(satrec: SatRec, observer: ObserverSite, when: Date): number | null {
  const propagated = propagate(satrec, when)
  if (!propagated || satrec.error !== 0 || typeof propagated.position?.x !== 'number') return null
  const look = ecfToLookAngles(
    {
      latitude: degreesToRadians(observer.latitudeDeg),
      longitude: degreesToRadians(observer.longitudeDeg),
      height: observer.altitudeM / 1000,
    },
    eciToEcf(propagated.position, gstime(when)),
  )
  return look.rangeSat
}

/**
 * Range rate is range(t+500ms) − range(t−500ms). The one-second span makes the
 * kilometre difference a km/s value. Negative means the satellite is approaching.
 */
export function computeDoppler(
  satrec: SatRec,
  observer: ObserverSite,
  when: Date,
  bases: DopplerBases,
): DopplerReading | null {
  const range1 = rangeKmAt(satrec, observer, new Date(when.getTime() - SAMPLE_OFFSET_MS))
  const range2 = rangeKmAt(satrec, observer, new Date(when.getTime() + SAMPLE_OFFSET_MS))
  if (range1 == null || range2 == null) return null
  const rangeRateKmS = range2 - range1
  const downlink = positiveMhz(bases.downlinkMhz)
  const uplink = positiveMhz(bases.uplinkMhz)
  const rxFreqMhz = downlink == null ? null : downlink * (1 - rangeRateKmS / SPEED_OF_LIGHT_KM_S)
  const txFreqMhz = uplink == null ? null : uplink * (1 + rangeRateKmS / SPEED_OF_LIGHT_KM_S)
  return {
    rangeRateKmS,
    rxFreqMhz,
    rxShiftMhz: rxFreqMhz == null || downlink == null ? null : rxFreqMhz - downlink,
    txFreqMhz,
    txShiftMhz: txFreqMhz == null || uplink == null ? null : txFreqMhz - uplink,
  }
}

function positiveMhz(value: number | null): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null
}

export function parseBaseMhz(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  return positiveMhz(value)
}

/** `437.808420` MHz renders as `437.808 420 MHz` (1 Hz groups). */
export function formatFrequencyMhz(mhz: number): string {
  const negative = mhz < 0
  const [whole, fraction] = Math.abs(mhz).toFixed(6).split('.')
  const frac = fraction ?? '000000'
  return `${negative ? '-' : ''}${whole}.${frac.slice(0, 3)} ${frac.slice(3)} MHz`
}

export function formatShiftKhz(shiftMhz: number): string {
  const khz = shiftMhz * 1000
  return `${khz >= 0 ? '+' : '-'}${Math.abs(khz).toFixed(2)} kHz`
}

export function formatRangeRate(rangeRateKmS: number): string {
  const signed = `${rangeRateKmS >= 0 ? '+' : '-'}${Math.abs(rangeRateKmS).toFixed(2)} km/s`
  if (rangeRateKmS < -0.005) return `靠近中 ${signed}`
  if (rangeRateKmS > 0.005) return `遠離中 ${signed}`
  return `相對靜止 ${signed}`
}
