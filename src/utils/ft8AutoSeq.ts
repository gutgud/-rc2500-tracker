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

/**
 * CQ 定向修飾，與 ft8Decoder.parseCqModifier 相同：恰好三位數字，或 1–4 個字母。
 * DX、JA、POTA、075 都算；含數字的呼號（K1ABC）不算。
 */
function isCqModifierToken(token: string): boolean {
  if (/^\d{3}$/.test(token)) return true
  return /^[A-Z]{1,4}$/.test(token)
}

export function parseDxFromCq(message: string): { call: string; grid: string } | null {
  const parts = normalizeFt8Message(message).split(' ')
  if (parts[0] !== 'CQ' || !parts[1]) return null
  // CQ <modifier> CALL GRID：修飾後面還有字時，呼號是下一個詞，網格再下一個。
  const directed = Boolean(parts[2] && isCqModifierToken(parts[1]))
  const call = directed ? parts[2] : parts[1]
  const gridTok = directed ? parts[3] : parts[2]
  if (!call) return null
  return {
    call,
    grid: gridTok && GRID_RE.test(gridTok) ? gridTok.slice(0, 4) : '',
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
    if (decode.isTx) continue
    const directed = parseDirectedToMe(decode.message, myCall)
    if (!directed) continue
    if (kinds && !kinds.includes(directed.kind)) continue
    if (!best || decode.snrDb > best.decode.snrDb) best = { decode, directed }
  }
  return best
}

/** React 列表合併鍵：utc + 標準化 Message。 */
export function ft8ActivityKey(item: Pick<Ft8DecodeResult, 'utc' | 'message'>): string {
  return `${item.utc}_${normalizeFt8Message(item.message)}`
}

/**
 * 將新解碼／TX 合併進活動列表：舊在上、新在下；
 * 同 utc+message 只留 snr 較高者（TX 列優先，不被 RX 覆蓋）。
 */
export function mergeFt8ActivityList(
  prev: Ft8DecodeResult[],
  incoming: Ft8DecodeResult[],
  maxItems = 200,
): Ft8DecodeResult[] {
  const next = [...prev]
  const indexByKey = new Map<string, number>()
  for (let i = 0; i < next.length; i += 1) {
    indexByKey.set(ft8ActivityKey(next[i]!), i)
  }
  for (const raw of incoming) {
    const item: Ft8DecodeResult = {
      ...raw,
      message: normalizeFt8Message(raw.message),
      isTx: raw.isTx === true,
    }
    if (!item.message) continue
    const key = ft8ActivityKey(item)
    const existingIdx = indexByKey.get(key)
    if (existingIdx == null) {
      indexByKey.set(key, next.length)
      next.push(item)
      continue
    }
    const existing = next[existingIdx]!
    if (item.isTx) {
      next[existingIdx] = item
      continue
    }
    if (existing.isTx) continue
    if (item.snrDb > existing.snrDb) next[existingIdx] = item
  }
  if (next.length <= maxItems) return next
  return next.slice(next.length - maxItems)
}

export type ClickReplyPlan = {
  dxCall: string
  dxGrid: string
  /** WSJT-X Tx 索引 0–4（Tx1–Tx5）。 */
  txIndex: number
  report: string
  rcvdReport: string
  note: string
}

/**
 * 單擊左側接收紀錄 → 解析對方呼號與應回覆的 Tx 步驟。
 * TX 列回傳 null。
 */
export function resolveClickReply(item: Ft8DecodeResult, myCall: string): ClickReplyPlan | null {
  if (item.isTx) return null
  const my = myCall.trim().toUpperCase()
  if (!my) return null
  const report = formatFt8Report(item.snrDb)
  const cq = parseDxFromCq(item.message)
  if (cq) {
    return {
      dxCall: cq.call,
      dxGrid: cq.grid,
      txIndex: 0,
      report,
      rcvdReport: '',
      note: `單擊 CQ ${cq.call} → Tx1`,
    }
  }
  const directed = parseDirectedToMe(item.message, my)
  if (directed) {
    switch (directed.kind) {
      case 'grid':
        return {
          dxCall: directed.dxCall,
          dxGrid: directed.grid,
          txIndex: 1,
          report,
          rcvdReport: '',
          note: `單擊網格回覆 ${directed.dxCall} → Tx2 ${report}`,
        }
      case 'report':
        return {
          dxCall: directed.dxCall,
          dxGrid: '',
          txIndex: 2,
          report,
          rcvdReport: directed.report,
          note: `單擊報告 ${directed.report} → Tx3`,
        }
      case 'r_report':
        return {
          dxCall: directed.dxCall,
          dxGrid: '',
          txIndex: 3,
          report,
          rcvdReport: directed.report,
          note: `單擊 R${directed.report} → Tx4 RR73`,
        }
      case 'rrr':
      case 'rr73':
        return {
          dxCall: directed.dxCall,
          dxGrid: '',
          txIndex: 4,
          report,
          rcvdReport: '',
          note: `單擊 ${directed.kind === 'rrr' ? 'RRR' : 'RR73'} → Tx5 73`,
        }
      case 'seventy_three':
        return {
          dxCall: directed.dxCall,
          dxGrid: '',
          txIndex: 4,
          report,
          rcvdReport: '',
          note: `單擊 73 → Tx5`,
        }
      default:
        break
    }
  }
  // 其他通聯：TO FROM … → 鎖定發送方（第二個呼號），回 Tx1
  const parts = normalizeFt8Message(item.message).split(' ')
  if (parts.length >= 2 && parts[0] && parts[1] && parts[0] !== my) {
    const dx = parts[1]
    const grid = parts[2] && GRID_RE.test(parts[2]) ? parts[2].slice(0, 4) : ''
    return {
      dxCall: dx,
      dxGrid: grid,
      txIndex: 0,
      report,
      rcvdReport: '',
      note: `單擊 ${parts[0]} ${dx} → 鎖定發送方 Tx1`,
    }
  }
  return null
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
