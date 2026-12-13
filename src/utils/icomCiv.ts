import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { BluetoothSerial, type BluetoothDevice as SppDevice } from '@e-is/capacitor-bluetooth-serial'
import { UsbCiv } from '../plugins/androidUsbRadio.ts'

/** IC-705 出廠 CI-V 地址。控制器地址固定為 E0。 */
export const DEFAULT_IC705_ADDRESS = 0xa4

/** IC-7300 出廠 CI-V 地址。 */
export const DEFAULT_IC7300_ADDRESS = 0x94

export const IC705_BAUD_RATES = [9600, 19200, 115200] as const

export type Ic705BaudRate = (typeof IC705_BAUD_RATES)[number]

export const DEFAULT_IC705_BAUD: Ic705BaudRate = 19200

/** FT8 等模式可關閉高頻 [CI-V]/[METER] console，避免洗版。 */
let civConsoleQuiet = false

export function setCivConsoleQuiet(quiet: boolean): void {
  civConsoleQuiet = quiet
}

export function isCivConsoleQuiet(): boolean {
  return civConsoleQuiet
}

function civLog(...args: unknown[]): void {
  if (civConsoleQuiet) return
  console.log(...args)
}

export type RadioModel = 'IC-705' | 'IC-7300'

export type TunerState = 'OFF' | 'ON' | 'TUNE'

export type RadioMode = 'LSB' | 'USB' | 'AM' | 'CW' | 'FM' | 'WFM' | 'DV'

export const ICOM_USB_VENDOR_ID = 0x0c26
export const IC705_USB_PRODUCT_ID = 0x0036
export const CP210X_USB_VENDOR_ID = 0x10c4
export const IC7300_USB_PRODUCT_ID = 0xea60

export type PreampLevel = 0 | 1 | 2

export type AgcSpeed = 'FAST' | 'MID' | 'SLOW'

export type Duplex = 'SIMPLEX' | 'DUP-' | 'DUP+'

export type FilterSlot = 1 | 2 | 3

export type MeterReading = { raw: number }

export type CivTransport = 'web-serial' | 'bluetooth-spp' | 'usb-otg'

const CONTROLLER_ADDRESS = 0xe0
const PREAMBLE = [0xfe, 0xfe]
const END = 0xfd
const CMD_READ_FREQUENCY = 0x03
const CMD_READ_MODE = 0x04
const CMD_FREQUENCY = 0x05
const CMD_MODE = 0x06
const CMD_VFO = 0x07
const CMD_SPLIT = 0x0f
const CMD_ATTENUATOR = 0x11
const CMD_LEVEL = 0x14
const CMD_METER = 0x15
const CMD_FUNCTION = 0x16
const CMD_CW = 0x17
const CMD_MEMORY = 0x1a
const CMD_TONE = 0x1b
const CMD_RIT = 0x21
const CMD_PTT = 0x1c
const SUB_DATA_MODE = 0x06
const SUB_S_METER = 0x02
const SUB_PO = 0x11
const SUB_SWR = 0x12
const SUB_ALC = 0x13
const SUB_AF = 0x01
const SUB_RF_GAIN = 0x02
const SUB_SQUELCH = 0x03
const SUB_RF_POWER = 0x0a
const SUB_PTT = 0x00
const SUB_TUNER = 0x01
const FREQUENCY_DEADBAND_HZ = 10
const TUNER_BYTE: Record<TunerState, number> = { OFF: 0x00, ON: 0x01, TUNE: 0x02 }
const FREQUENCY_MIN_INTERVAL_MS = 500
const READ_TIMEOUT_MS = 800

const MODE_BYTE: Record<RadioMode, number> = {
  LSB: 0x00,
  USB: 0x01,
  AM: 0x02,
  CW: 0x03,
  FM: 0x05,
  WFM: 0x06,
  DV: 0x17,
}

export type FrequencySend = { status: 'sent'; hz: number } | { status: 'unchanged' } | { status: 'throttled'; retryInMs: number }

export type CivSession = {
  label: string
  transport: CivTransport
  baudRate: number | null
  civAddress: number
  setFrequency(hz: number, options?: { immediate?: boolean }): Promise<FrequencySend>
  setMode(mode: RadioMode): Promise<void>
  readFrequency(): Promise<number>
  readMode(): Promise<RadioMode>
  readSMeter(): Promise<number>
  readSwr(): Promise<number>
  readPoMeter(): Promise<MeterReading>
  readAlcMeter(): Promise<MeterReading>
  setRitEnabled(on: boolean): Promise<void>
  setRitOffset(hz: number): Promise<void>
  setFilter(modeByte: number, filter: FilterSlot): Promise<void>
  setAgc(speed: AgcSpeed): Promise<void>
  setDuplex(dir: Duplex): Promise<void>
  setToneEnabled(on: boolean): Promise<void>
  setToneFreq(hz10: number): Promise<void>
  sendCwMessage(text: string): Promise<void>
  setAfGain(percent: number): Promise<void>
  setRfGain(percent: number): Promise<void>
  setSquelch(percent: number): Promise<void>
  setRfPower(percent: number): Promise<void>
  setPreamp(level: PreampLevel): Promise<void>
  setTuner(state: TunerState): Promise<void>
  setDataMode(enabled: boolean, filter?: FilterSlot): Promise<void>
  setFt8Preset(freqHz: number): Promise<void>
  setAttenuator(on: boolean): Promise<void>
  setNb(on: boolean): Promise<void>
  setNr(on: boolean): Promise<void>
  selectVfo(vfo: 'A' | 'B'): Promise<void>
  swapVfo(): Promise<void>
  setSplit(on: boolean): Promise<void>
  setPtt(tx: boolean): Promise<void>
  pushRx(bytes: ArrayLike<number>): void
  cancelRx(): void
  close(): Promise<void>
}

