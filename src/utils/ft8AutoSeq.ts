/**
 * WSJT-X 風格 Auto Seq 解析、QSO 日誌與 ADIF 匯出。
 */
import { normalizeFt8Message, type Ft8DecodeResult } from './ft8Decoder.ts'

export type AutoSeqStatus = 'idle' | 'calling_cq' | 'in_progress' | 'done'

export type DirectedKind = 'grid' | 'report' | 'r_report' | 'rrr' | 'rr73' | 'seventy_three'

export type DirectedMessage = {
  kind: DirectedKind
  dxCall: string
  grid: string
  report: string
  raw: string
}

export type Ft8QsoLogEntry = {
  id: string
  /** ISO UTC，例如 2026-12-13T07:38:15.000Z */
  utcIso: string
  dxCall: string
  dxGrid: string
  freqMhz: number
  mode: 'FT8'
  sentDb: string
  rcvdDb: string
}

export const FT8_QSO_LOG_KEY = 'rc2500.ft8.qsoLog'
export const FT8_AUTO_SEQ_KEY = 'rc2500.ft8.autoSeq'

const GRID_RE = /^[A-R]{2}\d{2}([A-X]{2})?$/
const REPORT_RE = /^[+-]\d{1,2}$/
const R_REPORT_RE = /^R[+-]\d{1,2}$/

export function formatFt8Report(snrDb: number): string {
  const n = Math.round(Math.max(-30, Math.min(30, snrDb)))
  const abs = String(Math.abs(n)).padStart(2, '0')
  return n >= 0 ? `+${abs}` : `-${abs}`
}

export function autoSeqStatusLabel(status: AutoSeqStatus): string {
  switch (status) {
    case 'calling_cq':
      return '呼叫 CQ'
    case 'in_progress':
      return '進行中'
    case 'done':
      return '已完成'
    default:
      return '待命'
  }
}

/** 從解碼 UTC（HHMMSS）推斷該 CQ 所在時隙奇偶。 */
export function slotParityFromUtcHms(utcHms: string): 'even' | 'odd' | null {
  const raw = utcHms.replace(/\D/g, '')
  if (raw.length < 6) return null
  const hh = Number(raw.slice(0, 2))
  const mm = Number(raw.slice(2, 4))
  const ss = Number(raw.slice(4, 6))
  if (![hh, mm, ss].every((n) => Number.isFinite(n))) return null
  const slotIndex = Math.floor((hh * 3600 + mm * 60 + ss) / 15)
  return slotIndex % 2 === 0 ? 'even' : 'odd'
}

export function parseDxFromCq(message: string): { call: string; grid: string } | null {
  const parts = normalizeFt8Message(message).split(' ')
  if (parts[0] !== 'CQ' || !parts[1]) return null
  // CQ DX CALL GRID / CQ CALL GRID
  if (parts[1] === 'DX' && parts[2]) {
    return {
      call: parts[2],
      grid: parts[3] && GRID_RE.test(parts[3]) ? parts[3].slice(0, 4) : '',
    }
  }
  return {
    call: parts[1],
    grid: parts[2] && GRID_RE.test(parts[2]) ? parts[2].slice(0, 4) : '',
  }
}

/** 解析以本台呼號開頭、指向本台的標準自由文字訊息。 */
export function parseDirectedToMe(message: string, myCall: string): DirectedMessage | null {
  const me = myCall.trim().toUpperCase()
  if (!me) return null
  const parts = normalizeFt8Message(message).split(' ')
  if (parts.length < 3 || parts[0] !== me || !parts[1]) return null
  const dxCall = parts[1]
  if (dxCall === me) return null
  const token = parts[2] ?? ''
  if (GRID_RE.test(token)) {
    return { kind: 'grid', dxCall, grid: token.slice(0, 4), report: '', raw: parts.join(' ') }
  }
  if (REPORT_RE.test(token)) {
    return { kind: 'report', dxCall, grid: '', report: token.length === 2 ? `${token[0]}0${token[1]}` : token, raw: parts.join(' ') }
  }
  if (R_REPORT_RE.test(token)) {
    const body = token.slice(1)
    const report = body.length === 2 ? `${body[0]}0${body[1]}` : body
    return { kind: 'r_report', dxCall, grid: '', report, raw: parts.join(' ') }
  }
  if (token === 'RRR') {
    return { kind: 'rrr', dxCall, grid: '', report: '', raw: parts.join(' ') }
  }
  if (token === 'RR73') {
    return { kind: 'rr73', dxCall, grid: '', report: '', raw: parts.join(' ') }
  }
  if (token === '73') {
    return { kind: 'seventy_three', dxCall, grid: '', report: '', raw: parts.join(' ') }
  }
  return null
}

