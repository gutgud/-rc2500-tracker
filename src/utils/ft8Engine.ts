/** FT8 物理層：8-GFSK 合成、15 秒時隙緩衝、純 TS 解碼（Web Worker）。 */

import { Ft8DecodeClient } from './ft8DecodeClient.ts'
import {
  decodeFt8PcmSync,
  encodeFt8Tones,
  FT8_COSTAS as DECODER_COSTAS,
  selfTestDecode,
  synthesizeFt8Pcm,
  type Ft8DecodeResult,
} from './ft8Decoder.ts'
import {
  enforceRawAudioTracks,
  pcmLevelDbFs,
  rawAudioMediaConstraints,
} from './rawAudioConstraints.ts'

export const FT8_SYMBOL_RATE = 6.25
export const FT8_TONE_SPACING_HZ = 6.25
export const FT8_SYMBOL_DURATION_S = 0.16
export const FT8_NUM_SYMBOLS = 79
export const FT8_TX_DURATION_S = FT8_NUM_SYMBOLS * FT8_SYMBOL_DURATION_S // 12.64
export const FT8_PTT_OFF_S = 12.8
export const FT8_SLOT_S = 15
export const FT8_DECODE_AT_S = 13.2
/** 發射必須在時隙起點此窗口內啟動（秒）。 */
export const FT8_TX_ARM_WINDOW_S = 0.05
export const FT8_RX_SAMPLE_RATE = 12_000
export const FT8_AUDIO_MIN_HZ = 200
export const FT8_AUDIO_MAX_HZ = 3000
export const FT8_CLOCK_OFFSET_KEY = 'rc2500.ft8.clockOffsetMs'
export const FT8_CLOCK_OFFSET_MIN_MS = -2000
export const FT8_CLOCK_OFFSET_MAX_MS = 2000
/** 時隙邊界輪詢週期：以絕對 UTC 計算，避免固定 15s setInterval 漂移。 */
export const FT8_SLOT_POLL_MS = 50

/** Costas 同步陣列（WSJT-X / ft8_lib）。 */
export const FT8_COSTAS = DECODER_COSTAS

export type Ft8SlotParity = 'even' | 'odd'

export type Ft8Decode = Ft8DecodeResult

export type Ft8StationConfig = {
  callsign: string
  grid: string
}

let clockOffsetMs = loadClockOffsetMs()

function loadClockOffsetMs(): number {
  try {
    const raw = localStorage.getItem(FT8_CLOCK_OFFSET_KEY)
    if (raw == null) return 0
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return 0
    return clampClockOffsetMs(parsed)
  } catch {
    return 0
  }
}

export function clampClockOffsetMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0
  return Math.min(FT8_CLOCK_OFFSET_MAX_MS, Math.max(FT8_CLOCK_OFFSET_MIN_MS, Math.round(ms)))
}

/** 手動時間偏移（毫秒），對齊無法 NTP 的裝置時鐘。 */
export function getClockOffsetMs(): number {
  return clockOffsetMs
}

export function setClockOffsetMs(ms: number): number {
  clockOffsetMs = clampClockOffsetMs(ms)
  try {
    localStorage.setItem(FT8_CLOCK_OFFSET_KEY, String(clockOffsetMs))
  } catch {
    // private mode
  }
  return clockOffsetMs
}

/** 校正後的絕對時間；所有 15 秒時隙計算一律經此函式。 */
export function getSyncedNowMs(): number {
  return Date.now() + clockOffsetMs
}

/** 目前 UTC 落在 15 秒時隙的進度（0–1）與偶／奇時隙。 */
export function ft8SlotState(nowMs = getSyncedNowMs()): {
  slotStartMs: number
  elapsedS: number
  progress: number
  parity: Ft8SlotParity
  secondInSlot: number
  slotIndex: number
} {
  const slotMs = FT8_SLOT_S * 1000
  const slotStartMs = Math.floor(nowMs / slotMs) * slotMs
  const elapsedS = (nowMs - slotStartMs) / 1000
  const slotIndex = Math.floor(slotStartMs / slotMs)
  return {
    slotStartMs,
    elapsedS,
    progress: Math.min(1, Math.max(0, elapsedS / FT8_SLOT_S)),
    parity: slotIndex % 2 === 0 ? 'even' : 'odd',
    secondInSlot: elapsedS,
    slotIndex,
  }
}

