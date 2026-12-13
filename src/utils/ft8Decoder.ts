/**
 * 純 TypeScript FT8 解碼／編碼核心（WSJT-X / ft8_lib 物理層）。
 * Costas 同步 → 軟解調 LLR → LDPC(174,91) → CRC-14 → 77-bit 解包。
 */
import {
  FT8_LDPC_GENERATOR,
  FT8_LDPC_K,
  FT8_LDPC_M,
  FT8_LDPC_MN,
  FT8_LDPC_N,
  FT8_LDPC_NM,
  FT8_LDPC_NUM_ROWS,
} from './ft8LdpcTables.ts'

export const FT8_COSTAS = [3, 1, 4, 0, 6, 5, 2] as const
export const FT8_GRAY_MAP = [0, 1, 3, 2, 5, 6, 4, 7] as const
export const FT8_GRAY_INV = [0, 1, 3, 2, 6, 4, 5, 7] as const
export const FT8_CRC14_POLY = 0x2757
export const FT8_SYMBOL_HZ = 6.25
export const FT8_SYMBOL_S = 0.16
export const FT8_RX_RATE = 12_000
export const FT8_FFT_N = 1920
export const FT8_AUDIO_MIN_HZ = 200
export const FT8_AUDIO_MAX_HZ = 3000

const NTOKENS = 2_063_592
const MAX22 = 4_194_304
const MAXGRID4 = 32_400

export type Ft8DecodeResult = {
  utc: string
  snrDb: number
  dt: number
  freqHz: number
  message: string
  /** 本台發射紀錄（列表琥珀色；不參與 Auto Seq）。 */
  isTx?: boolean
}

/** 標準化訊息字串：去多餘空白並轉大寫，供同週期去重鍵值。 */
export function normalizeFt8Message(message: string): string {
  return message.trim().toUpperCase().replace(/\s+/g, ' ')
}

/**
 * 同一 UTC 15 秒週期內，以標準化 Message 去重，只保留 snr 最高的一筆。
 * （CRC-14 已通過的結果才會進入此列表。）
 */
export function dedupeFt8DecodesByMessage(results: Ft8DecodeResult[]): Ft8DecodeResult[] {
  const best = new Map<string, Ft8DecodeResult>()
  for (const item of results) {
    const key = normalizeFt8Message(item.message)
    if (!key) continue
    const prev = best.get(key)
    if (!prev || item.snrDb > prev.snrDb) {
      best.set(key, { ...item, message: key })
    }
  }
  return [...best.values()].sort((a, b) => a.freqHz - b.freqHz || b.snrDb - a.snrDb)
}

function nchar(ch: string, table: 'alnum_space' | 'alnum' | 'digit' | 'letter_space'): number {
  if (table === 'digit') return ch >= '0' && ch <= '9' ? ch.charCodeAt(0) - 48 : -1
  if (table === 'letter_space') {
    if (ch === ' ') return 0
    if (ch >= 'A' && ch <= 'Z') return ch.charCodeAt(0) - 64
    return -1
  }
  if (table === 'alnum') {
    if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48
    if (ch >= 'A' && ch <= 'Z') return ch.charCodeAt(0) - 55
    return -1
  }
  // alnum_space
  if (ch === ' ') return 36
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48
  if (ch >= 'A' && ch <= 'Z') return ch.charCodeAt(0) - 55
  return -1
}

function charn(index: number, table: 'alnum_space' | 'alnum' | 'digit' | 'letter_space'): string {
  if (table === 'digit') return String(index)
  if (table === 'letter_space') return index === 0 ? ' ' : String.fromCharCode(64 + index)
  if (table === 'alnum') return index < 10 ? String(index) : String.fromCharCode(55 + index)
  if (index === 36) return ' '
  return index < 10 ? String(index) : String.fromCharCode(55 + index)
}

/** CRC-14：77-bit payload 右側補 5 個 0 再算（多項式 0x2757）。 */
export function ft8Crc14(bits77: boolean[]): number {
  const bits = bits77.slice(0, 77)
  while (bits.length < 82) bits.push(false)
  let crc = 0
  for (const bit of bits) {
    const inBit = (bit ? 1 : 0) ^ ((crc >> 13) & 1)
    crc = ((crc << 1) & 0x3fff) ^ (inBit ? FT8_CRC14_POLY : 0)
  }
  return crc & 0x3fff
}

