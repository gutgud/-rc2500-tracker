import type { PassPrediction } from '../types/tracking.ts'

export type PassTiming = 'current' | 'upcoming' | 'past'

export function passTiming(pass: PassPrediction, now: Date): PassTiming {
  const time = now.getTime()
  const aos = pass.aos?.getTime() ?? Number.NEGATIVE_INFINITY
  const los = pass.los?.getTime() ?? Number.POSITIVE_INFINITY
  if (time >= aos && time < los) return 'current'
  if (time < aos) return 'upcoming'
  return 'past'
}

export function preferredPassIndex(passes: PassPrediction[], now: Date): number {
  const current = passes.findIndex((pass) => passTiming(pass, now) === 'current')
  if (current >= 0) return current
  const upcoming = passes.findIndex((pass) => passTiming(pass, now) === 'upcoming')
  if (upcoming >= 0) return upcoming
  return passes.length > 0 ? 0 : -1
}