export function formatFt8Utc(ms: number): string {
  const d = new Date(ms)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  const ss = String(d.getUTCSeconds()).padStart(2, '0')
  return `${hh}${mm}${ss}`
}

/** 精確到 0.1 秒的 UTC 顯示（例如 07:38:15.0 UTC）。 */
export function formatSyncedUtcClock(ms: number): string {
  const d = new Date(ms)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  const ss = String(d.getUTCSeconds()).padStart(2, '0')
  const tenth = Math.floor(d.getUTCMilliseconds() / 100)
  return `${hh}:${mm}:${ss}.${tenth} UTC`
}

/** 把 58 個資料符號（0–7）插上三組 Costas，組成 79 個音調索引。 */
export function buildFt8ToneSequence(dataSymbols: number[]): number[] {
  if (dataSymbols.length !== 58) throw new Error('FT8 資料符號必須是 58 個')
  for (const symbol of dataSymbols) {
    if (!Number.isInteger(symbol) || symbol < 0 || symbol > 7) throw new Error('FT8 音調只能是 0–7')
  }
  const tones: number[] = []
  tones.push(...FT8_COSTAS)
  tones.push(...dataSymbols.slice(0, 29))
  tones.push(...FT8_COSTAS)
  tones.push(...dataSymbols.slice(29, 58))
  tones.push(...FT8_COSTAS)
  return tones
}

/** 將標準 FT8 訊息編成 79 個音調（CRC-14 + LDPC(174,91)）。 */
export function encodeFt8Message(message: string): number[] {
  return encodeFt8Tones(message.trim() || 'CQ')
}

export { selfTestDecode, synthesizeFt8Pcm }

const sharedDecodeClient = typeof window !== 'undefined' ? new Ft8DecodeClient() : null

/** 透過 Worker 跑真實條件自我迴環（48 kHz + DT／頻偏／雜訊）。 */
export async function selfTestDecodeViaWorker(
  message = 'CQ VR2YIM OL72',
  baseHz = 1500,
): Promise<{ results: Ft8Decode[]; stats: { inputRate: number; rawSamples: number; resampled12kSamples: number; rms: number; candidates: number; topScore: number } }> {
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
  if (!sharedDecodeClient) {
    const bundle = decodeFt8PcmSync(slot, 48_000, { utc: 'TEST', maxCandidates: 48, padBeforeS })
    return {
      results: bundle.results,
      stats: {
        inputRate: bundle.inputRate,
        rawSamples: bundle.rawSamples,
        resampled12kSamples: bundle.resampled12kSamples,
        rms: bundle.rms,
        candidates: bundle.candidates,
        topScore: bundle.topScore,
      },
    }
  }
  const job = await sharedDecodeClient.decode(slot, 48_000, 'TEST', padBeforeS)
  return {
    results: job.results,
    stats: {
      inputRate: job.inputRate,
      rawSamples: job.rawSamples,
      resampled12kSamples: job.resampled12kSamples,
      rms: job.rms,
      candidates: job.candidates,
      topScore: job.topScore,
    },
  }
}

/** 連續相位 8-GFSK：每個符號 0.16s，音調 = baseHz + n·6.25。 */
export function synthesizeFt8Waveform(
  tones: number[],
  baseHz: number,
  sampleRate: number,
): Float32Array {
  if (tones.length !== FT8_NUM_SYMBOLS) throw new Error('FT8 必須是 79 個符號')
  const samplesPerSymbol = Math.round(sampleRate * FT8_SYMBOL_DURATION_S)
  const total = samplesPerSymbol * FT8_NUM_SYMBOLS
  const out = new Float32Array(total)
  let phase = 0
  for (let s = 0; s < FT8_NUM_SYMBOLS; s += 1) {
    const tone = tones[s] ?? 0
    const freq = baseHz + tone * FT8_TONE_SPACING_HZ
    const omega = (2 * Math.PI * freq) / sampleRate
    const offset = s * samplesPerSymbol
    for (let n = 0; n < samplesPerSymbol; n += 1) {
      // 輕微 raised-cosine 包絡，降低符號邊界咔聲。
      const edge = Math.min(n, samplesPerSymbol - 1 - n)
      const ramp = edge < 8 ? edge / 8 : 1
      out[offset + n] = Math.sin(phase) * 0.85 * ramp
      phase += omega
      if (phase > Math.PI * 2) phase -= Math.PI * 2
    }
  }
  return out
}