export function ft8CheckCrc14(bits91: boolean[]): boolean {
  if (bits91.length < 91) return false
  const payload = bits91.slice(0, 77)
  const got = bits91.slice(77, 91).reduce((acc, bit, i) => acc | ((bit ? 1 : 0) << (13 - i)), 0)
  return got === ft8Crc14(payload)
}

export function ldpcEncode(bits91: boolean[]): boolean[] {
  if (bits91.length !== FT8_LDPC_K) throw new Error('LDPC 輸入必須是 91 bits')
  const code = bits91.slice()
  for (let row = 0; row < FT8_LDPC_M; row += 1) {
    let parity = 0
    const gen = FT8_LDPC_GENERATOR[row]!
    for (let byte = 0; byte < 12; byte += 1) {
      const value = gen[byte]!
      for (let bit = 0; bit < 8; bit += 1) {
        const index = byte * 8 + bit
        if (index >= FT8_LDPC_K) continue
        if ((value << bit) & 0x80 && bits91[index]) parity ^= 1
      }
    }
    code.push(parity === 1)
  }
  return code
}

/** min-sum LDPC 解碼；llr[i] = log(P0/P1)。成功回傳 91 系統位。 */
export function ldpcDecode(llr: Float64Array, maxIter = 25): boolean[] | null {
  if (llr.length !== FT8_LDPC_N) return null
  const m = Array.from({ length: FT8_LDPC_M }, () => new Float64Array(FT8_LDPC_N))
  for (let i = 0; i < FT8_LDPC_N; i += 1) {
    for (let j = 0; j < FT8_LDPC_M; j += 1) m[j]![i] = llr[i]!
  }

  for (let iter = 0; iter < maxIter; iter += 1) {
    const e = Array.from({ length: FT8_LDPC_M }, () => new Float64Array(FT8_LDPC_N))
    for (let j = 0; j < FT8_LDPC_M; j += 1) {
      const row = FT8_LDPC_NM[j]!
      const n = FT8_LDPC_NUM_ROWS[j]!
      for (let a = 0; a < n; a += 1) {
        const ia = row[a]! - 1
        let sign = 1
        let mag = Infinity
        for (let b = 0; b < n; b += 1) {
          if (a === b) continue
          const ib = row[b]! - 1
          const v = m[j]![ib]!
          if (v < 0) sign = -sign
          const abs = Math.abs(v)
          if (abs < mag) mag = abs
        }
        e[j]![ia] = sign * mag
      }
    }

    const hard = new Array<boolean>(FT8_LDPC_N)
    for (let i = 0; i < FT8_LDPC_N; i += 1) {
      let sum = llr[i]!
      const checks = FT8_LDPC_MN[i]!
      for (let k = 0; k < 3; k += 1) {
        const j = checks[k]! - 1
        sum += e[j]![i]!
      }
      hard[i] = sum < 0
      for (let k = 0; k < 3; k += 1) {
        const j = checks[k]! - 1
        m[j]![i] = sum - e[j]![i]!
      }
    }

    let ok = true
    for (let j = 0; j < FT8_LDPC_M; j += 1) {
      const row = FT8_LDPC_NM[j]!
      const n = FT8_LDPC_NUM_ROWS[j]!
      let xor = 0
      for (let a = 0; a < n; a += 1) if (hard[row[a]! - 1]) xor ^= 1
      if (xor !== 0) {
        ok = false
        break
      }
    }
    if (ok) {
      const bits91 = hard.slice(0, FT8_LDPC_K)
      if (ft8CheckCrc14(bits91)) return bits91
    }
  }
  return null
}