/** 在一批解碼中挑出對本台的訊息；同 kind 多筆時取 snr 最高。 */
export function pickStrongestDirected(
  decodes: Ft8DecodeResult[],
  myCall: string,
  kinds?: DirectedKind[],
): { decode: Ft8DecodeResult; directed: DirectedMessage } | null {
  let best: { decode: Ft8DecodeResult; directed: DirectedMessage } | null = null
  for (const decode of decodes) {
    const directed = parseDirectedToMe(decode.message, myCall)
    if (!directed) continue
    if (kinds && !kinds.includes(directed.kind)) continue
    if (!best || decode.snrDb > best.decode.snrDb) best = { decode, directed }
  }
  return best
}

export function loadQsoLog(): Ft8QsoLogEntry[] {
  try {
    const raw = localStorage.getItem(FT8_QSO_LOG_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Ft8QsoLogEntry[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && typeof item.dxCall === 'string')
  } catch {
    return []
  }
}

export function saveQsoLog(entries: Ft8QsoLogEntry[]) {
  try {
    localStorage.setItem(FT8_QSO_LOG_KEY, JSON.stringify(entries.slice(0, 500)))
  } catch {
    // private mode
  }
}

export function createQsoLogEntry(input: {
  dxCall: string
  dxGrid: string
  freqMhz: number
  sentDb: string
  rcvdDb: string
  utcMs?: number
}): Ft8QsoLogEntry {
  const utcMs = input.utcMs ?? Date.now()
  return {
    id: `${utcMs}-${input.dxCall}`,
    utcIso: new Date(utcMs).toISOString(),
    dxCall: input.dxCall.trim().toUpperCase(),
    dxGrid: input.dxGrid.trim().toUpperCase().slice(0, 6),
    freqMhz: input.freqMhz,
    mode: 'FT8',
    sentDb: input.sentDb || '+00',
    rcvdDb: input.rcvdDb || '+00',
  }
}

function adifField(name: string, value: string): string {
  return `<${name}:${value.length}>${value}`
}

export function qsoLogToAdif(entries: Ft8QsoLogEntry[], programId = 'rc2500-tracker'): string {
  const lines = [
    adifField('ADIF_VER', '3.1.4'),
    adifField('PROGRAMID', programId),
    '<EOH>',
    '',
  ]
  for (const qso of entries) {
    const d = new Date(qso.utcIso)
    const yyyy = String(d.getUTCFullYear())
    const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
    const da = String(d.getUTCDate()).padStart(2, '0')
    const hh = String(d.getUTCHours()).padStart(2, '0')
    const mi = String(d.getUTCMinutes()).padStart(2, '0')
    const ss = String(d.getUTCSeconds()).padStart(2, '0')
    const freq = qso.freqMhz.toFixed(6)
    const fields = [
      adifField('QSO_DATE', `${yyyy}${mo}${da}`),
      adifField('TIME_ON', `${hh}${mi}${ss}`),
      adifField('CALL', qso.dxCall),
      ...(qso.dxGrid ? [adifField('GRIDSQUARE', qso.dxGrid.slice(0, 6))] : []),
      adifField('FREQ', freq),
      adifField('MODE', qso.mode),
      adifField('RST_SENT', qso.sentDb),
      adifField('RST_RCVD', qso.rcvdDb),
      '<EOR>',
    ]
    lines.push(fields.join(''))
  }
  return `${lines.join('\n')}\n`
}

export function downloadAdif(entries: Ft8QsoLogEntry[], filename = 'rc2500-ft8.adi') {
  const blob = new Blob([qsoLogToAdif(entries)], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
