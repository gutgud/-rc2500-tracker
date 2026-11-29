import type { ObserverSite } from '../types/tracking.ts'

export function validateObserver(site: ObserverSite): string | null {
  if (!Number.isFinite(site.latitudeDeg) || site.latitudeDeg < -90 || site.latitudeDeg > 90) {
    return '緯度必須介於 -90 與 90'
  }
  if (!Number.isFinite(site.longitudeDeg) || site.longitudeDeg < -180 || site.longitudeDeg > 180) {
    return '經度必須介於 -180 與 180'
  }
  if (!Number.isFinite(site.altitudeM) || site.altitudeM < -500 || site.altitudeM > 9000) {
    return '海拔必須介於 -500 與 9000 公尺'
  }
  return null
}

export function roundObserver(site: ObserverSite): ObserverSite {
  return {
    latitudeDeg: Math.round(site.latitudeDeg * 1e6) / 1e6,
    longitudeDeg: Math.round(site.longitudeDeg * 1e6) / 1e6,
    altitudeM: Math.round(site.altitudeM * 10) / 10,
  }
}