/** WSJT-X 標準 Tx1–Tx6：回覆網格／報告／R報告／RR73／73／CQ。 */
export function buildStandardFt8Messages(station: Ft8StationConfig, dxCall: string, report: string): string[] {
  const me = station.callsign.trim().toUpperCase() || 'VR2YIM'
  const grid = station.grid.trim().toUpperCase() || 'OL72'
  const dx = dxCall.trim().toUpperCase() || 'DX'
  const rst = report.trim() || '+00'
  return [
    `${dx} ${me} ${grid}`,
    `${dx} ${me} ${rst}`,
    `${dx} ${me} R${rst}`,
    `${dx} ${me} RR73`,
    `${dx} ${me} 73`,
    `CQ ${me} ${grid}`,
  ]
}

export type Ft8AudioDevices = {
  inputs: MediaDeviceInfo[]
  outputs: MediaDeviceInfo[]
}

export async function listFt8AudioDevices(): Promise<Ft8AudioDevices> {
  if (!navigator.mediaDevices?.enumerateDevices) return { inputs: [], outputs: [] }
  const found = await navigator.mediaDevices.enumerateDevices()
  return {
    inputs: found.filter((d) => d.kind === 'audioinput'),
    outputs: found.filter((d) => d.kind === 'audiooutput'),
  }
}

export function pickUsbAudioCodec(devices: MediaDeviceInfo[]): MediaDeviceInfo | undefined {
  const prefer = (label: string) => /usb\s*audio\s*codec|icom|ic-705|ic-7300/i.test(label)
  return devices.find((d) => prefer(d.label)) ?? devices.find((d) => /usb/i.test(d.label))
}

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }

export async function playFt8Waveform(options: {
  samples: Float32Array
  sampleRate: number
  outputDeviceId?: string
  onEnded?: () => void
}): Promise<{ stop: () => void; context: AudioContext }> {
  const context = new AudioContext({ sampleRate: options.sampleRate })
  const buffer = context.createBuffer(1, options.samples.length, options.sampleRate)
  buffer.getChannelData(0).set(options.samples)
  const source = context.createBufferSource()
  source.buffer = buffer
  const gain = context.createGain()
  gain.gain.value = 0.9
  source.connect(gain)

  if (options.outputDeviceId) {
    // 透過 MediaStreamDestination + 隱藏 audio 元素指定輸出裝置（setSinkId）。
    const dest = context.createMediaStreamDestination()
    gain.connect(dest)
    const audio = document.createElement('audio') as SinkAudio
    audio.srcObject = dest.stream
    audio.autoplay = true
    if (typeof audio.setSinkId === 'function') {
      try {
        await audio.setSinkId(options.outputDeviceId)
      } catch {
        // 無法鎖定裝置時仍用預設輸出。
      }
    }
    await audio.play().catch(() => {})
    source.onended = () => {
      audio.pause()
      audio.srcObject = null
      options.onEnded?.()
    }
  } else {
    gain.connect(context.destination)
    source.onended = () => options.onEnded?.()
  }

  if (context.state === 'suspended') await context.resume()
  source.start()
  return {
    context,
    stop: () => {
      try {
        source.stop()
      } catch {
        // already stopped
      }
      void context.close()
    },
  }
}

/** 透過 Web Worker 解碼 PCM（Transferable Float32Array）。 */
export async function decodeFt8Pcm(
  samples: Float32Array,
  sampleRate: number = FT8_RX_SAMPLE_RATE,
  utc?: string,
): Promise<Ft8Decode[]> {
  if (!sharedDecodeClient) return decodeFt8PcmSync(samples, sampleRate, { utc }).results
  const job = await sharedDecodeClient.decode(samples, sampleRate, utc)
  return job.results
}

/**
 * 15 秒接收緩衝：以 AudioContext 原生 sampleRate 累積 PCM，
 * 於 UTC 時隙約 13.2s 降採樣至 12 kHz 後交 Worker 解碼。
 *
 * Chrome 陷阱：gain=0 會被優化掉，ScriptProcessor 不再觸發；
 * 必須 source→錄音節點→微增益→destination，並以牆鐘計時器觸發解碼。
 */
