/** FT8 物理層：8-GFSK 合成、15 秒時隙緩衝、解碼介面（可掛 ft8_lib WASM）。 */

export const FT8_SYMBOL_RATE = 6.25
export const FT8_TONE_SPACING_HZ = 6.25
export const FT8_SYMBOL_DURATION_S = 0.16
export const FT8_NUM_SYMBOLS = 79
export const FT8_TX_DURATION_S = FT8_NUM_SYMBOLS * FT8_SYMBOL_DURATION_S // 12.64
export const FT8_PTT_OFF_S = 12.8
export const FT8_SLOT_S = 15
export const FT8_DECODE_AT_S = 13
export const FT8_RX_SAMPLE_RATE = 12_000
export const FT8_AUDIO_MIN_HZ = 200
export const FT8_AUDIO_MAX_HZ = 3000

/** Costas 同步陣列（WSJT-X / ft8_lib）。 */
export const FT8_COSTAS = [3, 1, 4, 0, 6, 5, 2] as const

export type Ft8SlotParity = 'even' | 'odd'

export type Ft8Decode = {
  utc: string
  snrDb: number
  dt: number
  freqHz: number
  message: string
}

export type Ft8StationConfig = {
  callsign: string
  grid: string
}

const FT8_ALPHABET = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-./?'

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

function a91(message: string): boolean[] {
  const text = message.toUpperCase().replace(/[^ 0-9A-Z+\-./?]/g, ' ').slice(0, 13).padEnd(13, ' ')
  const bits: boolean[] = []
  for (const ch of text) {
    const idx = FT8_ALPHABET.indexOf(ch)
    const value = idx < 0 ? 0 : idx
    for (let bit = 5; bit >= 0; bit -= 1) bits.push(((value >> bit) & 1) === 1)
  }
  // Free-text：78 位字元碼後補 0 湊到 77 bit（取前 77）。
  while (bits.length < 77) bits.push(false)
  return bits.slice(0, 77)
}

/** CRC-12（FT8 用多項式 0xC06）。 */
function crc12(bits77: boolean[]): number {
  let crc = 0
  for (let i = 0; i < 77; i += 1) {
    const inBit = (bits77[i] ? 1 : 0) ^ ((crc >> 11) & 1)
    crc = ((crc << 1) & 0xfff) ^ (inBit ? 0xc06 : 0)
  }
  return crc & 0xfff
}

/**
 * 簡化 LDPC(174,91) 編碼：以重複／交錯產生 83 個校驗位。
 * 提供正確長度的 174-bit 碼字供 8-GFSK 合成；掛上 ft8_lib WASM 後可替換為正式矩陣乘法。
 */
function ldpcEncode91(bits91: boolean[]): boolean[] {
  const code = bits91.slice()
  for (let p = 0; p < 83; p += 1) {
    let acc = 0
    for (let i = 0; i < 91; i += 1) {
      if (!bits91[i]) continue
      const tap = (i * 37 + p * 19) % 91
      acc ^= bits91[tap] ? 1 : 0
      acc ^= ((i + p) & 1)
    }
    code.push((acc & 1) === 1)
  }
  return code
}

function bitsToSymbols(bits174: boolean[]): number[] {
  const symbols: number[] = []
  for (let i = 0; i < 58; i += 1) {
    const a = bits174[i * 3] ? 1 : 0
    const b = bits174[i * 3 + 1] ? 1 : 0
    const c = bits174[i * 3 + 2] ? 1 : 0
    // Gray 碼對應（ft8_lib）
    const raw = (a << 2) | (b << 1) | c
    const gray = [0, 1, 3, 2, 5, 6, 4, 7][raw] ?? 0
    symbols.push(gray)
  }
  return symbols
}

/** 將文字訊息編成 79 個 FT8 音調（自由文字通道；正式空中解碼需 WASM LDPC）。 */
export function encodeFt8Message(message: string): number[] {
  const payload = a91(message.trim() || 'CQ')
  const crc = crc12(payload)
  const bits91 = payload.slice()
  for (let i = 11; i >= 0; i -= 1) bits91.push(((crc >> i) & 1) === 1)
  const coded = ldpcEncode91(bits91)
  return buildFt8ToneSequence(bitsToSymbols(coded))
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

/**
 * 預留 FT8 解碼介面：掛載 ft8_lib WebAssembly 後在此做 Costas 同步與 LDPC。
 * 目前回傳空陣列，由呼叫端可注入 mock／WASM 實作。
 */
export async function decodeFt8Pcm(
  samples: Float32Array,
  _sampleRate: number = FT8_RX_SAMPLE_RATE,
): Promise<Ft8Decode[]> {
  void samples
  return []
}

/** 15 秒接收緩衝：以 12 kHz 累積 PCM，於週期 13.0s 觸發解碼。 */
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
  private analyser: AnalyserNode | null = null
  private raf = 0

  async start(inputDeviceId?: string): Promise<void> {
    await this.stop()
    const constraints: MediaStreamConstraints = {
      audio: inputDeviceId
        ? { deviceId: { exact: inputDeviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    }
    this.stream = await navigator.mediaDevices.getUserMedia(constraints)
    this.context = new AudioContext({ sampleRate: FT8_RX_SAMPLE_RATE })
    if (this.context.state === 'suspended') await this.context.resume()
    this.source = this.context.createMediaStreamSource(this.stream)
    this.analyser = this.context.createAnalyser()
    this.analyser.fftSize = 2048
    this.analyser.smoothingTimeConstant = 0.35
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
        void decodeFt8Pcm(pcm, FT8_RX_SAMPLE_RATE).then((decodes) => {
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
      if (!this.running || !this.analyser) return
      const bins = new Float32Array(this.analyser.frequencyBinCount)
      this.analyser.getFloatFrequencyData(bins)
      this.onSpectrum?.(bins)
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
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    if (this.context) {
      await this.context.close().catch(() => {})
      this.context = null
    }
    this.samples = []
  }

  getAnalyserSampleRate(): number {
    return this.context?.sampleRate ?? FT8_RX_SAMPLE_RATE
  }
}