function packBasecall(call: string): number {
  const c6 = [' ', ' ', ' ', ' ', ' ', ' ']
  if (call.length >= 3 && call[2]! >= '0' && call[2]! <= '9' && call.length <= 6) {
    for (let i = 0; i < call.length; i += 1) c6[i] = call[i]!
  } else if (call.length >= 2 && call[1]! >= '0' && call[1]! <= '9' && call.length <= 5) {
    for (let i = 0; i < call.length; i += 1) c6[i + 1] = call[i]!
  } else return -1
  const i0 = nchar(c6[0]!, 'alnum_space')
  const i1 = nchar(c6[1]!, 'alnum')
  const i2 = nchar(c6[2]!, 'digit')
  const i3 = nchar(c6[3]!, 'letter_space')
  const i4 = nchar(c6[4]!, 'letter_space')
  const i5 = nchar(c6[5]!, 'letter_space')
  if ([i0, i1, i2, i3, i4, i5].some((v) => v < 0)) return -1
  return ((((i0 * 36 + i1) * 10 + i2) * 27 + i3) * 27 + i4) * 27 + i5
}

function pack28(callsign: string): { n28: number; ip: number } | null {
  if (callsign === 'DE') return { n28: 0, ip: 0 }
  if (callsign === 'QRZ') return { n28: 1, ip: 0 }
  if (callsign === 'CQ') return { n28: 2, ip: 0 }
  let base = callsign
  let ip = 0
  if (base.endsWith('/R') || base.endsWith('/P')) {
    ip = 1
    base = base.slice(0, -2)
  }
  const n = packBasecall(base)
  if (n < 0) return null
  return { n28: NTOKENS + MAX22 + n, ip }
}

function packGrid(extra: string): { igrid4: number; ir: number } {
  if (!extra) return { igrid4: MAXGRID4 + 1, ir: 0 }
  if (extra === 'RRR') return { igrid4: MAXGRID4 + 2, ir: 0 }
  if (extra === 'RR73') return { igrid4: MAXGRID4 + 3, ir: 0 }
  if (extra === '73') return { igrid4: MAXGRID4 + 4, ir: 0 }
  if (/^[A-R]{2}\d{2}$/.test(extra)) {
    const igrid4 = (((extra.charCodeAt(0) - 65) * 18 + (extra.charCodeAt(1) - 65)) * 10 + (extra.charCodeAt(2) - 48)) * 10 + (extra.charCodeAt(3) - 48)
    return { igrid4, ir: 0 }
  }
  const report = extra.startsWith('R') ? extra.slice(1) : extra
  const ir = extra.startsWith('R') ? 1 : 0
  const dd = Number(report)
  if (!Number.isFinite(dd)) return { igrid4: MAXGRID4 + 1, ir: 0 }
  return { igrid4: MAXGRID4 + 35 + dd, ir }
}

/** 將標準 Type-1 訊息（CQ / 雙呼號 / Grid／報告）編成 77 bits。 */
export function packFt8Message77(message: string): boolean[] | null {
  const parts = message.trim().toUpperCase().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return null
  let callTo = parts[0]!
  let callDe = parts[1]!
  let extra = parts[2] ?? ''
  if (callTo === 'CQ' && parts.length >= 3) {
    callDe = parts[1]!
    extra = parts[2] ?? ''
  }
  const a = pack28(callTo)
  const b = pack28(callDe)
  if (!a || !b) return null
  const { igrid4, ir } = packGrid(extra)
  // 超過 32-bit，不可用 << / >>>，改用整數除法。
  const n29a = a.n28 * 2 + a.ip
  const n29b = b.n28 * 2 + b.ip
  const i3 = 1
  const payload = new Array<number>(10).fill(0)
  payload[0] = Math.floor(n29a / 2 ** 21) & 0xff
  payload[1] = Math.floor(n29a / 2 ** 13) & 0xff
  payload[2] = Math.floor(n29a / 2 ** 5) & 0xff
  payload[3] = ((n29a * 8) & 0xff) | (Math.floor(n29b / 2 ** 26) & 0x07)
  payload[4] = Math.floor(n29b / 2 ** 18) & 0xff
  payload[5] = Math.floor(n29b / 2 ** 10) & 0xff
  payload[6] = Math.floor(n29b / 2 ** 2) & 0xff
  payload[7] = ((n29b * 64) & 0xff) | ((ir & 1) << 5) | (Math.floor(igrid4 / 2 ** 10) & 0x1f)
  payload[8] = Math.floor(igrid4 / 4) & 0xff
  payload[9] = ((igrid4 * 64) & 0xff) | ((i3 & 7) << 3)
  const bits: boolean[] = []
  for (let i = 0; i < 77; i += 1) {
    const byte = payload[Math.floor(i / 8)]!
    const bit = 7 - (i % 8)
    bits.push(((byte >> bit) & 1) === 1)
  }
  return bits
}

