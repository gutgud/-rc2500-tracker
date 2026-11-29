/** Public ARISS / AMSAT frequencies for the satellites operators reach for first. */
export interface BuiltinFrequency {
  name: string
  mode: string
  downlinkMHz: number | null
  uplinkMHz: number | null
  ctcss: string
  source: 'builtin'
}

export const BUILTIN_FREQUENCIES: Record<string, BuiltinFrequency[]> = {
  '25544': [
    { name: 'ARISS 跨段 FM 語音中繼', mode: 'FM', downlinkMHz: 437.8, uplinkMHz: 145.99, ctcss: 'PL 67.0 Hz', source: 'builtin' },
    { name: 'ARISS APRS 數據中繼', mode: 'AFSK 1200', downlinkMHz: 145.825, uplinkMHz: 145.825, ctcss: '無', source: 'builtin' },
    { name: 'ARISS SSTV / 語音下行', mode: 'FM', downlinkMHz: 145.8, uplinkMHz: null, ctcss: '純接收', source: 'builtin' },
  ],
  '27607': [
    { name: 'FM 語音中繼', mode: 'FM', downlinkMHz: 436.795, uplinkMHz: 145.85, ctcss: 'PL 67.0 Hz (74.4 Hz 喚醒)', source: 'builtin' },
  ],
  '43017': [
    { name: 'FM 語音中繼', mode: 'FM', downlinkMHz: 145.96, uplinkMHz: 435.25, ctcss: 'PL 67.0 Hz', source: 'builtin' },
  ],
  '44909': [
    { name: '線性轉發器 (反相中心頻率)', mode: 'SSB / CW (Inverting)', downlinkMHz: 435.64, uplinkMHz: 145.965, ctcss: '無', source: 'builtin' },
  ],
  '43678': [
    { name: 'FM 語音中繼', mode: 'FM', downlinkMHz: 145.9, uplinkMHz: 437.5, ctcss: 'PL 141.3 Hz', source: 'builtin' },
  ],
}

export function lookupBuiltinFrequencies(noradId: string): BuiltinFrequency[] {
  return BUILTIN_FREQUENCIES[normalizeNoradId(noradId)] ?? []
}

export function mhzToHz(mhz: number | null): number | null {
  if (mhz == null || !Number.isFinite(mhz) || mhz <= 0) return null
  return Math.round(mhz * 1_000_000)
}

function normalizeNoradId(noradId: string): string {
  const trimmed = noradId.trim()
  return /^\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed
}
