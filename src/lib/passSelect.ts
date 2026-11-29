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

export type PassCountdownKind = 'empty' | 'wait' | 'active' | 'done'

export interface PassCountdown {
  kind: PassCountdownKind
  label: string
  time: string
}

const DAY_SECONDS = 24 * 60 * 60

export function describePassCountdown(pass: PassPrediction | null, index: number, now: Date): PassCountdown {
  if (!pass || index < 0) return { kind: 'empty', label: '無可倒數的過境預報', time: '' }
  const time = now.getTime()
  const aos = pass.aos?.getTime()
  const los = pass.los?.getTime()
  const number = `過境 #${index + 1}`
  if (aos != null && time < aos) {
    return { kind: 'wait', label: '距離開始 (AOS)', time: formatUntilStart(aos - time) }
  }
  if (los != null && time > los) return { kind: 'done', label: number, time: '已結束' }
  if (los != null && time <= los) {
    return { kind: 'active', label: '過境中 · 距離結束 (LOS)', time: formatUntilEnd(los - time) }
  }
  return { kind: 'empty', label: '無可倒數的過境預報', time: '' }
}

function formatUntilStart(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds > DAY_SECONDS) {
    const days = Math.floor(seconds / DAY_SECONDS)
    return `${days}日 ${formatClock(seconds % DAY_SECONDS)}`
  }
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remain = seconds % 60
  return `${pad(hours)}:${pad(minutes)}:${pad(remain)}`
}

function formatUntilEnd(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remain = seconds % 60
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(remain)}`
  return `${pad(minutes)}:${pad(remain)}`
}

function formatClock(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds % 60)}`
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function preferredPassIndex(passes: PassPrediction[], now: Date): number {
  const current = passes.findIndex((pass) => passTiming(pass, now) === 'current')
  if (current >= 0) return current
  const upcoming = passes.findIndex((pass) => passTiming(pass, now) === 'upcoming')
  if (upcoming >= 0) return upcoming
  return passes.length > 0 ? 0 : -1
}
