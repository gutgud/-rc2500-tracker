import { azimuthDelta, normalizeAzimuth } from '../lib/angles.ts'
import { decodeCommand, encodePosition, type RotatorPose } from './gs232b.ts'

/** Fixed simulator slew rate, degrees per second on each axis. */
export const SIMULATOR_DEG_PER_SEC = 15

export type SimulatorResult = {
  recognized: boolean
  reply: string | null
}

export class RotatorSimulator {
  azimuthDeg = 0
  elevationDeg = 0
  private azimuthTarget: number | null = null
  private elevationTarget: number | null = null
  private azimuthDirection: -1 | 0 | 1 = 0
  private elevationDirection: -1 | 0 | 1 = 0

  handle(line: string): SimulatorResult {
    const command = decodeCommand(line)
    if (!command) return { recognized: false, reply: null }
    if (command.type === 'query') return { recognized: true, reply: encodePosition(this.azimuthDeg, this.elevationDeg) }
    if (command.type === 'stop') this.halt()
    if (command.type === 'stop-azimuth') this.stopAzimuth()
    if (command.type === 'stop-elevation') this.stopElevation()
    if (command.type === 'goto') {
      this.azimuthDirection = 0
      this.elevationDirection = 0
      this.azimuthTarget = normalizeAzimuth(command.azimuthDeg)
      this.elevationTarget = command.elevationDeg
    }
    if (command.type === 'jog-azimuth') {
      this.azimuthTarget = null
      this.azimuthDirection = command.direction
    }
    if (command.type === 'jog-elevation') {
      this.elevationTarget = null
      this.elevationDirection = command.direction
    }
    return { recognized: true, reply: null }
  }

  step(dtSeconds: number): void {
    const travel = SIMULATOR_DEG_PER_SEC * Math.max(0, dtSeconds)
    if (this.azimuthTarget != null) {
      const delta = azimuthDelta(this.azimuthDeg, this.azimuthTarget)
      if (Math.abs(delta) <= travel) {
        this.azimuthDeg = this.azimuthTarget
        this.azimuthTarget = null
      } else {
        this.azimuthDeg = normalizeAzimuth(this.azimuthDeg + Math.sign(delta) * travel)
      }
    } else if (this.azimuthDirection !== 0) {
      this.azimuthDeg = normalizeAzimuth(this.azimuthDeg + this.azimuthDirection * travel)
    }

    if (this.elevationTarget != null) {
      const delta = this.elevationTarget - this.elevationDeg
      if (Math.abs(delta) <= travel) {
        this.elevationDeg = this.elevationTarget
        this.elevationTarget = null
      } else {
        this.elevationDeg += Math.sign(delta) * travel
      }
    } else if (this.elevationDirection !== 0) {
      this.elevationDeg = clamp(this.elevationDeg + this.elevationDirection * travel, 0, 90)
    }
  }

  pose(): RotatorPose {
    return { azimuthDeg: this.azimuthDeg, elevationDeg: this.elevationDeg }
  }

  private halt(): void {
    this.stopAzimuth()
    this.stopElevation()
  }

  private stopAzimuth(): void {
    this.azimuthTarget = null
    this.azimuthDirection = 0
  }

  private stopElevation(): void {
    this.elevationTarget = null
    this.elevationDirection = 0
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}