export function civTransport(): CivTransport | 'none' {
  if (Capacitor.isNativePlatform()) return 'bluetooth-spp'
  return typeof navigator !== 'undefined' && 'serial' in navigator ? 'web-serial' : 'none'
}

export function civAvailable(): boolean {
  return civTransport() !== 'none'
}

export function isIc705BaudRate(value: number): value is Ic705BaudRate {
  return (IC705_BAUD_RATES as readonly number[]).includes(value)
}

/** `A4`、`a4`、`0xA4` 都接受。超出 00–FF 則回傳 null。 */
export function parseCivAddress(text: string): number | null {
  const trimmed = text.trim().replace(/^0x/i, '')
  if (!/^[0-9a-fA-F]{1,2}$/.test(trimmed)) return null
  return Number.parseInt(trimmed, 16)
}

/**
 * 5-byte little-endian BCD。
 * 14.074000 MHz（14074000 Hz）得到 `[0x00, 0x40, 0x07, 0x14, 0x00]`。
 */
export function frequencyToBcd(hz: number): number[] {
  const rounded = Math.round(hz)
  if (!Number.isFinite(rounded) || rounded < 0 || rounded > 9_999_999_999) throw new Error('頻率超出 CI-V 範圍')
  const digits = rounded.toString().padStart(10, '0')
  const bytes: number[] = []
  for (let index = 8; index >= 0; index -= 2) {
    const high = Number(digits[index])
    const low = Number(digits[index + 1])
    bytes.push((high << 4) | low)
  }
  return bytes
}

export function buildSetFrequencyFrame(civAddress: number, hz: number): number[] {
  return [...PREAMBLE, assertAddress(civAddress), CONTROLLER_ADDRESS, CMD_FREQUENCY, ...frequencyToBcd(hz), END]
}

export function radioModeByte(mode: RadioMode): number {
  return MODE_BYTE[mode]
}

export function buildSetModeFrame(civAddress: number, mode: RadioMode): number[] {
  return [...PREAMBLE, assertAddress(civAddress), CONTROLLER_ADDRESS, CMD_MODE, MODE_BYTE[mode], END]
}

export function buildReadFrequencyFrame(civAddress: number): number[] {
  return [...PREAMBLE, assertAddress(civAddress), CONTROLLER_ADDRESS, CMD_READ_FREQUENCY, END]
}

export function buildReadModeFrame(civAddress: number): number[] {
  return [...PREAMBLE, assertAddress(civAddress), CONTROLLER_ADDRESS, CMD_READ_MODE, END]
}

/** 2-byte little-endian BCD，範圍 0000–0255。255 得到 `[0x55, 0x02]`。 */
export function levelToBcd(value: number): number[] {
  const clamped = Math.max(0, Math.min(255, Math.round(value)))
  const digits = clamped.toString().padStart(4, '0')
  const bytes: number[] = []
  for (let index = 2; index >= 0; index -= 2) {
    bytes.push((Number(digits[index]) << 4) | Number(digits[index + 1]))
  }
  return bytes
}

export function bcdToLevel(bytes: ArrayLike<number>): number {
  if (bytes.length < 2) throw new Error('電平回覆格式不對')
  let digits = ''
  for (let index = 1; index >= 0; index -= 1) {
    const byte = bytes[index] ?? 0
    const high = (byte >> 4) & 0xf
    const low = byte & 0xf
    if (high > 9 || low > 9) throw new Error('電平回覆格式不對')
    digits += high.toString()
    digits += low.toString()
  }
  return Number(digits)
}

/** 0–100% 對應 CI-V 電平 0–255。 */
export function percentToLevel(percent: number): number {
  if (!Number.isFinite(percent)) throw new Error('電平必須是 0–100')
  const clamped = Math.min(100, Math.max(0, percent))
  return Math.round((clamped / 100) * 255)
}

/** 0–120 為 S0–S9，121–241 為 S9+10dB 至 S9+60dB。 */
export function sMeterLabel(raw: number): string {
  const value = Math.max(0, Math.min(255, Math.round(raw)))
  if (value <= 120) return `S${Math.round((value * 9) / 120)}`
  const db = Math.round(((Math.min(value, 241) - 121) / 120) * 50) + 10
  return `S9+${Math.max(10, Math.min(60, db))}`
}

/**
 * CI-V SWR 錶的校準點：0→1.0、48→1.5、80→2.0、120→3.0。
 * 超過 120 沿最後一段斜率外推。
 */
