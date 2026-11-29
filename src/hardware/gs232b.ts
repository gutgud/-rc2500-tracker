import { normalizeAzimuth } from '../lib/angles.ts'

const CR = '\r'

export type LineEnding = 'cr' | 'crlf'

export type RotatorPose = {
  azimuthDeg: number
  elevationDeg: number
}

export type Gs232Command =
  | { type: 'goto'; azimuthDeg: number; elevationDeg: number }
  | { type: 'query' }
  | { type: 'stop' }
  | { type: 'stop-azimuth' }
  | { type: 'stop-elevation' }
  | { type: 'jog-azimuth'; direction: 1 | -1 }
  | { type: 'jog-elevation'; direction: 1 | -1 }

const AZ_EL = /AZ=\s*(\d+)\s+EL=\s*(\d+)/i
const COMPACT = /\+0(\d{3})\+0(\d{3})/
const GOTO = /^W(\d{1,3})\s+(\d{1,3})$/i

/** Accumulate serial fragments until CR or LF, treating CR+LF as one line ending. */
export function createLineBuffer(): { push(chunk: string): string[] } {
  let pending = ''
  return {
    push(chunk: string) {
      pending += chunk
      const lines: string[] = []
      for (;;) {
        const carriage = pending.indexOf('\r')
        const lineFeed = pending.indexOf('\n')
        const end = carriage === -1 ? lineFeed : lineFeed === -1 ? carriage : Math.min(carriage, lineFeed)
        if (end === -1) break
        lines.push(pending.slice(0, end))
        let next = end + 1
        const marker = pending[end]
        const following = pending[next]
        if (following && following !== marker && (following === '\r' || following === '\n')) next += 1
        pending = pending.slice(next)
      }
      return lines
    },
  }
}

export function formatWire(text: string): string {
  return text.replaceAll('\r', '<CR>').replaceAll('\n', '<LF>')
}

export function appendLineEnding(command: string, ending: LineEnding): string {
  const trimmed = command.trim()
  if (!trimmed) return ''
  return `${trimmed}${ending === 'crlf' ? '\r\n' : CR}`
}

export function appendCarriageReturn(command: string): string {
  return appendLineEnding(command, 'cr')
}

export function isAscii(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) > 0x7f) return false
  }
  return true
}

export function toAsciiBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index)
  return bytes
}

export function encodeGoto(azimuthDeg: number, elevationDeg: number): string {
  return `W${formatWireAngle(azimuthDeg, 360)} ${formatWireAngle(elevationDeg, 90)}${CR}`
}

export function encodeQuery(): string {
  return `C2${CR}`
}

export function encodeStop(): string {
  return `S${CR}`
}

export function encodeJog(command: 'R' | 'L' | 'U' | 'D' | 'A' | 'E'): string {
  return `${command}${CR}`
}

export function encodePosition(azimuthDeg: number, elevationDeg: number): string {
  return `AZ=${formatWireAngle(azimuthDeg, 360)} EL=${formatWireAngle(elevationDeg, 90)}${CR}`
}

export function decodeCommand(line: string): Gs232Command | null {
  const text = line.trim()
  if (/^C2$/i.test(text)) return { type: 'query' }
  if (/^S$/i.test(text)) return { type: 'stop' }
  if (/^A$/i.test(text)) return { type: 'stop-azimuth' }
  if (/^E$/i.test(text)) return { type: 'stop-elevation' }
  if (/^R$/i.test(text)) return { type: 'jog-azimuth', direction: 1 }
  if (/^L$/i.test(text)) return { type: 'jog-azimuth', direction: -1 }
  if (/^U$/i.test(text)) return { type: 'jog-elevation', direction: 1 }
  if (/^D$/i.test(text)) return { type: 'jog-elevation', direction: -1 }
  const goto = GOTO.exec(text)
  if (!goto) return null
  const azimuthDeg = Number(goto[1])
  const elevationDeg = Number(goto[2])
  if (azimuthDeg > 360 || elevationDeg > 90) return null
  return { type: 'goto', azimuthDeg, elevationDeg }
}

export function parsePositionLine(line: string): RotatorPose | null {
  const modern = AZ_EL.exec(line)
  if (modern) return poseFrom(Number(modern[1]), Number(modern[2]))
  const compact = COMPACT.exec(line)
  if (compact) return poseFrom(Number(compact[1]), Number(compact[2]))
  return null
}

function poseFrom(azimuthDeg: number, elevationDeg: number): RotatorPose | null {
  if (!Number.isFinite(azimuthDeg) || !Number.isFinite(elevationDeg)) return null
  if (azimuthDeg > 360 || elevationDeg > 90) return null
  return { azimuthDeg, elevationDeg }
}

function formatWireAngle(deg: number, maximum: number): string {
  const rounded = Math.round(deg)
  if (maximum === 360 && rounded === 360) return '360'
  const wrapped = maximum === 360 ? Math.round(normalizeAzimuth(deg)) : rounded
  const clamped = Math.min(maximum, Math.max(0, wrapped === 360 ? 0 : wrapped))
  return String(clamped).padStart(3, '0')
}
