import { useEffect, useState } from 'react'
import { predictPassesForTle } from '../lib/passes.ts'
import type { ObserverSite, PassPrediction, Satellite } from '../types/tracking.ts'

interface PassState {
  key: string
  passes: PassPrediction[]
  computedAt: Date | null
  error: string | null
}

export function usePasses(satellite: Satellite | null, observer: ObserverSite | null) {
  const [refreshToken, setRefreshToken] = useState(0)
  const [state, setState] = useState<PassState>({ key: '', passes: [], computedAt: null, error: null })
  const line1 = satellite?.line1 ?? null
  const line2 = satellite?.line2 ?? null
  const lat = observer?.latitudeDeg
  const lon = observer?.longitudeDeg
  const alt = observer?.altitudeM
  const ready = line1 != null && line2 != null && lat != null && lon != null && alt != null
  const key = ready ? `${line1}\n${line2}|${lat}|${lon}|${alt}|${refreshToken}` : ''

  useEffect(() => {
    if (!key || !line1 || !line2 || lat == null || lon == null || alt == null) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      try {
        const passes = predictPassesForTle(
          line1,
          line2,
          { latitudeDeg: lat, longitudeDeg: lon, altitudeM: alt },
          new Date(),
        )
        if (!cancelled) setState({ key, passes, computedAt: new Date(), error: null })
      } catch (error) {
        if (!cancelled) {
          setState({
            key,
            passes: [],
            computedAt: new Date(),
            error: error instanceof Error ? error.message : '過境計算失敗',
          })
        }
      }
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [key, line1, line2, lat, lon, alt])

  useEffect(() => {
    const id = window.setInterval(() => setRefreshToken((value) => value + 1), 5 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [])

  const current = state.key === key ? state : null
  return {
    passes: current?.passes ?? [],
    computedAt: current?.computedAt ?? null,
    computing: ready && current == null,
    error: current?.error ?? null,
    refresh: () => setRefreshToken((value) => value + 1),
  }
}