function unpack28(n28: number, ip: number, i3: number): string | null {
  if (n28 < NTOKENS) {
    if (n28 === 0) return 'DE'
    if (n28 === 1) return 'QRZ'
    if (n28 === 2) return 'CQ'
    return null
  }
  let n = n28 - NTOKENS
  if (n < MAX22) return `<${n}>`
  n -= MAX22
  const c = ['', '', '', '', '', '']
  c[5] = charn(n % 27, 'letter_space'); n = Math.floor(n / 27)
  c[4] = charn(n % 27, 'letter_space'); n = Math.floor(n / 27)
  c[3] = charn(n % 27, 'letter_space'); n = Math.floor(n / 27)
  c[2] = charn(n % 10, 'digit'); n = Math.floor(n / 10)
  c[1] = charn(n % 36, 'alnum'); n = Math.floor(n / 36)
  c[0] = charn(n % 37, 'alnum_space')
  let call = c.join('').trim()
  if (ip) call += i3 === 2 ? '/P' : '/R'
  return call
}

function unpackGrid(igrid4: number, ir: number): string {
  if (igrid4 <= MAXGRID4) {
    let n = igrid4
    const d3 = n % 10; n = Math.floor(n / 10)
    const d2 = n % 10; n = Math.floor(n / 10)
    const d1 = n % 18; n = Math.floor(n / 18)
    const d0 = n % 18
    const grid = `${String.fromCharCode(65 + d0)}${String.fromCharCode(65 + d1)}${d2}${d3}`
    return ir ? `R ${grid}` : grid
  }
  const irpt = igrid4 - MAXGRID4
  if (irpt === 1) return ''
  if (irpt === 2) return 'RRR'
  if (irpt === 3) return 'RR73'
  if (irpt === 4) return '73'
  const dd = irpt - 35
  const text = `${dd >= 0 ? '+' : ''}${String(dd).padStart(2, '0').replace(' ', '0')}`
  return ir ? `R${text}` : text
}

export function unpackFt8Message77(bits77: boolean[]): string | null {
  const payload = new Array<number>(10).fill(0)
  for (let i = 0; i < 77; i += 1) {
    if (!bits77[i]) continue
    const byte = Math.floor(i / 8)
    const bit = 7 - (i % 8)
    payload[byte]! |= 1 << bit
  }
  const n29a = payload[0]! * 2 ** 21 + payload[1]! * 2 ** 13 + payload[2]! * 2 ** 5 + Math.floor(payload[3]! / 8)
  const n29b =
    (payload[3]! & 7) * 2 ** 26 +
    payload[4]! * 2 ** 18 +
    payload[5]! * 2 ** 10 +
    payload[6]! * 2 ** 2 +
    Math.floor(payload[7]! / 64)
  const ir = (payload[7]! >>> 5) & 1
  const igrid4 = (payload[7]! & 0x1f) * 2 ** 10 + payload[8]! * 4 + Math.floor(payload[9]! / 64)
  const i3 = (payload[9]! >>> 3) & 7
  if (i3 !== 1 && i3 !== 2) return null
  const callTo = unpack28(Math.floor(n29a / 2), n29a & 1, i3)
  const callDe = unpack28(Math.floor(n29b / 2), n29b & 1, i3)
  if (!callTo || !callDe) return null
  const extra = unpackGrid(igrid4, ir)
  return extra ? `${callTo} ${callDe} ${extra}` : `${callTo} ${callDe}`
}

export function bits174ToTones(bits174: boolean[]): number[] {
  const data: number[] = []
  for (let i = 0; i < 58; i += 1) {
    const raw = (bits174[i * 3] ? 4 : 0) | (bits174[i * 3 + 1] ? 2 : 0) | (bits174[i * 3 + 2] ? 1 : 0)
    data.push(FT8_GRAY_MAP[raw]!)
  }
  return [...FT8_COSTAS, ...data.slice(0, 29), ...FT8_COSTAS, ...data.slice(29), ...FT8_COSTAS]
}