export function swrFromMeter(raw: number): number {
  const anchors: readonly [number, number][] = [
    [0, 1],
    [48, 1.5],
    [80, 2],
    [120, 3],
  ]
  const value = Math.max(0, Math.min(255, raw))
  if (value >= 120) {
    const swr = 3 + (value - 120) * ((3 - 2) / (120 - 80))
    return Math.round(Math.min(swr, 99) * 100) / 100
  }
  for (let index = 1; index < anchors.length; index += 1) {
    const left = anchors[index - 1]
    const right = anchors[index]
    if (!left || !right || value > right[0]) continue
    const swr = left[1] + ((value - left[0]) / (right[0] - left[0])) * (right[1] - left[1])
    return Math.round(swr * 100) / 100
  }
  return 1
}

function civFrame(civAddress: number, payload: readonly number[]): number[] {
  return [...PREAMBLE, assertAddress(civAddress), CONTROLLER_ADDRESS, ...payload, END]
}

/** RIT 偏移：低位 BCD、高位 BCD、00 正 / 01 負。範圍 -9999 至 +9999 Hz。 */
function ritOffsetBytes(hz: number): number[] {
  if (!Number.isFinite(hz)) throw new Error('RIT 超出 -9999 至 +9999 Hz')
  const rounded = Math.round(hz)
  if (rounded < -9999 || rounded > 9999) throw new Error('RIT 超出 -9999 至 +9999 Hz')
  const digits = Math.abs(rounded).toString().padStart(4, '0')
  const low = (Number(digits[2]) << 4) | Number(digits[3])
  const high = (Number(digits[0]) << 4) | Number(digits[1])
  return [low, high, rounded < 0 ? 0x01 : 0x00]
}

/** 亞音頻以 0.1 Hz 為單位，885 代表 88.5 Hz，編成 `00 08 85`。 */
function toneFreqBytes(hz10: number): number[] {
  if (!Number.isInteger(hz10) || hz10 < 0 || hz10 > 999999) throw new Error('亞音頻超出範圍')
  const digits = hz10.toString().padStart(6, '0')
  return [0, 2, 4].map((index) => (Number(digits[index]) << 4) | Number(digits[index + 1]))
}

const AGC_BYTE: Record<AgcSpeed, number> = { FAST: 0x01, MID: 0x02, SLOW: 0x03 }

const DUPLEX_BYTE: Record<Duplex, number> = { SIMPLEX: 0x10, 'DUP-': 0x11, 'DUP+': 0x12 }

/**
 * 儀錶回覆 `FE FE E0 [civAddr] 15 [sub] [bcdHi] [bcdLo] FD`。
 * transact 回傳的 data 是 frame[5] 起算，所以 data[1] 是 frame[6]、data[2] 是 frame[7]。
 * `00 96` 為 96。結果收成 0–255 整數。
 */
function meterRaw(data: number[]): number {
  const frame6 = data[1]
  const frame7 = data[2]
  if (frame6 == null || frame7 == null) throw new Error('電台沒有回應')
  const raw = ((frame6 >> 4) * 1000) + ((frame6 & 0x0f) * 100) + ((frame7 >> 4) * 10) + (frame7 & 0x0f)
  return Math.max(0, Math.min(255, raw))
}

/** 5-byte little-endian BCD 還原成 Hz。 */
export function bcdToFrequency(bytes: ArrayLike<number>): number {
  if (bytes.length < 5) throw new Error('頻率回覆格式不對')
  let digits = ''
  for (let index = 4; index >= 0; index -= 1) {
    const byte = bytes[index] ?? 0
    digits += ((byte >> 4) & 0xf).toString()
    digits += (byte & 0xf).toString()
  }
  return Number(digits)
}

export function modeFromByte(byte: number): RadioMode {
  const found = (Object.entries(MODE_BYTE) as [RadioMode, number][]).find(([, value]) => value === byte)
  if (!found) throw new Error(`不認識的模式碼 ${byte.toString(16).toUpperCase()}`)
  return found[0]
}

export function isCivSelectionCancelled(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'AbortError')
}

export async function openIc705(options: {
  baudRate: number
  civAddress: number
  onDisconnect?: (message: string) => void
  link?: 'web' | 'bluetooth' | 'usb'
  portIndex?: number
}): Promise<CivSession> {
  assertAddress(options.civAddress)
  if (options.link === 'usb') return openUsb(options)
  if (options.link === 'bluetooth' || (options.link == null && Capacitor.isNativePlatform())) return openBluetooth(options)
  return openWebSerial(options)
}

