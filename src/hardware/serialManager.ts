import { Capacitor } from '@capacitor/core'
import { BluetoothSerial, type BluetoothDevice as SppDevice } from '@e-is/capacitor-bluetooth-serial'
import { createLineBuffer, isAscii, toAsciiBytes } from './gs232b.ts'
import { serialOptions } from './portOptions.ts'

export type SerialTransport = 'web-serial' | 'bluetooth-spp'

export type SerialSession = {
  baudRate: number
  label: string
  dtrRts: 'set' | 'skipped'
  transport: SerialTransport
  write(text: string): Promise<void>
  close(): Promise<void>
}

type PortSession = {
  reader: { cancel(): Promise<void>; releaseLock(): void }
  writer: { close(): Promise<void>; releaseLock(): void }
  port: { close(): Promise<void> }
}

/**
 * macOS Bluetooth serial ports stay locked if a reader or writer is abandoned.
 * Cancel and close first, then release each lock, then close the port.
 * A step that fails because the lock was already released does not skip the rest.
 */
export async function releaseSerialPort(session: PortSession): Promise<void> {
  await settle(() => session.reader.cancel())
  await Promise.resolve()
  settleSync(() => session.reader.releaseLock())
  await settle(() => session.writer.close())
  settleSync(() => session.writer.releaseLock())
  await session.port.close()
}

export function serialTransport(): SerialTransport | 'none' {
  if (Capacitor.isNativePlatform()) return 'bluetooth-spp'
  return typeof navigator !== 'undefined' && 'serial' in navigator ? 'web-serial' : 'none'
}

export function serialAvailable(): boolean {
  return serialTransport() !== 'none'
}

export async function openSerialPort(options: {
  baudRate: number
  onRaw: (text: string) => void
  onLine: (line: string) => void
  onDisconnect: (message: string) => void
  onStatus?: (message: string) => void
}): Promise<SerialSession> {
  if (Capacitor.isNativePlatform()) return openBluetoothSpp(options)
  if (!serialAvailable()) throw new Error('這個瀏覽器沒有 Web Serial')
  const port = await navigator.serial.requestPort()
  await port.open(serialOptions(options.baudRate))
  let dtrRts: 'set' | 'skipped' = 'set'
  try {
    await port.setSignals({
      dataTerminalReady: true,
      requestToSend: true,
    })
  } catch (err) {
    dtrRts = 'skipped'
    console.warn('此串口驅動不支援 setSignals，已略過 DTR/RTS 設定:', err)
  }
  let reader: ReadableStreamDefaultReader<Uint8Array>
  let writer: WritableStreamDefaultWriter<Uint8Array>
  try {
    if (!port.readable || !port.writable) throw new Error('串口沒有可讀寫的資料流')
    reader = port.readable.getReader()
    writer = port.writable.getWriter()
  } catch (error) {
    await settle(() => port.close())
    throw error
  }
  const buffer = createLineBuffer()
  const decoder = new TextDecoder()
  let settled = false
  let remoteNotified = false
  const cleanup = () => {
    void shutdown('local', '')
  }
  activeCleanup = cleanup
  watchPageUnload()

  const drop = (message: string) => {
    if (remoteNotified) return
    remoteNotified = true
    void shutdown('remote', message)
  }

  const onDisconnect = (event: Event) => {
    if (event.target !== port) return
    drop('偵測到串口 disconnect，已釋放 reader、writer 並關閉串口')
  }
  navigator.serial.addEventListener('disconnect', onDisconnect)
  port.addEventListener('disconnect', onDisconnect)

  const readLoop = async () => {
    try {
      while (!settled) {
        const { value, done } = await reader.read()
        if (settled || done) break
        if (!value) continue
        const text = decoder.decode(value, { stream: true })
        if (text.length === 0) continue
        // Show the chunk immediately, even when it has no CR or LF yet.
        options.onRaw(text)
        for (const line of buffer.push(text)) options.onLine(line)
      }
    } catch (error) {
      if (!settled) drop(`串口讀取中斷：${errorText(error)}。已釋放連線`)
    }
  }
  void readLoop()

  async function shutdown(reason: 'local' | 'remote', message: string): Promise<void> {
    if (settled) return
    settled = true
    if (activeCleanup === cleanup) activeCleanup = null
    navigator.serial.removeEventListener('disconnect', onDisconnect)
    port.removeEventListener('disconnect', onDisconnect)
    try {
      await releaseSerialPort({ reader, writer, port })
    } finally {
      if (reason === 'remote') options.onDisconnect(message)
    }
  }

  return {
    baudRate: options.baudRate,
    label: portLabel(port),
    dtrRts,
    transport: 'web-serial',
    async write(text: string) {
      if (!isAscii(text)) throw new Error('GS-232B 只接受 ASCII')
      await writer.write(toAsciiBytes(text))
    },
    close() {
      return shutdown('local', '')
    },
  }
}