export function tonesToBits174(tones79: number[]): boolean[] {
  const data = [...tones79.slice(7, 36), ...tones79.slice(43, 72)]
  const bits: boolean[] = []
  for (const tone of data) {
    const raw = FT8_GRAY_INV[tone] ?? 0
    bits.push(((raw >> 2) & 1) === 1, ((raw >> 1) & 1) === 1, (raw & 1) === 1)
  }
  return bits
}

/** 訊息 → 79 個 FT8 音調（正式 LDPC + CRC-14）。 */
export function encodeFt8Tones(message: string): number[] {
  const bits77 = packFt8Message77(message)
  if (!bits77) throw new Error(`無法打包 FT8 訊息：${message}`)
  const crc = ft8Crc14(bits77)
  const bits91 = bits77.slice()
  for (let i = 13; i >= 0; i -= 1) bits91.push(((crc >> i) & 1) === 1)
  return bits174ToTones(ldpcEncode(bits91))
}

/** 一階低通（截止約 cutoffHz），串兩級近似二階抗混疊。 */
function lowpassCascade(samples: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const dt = 1 / sampleRate
  const rc = 1 / (2 * Math.PI * cutoffHz)
  const alpha = dt / (rc + dt)
  const pass = (input: Float32Array): Float32Array => {
    const out = new Float32Array(input.length)
    let y = 0
    for (let i = 0; i < input.length; i += 1) {
      y += alpha * ((input[i] ?? 0) - y)
      out[i] = y
    }
    return out
  }
  return pass(pass(samples))
}

/**
 * 將任意 sampleRate PCM 降到 12 kHz。
 * 先做 ~3500 Hz 抗混疊低通，再線性重採樣到精確長度（13.2s → 158400）。
 */
export function downsampleTo12k(samples: Float32Array, sampleRate: number): Float32Array {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return samples.slice()
  if (Math.abs(sampleRate - FT8_RX_RATE) < 0.5) return samples
  const filtered = lowpassCascade(samples, sampleRate, 3500)
  const durationS = filtered.length / sampleRate
  const outLen = Math.max(1, Math.round(durationS * FT8_RX_RATE))
  const out = new Float32Array(outLen)
  const ratio = sampleRate / FT8_RX_RATE
  for (let i = 0; i < outLen; i += 1) {
    const src = i * ratio
    const i0 = Math.floor(src)
    const frac = src - i0
    const a = filtered[i0] ?? 0
    const b = filtered[Math.min(filtered.length - 1, i0 + 1)] ?? a
    out[i] = a + (b - a) * frac
  }
  return out
}

function tonePowers(
  block: Float32Array,
  baseHz: number,
  sampleRate: number,
  out: Float64Array,
  stride = 1,
): void {
  const step = Math.max(1, stride | 0)
  for (let t = 0; t < 8; t += 1) {
    const freq = baseHz + t * FT8_SYMBOL_HZ
    const omega = (2 * Math.PI * freq) / sampleRate
    let re = 0
    let im = 0
    for (let n = 0; n < block.length; n += step) {
      const s = block[n] ?? 0
      re += s * Math.cos(omega * n)
      im -= s * Math.sin(omega * n)
    }
    out[t] = re * re + im * im
  }
}

function costasScore(
  pcm: Float32Array,
  sampleRate: number,
  dtS: number,
  baseHz: number,
  stride = 1,
): number {
  const sps = Math.round(sampleRate * FT8_SYMBOL_S)
  const powers = new Float64Array(8)
  let score = 0
  let symbols = 0
  for (const syncAt of [0, 36, 72]) {
    let blockScore = 0
    for (let s = 0; s < 7; s += 1) {
      const start = Math.round((dtS + (syncAt + s) * FT8_SYMBOL_S) * sampleRate)
      if (start < 0 || start + sps > pcm.length) return -1
      const block = pcm.subarray(start, start + sps)
      tonePowers(block, baseHz, sampleRate, powers, stride)
      const want = FT8_COSTAS[s]!
      let best = 0
      let sum = 0
      for (let t = 0; t < 8; t += 1) {
        const p = powers[t]!
        sum += p
        if (p > best) best = p
      }
      const target = powers[want]!
      const norm = sum > 1e-20 ? sum : 1e-20
      // 正規化後獎勵正確音調相對能量
      const term = target / norm - (best / norm) * 0.2
      score += term
      blockScore += term
      symbols += 1
    }
    // 第一組 Costas 太弱就提早放棄，加速粗搜
    if (syncAt === 0 && blockScore < 0.05) return blockScore
  }
  return symbols === 21 ? score : -1
}