async function openWebSerial(options: {
  baudRate: number
  civAddress: number
  onDisconnect?: (message: string) => void
}): Promise<CivSession> {
  if (!civAvailable()) throw new Error('這個瀏覽器沒有 Web Serial')
  // 同時允許 Icom 原生 USB（IC-705）與 Silicon Labs CP210x（IC-7300）。
  const port = await navigator.serial.requestPort({
    filters: [
      { usbVendorId: ICOM_USB_VENDOR_ID },
      { usbVendorId: CP210X_USB_VENDOR_ID },
    ],
  })
  await port.open({ baudRate: options.baudRate, dataBits: 8, stopBits: 1, parity: 'none' })
  try {
    await port.setSignals({ dataTerminalReady: true, requestToSend: true })
  } catch {
    // 部分藍牙虛擬串口不提供 DTR/RTS。訊號失敗時仍保持連線。
  }
  const maybeWriter = port.writable?.getWriter()
  if (!maybeWriter) {
    await settle(() => port.close())
    throw new Error('無法寫入串口')
  }
  const writer = maybeWriter
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  let settled = false
  let remoteNotified = false
  let clearPending = () => {}
  let closeSession: () => Promise<void> = () => shutdown('local', '')

  const drop = (message: string) => {
    if (remoteNotified) return
    remoteNotified = true
    void shutdown('remote', message)
  }

  const onPortDisconnect = () => drop('電台串口已中斷')
  port.addEventListener('disconnect', onPortDisconnect)

  const unload = () => {
    void closeSession()
  }
  window.addEventListener('beforeunload', unload)

  async function stopReadLoop(): Promise<void> {
    const current = reader
    reader = null
    if (!current) return
    try {
      await current.cancel()
    } catch {
      // 讀取可能已經結束。
    }
    try {
      current.releaseLock()
    } catch {
      // cancel 之後鎖可能已經放開。
    }
  }

  async function shutdown(reason: 'local' | 'remote', message: string): Promise<void> {
    if (settled) return
    settled = true
    window.removeEventListener('beforeunload', unload)
    port.removeEventListener('disconnect', onPortDisconnect)
    await stopReadLoop()
    clearPending()
    await settle(() => writer.close())
    settleSync(() => writer.releaseLock())
    await settle(() => port.close())
    if (reason === 'remote') options.onDisconnect?.(message)
  }

  const session = bindSession(options, 'web-serial', portLabel(port), options.baudRate, async (bytes) => {
    if (settled) throw new Error('電台串口已關閉')
    await writer.write(Uint8Array.from(bytes))
  }, async () => {
    await shutdown('local', '')
  })
  clearPending = session.discardPending
  closeSession = () => session.close()

  const startReadLoop = () => {
    if (settled || reader) return
    if (!port.readable) throw new Error('無法讀取串口')
    let active: ReadableStreamDefaultReader<Uint8Array>
    try {
      active = port.readable.getReader()
    } catch (error) {
      throw new Error(`無法讀取串口：${errorText(error)}`)
    }
    reader = active
    void (async () => {
      try {
        while (!settled) {
          const { value, done } = await active.read()
          if (value && value.byteLength > 0) session.pushRx(value)
          if (done) {
            if (!settled) drop('電台串口已中斷')
            break
          }
        }
      } catch (error) {
        if (!settled) drop(`電台讀取中斷：${errorText(error)}`)
      }
    })()
  }

  try {
    startReadLoop()
  } catch (error) {
    await shutdown('local', '')
    throw error
  }
  return session
}

async function openUsb(options: {
  baudRate: number
  civAddress: number
  onDisconnect?: (message: string) => void
  portIndex?: number
}): Promise<CivSession> {
  if (!Capacitor.isNativePlatform()) throw new Error('USB OTG 只在 Android App 提供')
  const portIndex = options.portIndex === 1 ? 1 : 0
  let settled = false
  let remoteNotified = false
  let clearPending = () => {}
  let dataHandle: PluginListenerHandle | null = null
  let disconnectHandle: PluginListenerHandle | null = null
  let closeSession: () => Promise<void> = () => shutdown('local', '')

  const drop = (message: string) => {
    if (remoteNotified) return
    remoteNotified = true
    void closeSession().finally(() => {
      options.onDisconnect?.(message)
    })
  }

  const unload = () => {
    void closeSession()
  }
  window.addEventListener('beforeunload', unload)

  async function shutdown(reason: 'local' | 'remote', message: string): Promise<void> {
    if (settled) return
    settled = true
    window.removeEventListener('beforeunload', unload)
    await settle(async () => {
      await dataHandle?.remove()
    })
    await settle(async () => {
      await disconnectHandle?.remove()
    })
    dataHandle = null
    disconnectHandle = null
    clearPending()
    await settle(() => UsbCiv.disconnect())
    if (reason === 'remote') options.onDisconnect?.(message)
  }

  const session = bindSession(options, 'usb-otg', `USB OTG · Port ${portIndex}`, options.baudRate, async (bytes) => {
    if (settled) throw new Error('USB 電台已斷開')
    await UsbCiv.write({ hex: bytesToHex(bytes) })
  }, async () => {
    await shutdown('local', '')
  })
  clearPending = session.discardPending
  closeSession = () => session.close()
  try {
    dataHandle = await UsbCiv.addListener('usbData', (event) => {
      if (settled || !event.hex) return
      session.pushRx(hexToBytes(event.hex))
    })
    disconnectHandle = await UsbCiv.addListener('usbDisconnected', (event) => {
      drop(event.message || 'USB 裝置已拔除')
    })
    const opened = await UsbCiv.connect({ portIndex, baudRate: options.baudRate })
    session.label = `USB OTG · Port ${opened.portIndex}`
  } catch (error) {
    await shutdown('local', '')
    throw error
  }
  return session
}

function bytesToHex(bytes: ArrayLike<number>): string {
  let hex = ''
  for (let index = 0; index < bytes.length; index += 1) {
    hex += (bytes[index] & 0xff).toString(16).padStart(2, '0')
  }
  return hex
}

