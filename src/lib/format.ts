import { normalizeAzimuth } from './angles.ts'

const clockFormat = new Intl.DateTimeFormat('zh-TW', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const utcClockFormat = new Intl.DateTimeFormat('zh-TW', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})

const dateTimeFormat = new Intl.DateTimeFormat('zh-TW', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const utcDateTimeFormat = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
})

const kmFormat = new Intl.NumberFormat('zh-TW', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

export function formatAzimuth(deg: number): string {
  return normalizeAzimuth(deg).toFixed(1).padStart(5, '0')
}

export function formatElevation(deg: number): string {
  const sign = deg >= 0 ? '+' : '-'
  return `${sign}${Math.abs(deg).toFixed(1).padStart(4, '0')}`
}

export function formatLat(deg: number): string {
  return `${Math.abs(deg).toFixed(4)}°${deg >= 0 ? 'N' : 'S'}`
}

export function formatLon(deg: number): string {
  return `${Math.abs(deg).toFixed(4)}°${deg >= 0 ? 'E' : 'W'}`
}

export function formatKm(km: number): string {
  return kmFormat.format(km)
}

export function formatMeters(meters: number): string {
  return `${new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 1 }).format(meters)} m`
}

const dayFormat = new Intl.DateTimeFormat('zh-TW', {
  month: '2-digit',
  day: '2-digit',
})

export function formatDay(date: Date): string {
  return dayFormat.format(date)
}

export function formatClock(date: Date): string {
  return clockFormat.format(date)
}

export function formatUtcClock(date: Date): string {
  return utcClockFormat.format(date)
}

export function formatDateTime(date: Date): string {
  return dateTimeFormat.format(date)
}

export function formatUtcDateTime(date: Date): string {
  return `${utcDateTimeFormat.format(date)} UTC`
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}分${seconds.toString().padStart(2, '0')}秒`
}

export function formatTleAge(epoch: Date, now: Date): { text: string; stale: boolean } {
  const hours = (now.getTime() - epoch.getTime()) / 3_600_000
  const stale = hours < 0 || hours > 72
  if (hours < 0) return { text: `曆元在未來 ${Math.abs(hours).toFixed(1)} 小時`, stale }
  if (hours < 48) return { text: `${hours.toFixed(1)} 小時前`, stale }
  return { text: `${(hours / 24).toFixed(1)} 天前`, stale }
}