export class Ft8RxSlotRecorder {
  private context: AudioContext | null = null
  private processor: ScriptProcessorNode | null = null
  private mute: GainNode | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private stream: MediaStream | null = null
  /** 環形緩衝（原生 sampleRate）。 */
  private ring: Float32Array | null = null
  private writePos = 0
  private filled = 0
  private samplesWritten = 0
  private captureStartMs = 0
  private slotStartMs = 0
  private lastDecodeSlotIndex: number | null = null
  private decoding = false
  private running = false
  private processCount = 0
  /** 解碼視窗在時隙起點之前保留的秒數（支援負 DT）。 */
  static readonly PAD_BEFORE_S = 1.5
  onDecode: ((decodes: Ft8Decode[], slotStartMs: number) => void) | null = null
  onSpectrum: ((bins: Float32Array) => void) | null = null
  /** 即時輸入電平（dBFS，約 -80…0）。 */
  onLevelDb: ((dbFs: number) => void) | null = null
  private analyser: AnalyserNode | null = null
  private timeDomain: Float32Array<ArrayBuffer> | null = null
  private raf = 0
  private slotTimer = 0
  private client = new Ft8DecodeClient()

  async start(inputDeviceId?: string): Promise<void> {
    await this.stop()
    this.stream = await navigator.mediaDevices.getUserMedia(rawAudioMediaConstraints(inputDeviceId))
    await enforceRawAudioTracks(this.stream)
    // 使用瀏覽器原生 sampleRate（通常 48 kHz）；強制 12 kHz 在 Chrome 易出問題。
    this.context = new AudioContext()
    if (this.context.state === 'suspended') await this.context.resume()
    const sampleRate = this.context.sampleRate
    const capacity = Math.ceil(sampleRate * (FT8_SLOT_S + Ft8RxSlotRecorder.PAD_BEFORE_S + 1))
    this.ring = new Float32Array(capacity)
    this.writePos = 0
    this.filled = 0
    this.samplesWritten = 0
    // 環形緩衝對齊牆鐘；時隙邊界以 getSyncedNowMs 計算後再換算回牆鐘取樣。
    this.captureStartMs = Date.now()

    this.source = this.context.createMediaStreamSource(this.stream)
    this.analyser = this.context.createAnalyser()
    this.analyser.fftSize = 2048
    this.analyser.smoothingTimeConstant = 0.35
    this.timeDomain = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4))

    // ScriptProcessor：必須接到 destination 才會持續觸發。
    const processor = this.context.createScriptProcessor(4096, 1, 1)
    this.processor = processor
    this.mute = this.context.createGain()
    // 不可為 0：Chrome 會把靜音子圖整段優化掉，onaudioprocess 停止。
    this.mute.gain.value = 1e-7

    const slot = ft8SlotState(getSyncedNowMs())
    this.slotStartMs = slot.slotStartMs
    this.lastDecodeSlotIndex = null
    this.decoding = false
    this.running = true
    this.processCount = 0

    processor.onaudioprocess = (event) => {
      if (!this.running || !this.ring) return
      this.processCount += 1
      const input = event.inputBuffer.getChannelData(0)
      this.appendSamples(input)
      // 輸出保持近乎靜音，避免迴授。
      event.outputBuffer.getChannelData(0).fill(0)
    }

    // 完整鏈路：Source → Processor → silentGain → destination
    // Analyser 並行接上，只供瀑布圖／電平錶。
    this.source.connect(processor)
    this.source.connect(this.analyser)
    processor.connect(this.mute)
    this.mute.connect(this.context.destination)

    const track = this.stream.getAudioTracks()[0]
    console.log('[FT8 AUDIO] 已啟動', {
      sampleRate,
      trackSettings: track?.getSettings?.() ?? null,
      trackLabel: track?.label ?? null,
      constraints: track?.getConstraints?.() ?? null,
      clockOffsetMs: getClockOffsetMs(),
    })

    const pumpSpectrum = () => {
      if (!this.running || !this.analyser || !this.timeDomain) return
      const bins = new Float32Array(this.analyser.frequencyBinCount)
      this.analyser.getFloatFrequencyData(bins)
      this.onSpectrum?.(bins)
      this.analyser.getFloatTimeDomainData(this.timeDomain)
      this.onLevelDb?.(pcmLevelDbFs(this.timeDomain))
      this.raf = window.requestAnimationFrame(pumpSpectrum)
    }
    this.raf = window.requestAnimationFrame(pumpSpectrum)

    // 絕對 UTC 高頻輪詢：跨過 13.2s 邊界觸發解碼，避免固定 15s interval 漂移。
    this.slotTimer = window.setInterval(() => {
      void this.maybeDecodeSlot()
    }, FT8_SLOT_POLL_MS)
  }

  private appendSamples(input: ArrayLike<number>): void {
    if (!this.ring) return
    const n = input.length
    const cap = this.ring.length
    for (let i = 0; i < n; i += 1) {
      this.ring[this.writePos] = input[i] ?? 0
      this.writePos += 1
      if (this.writePos >= cap) this.writePos = 0
    }
    this.filled = Math.min(cap, this.filled + n)
    this.samplesWritten += n
  }

  /**
   * 依校正後的絕對時間從環形緩衝取出 [fromSyncedMs, fromSyncedMs+durationS)。
   * 緩衝以牆鐘寫入，故先扣回 clockOffset 再對齊 captureStartMs。
   */
  private copyFromMs(fromSyncedMs: number, durationS: number): Float32Array {
    const sampleRate = this.context?.sampleRate ?? FT8_RX_SAMPLE_RATE
    const count = Math.ceil(sampleRate * durationS)
    const out = new Float32Array(count)
    if (!this.ring || this.filled <= 0) return out
    const cap = this.ring.length
    const oldestAbs = this.samplesWritten - this.filled
    const fromWallMs = fromSyncedMs - getClockOffsetMs()
    const startAbs = Math.round(((fromWallMs - this.captureStartMs) / 1000) * sampleRate)
    for (let i = 0; i < count; i += 1) {
      const abs = startAbs + i
      if (abs < oldestAbs || abs >= this.samplesWritten) {
        out[i] = 0
        continue
      }
      const pos = (this.writePos - (this.samplesWritten - abs) + cap * 4) % cap
      out[i] = this.ring[pos] ?? 0
    }
    return out
  }

  private async maybeDecodeSlot(): Promise<void> {
    if (!this.running || !this.context) return
    const slot = ft8SlotState(getSyncedNowMs())
    this.slotStartMs = slot.slotStartMs
    if (this.decoding) return
    if (slot.elapsedS < FT8_DECODE_AT_S) return
    if (this.lastDecodeSlotIndex === slot.slotIndex) return
    this.lastDecodeSlotIndex = slot.slotIndex
    this.decoding = true
    // 視窗：時隙起點前 1.5s → 之後 13.5s（共 15s），pcm[0] 對應 DT=-1.5s。
    const sampleRate = this.context.sampleRate
    const padBeforeS = Ft8RxSlotRecorder.PAD_BEFORE_S
    const fromMs = this.slotStartMs - padBeforeS * 1000
    const pcm = this.copyFromMs(fromMs, FT8_SLOT_S)
    const utc = formatFt8Utc(this.slotStartMs)
    const slotStartMs = this.slotStartMs
    try {
      const job = await this.client.decode(pcm, sampleRate, utc, padBeforeS)
      console.log(
        `[FT8 RX] inputRate=${job.inputRate}, rawSamples=${job.rawSamples}, resampled12kSamples=${job.resampled12kSamples}, ` +
          `rms=${job.rms.toFixed(6)}, candidates=${job.candidates}, topScore=${job.topScore.toFixed(3)}, decoded=${job.results.length}` +
          (this.processCount === 0 ? ' (警告: ScriptProcessor 尚未觸發)' : ''),
      )
      this.onDecode?.(job.results, slotStartMs)
    } catch (error) {
      console.log(
        `[FT8 RX] inputRate=${sampleRate}, rawSamples=${pcm.length}, resampled12kSamples=0, rms=0, candidates=0, topScore=0, decoded=0 error=${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    } finally {
      this.decoding = false
    }
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.raf) window.cancelAnimationFrame(this.raf)
    this.raf = 0
    if (this.slotTimer) window.clearInterval(this.slotTimer)
    this.slotTimer = 0
    try {
      this.processor?.disconnect()
    } catch {
      // ignore
    }
    try {
      this.mute?.disconnect()
    } catch {
      // ignore
    }
    try {
      this.source?.disconnect()
    } catch {
      // ignore
    }
    try {
      this.analyser?.disconnect()
    } catch {
      // ignore
    }
    this.processor = null
    this.mute = null
    this.source = null
    this.analyser = null
    this.timeDomain = null
    this.ring = null
    this.writePos = 0
    this.filled = 0
    this.samplesWritten = 0
    this.captureStartMs = 0
    this.onLevelDb?.(-80)
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    if (this.context) {
      await this.context.close().catch(() => {})
      this.context = null
    }
    this.client.terminate()
    this.client = new Ft8DecodeClient()
  }

  getAnalyserSampleRate(): number {
    return this.context?.sampleRate ?? FT8_RX_SAMPLE_RATE
  }
}
