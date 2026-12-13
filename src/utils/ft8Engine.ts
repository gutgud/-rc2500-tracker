/** FT8 物理層：8-GFSK 合成、15 秒時隙緩衝、純 TS 解碼（Web Worker）。 */

import { Ft8DecodeClient } from './ft8DecodeClient.ts'
import {
  decodeFt8PcmSync,
  encodeFt8Tones,
  FT8_COSTAS as DECODER_COSTAS,
  selfTestDecode,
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
export const FT8_RX_SAMPLE_RATE = 12_000
export const FT8_AUDIO_MIN_HZ = 200
export const FT8_AUDIO_MAX_HZ = 3000

/** Costas 同步陣列（WSJT-X / ft8_lib）。 */
export const FT8_COSTAS = DECODER_COSTAS

export type Ft8SlotParity = 'even' | 'odd'

export type Ft8Decode = Ft8DecodeResult

export type Ft8StationConfig = {
  callsign: string
  grid: string
}

/** 目前 UTC 落在 15 秒時隙的進度（0–1）與偶／奇時隙。 */
export function ft8SlotState(nowMs = Date.now()): {
  slotStartMs: number
  elapsedS: number
  progress: number
  parity: Ft8SlotParity
  secondInSlot: number
} {
  const slotStartMs = Math.floor(nowMs / (FT8_SLOT_S * 1000)) * FT8_SLOT_S * 1000
  const elapsedS = (nowMs - slotStartMs) / 1000
  const slotIndex = Math.floor(slotStartMs / 1000 / FT8_SLOT_S)
  return {
    slotStartMs,
    elapsedS,
    progress: Math.min(1, Math.max(0, elapsedS / FT8_SLOT_S)),
    parity: slotIndex % 2 === 0 ? 'even' : 'odd',
    secondInSlot: elapsedS,
  }
}

export function formatFt8Utc(ms: number): string {
  const d = new Date(ms)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  const ss = String(d.getUTCSeconds()).padStart(2, '0')
  return `${hh}${mm}${ss}`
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

export { selfTestDecode }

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

export function buildStandardFt8Messages(station: Ft8StationConfig, dxCall: string, report: string): string[] {
  const me = station.callsign.trim().toUpperCase() || 'VR2YIM'
  const grid = station.grid.trim().toUpperCase() || 'OL72'
  const dx = dxCall.trim().toUpperCase() || 'DX'
  const rst = report.trim() || '+00'
  return [
    `CQ ${me} ${grid}`,
    `${dx} ${me} ${grid}`,
    `${dx} ${me} ${rst}`,
    `${dx} ${me} R${rst}`,
    `${dx} ${me} RR73`,
    `${dx} ${me} 73`,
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

const sharedDecodeClient = typeof window !== 'undefined' ? new Ft8DecodeClient() : null

/** 透過 Web Worker 解碼 PCM（Transferable Float32Array）。 */
export async function decodeFt8Pcm(
  samples: Float32Array,
  sampleRate: number = FT8_RX_SAMPLE_RATE,
  utc?: string,
): Promise<Ft8Decode[]> {
  if (!sharedDecodeClient) return decodeFt8PcmSync(samples, sampleRate, { utc })
  return sharedDecodeClient.decode(samples, sampleRate, utc)
}

/** 15 秒接收緩衝：以 12 kHz 累積 PCM，於週期 13.2s 交 Worker 解碼。 */
export class Ft8RxSlotRecorder {
  private context: AudioContext | null = null
  private processor: ScriptProcessorNode | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private stream: MediaStream | null = null
  private samples: number[] = []
  private slotStartMs = 0
  private decodeArmed = true
  private running = false
  onDecode: ((decodes: Ft8Decode[], slotStartMs: number) => void) | null = null
  onSpectrum: ((bins: Float32Array) => void) | null = null
  /** 即時輸入電平（dBFS，約 -80…0）。 */
  onLevelDb: ((dbFs: number) => void) | null = null
  private analyser: AnalyserNode | null = null
  private timeDomain: Float32Array<ArrayBuffer> | null = null
  private raf = 0
  private client = new Ft8DecodeClient()

  async start(inputDeviceId?: string): Promise<void> {
    await this.stop()
    this.stream = await navigator.mediaDevices.getUserMedia(rawAudioMediaConstraints(inputDeviceId))
    await enforceRawAudioTracks(this.stream)
    this.context = new AudioContext({ sampleRate: FT8_RX_SAMPLE_RATE })
    if (this.context.state === 'suspended') await this.context.resume()
    this.source = this.context.createMediaStreamSource(this.stream)
    this.analyser = this.context.createAnalyser()
    this.analyser.fftSize = 2048
    this.analyser.smoothingTimeConstant = 0.35
    this.timeDomain = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4))
    this.source.connect(this.analyser)
    // ScriptProcessor 仍廣泛可用；之後可換 AudioWorklet。
    const processor = this.context.createScriptProcessor(4096, 1, 1)
    this.processor = processor
    this.slotStartMs = ft8SlotState().slotStartMs
    this.samples = []
    this.decodeArmed = true
    this.running = true
    processor.onaudioprocess = (event) => {
      if (!this.running) return
      const input = event.inputBuffer.getChannelData(0)
      const now = Date.now()
      const slot = ft8SlotState(now)
      if (slot.slotStartMs !== this.slotStartMs) {
        this.slotStartMs = slot.slotStartMs
        this.samples = []
        this.decodeArmed = true
      }
      for (let i = 0; i < input.length; i += 1) this.samples.push(input[i] ?? 0)
      const need = Math.ceil(FT8_RX_SAMPLE_RATE * FT8_SLOT_S)
      if (this.samples.length > need) this.samples.splice(0, this.samples.length - need)
      if (this.decodeArmed && slot.elapsedS >= FT8_DECODE_AT_S) {
        this.decodeArmed = false
        const pcm = Float32Array.from(this.samples.slice(0, Math.ceil(FT8_RX_SAMPLE_RATE * FT8_DECODE_AT_S)))
        const utc = formatFt8Utc(this.slotStartMs)
        void this.client.decode(pcm, FT8_RX_SAMPLE_RATE, utc).then((decodes) => {
          this.onDecode?.(decodes, this.slotStartMs)
        })
      }
    }
    // 靜音接到 destination，讓 ScriptProcessor 持續觸發且不迴授監聽。
    const mute = this.context.createGain()
    mute.gain.value = 0
    this.analyser.connect(processor)
    processor.connect(mute)
    mute.connect(this.context.destination)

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
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.raf) window.cancelAnimationFrame(this.raf)
    this.raf = 0
    try {
      this.processor?.disconnect()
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
    this.source = null
    this.analyser = null
    this.timeDomain = null
    this.onLevelDb?.(-80)
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    if (this.context) {
      await this.context.close().catch(() => {})
      this.context = null
    }
    this.samples = []
    this.client.terminate()
    this.client = new Ft8DecodeClient()
  }

  getAnalyserSampleRate(): number {
    return this.context?.sampleRate ?? FT8_RX_SAMPLE_RATE
  }
}