export function isPortSelectionCancelled(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'AbortError')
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

async function settle(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch {
    // The lock or port may already have been released by a disconnect.
  }
}

function settleSync(action: () => void): void {
  try {
    action()
  } catch {
    // releaseLock throws after a successful close. The next step still runs.
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '未知錯誤'
}

let activeCleanup: (() => void) | null = null
let unloadBound = false

/** Start the serial release sequence. Safe to call more than once. */
export function forceCleanup(): void {
  const cleanup = activeCleanup
  activeCleanup = null
  cleanup?.()
}

function watchPageUnload(): void {
  if (unloadBound || typeof window === 'undefined') return
  unloadBound = true
  window.addEventListener('beforeunload', () => {
    forceCleanup()
  })
}

const SPP_QUERY_MS = 1000

async function openBluetoothSpp(options: {
  baudRate: number
  onRaw: (text: string) => void
  onLine: (line: string) => void
  onDisconnect: (message: string) => void
  onStatus?: (message: string) => void
}): Promise<SerialSession> {
  const state = await BluetoothSerial.enable()
  if (!state.enabled) throw new Error('無法開啟藍牙')
  const choice = await requestBluetoothChoice(async () => {
    const result = await BluetoothSerial.scan()
    return uniqueSppDevices(result.devices ?? [])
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
      const insecureMessage = errorText(insecureError)
      throw new Error(`安全連線失敗：${secureMessage}；非加密連線失敗：${insecureMessage}`)
    }
  }
}

function startBluetoothSession(
  choice: SppChoice,
  options: {
    baudRate: number
    onRaw: (text: string) => void
    onLine: (line: string) => void
    onDisconnect: (message: string) => void
    onStatus?: (message: string) => void
  },
): SerialSession {
  const buffer = createLineBuffer()
  const address = choice.address
  let settled = false
  let remoteNotified = false
  let querying = false
  let readListener: { remove(): Promise<void> } | null = null

  const report = (message: string) => {
    options.onStatus?.(message)
  }

  const emit = (text: string) => {
    if (!text) return
    console.log('[SPP RX]', text)
    options.onRaw(text)
    for (const line of buffer.push(text)) if (line) options.onLine(line)
  }

  const drop = (message: string) => {
    if (remoteNotified) return
    remoteNotified = true
    void shutdown('remote', message)
  }

  const queryPosition = async () => {
    if (settled || querying) return
    querying = true
    try {
      await BluetoothSerial.write({ address, value: 'C2\r\n' })
      console.log('[SPP TX]', 'C2\\r\\n ok')
    } catch (error) {
      const message = `C2 查詢失敗：${errorText(error)}`
      console.log('[SPP TX]', message)
      report(message)
    } finally {
      querying = false
    }
  }

  const queryTimer = window.setInterval(() => {
    void queryPosition()
  }, SPP_QUERY_MS)

  const cleanup = () => {
    void shutdown('local', '')
  }
  activeCleanup = cleanup
  watchPageUnload()

  void (async () => {
    try {
      const listener = await BluetoothSerial.addListener('onRead', (result) => {
        if (!settled) emit(result.value ?? '')
      })
      if (settled) {
        await listener.remove()
        return
      }
      readListener = listener
      await BluetoothSerial.startNotifications({ address, delimiter: '\r' })
      await queryPosition()
    } catch (error) {
      drop(`藍牙通知失敗：${errorText(error)}`)
    }
  })()

  async function shutdown(reason: 'local' | 'remote', message: string): Promise<void> {
    if (settled) return
    settled = true
    window.clearInterval(queryTimer)
    if (activeCleanup === cleanup) activeCleanup = null
    await settle(() => readListener?.remove() ?? Promise.resolve())
    await settle(() => BluetoothSerial.stopNotifications({ address }))
    await settle(() => BluetoothSerial.disconnect({ address }))
    if (reason === 'remote') options.onDisconnect(message)
  }

  return {
    baudRate: options.baudRate,
    label: choice.name ? `${choice.name} ${choice.address}` : choice.address,
    dtrRts: 'skipped',
    transport: 'bluetooth-spp',
    async write(text: string) {
      if (!isAscii(text)) throw new Error('GS-232B 只接受 ASCII')
      const value = text === 'C2\r' ? 'C2\r\n' : text
      try {
        await BluetoothSerial.write({ address, value })
        console.log('[SPP TX]', value.replaceAll('\r', '\\r').replaceAll('\n', '\\n'), 'ok')
      } catch (error) {
        console.log('[SPP TX]', errorText(error))
        throw error instanceof Error ? error : new Error(errorText(error))
      }
    },
    close() {
      return shutdown('local', '')
    },
  }
}

type SppChoice = { name: string; address: string }

function uniqueSppDevices(devices: SppDevice[]): SppChoice[] {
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

function requestBluetoothChoice(load: () => Promise<SppChoice[]>): Promise<SppChoice> {
  return new Promise((resolve, reject) => {
    let settled = false
    const overlay = document.createElement('div')
    overlay.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm'
    const dialog = document.createElement('div')
    dialog.className = 'flex max-h-[80vh] w-full max-w-md flex-col rounded-md border border-radar-line bg-radar-panel p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]'
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-labelledby', 'spp-dialog-title')
    dialog.dataset.testid = 'spp-picker'
    dialog.tabIndex = -1

    const title = document.createElement('h2')
    title.id = 'spp-dialog-title'
    title.className = 'text-base font-semibold text-radar-ink'
    title.textContent = '選擇藍牙雲台 (SPP)'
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
      if (event.key === 'Escape') finish(() => reject(new DOMException('已取消選擇藍牙雲台', 'NotFoundError')))
    }
    cancel.addEventListener('click', () => finish(() => reject(new DOMException('已取消選擇藍牙雲台', 'NotFoundError'))))
    overlay.addEventListener('click', () => finish(() => reject(new DOMException('已取消選擇藍牙雲台', 'NotFoundError'))))
    dialog.addEventListener('click', (event) => event.stopPropagation())

    dialog.append(title, hint, list, cancel)
    overlay.append(dialog)
    document.body.append(overlay)
    window.addEventListener('keydown', onKey)
    dialog.focus()

    void load()
      .then((devices) => {
        if (settled) return
        hint.textContent = devices.length === 0 ? '沒有找到可連線的藍牙裝置。請確認 RC2500 已開啟並可被搜尋。' : '點選已搜尋到的 RC2500。'
        for (const device of devices) {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'flex w-full min-h-11 flex-col items-start rounded-md border border-radar-line bg-radar-surface px-3 py-2 text-left hover:bg-radar-hover'
          button.dataset.testid = 'spp-device'
          const name = document.createElement('span')
          name.className = 'text-sm font-medium text-radar-ink'
          name.textContent = device.name || '未命名裝置'
          const address = document.createElement('span')
          address.className = 'font-mono text-[11px] text-radar-dim'
          address.textContent = device.address
          button.append(name, address)
          button.addEventListener('click', () => finish(() => resolve(device)))
          list.append(button)
        }
      })
      .catch((error: unknown) => {
        finish(() => reject(error instanceof Error ? error : new Error('藍牙搜尋失敗')))
      })
  })
}
