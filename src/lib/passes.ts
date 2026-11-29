import type { PassPrediction, ObserverSite } from '../types/tracking.ts'
import { computeLook, elevationDegAt, satrecFromTle } from './orbit.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const STEP_MS = 15_000
const SEARCH_BEYOND_MS = 6 * 60 * 60 * 1000
const MIN_PASS_MS = 5_000

export function predictPassesForTle(
  line1: string,
  line2: string,
  observer: ObserverSite,
  start: Date,
  durationMs = DAY_MS,
): PassPrediction[] {
  return predictPasses(satrecFromTle(line1, line2), observer, start, durationMs)
}

export function predictPasses(
  satrec: ReturnType<typeof satrecFromTle>,
  observer: ObserverSite,
  start: Date,
  durationMs = DAY_MS,
): PassPrediction[] {
  const elevationAt = (ms: number) => elevationDegAt(satrec, observer, new Date(ms))
  if (elevationAt(start.getTime()) == null) {
    throw new Error('SGP4 傳播失敗，無法計算過境')
  }

  const startMs = start.getTime()
  const endMs = startMs + durationMs
  const times: number[] = []
  for (let time = startMs; time <= endMs; time += STEP_MS) times.push(time)
  if (times[times.length - 1] !== endMs) times.push(endMs)
  const elevation = times.map((time) => elevationAt(time))
  const passes: PassPrediction[] = []

  let index = 0
  while (index < times.length) {
    const current = elevation[index]
    if (current == null || current < 0) {
      index += 1
      continue
    }

    let endIndex = index
    while (endIndex + 1 < times.length) {
      const next = elevation[endIndex + 1]
      if (next == null || next < 0) break
      endIndex += 1
    }

    const aos = resolveAos(index, times, elevation, elevationAt, startMs)
    const los = resolveLos(endIndex, times, elevation, elevationAt, endMs)
    if (aos != null && los != null && (los <= aos || los - aos < MIN_PASS_MS)) {
      index = endIndex + 1
      continue
    }

    const peakTime = refinePeakTime(aos ?? times[index] ?? startMs, los ?? times[endIndex] ?? endMs, elevationAt)
    const peak = computeLook(satrec, observer, new Date(peakTime))
    if (!peak || peak.elevationDeg < 0) {
      index = endIndex + 1
      continue
    }

    const aosLook = aos == null ? null : computeLook(satrec, observer, new Date(aos))
    const losLook = los == null ? null : computeLook(satrec, observer, new Date(los))
    passes.push({
      aos: aos == null ? null : new Date(aos),
      los: los == null ? null : new Date(los),
      maxElevationDeg: peak.elevationDeg,
      maxElevationTime: peak.time,
      aosAzimuthDeg: aosLook?.azimuthDeg ?? null,
      losAzimuthDeg: losLook?.azimuthDeg ?? null,
      maxAzimuthDeg: peak.azimuthDeg,
    })
    index = endIndex + 1
  }

  return passes
}

function resolveAos(
  index: number,
  times: number[],
  elevation: Array<number | null>,
  elevationAt: (ms: number) => number | null,
  startMs: number,
): number | null {
  const previous = index > 0 ? elevation[index - 1] : null
  const currentTime = times[index]
  const previousTime = index > 0 ? times[index - 1] : null
  if (previous != null && previous < 0 && previousTime != null && currentTime != null) {
    return refineCrossing(previousTime, currentTime, true, elevationAt)
  }

  if (currentTime == null) return null
  let later = currentTime
  const limit = startMs - SEARCH_BEYOND_MS
  for (let time = later - STEP_MS; time >= limit; time -= STEP_MS) {
    const value = elevationAt(time)
    if (value == null) return null
    if (value < 0) return refineCrossing(time, later, true, elevationAt)
    later = time
  }
  return null
}

function resolveLos(
  endIndex: number,
  times: number[],
  elevation: Array<number | null>,
  elevationAt: (ms: number) => number | null,
  endMs: number,
): number | null {
  const following = endIndex + 1 < times.length ? elevation[endIndex + 1] : null
  const aboveTime = times[endIndex]
  const belowTime = times[endIndex + 1]
  if (following != null && following < 0 && aboveTime != null && belowTime != null) {
    return refineCrossing(aboveTime, belowTime, false, elevationAt)
  }

  if (aboveTime == null) return null
  let earlier = aboveTime
  const limit = Math.max(endMs, aboveTime) + SEARCH_BEYOND_MS
  for (let time = earlier + STEP_MS; time <= limit; time += STEP_MS) {
    const value = elevationAt(time)
    if (value == null) return null
    if (value < 0) return refineCrossing(earlier, time, false, elevationAt)
    earlier = time
  }
  return null
}

function refineCrossing(
  t0: number,
  t1: number,
  rising: boolean,
  elevationAt: (ms: number) => number | null,
): number {
  let lo = t0
  let hi = t1
  for (let iteration = 0; iteration < 22; iteration += 1) {
    const mid = (lo + hi) / 2
    const elevation = elevationAt(mid)
    if (elevation == null) return mid
    const above = elevation >= 0
    if (rising) {
      if (above) hi = mid
      else lo = mid
    } else if (above) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

function refinePeakTime(
  startMs: number,
  endMs: number,
  elevationAt: (ms: number) => number | null,
): number {
  let lo = startMs
  let hi = Math.max(endMs, startMs + 1)
  for (let iteration = 0; iteration < 24 && hi - lo > 500; iteration += 1) {
    const span = hi - lo
    const left = lo + span / 3
    const right = hi - span / 3
    const leftEl = elevationAt(left) ?? Number.NEGATIVE_INFINITY
    const rightEl = elevationAt(right) ?? Number.NEGATIVE_INFINITY
    if (leftEl < rightEl) lo = left
    else hi = right
  }
  return (lo + hi) / 2
}
