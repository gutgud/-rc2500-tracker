import { normalizeAzimuth } from '../lib/angles.ts'

export interface Wt901Sample {
  rollDeg: number
  pitchDeg: number
  yawDeg: number
}

export type Wt901Axis = 'yaw' | 'pitch' | 'roll'

export interface Wt901Calibration {
  azimuthAxis: Wt901Axis
  elevationAxis: Wt901Axis
  azimuthSign: 1 | -1
  elevationSign: 1 | -1
  azimuthZeroDeg: number
  elevationZeroDeg: number
}

export const DEFAULT_WT901_CALIBRATION: Wt901Calibration = {
  azimuthAxis: 'yaw',
  elevationAxis: 'pitch',
  azimuthSign: 1,
  elevationSign: 1,
  azimuthZeroDeg: 0,
  elevationZeroDeg: 0,
}

const SHORT_TYPES = new Set([0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59])

export function consumeWitPackets(buffer: number[]): Wt901Sample[] {
  const samples: Wt901Sample[] = []
  let index = 0
  while (index < buffer.length) {
    if (buffer[index] !== 0x55) {
      index += 1
      continue
    }
    const type = buffer[index + 1]
    if (type == null) break
    if (type === 0x61) {
      if (buffer.length < index + 20) break
      samples.push({
        rollDeg: witAngle(buffer[index + 14] ?? 0, buffer[index + 15] ?? 0),
        pitchDeg: witAngle(buffer[index + 16] ?? 0, buffer[index + 17] ?? 0),
        yawDeg: witAngle(buffer[index + 18] ?? 0, buffer[index + 19] ?? 0),
      })
      index += 20
      continue
    }
    if (SHORT_TYPES.has(type)) {
      if (buffer.length < index + 11) break
      if (!checksumOk(buffer, index)) {
        index += 1
        continue
      }
      if (type === 0x53) {
        samples.push({
          rollDeg: witAngle(buffer[index + 2] ?? 0, buffer[index + 3] ?? 0),
          pitchDeg: witAngle(buffer[index + 4] ?? 0, buffer[index + 5] ?? 0),
          yawDeg: witAngle(buffer[index + 6] ?? 0, buffer[index + 7] ?? 0),
        })
      }
      index += 11
      continue
    }
    index += 1
  }
  buffer.splice(0, index)
  return samples
}

export function axisDegrees(sample: Wt901Sample, axis: Wt901Axis): number {
  if (axis === 'pitch') return sample.pitchDeg
  if (axis === 'roll') return sample.rollDeg
  return sample.yawDeg
}

export function applyWt901(sample: Wt901Sample, calibration: Wt901Calibration): { azimuthDeg: number; elevationDeg: number } {
  const azimuth = calibration.azimuthSign * axisDegrees(sample, calibration.azimuthAxis) - calibration.azimuthZeroDeg
  const elevation = calibration.elevationSign * axisDegrees(sample, calibration.elevationAxis) - calibration.elevationZeroDeg
  return {
    azimuthDeg: normalizeAzimuth(azimuth),
    elevationDeg: clamp(elevation, -90, 90),
  }
}

export function zeroOffset(sample: Wt901Sample, axis: Wt901Axis, sign: 1 | -1): number {
  return sign * axisDegrees(sample, axis)
}

function witAngle(low: number, high: number): number {
  const word = (high << 8) | low
  const signed = word >= 0x8000 ? word - 0x10000 : word
  return (signed / 32768) * 180
}

function checksumOk(buffer: number[], index: number): boolean {
  let sum = 0
  for (let offset = 0; offset < 10; offset += 1) sum += buffer[index + offset] ?? 0
  return (sum & 0xff) === (buffer[index + 10] ?? -1)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
