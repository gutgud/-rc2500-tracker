import { useState } from 'react'
import { roundObserver, validateObserver } from '../lib/observer.ts'
import { loadObserver, saveObserver } from '../lib/storage.ts'
import type { ObserverSite } from '../types/tracking.ts'

function geoMessage(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) return '瀏覽器拒絕定位權限，請改為手動輸入'
  if (error.code === error.TIMEOUT) return '定位逾時，請改為手動輸入'
  return '無法取得位置，請改為手動輸入'
}

export function useObserver() {
  const [site, setSite] = useState<ObserverSite | null>(() => loadObserver())
  const [error, setError] = useState<string | null>(null)
  const [locating, setLocating] = useState(false)

  const save = (next: ObserverSite): boolean => {
    const message = validateObserver(next)
    if (message) {
      setError(message)
      return false
    }
    const normalized = roundObserver(next)
    setSite(normalized)
    saveObserver(normalized)
    setError(null)
    return true
  }

  const locate = (fallbackAltitudeM: number) => {
    if (!navigator.geolocation) {
      setError('此瀏覽器不支援定位')
      return
    }
    setLocating(true)
    setError(null)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false)
        save({
          latitudeDeg: position.coords.latitude,
          longitudeDeg: position.coords.longitude,
          altitudeM: position.coords.altitude ?? fallbackAltitudeM,
        })
      },
      (positionError) => {
        setLocating(false)
        setError(geoMessage(positionError))
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    )
  }

  return { site, error, locating, save, locate }
}
