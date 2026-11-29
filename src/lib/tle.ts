import type { Satellite, SatelliteSource } from '../types/tracking.ts'

const TLE_LENGTH = 69

export interface TleParseResult {
  satellites: Satellite[]
  errors: string[]
}

export function tleChecksumOk(line: string): boolean {
  if (line.length < TLE_LENGTH) return false
  const expected = line.charCodeAt(68) - 48
  if (expected < 0 || expected > 9) return false
  let sum = 0
  for (let index = 0; index < 68; index += 1) {
    const char = line[index]
    if (char >= '0' && char <= '9') sum += char.charCodeAt(0) - 48
    else if (char === '-') sum += 1
  }
  return sum % 10 === expected
}

function isTleLine(line: string, prefix: '1 ' | '2 '): boolean {
  return line.startsWith(prefix)
}

export function parseTleText(text: string, source: SatelliteSource): TleParseResult {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  const satellites: Satellite[] = []
  const errors: string[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index] ?? ''
    const next = lines[index + 1]
    if (!isTleLine(line, '1 ') || !next || !isTleLine(next, '2 ')) {
      if (isTleLine(line, '1 ')) errors.push(`第 ${index + 1} 行後面缺少 TLE 第二行`)
      else if (isTleLine(line, '2 ')) errors.push(`第 ${index + 1} 行是孤立的 TLE 第二行`)
      index += 1
      continue
    }

    const noradId = line.slice(2, 7).trim()
    if (line.length !== TLE_LENGTH || next.length !== TLE_LENGTH) {
      errors.push(`NORAD ${noradId} 的 TLE 長度不是 69 字元`)
    } else if (!tleChecksumOk(line) || !tleChecksumOk(next)) {
      errors.push(`NORAD ${noradId} 的 TLE 檢查碼不符`)
    } else if (noradId !== next.slice(2, 7).trim()) {
      errors.push(`TLE 兩行的 NORAD 編號不一致（${noradId} / ${next.slice(2, 7).trim()}）`)
    } else {
      const previous = index > 0 ? lines[index - 1] ?? '' : ''
      const name =
        previous && !isTleLine(previous, '1 ') && !isTleLine(previous, '2 ')
          ? previous
          : `SAT ${noradId}`
      satellites.push({ noradId, name, line1: line, line2: next, source })
    }
    index += 2
  }

  return { satellites, errors }
}

export function isSatelliteRecord(value: unknown): value is Satellite {
  if (!value || typeof value !== 'object') return false
  const sat = value as Partial<Satellite>
  return (
    typeof sat.noradId === 'string' &&
    typeof sat.name === 'string' &&
    typeof sat.line1 === 'string' &&
    typeof sat.line2 === 'string' &&
    (sat.source === 'celestrak' || sat.source === 'manual' || sat.source === 'sample') &&
    sat.line1.length === TLE_LENGTH &&
    sat.line2.length === TLE_LENGTH &&
    tleChecksumOk(sat.line1) &&
    tleChecksumOk(sat.line2)
  )
}