function hexToBytes(hex: string): number[] {
  const clean = hex.replace(/\s+/g, '')
  const bytes: number[] = []
  for (let index = 0; index + 1 < clean.length; index += 2) {
    bytes.push(Number.parseInt(clean.slice(index, index + 2), 16))
  }
  return bytes
}

async function openBluetooth(options: {
  baudRate: number
  civAddress: number
  onDisconnect?: (message: string) => void
}): Promise<CivSession> {
  const state = await BluetoothSerial.enable()
  if (!state.enabled) throw new Error('無法開啟藍牙')
  const choice = await requestRadioChoice(async () => {
    const result = await BluetoothSerial.scan()
    return uniqueDevices(result.devices ?? [])
  })
  await connectSpp(choice.address)
  return startBluetoothSession(choice, options)
}

async function connectSpp(address: string): Promise<void> {
  try {
    await BluetoothSerial.connect({ address })
  } catch (error) {
    const secureMessage = errorText(error)
    await settle(() => BluetoothSerial.disconnect({ address }))
    try {
      await BluetoothSerial.connectInsecure({ address })
    } catch (insecureError) {
      throw new Error(`安全連線失敗：${secureMessage}；非加密連線失敗：${errorText(insecureError)}`)
    }
  }
}

function startBluetoothSession(
  choice: SppChoice,
  options: {
    baudRate: number
    civAddress: number
    onDisconnect?: (message: string) => void
  },
): CivSession {
  const address = choice.address
  let acceptRx: (bytes: ArrayLike<number>) => void = () => {}
  let settled = false
  let remoteNotified = false
  let closeSession: () => Promise<void> = () => shutdown('local', '')

  const drop = (message: string) => {
    if (remoteNotified) return
    remoteNotified = true
    void shutdown('remote', message)
  }

  const drain = window.setInterval(() => {
    if (settled) return
    void BluetoothSerial.read({ address })
      .then((result) => {
        if (settled || !result.value) return
        const bytes = textToBytes(result.value)
        if (bytes.length > 0) acceptRx(bytes)
      })
      .catch((error: unknown) => {
        if (settled) return
        const message = errorText(error)
        if (/not connected|no connection/i.test(message)) drop(`藍牙電台已中斷：${message}`)
      })
  }, 250)

  const unload = () => {
    void closeSession()
  }
  window.addEventListener('beforeunload', unload)

  async function shutdown(reason: 'local' | 'remote', message: string): Promise<void> {
    if (settled) return
    settled = true
    window.clearInterval(drain)
    window.removeEventListener('beforeunload', unload)
    await settle(() => BluetoothSerial.disconnect({ address }))
    if (reason === 'remote') options.onDisconnect?.(message)
  }

  const label = choice.name ? `${choice.name} ${choice.address}` : choice.address
  const session = bindSession(options, 'bluetooth-spp', label, null, async (bytes) => {
    if (settled) throw new Error('藍牙電台已斷開')
    await BluetoothSerial.write({ address, value: bytes })
  }, async () => {
    session.cancelRx()
    await shutdown('local', '')
  })
  closeSession = () => session.close()
  acceptRx = (bytes) => session.pushRx(bytes)
  return session
}