/** 8-GFSK 軟判決：對每個符號的 8 音調能量正規化後算 bit LLR。 */
function softDemodLlr(pcm: Float32Array, sampleRate: number, dtS: number, baseHz: number): Float64Array {
  const sps = Math.round(sampleRate * FT8_SYMBOL_S)
  const dataPos = [...Array.from({ length: 29 }, (_, i) => 7 + i), ...Array.from({ length: 29 }, (_, i) => 43 + i)]
  const llr = new Float64Array(FT8_LDPC_N)
  const powers = new Float64Array(8)
  let bit = 0
  for (const sym of dataPos) {
    const start = Math.round((dtS + sym * FT8_SYMBOL_S) * sampleRate)
    if (start < 0 || start + sps > pcm.length) {
      for (let b = 0; b < 3; b += 1) llr[bit++] = 0
      continue
    }
    const block = pcm.subarray(start, start + sps)
    tonePowers(block, baseHz, sampleRate, powers)
    let sum = 0
    for (let t = 0; t < 8; t += 1) sum += powers[t]!
    const scale = sum > 1e-20 ? sum : 1e-20
    for (let b = 0; b < 3; b += 1) {
      let p0 = 0
      let p1 = 0
      for (let t = 0; t < 8; t += 1) {
        const gray = FT8_GRAY_INV[t]!
        const bitVal = (gray >> (2 - b)) & 1
        const p = powers[t]! / scale
        if (bitVal === 0) p0 += p
        else p1 += p
      }
      // llr = log(P0/P1)；限制動態範圍避免 LDPC 數值爆炸
      const raw = Math.log((p0 + 1e-12) / (p1 + 1e-12))
      llr[bit++] = Math.max(-20, Math.min(20, raw * 4))
    }
  }
  return llr
}

function noiseFloor(pcm: Float32Array): number {
  let sum = 0
  for (let i = 0; i < pcm.length; i += 1) sum += (pcm[i] ?? 0) ** 2
  return Math.sqrt(sum / Math.max(1, pcm.length)) + 1e-9
}

