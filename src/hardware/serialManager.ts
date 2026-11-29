import { createLineBuffer, isAscii, toAsciiBytes } from './gs232b.ts'
import { serialOptions } from './portOptions.ts'

export type SerialSession = {
  baudRate: number
  label: string
  dtrRts: 'set' | 'skipped'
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

export function serialAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

export async function openSerialPort(options: {
  baudRate: number
  onRaw: (text: string) => void
  onLine: (line: string) => void
  onDisconnect: (message: string) => void
}): Promise<SerialSession> {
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