function bindSession(
  options: { civAddress: number },
  transport: CivTransport,
  label: string,
  baudRate: number | null,
  writeBytes: (bytes: number[]) => Promise<void>,
  closeTransport: () => Promise<void>,
): CivSession & { discardPending: () => void } {
  const bus = createReplyBus(options.civAddress)
  let chain = Promise.resolve()
  let closed = false
  let lastHz: number | null = null
  let lastAt = 0

  // 需要回覆的讀取共用這條佇列：上一則收到回覆或逾時後才送出下一則。
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(() => {
      if (closed) throw new Error('電台連線已關閉')
      return task()
    }, () => {
      if (closed) throw new Error('電台連線已關閉')
      return task()
    })
    chain = run.then(() => undefined, () => undefined)
    return run
  }

  const discardPending = () => {
    closed = true
    chain = Promise.resolve()
    bus.interrupt('電台連線已關閉')
  }

  const send = async (bytes: number[]) => {
    civLog('[CI-V TX]', Array.from(bytes).map((byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(' '))
    await writeBytes(bytes)
  }

  const command = (payload: number[]) => enqueue(() => send(civFrame(options.civAddress, payload)))

  const readMeter = (subcommand: number) => enqueue(async () => {
    const data = await transact(
      { command: CMD_METER, subcommand, minData: 3 },
      civFrame(options.civAddress, [CMD_METER, subcommand]),
    )
    return meterRaw(data)
  })

  const transact = async (expect: ReplyExpect, frame: number[]): Promise<number[]> => {
    const pending = bus.wait(expect)
    try {
      await send(frame)
    } catch (error) {
      bus.cancel(expect.command)
      throw error
    }
    return pending
  }

  return {
    label,
    transport,
    baudRate,
    civAddress: options.civAddress,
    pushRx(bytes) {
      bus.push(bytes)
    },
    cancelRx() {
      bus.cancel()
    },
    discardPending,
    async setFrequency(hz, tune): Promise<FrequencySend> {
      if (!Number.isFinite(hz) || hz <= 0) return { status: 'unchanged' }
      const rounded = Math.round(hz)
      const immediate = tune?.immediate === true
      const now = performance.now()
      if (!immediate && lastHz != null && Math.abs(rounded - lastHz) < FREQUENCY_DEADBAND_HZ) return { status: 'unchanged' }
      const elapsed = now - lastAt
      if (!immediate && lastHz != null && elapsed < FREQUENCY_MIN_INTERVAL_MS) {
        return { status: 'throttled', retryInMs: Math.ceil(FREQUENCY_MIN_INTERVAL_MS - elapsed) }
      }
      await enqueue(() => send(buildSetFrequencyFrame(options.civAddress, rounded)))
      lastHz = rounded
      lastAt = performance.now()
      return { status: 'sent', hz: rounded }
    },
    setMode(mode) {
      return enqueue(() => send(buildSetModeFrame(options.civAddress, mode)))
    },
    readFrequency() {
      return enqueue(async () => {
        const data = await transact({ command: CMD_READ_FREQUENCY, minData: 5 }, buildReadFrequencyFrame(options.civAddress))
        return bcdToFrequency(data)
      })
    },
    readMode() {
      return enqueue(async () => {
        const data = await transact({ command: CMD_READ_MODE, minData: 1 }, buildReadModeFrame(options.civAddress))
        const byte = data[0]
        if (byte == null) throw new Error('模式回覆格式不對')
        return modeFromByte(byte)
      })
    },
    readSMeter() {
      return enqueue(async () => {
        const data = await transact(
          { command: CMD_METER, subcommand: SUB_S_METER, minData: 3 },
          civFrame(options.civAddress, [CMD_METER, SUB_S_METER]),
        )
        const raw = meterRaw(data)
        civLog('[METER] S raw =', raw)
        return raw
      })
    },
    readSwr() {
      return enqueue(async () => {
        const data = await transact(
          { command: CMD_METER, subcommand: SUB_SWR, minData: 3 },
          civFrame(options.civAddress, [CMD_METER, SUB_SWR]),
        )
        const raw = meterRaw(data)
        civLog('[METER] SWR raw =', raw)
        return raw
      })
    },
    readPoMeter() {
      return readMeter(SUB_PO).then((raw) => ({ raw }))
    },
    readAlcMeter() {
      return readMeter(SUB_ALC).then((raw) => ({ raw }))
    },
    setRitEnabled(on) {
      return command([CMD_RIT, 0x01, on ? 0x01 : 0x00])
    },
    setRitOffset(hz) {
      return command([CMD_RIT, 0x00, ...ritOffsetBytes(hz)])
    },
    setFilter(modeByte, filter) {
      if (!Number.isInteger(modeByte) || modeByte < 0 || modeByte > 255) throw new Error('模式代碼不對')
      if (filter !== 1 && filter !== 2 && filter !== 3) throw new Error('濾波器只能是 1、2 或 3')
      return command([CMD_MODE, modeByte, filter])
    },
    setAgc(speed) {
      const byte = AGC_BYTE[speed]
      if (byte == null) throw new Error('AGC 只能是 FAST、MID 或 SLOW')
      return command([CMD_FUNCTION, 0x12, byte])
    },
    setDuplex(dir) {
      const byte = DUPLEX_BYTE[dir]
      if (byte == null) throw new Error('差頻只能是單工、DUP- 或 DUP+')
      return command([CMD_SPLIT, byte])
    },
    setToneEnabled(on) {
      return command([CMD_FUNCTION, 0x42, on ? 0x01 : 0x00])
    },
    setToneFreq(hz10) {
      return command([CMD_TONE, 0x00, ...toneFreqBytes(hz10)])
    },
    sendCwMessage(text) {
      if (text === '') return command([CMD_CW])
      const clipped = Array.from(text).slice(0, 30).join('')
      const bytes = Array.from(clipped).map((char) => char.charCodeAt(0))
      if (bytes.some((code) => code < 0x20 || code > 0x7e)) throw new Error('發報內容只接受 ASCII')
      return command([CMD_CW, ...bytes])
    },
    setAfGain(percent) {
      return command([CMD_LEVEL, SUB_AF, ...levelToBcd(percentToLevel(percent))])
    },
    setRfGain(percent) {
      return command([CMD_LEVEL, SUB_RF_GAIN, ...levelToBcd(percentToLevel(percent))])
    },
    setSquelch(percent) {
      return command([CMD_LEVEL, SUB_SQUELCH, ...levelToBcd(percentToLevel(percent))])
    },
    setRfPower(percent) {
      return command([CMD_LEVEL, SUB_RF_POWER, ...levelToBcd(percentToLevel(percent))])
    },
    setPreamp(level) {
      if (level !== 0 && level !== 1 && level !== 2) throw new Error('前級只能是 0、1 或 2')
      return command([CMD_FUNCTION, 0x02, level])
    },
    setTuner(state) {
      const byte = TUNER_BYTE[state]
      if (byte == null) throw new Error('天調只能是 OFF、ON 或 TUNE')
      return command([CMD_PTT, SUB_TUNER, byte])
    },
    setDataMode(enabled, filter = 1) {
      if (enabled) {
        if (filter !== 1 && filter !== 2 && filter !== 3) throw new Error('DATA 濾波器只能是 1、2 或 3')
        return command([CMD_MEMORY, SUB_DATA_MODE, 0x01, filter])
      }
      return command([CMD_MEMORY, SUB_DATA_MODE, 0x00, 0x00])
    },
    async setFt8Preset(freqHz) {
      const result = await this.setFrequency(freqHz, { immediate: true })
      if (result.status === 'unchanged') throw new Error('頻率超出可設定範圍')
      // USB + FIL1（06 01 01），再開 DATA 進入 USB-D。
      await this.setFilter(MODE_BYTE.USB, 1)
      await this.setDataMode(true, 1)
      await this.setNb(false)
      await this.setNr(false)
      await this.setPreamp(0)
      await this.setAttenuator(false)
    },
    setAttenuator(on) {
      return command([CMD_ATTENUATOR, on ? 0x20 : 0x00])
    },
    setNb(on) {
      return command([CMD_FUNCTION, 0x22, on ? 0x01 : 0x00])
    },
    setNr(on) {
      return command([CMD_FUNCTION, 0x40, on ? 0x01 : 0x00])
    },
    selectVfo(vfo) {
      return command([CMD_VFO, vfo === 'A' ? 0x00 : 0x01])
    },
    swapVfo() {
      return command([CMD_VFO, 0xb0])
    },
    setSplit(on) {
      return command([CMD_SPLIT, on ? 0x01 : 0x00])
    },
    setPtt(tx) {
      // 停止發射不等待進行中的讀取逾時，避免電台在放手後繼續 TX。
      if (!tx) bus.interrupt('發射停止，已中斷讀取')
      return enqueue(() => send(civFrame(options.civAddress, [CMD_PTT, SUB_PTT, tx ? 0x01 : 0x00])))
    },
    async close() {
      bus.interrupt('電台連線已關閉')
      try {
        await enqueue(() => send(civFrame(options.civAddress, [CMD_PTT, SUB_PTT, 0x00])))
      } catch {
        // 斷線時仍會嘗試放下 PTT；送不出去也不再擋關閉。
      }
      await closeTransport()
    },
  }
}

type ReplyExpect = { command: number; subcommand?: number; minData?: number }

type PendingMatcher = {
  command: number
  subcommand: number | null
  minData: number
  resolve: (data: number[]) => void
  reject: (error: Error) => void
}

function createReplyBus(civAddress: number) {
  const rxBuffer: number[] = []
  let pendingMatcher: PendingMatcher | null = null
  let timer = 0

  const fail = (command: number, error: Error) => {
    if (!pendingMatcher || pendingMatcher.command !== command) return
    window.clearTimeout(timer)
    const current = pendingMatcher
    pendingMatcher = null
    current.reject(error)
  }

  const radioAddress = civAddress & 0xff
  const matches = (frame: number[], current: PendingMatcher): boolean => {
    if (frame[0] !== 0xfe || frame[1] !== 0xfe || frame[frame.length - 1] !== END) return false
    const to = frame[2] & 0xff
    const from = frame[3] & 0xff
    if (to === radioAddress && from === CONTROLLER_ADDRESS) return false
    if (current.subcommand != null) {
      return frame.length >= 9 && to === CONTROLLER_ADDRESS && from === radioAddress && (frame[4] & 0xff) === CMD_METER && (frame[5] & 0xff) === current.subcommand
    }
    if (frame.length < 6 || to !== CONTROLLER_ADDRESS || from !== radioAddress || (frame[4] & 0xff) !== current.command) return false
    return frame.slice(5, -1).length >= current.minData
  }

  const dispatch = (frame: number[]) => {
    civLog('[CI-V RX]', frame.map((byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(' '))
    if (!pendingMatcher || !matches(frame, pendingMatcher)) return
    window.clearTimeout(timer)
    const current = pendingMatcher
    pendingMatcher = null
    current.resolve(frame.slice(5, -1))
  }

  const pump = () => {
    for (;;) {
      const start = preambleIndex(rxBuffer)
      if (start < 0) {
        if (rxBuffer.length > 0 && rxBuffer[rxBuffer.length - 1] === 0xfe) {
          rxBuffer.splice(0, rxBuffer.length - 1)
        } else {
          rxBuffer.length = 0
        }
        return
      }
      if (start > 0) rxBuffer.splice(0, start)
      const end = rxBuffer.indexOf(END, 2)
      if (end < 0) return
      const frame = rxBuffer.slice(0, end + 1)
      rxBuffer.splice(0, end + 1)
      dispatch(frame)
    }
  }

  return {
    push(bytes: ArrayLike<number>) {
      if (bytes.length === 0) return
      for (let index = 0; index < bytes.length; index += 1) rxBuffer.push(bytes[index] & 0xff)
      pump()
    },
    wait(expect: ReplyExpect): Promise<number[]> {
      if (pendingMatcher) fail(pendingMatcher.command, new Error('上一則 CI-V 讀取尚未完成'))
      return new Promise((resolve, reject) => {
        pendingMatcher = {
          command: expect.command,
          subcommand: expect.subcommand ?? null,
          minData: expect.minData ?? 0,
          resolve,
          reject,
        }
        timer = window.setTimeout(() => fail(expect.command, new Error('電台沒有回應')), READ_TIMEOUT_MS)
        pump()
      })
    },
    cancel(command?: number) {
      if (command == null) {
        if (pendingMatcher) fail(pendingMatcher.command, new Error('電台連線已關閉'))
        rxBuffer.length = 0
        return
      }
      fail(command, new Error('CI-V 指令沒有送出'))
    },
    interrupt(message: string) {
      rxBuffer.length = 0
      if (pendingMatcher) fail(pendingMatcher.command, new Error(message))
    },
  }
}

function preambleIndex(buffer: number[]): number {
  for (let index = 0; index < buffer.length - 1; index += 1) {
    if (buffer[index] === 0xfe && buffer[index + 1] === 0xfe) return index
  }
  return -1
}

function textToBytes(text: string): number[] {
  const bytes: number[] = []
  for (const char of text) {
    const code = char.charCodeAt(0)
    if (code <= 0xff) bytes.push(code)
  }
  return bytes
}

function assertAddress(address: number): number {
  if (!Number.isInteger(address) || address < 0 || address > 0xff) throw new Error('CI-V 地址必須是 00–FF')
  return address
}

function portLabel(port: SerialPort): string {
  const info = port.getInfo()
  if (info.bluetoothServiceClassId != null) return '藍牙串口'
  if (info.usbVendorId != null) {
    const vendor = info.usbVendorId.toString(16).padStart(4, '0')
    const product = (info.usbProductId ?? 0).toString(16).padStart(4, '0')
    return `USB ${vendor}:${product}`
  }
  return '串口'
}

type SppChoice = { name: string; address: string }

function uniqueDevices(devices: SppDevice[]): SppChoice[] {
  const seen = new Set<string>()
  const choices: SppChoice[] = []
  for (const device of devices) {
    const address = device.address?.trim()
    if (!address || seen.has(address)) continue
    seen.add(address)
    choices.push({ name: device.name?.trim() ?? '', address })
  }
  choices.sort((left, right) => (left.name || left.address).localeCompare(right.name || right.address, 'zh-Hant'))
  return choices
}

function requestRadioChoice(load: () => Promise<SppChoice[]>): Promise<SppChoice> {
  return new Promise((resolve, reject) => {
    let settled = false
    const overlay = document.createElement('div')
    overlay.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm'
    const dialog = document.createElement('div')
    dialog.className = 'flex max-h-[80vh] w-full max-w-md flex-col rounded-md border border-radar-line bg-radar-panel p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]'
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-labelledby', 'civ-dialog-title')
    dialog.dataset.testid = 'civ-picker'
    dialog.tabIndex = -1

    const title = document.createElement('h2')
    title.id = 'civ-dialog-title'
    title.className = 'text-base font-semibold text-radar-ink'
    title.textContent = '選擇藍牙電台 (IC-705)'
    const hint = document.createElement('p')
    hint.className = 'mt-1 text-[11px] leading-4 text-radar-dim'
    hint.textContent = '正在搜尋附近的藍牙裝置…'
    const list = document.createElement('div')
    list.className = 'mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'mt-3 min-h-9 w-full rounded-md border border-radar-edge bg-radar-surface px-2.5 py-1.5 text-xs font-medium text-radar-label'
    cancel.textContent = '取消'

    const finish = (action: () => void) => {
      if (settled) return
      settled = true
      window.removeEventListener('keydown', onKey)
      overlay.remove()
      action()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish(() => reject(new DOMException('已取消選擇藍牙電台', 'NotFoundError')))
    }
    cancel.addEventListener('click', () => finish(() => reject(new DOMException('已取消選擇藍牙電台', 'NotFoundError'))))
    overlay.addEventListener('click', () => finish(() => reject(new DOMException('已取消選擇藍牙電台', 'NotFoundError'))))
    dialog.addEventListener('click', (event) => event.stopPropagation())

    dialog.append(title, hint, list, cancel)
    overlay.append(dialog)
    document.body.append(overlay)
    window.addEventListener('keydown', onKey)
    dialog.focus()

    void load()
      .then((devices) => {
        if (settled) return
        hint.textContent = devices.length === 0 ? '沒有找到可連線的藍牙裝置。請確認 IC-705 藍牙已開啟並可被搜尋。' : '點選 IC-705。已配對的電台若正在被搜尋到，也會出現在這裡。'
        for (const device of devices) {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'flex w-full min-h-11 flex-col items-start rounded-md border border-radar-line bg-radar-surface px-3 py-2 text-left hover:bg-radar-hover'
          button.dataset.testid = 'civ-device'
          const name = document.createElement('span')
          name.className = 'text-sm font-medium text-radar-ink'
          name.textContent = device.name || '未命名裝置'
          const mac = document.createElement('span')
          mac.className = 'font-mono text-[11px] text-radar-dim'
          mac.textContent = device.address
          button.append(name, mac)
          button.addEventListener('click', () => finish(() => resolve(device)))
          list.append(button)
        }
      })
      .catch((error: unknown) => {
        finish(() => reject(error instanceof Error ? error : new Error('藍牙搜尋失敗')))
      })
  })
}

async function settle(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch {
    // 關閉時鎖或連線可能已經釋放。
  }
}

function settleSync(action: () => void): void {
  try {
    action()
  } catch {
    // releaseLock 在 close 之後會拋出，後續步驟仍要繼續。
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '未知錯誤'
}