function formatUtcNow(): string {
  const d = new Date()
  return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}`
}

export type Ft8DecodeBundle = {
  results: Ft8DecodeResult[]
  /** Costas 搜尋後去重的候選數。 */
  candidates: number
  inputRate: number
  rawSamples: number
  resampled12kSamples: number
  topScore: number
  rms: number
}

/**
 * 解碼 PCM（任意 sampleRate，內部降到 12 kHz）。
 * Costas：粗搜 + 0.04s／3.125 Hz 細搜（time_osr≥2、freq_osr=2）；LDPC + CRC-14。
 *
 * @param options.padBeforeS 若 pcm[0] 早於時隙起點（例如 1.5s），搜尋 DT 會平移並在結果中扣回。
 */
export function decodeFt8PcmSync(
  samples: Float32Array,
  sampleRate = FT8_RX_RATE,
  options?: { utc?: string; maxCandidates?: number; padBeforeS?: number },
): Ft8DecodeBundle {
  const inputRate = sampleRate
  const rawSamples = samples.length
  const padBeforeS = options?.padBeforeS ?? 0
  let rms = 0
  for (let i = 0; i < samples.length; i += 1) rms += (samples[i] ?? 0) ** 2
  rms = Math.sqrt(rms / Math.max(1, samples.length))

  const pcm = downsampleTo12k(samples, sampleRate)
  const rate = FT8_RX_RATE
  const noise = noiseFloor(pcm)
  const candidates: { score: number; freq: number; dt: number }[] = []

  // 搜尋座標系：pcm[0] 對應 DT = -padBeforeS（相對時隙起點）
  const dtMin = -1.5 + padBeforeS
  const dtMax = 1.6 + padBeforeS

  // 階段 A：超粗（stride=2）— 真實 DT 0.25 s × 12.5 Hz（含 0／±0.5）
  const stageA: { score: number; freq: number; dt: number }[] = []
  const aDt = 0.25
  const aDf = FT8_SYMBOL_HZ * 2
  for (let idt = Math.ceil(-1.5 / aDt); idt <= Math.floor(1.6 / aDt); idt += 1) {
    const dt = idt * aDt + padBeforeS
    for (let ifreq = 0; ; ifreq += 1) {
      const freq = FT8_AUDIO_MIN_HZ + ifreq * aDf
      if (freq > FT8_AUDIO_MAX_HZ - 50) break
      const score = costasScore(pcm, rate, dt, freq, 2)
      if (score > 0.3) stageA.push({ score, freq, dt })
    }
  }
  stageA.sort((a, b) => b.score - a.score)
  const islandMap = new Map<string, { score: number; freq: number; dt: number }>()
  for (const island of stageA.slice(0, 16)) {
    islandMap.set(`${island.freq}|${island.dt}`, island)
  }
  // 固定補種常見 DT／中心頻率，降低隨機雜訊漏檢
  for (const trueDt of [-1, -0.5, -0.25, 0, 0.25, 0.35, 0.5, 0.75, 1]) {
    for (const freq of [1000, 1500, 2000]) {
      const dt = trueDt + padBeforeS
      const key = `${freq}|${dt}`
      if (!islandMap.has(key)) islandMap.set(key, { score: 0, freq, dt })
    }
  }
  const islands = [...islandMap.values()]

  // 階段 B：中等（stride=2）— 在島嶼附近 0.08 s × 12.5 Hz（time_osr≥2）
  for (const island of islands) {
    for (let idt = -3; idt <= 3; idt += 1) {
      for (let ifreq = -6; ifreq <= 6; ifreq += 1) {
        const dt = Math.round((island.dt + idt * 0.08) * 1000) / 1000
        const freq = Math.round((island.freq + ifreq * 12.5) * 1000) / 1000
        if (freq < FT8_AUDIO_MIN_HZ || freq > FT8_AUDIO_MAX_HZ - 40) continue
        if (dt < dtMin - 0.2 || dt > dtMax + 0.2) continue
        const score = costasScore(pcm, rate, dt, freq, 2)
        if (score > 0.35) candidates.push({ score, freq, dt })
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const seeds = candidates.slice(0, Math.min(16, candidates.length))

  // 階段 C：細搜 — 0.04 s × 3.125 Hz（time_osr=4、freq_osr=2）
  const fineDt = 0.04
  const fineDf = FT8_SYMBOL_HZ / 2
  for (const seed of seeds) {
    for (let idt = -5; idt <= 5; idt += 1) {
      for (let ifreq = -4; ifreq <= 4; ifreq += 1) {
        const dt = Math.round((seed.dt + idt * fineDt) * 1000) / 1000
        const freq = Math.round((seed.freq + ifreq * fineDf) * 1000) / 1000
        if (freq < FT8_AUDIO_MIN_HZ || freq > FT8_AUDIO_MAX_HZ - 40) continue
        if (dt < dtMin - 0.2 || dt > dtMax + 0.2) continue
        const score = costasScore(pcm, rate, dt, freq, 1)
        if (score > 0.35) candidates.push({ score, freq, dt })
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const maxCand = options?.maxCandidates ?? 48
  const top: { score: number; freq: number; dt: number }[] = []
  const seenCand = new Set<string>()
  for (const cand of candidates) {
    const key = `${cand.freq.toFixed(2)}|${cand.dt.toFixed(2)}`
    if (seenCand.has(key)) continue
    seenCand.add(key)
    top.push(cand)
    if (top.length >= maxCand) break
  }
  const topScore = top[0]?.score ?? 0
  const out: Ft8DecodeResult[] = []
  const scoreFloor = topScore > 0 ? topScore * 0.35 : 0
  for (const cand of top) {
    if (cand.score < scoreFloor) continue
    const llr = softDemodLlr(pcm, rate, cand.dt, cand.freq)
    const bits91 = ldpcDecode(llr, 40)
    if (!bits91) continue
    const message = unpackFt8Message77(bits91.slice(0, 77))
    if (!message) continue
    const snrDb = Math.round(10 * Math.log10(Math.max(1e-12, cand.score) / (noise * noise * 1e3)) * 10) / 10
    const dtReport = cand.dt - padBeforeS
    out.push({
      utc: options?.utc ?? formatUtcNow(),
      snrDb: Math.max(-24, Math.min(30, snrDb)),
      dt: Math.round(dtReport * 100) / 100,
      freqHz: Math.round(cand.freq * 10) / 10,
      message,
    })
  }
  return {
    // 同週期相同 Message（不同頻率候選）只留最高 snr
    results: dedupeFt8DecodesByMessage(out),
    candidates: top.length,
    inputRate,
    rawSamples,
    resampled12kSamples: pcm.length,
    topScore,
    rms,
  }
}

export async function decodeFt8Pcm(
  samples: Float32Array,
  sampleRate = FT8_RX_RATE,
  options?: { utc?: string; maxCandidates?: number },
): Promise<Ft8DecodeResult[]> {
  return decodeFt8PcmSync(samples, sampleRate, options).results
}

/** 合成 FT8 波形（任意 sampleRate／時間／頻率偏移／雜訊）。可含 padBeforeS 以支援負 DT。 */
export function synthesizeFt8Pcm(options: {
  message?: string
  baseHz?: number
  sampleRate?: number
  slotSeconds?: number
  /** 緩衝前端静音秒數；pcm[0] 對應時隙起點往前 padBeforeS。 */
  padBeforeS?: number
  dtS?: number
  freqOffsetHz?: number
  noiseRms?: number
  amplitude?: number
}): Float32Array {
  const message = options.message ?? 'CQ VR2YIM OL72'
  const baseHz = (options.baseHz ?? 1500) + (options.freqOffsetHz ?? 0)
  const sampleRate = options.sampleRate ?? FT8_RX_RATE
  const slotSeconds = options.slotSeconds ?? 15
  const padBeforeS = options.padBeforeS ?? 0
  const dtS = options.dtS ?? 0
  const noiseRms = options.noiseRms ?? 0
  const amplitude = options.amplitude ?? 0.35
  const tones = encodeFt8Tones(message)
  const sps = Math.round(sampleRate * FT8_SYMBOL_S)
  const totalS = slotSeconds + padBeforeS
  const slot = new Float32Array(Math.round(sampleRate * totalS))
  const origin = Math.round(padBeforeS * sampleRate)
  const start = origin + Math.round(dtS * sampleRate)
  let phase = 0
  for (let s = 0; s < 79; s += 1) {
    const freq = baseHz + tones[s]! * FT8_SYMBOL_HZ
    const omega = (2 * Math.PI * freq) / sampleRate
    for (let n = 0; n < sps; n += 1) {
      const idx = start + s * sps + n
      if (idx < 0 || idx >= slot.length) continue
      slot[idx] = Math.sin(phase) * amplitude
      phase += omega
      if (phase > Math.PI * 2) phase -= Math.PI * 2
    }
  }
  if (noiseRms > 0) {
    for (let i = 0; i < slot.length; i += 1) {
      const u = Math.max(1e-12, Math.random())
      const v = Math.random()
      const g = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
      slot[i] = (slot[i] ?? 0) + g * noiseRms
    }
  }
  return slot
}

/**
 * 自我迴環：48 kHz + DT/頻偏/雜訊，走與實機相同的降採樣解碼路徑。
 */
export function selfTestDecode(message = 'CQ VR2YIM OL72', baseHz = 1500): Ft8DecodeResult[] {
  const padBeforeS = 1.5
  const slot = synthesizeFt8Pcm({
    message,
    baseHz,
    sampleRate: 48_000,
    slotSeconds: 15,
    padBeforeS,
    dtS: 0.35,
    freqOffsetHz: 1.8,
    noiseRms: 0.02,
    amplitude: 0.35,
  })
  const bundle = decodeFt8PcmSync(slot, 48_000, { utc: 'TEST', maxCandidates: 48, padBeforeS })
  return bundle.results
}
