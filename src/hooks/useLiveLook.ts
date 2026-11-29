import { useMemo } from 'react'
import { computeLook, epochOf, satrecFromTle } from '../lib/orbit.ts'
import type { LookSample, ObserverSite, Satellite } from '../types/tracking.ts'

export function useLiveLook(satellite: Satellite | null, observer: ObserverSite | null, now: Date) {
  const line1 = satellite?.line1
  const line2 = satellite?.line2

  const model = useMemo(() => {
    if (!line1 || !line2) return { satrec: null, epoch: null as Date | null, error: null as string | null }
    try {
      const satrec = satrecFromTle(line1, line2)
      return { satrec, epoch: epochOf(satrec), error: null }
    } catch {
      return { satrec: null, epoch: null, error: 'TLE 無法建立 SGP4 模型' }
    }
  }, [line1, line2])

  const look = useMemo<LookSample | null>(() => {
    if (!model.satrec || !observer) return null
    return computeLook(model.satrec, observer, now)
  }, [model, observer, now])

  let error: string | null = null
  if (satellite && model.error) error = model.error
  else if (satellite && observer && !look) error = 'SGP4 傳播失敗，這組 TLE 可能已無法傳播'

  return { look, epoch: model.epoch, error }
}
