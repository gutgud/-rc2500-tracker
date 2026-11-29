import type { LookSample, ObserverSite, PassPrediction } from '../types/tracking.ts'
import { computeLook, satrecFromTle } from './orbit.ts'

const DAY_MS = 24 * 60 * 60 * 1000

export function sampleLooks(
  line1: string,
  line2: string,
  observer: ObserverSite,
  startMs: number,
  endMs: number,
  stepMs: number,
): LookSample[] {
  if (!(endMs >= startMs) || stepMs <= 0) return []
  const satrec = satrecFromTle(line1, line2)
  const samples: LookSample[] = []
  for (let time = startMs; time <= endMs; time += stepMs) {
    const look = computeLook(satrec, observer, new Date(time))
    if (look) samples.push(look)
  }
  const last = samples[samples.length - 1]
  if (!last || last.time.getTime() !== endMs) {
    const end = computeLook(satrec, observer, new Date(endMs))
    if (end) samples.push(end)
  }
  return samples
}

export function passWindow(pass: PassPrediction, fallbackStart: number, fallbackEnd: number): { start: number; end: number } {
  const aroundMax = 45 * 60 * 1000
  const start = pass.aos?.getTime() ?? Math.max(fallbackStart, pass.maxElevationTime.getTime() - aroundMax)
  const end = pass.los?.getTime() ?? Math.min(fallbackEnd, pass.maxElevationTime.getTime() + aroundMax)
  return { start, end: Math.max(end, start) }
}

/** Break a ground track where longitude jumps across the antimeridian. */
export function splitGroundTrack(samples: LookSample[]): LookSample[][] {
  const segments: LookSample[][] = []
  let current: LookSample[] = []
  for (const sample of samples) {
    const previous = current[current.length - 1]
    if (previous && Math.abs(sample.longitudeDeg - previous.longitudeDeg) > 180) {
      if (current.length > 1) segments.push(current)
      current = []
    }
    current.push(sample)
  }
  if (current.length > 1) segments.push(current)
  return segments
}

const FALLBACK_SPAN_MS = 15 * 60 * 1000
const FALLBACK_STEP_MS = 20_000

export function buildPassTracks(
  line1: string,
  line2: string,
  observer: ObserverSite,
  passes: PassPrediction[],
  windowStart: Date,
): LookSample[][] {
  const start = windowStart.getTime()
  const end = start + DAY_MS
  return passes.map((pass) => {
    const window = passWindow(pass, start, end)
    return sampleLooks(line1, line2, observer, window.start, window.end, 15_000).filter(
      (sample) => sample.elevationDeg >= 0,
    )
  })
}

/** One short arc from the current computation time when the satellite has no passes. */
export function buildFallbackTrack(
  line1: string,
  line2: string,
  observer: ObserverSite,
  startMs: number,
): LookSample[] {
  return sampleLooks(line1, line2, observer, startMs, startMs + FALLBACK_SPAN_MS, FALLBACK_STEP_MS)
}
