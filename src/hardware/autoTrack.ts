import { azimuthDelta } from '../lib/angles.ts'

export type TrackPose = {
  azimuthDeg: number
  elevationDeg: number
}

export type TrackDecision =
  | { action: 'goto'; azimuthDeg: number; elevationDeg: number; message: null }
  | { action: 'hold'; message: string | null }
  | { action: 'wait'; message: string }

export function decideTrack(input: {
  look: TrackPose | null
  rotator: TrackPose | null
  deadbandDeg: number
  intervalMs: number
  nowMs: number
  lastCommandMs: number
}): TrackDecision {
  if (!input.look) return { action: 'wait', message: '未選擇衛星' }
  if (input.look.elevationDeg < 0) return { action: 'wait', message: '等待衛星升起 (Below Horizon)' }
  if (!input.rotator) return { action: 'wait', message: '等待雲台角度' }
  const azimuthError = Math.abs(azimuthDelta(input.rotator.azimuthDeg, input.look.azimuthDeg))
  const elevationError = Math.abs(clampElevation(input.look.elevationDeg) - input.rotator.elevationDeg)
  if (azimuthError <= input.deadbandDeg && elevationError <= input.deadbandDeg) {
    return { action: 'hold', message: '誤差在死區內' }
  }
  if (input.nowMs - input.lastCommandMs < input.intervalMs) return { action: 'hold', message: null }
  return {
    action: 'goto',
    azimuthDeg: input.look.azimuthDeg,
    elevationDeg: clampElevation(input.look.elevationDeg),
    message: null,
  }
}

export function clampElevation(elevationDeg: number): number {
  return Math.min(90, Math.max(0, elevationDeg))
}

export function readBoundedNumber(text: string, fallback: number, minimum: number, maximum: number): number {
  const value = Number(text)
  if (!Number.isFinite(value)) return fallback
  return Math.min(maximum, Math.max(minimum, value))
}

export function parseGoto(azimuthText: string, elevationText: string): { azimuthDeg: number; elevationDeg: number } | string {
  const azimuthDeg = Number(azimuthText.trim())
  const elevationDeg = Number(elevationText.trim())
  if (azimuthText.trim() === '' || elevationText.trim() === '') return '請輸入方位角與仰角'
  if (!Number.isFinite(azimuthDeg) || azimuthDeg < 0 || azimuthDeg > 360) return '方位角須為 0–360'
  if (!Number.isFinite(elevationDeg) || elevationDeg < 0 || elevationDeg > 90) return '仰角須為 0–90'
  return { azimuthDeg, elevationDeg }
}
