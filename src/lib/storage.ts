import type { ObserverSite, Satellite } from '../types/tracking.ts'
import { validateObserver } from './observer.ts'
import { isSatelliteRecord } from './tle.ts'

const OBSERVER_KEY = 'rc2500.observer'
const SATELLITES_KEY = 'rc2500.satellites'
const SELECTED_KEY = 'rc2500.selectedSatellite'

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode or a full disk should not take down the tracker.
  }
}

export function loadObserver(): ObserverSite | null {
  const value = readJson(OBSERVER_KEY)
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<ObserverSite>
  const site: ObserverSite = {
    latitudeDeg: Number(record.latitudeDeg),
    longitudeDeg: Number(record.longitudeDeg),
    altitudeM: Number(record.altitudeM),
  }
  return validateObserver(site) === null ? site : null
}

export function saveObserver(site: ObserverSite) {
  writeJson(OBSERVER_KEY, site)
}

export function loadStoredSatellites(): Satellite[] {
  const value = readJson(SATELLITES_KEY)
  if (!Array.isArray(value)) return []
  return value.filter(isSatelliteRecord)
}

export function saveStoredSatellites(satellites: Satellite[]) {
  writeJson(
    SATELLITES_KEY,
    satellites.filter((sat) => sat.source !== 'celestrak'),
  )
}

export function loadSelectedSnapshot(): Satellite | null {
  const value = readJson(SELECTED_KEY)
  return isSatelliteRecord(value) ? value : null
}

export function saveSelectedSnapshot(satellite: Satellite | null) {
  if (!satellite) {
    try {
      localStorage.removeItem(SELECTED_KEY)
    } catch {
      // Ignore storage failures.
    }
    return
  }
  writeJson(SELECTED_KEY, satellite)
}
