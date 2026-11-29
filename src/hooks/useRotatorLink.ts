import { useEffect, useRef, useState } from 'react'
import { appendCarriageReturn, appendLineEnding, encodeGoto, encodeJog, encodeQuery, encodeStop, isAscii, parsePositionLine, type LineEnding, type RotatorPose } from '../hardware/gs232b.ts'
import { GS232B_PORT_OPTIONS, isBaudRate, type BaudRate } from '../hardware/portOptions.ts'
import { forceCleanup, isPortSelectionCancelled, openSerialPort, serialAvailable, serialTransport, type SerialSession } from '../hardware/serialManager.ts'
import { RotatorSimulator } from '../hardware/simulator.ts'

export type LinkStatus = 'idle' | 'open' | 'simulator'

export type SerialLogEntry = {
  id: number
  at: Date
  direction: 'TX' | 'RX' | 'SYS'
  text: string
}

const LOG_LIMIT = 400
const SIM_TICK_MS = 50
const DEFAULT_POLL_MS = 500

export function useRotatorLink() {
  const [status, setStatus] = useState<LinkStatus>('idle')
  const [picking, setPicking] = useState(false)
  const [baudRate, setBaudRate] = useState<BaudRate>(GS232B_PORT_OPTIONS.baudRate)
  const [pollIntervalMs, setPollIntervalMs] = useState(DEFAULT_POLL_MS)
  const [position, setPosition] = useState<RotatorPose | null>(null)
  const [logs, setLogs] = useState<SerialLogEntry[]>([])
  const [fault, setFault] = useState<string | null>(null)
  const modeRef = useRef<LinkStatus>('idle')
  const pickingRef = useRef(false)
  const attemptRef = useRef(0)
  const sessionRef = useRef<SerialSession | null>(null)
  const simulatorRef = useRef<RotatorSimulator | null>(null)
  const logIdRef = useRef(1)
  const chainRef = useRef(Promise.resolve())
  const depthRef = useRef(0)
  const epochRef = useRef(0)

  const pushLog = (direction: SerialLogEntry['direction'], text: string) => {
    const entry = { id: logIdRef.current, at: new Date(), direction, text }
    logIdRef.current += 1
    setLogs((current) => {
      const next = [...current, entry]
      return next.length > LOG_LIMIT ? next.slice(next.length - LOG_LIMIT) : next
    })
  }

  const setMode = (next: LinkStatus) => {
    modeRef.current = next
    setStatus(next)
  }

  useEffect(() => {
    return () => {
      attemptRef.current += 1
      sessionRef.current = null
      forceCleanup()
    }
  }, [])

  useEffect(() => {
    if (status !== 'simulator') return
    let last = performance.now()
    const timer = window.setInterval(() => {
      const simulator = simulatorRef.current
      if (!simulator) return
      const now = performance.now()
      const dt = Math.min(0.25, (now - last) / 1000)
      last = now
      simulator.step(dt)
      const pose = simulator.pose()
      setPosition((current) => (samePose(current, pose) ? current : pose))
    }, SIM_TICK_MS)
    return () => window.clearInterval(timer)
  }, [status])

  const applyPose = (pose: RotatorPose) => {
    setPosition(pose)
  }

  const stopSimulator = (announce: boolean) => {
    epochRef.current += 1
    simulatorRef.current = null
    setPosition(null)
    setMode('idle')
    if (announce) pushLog('SYS', '模擬器已關閉')
  }

  const startSimulator = () => {
    const simulator = new RotatorSimulator()
    simulatorRef.current = simulator
    setPosition(simulator.pose())
    setMode('simulator')
    pushLog('SYS', '模擬器已啟動。固定角速度 15°/s，查詢 C2 會回覆 AZ=xxx EL=xxx')
  }

  const disconnect = async (announce: boolean) => {
    epochRef.current += 1
    attemptRef.current += 1
    const session = sessionRef.current
    sessionRef.current = null
    setMode('idle')
    if (!session) return
    try {
      await session.close()
      if (announce) {
        pushLog('SYS', session.transport === 'bluetooth-spp' ? '已斷開藍牙雲台' : '已依序執行 reader.cancel、releaseLock、writer.close、releaseLock、port.close')
      }
    } catch (error) {
      pushLog('SYS', `斷開時發生錯誤：${errorText(error)}。可以再連一次`)
    }
  }

  const connect = async () => {
    if (pickingRef.current || modeRef.current === 'open') return
    if (!serialAvailable()) {
      pushLog('SYS', '這個瀏覽器沒有 Web Serial，請改用 Chrome 或 Edge')
      return
    }
    const attempt = attemptRef.current + 1
    attemptRef.current = attempt
    pickingRef.current = true
    setPicking(true)
    setFault(null)
    try {
      const session = await openSerialPort({
        baudRate,
        onRaw: (text) => pushLog('RX', text),
        onLine: (line) => {
          const pose = parsePositionLine(line)
          if (pose) applyPose(pose)
        },
        onDisconnect: (message) => {
          if (attemptRef.current !== attempt) return
          epochRef.current += 1
          sessionRef.current = null
          setPosition(null)
          setMode('idle')
          setFault(message)
          pushLog('SYS', message)
        },
        onStatus: (message) => {
          setFault(message)
          pushLog('SYS', message)
        },
      })
      if (attemptRef.current !== attempt) {
        await session.close()
        return
      }
      const replacedSimulator = modeRef.current === 'simulator'
      simulatorRef.current = null
      sessionRef.current = session
      setPosition(null)
      setFault(null)
      setMode('open')
      const signals = session.dtrRts === 'set' ? 'DTR/RTS 已開啟' : '此驅動不支援 DTR/RTS，已略過'
      pushLog(
        'SYS',
        `已連接${session.label}，${session.baudRate} 8N1，${signals}。可送 C2 查看回傳格式${replacedSimulator ? '。模擬器已停止' : ''}`,
      )
    } catch (error) {
      if (attemptRef.current !== attempt) return
      if (isPortSelectionCancelled(error)) {
        pushLog('SYS', '已取消選擇串口')
        return
      }
      const message = `連線失敗：${errorText(error)}`
      setFault(message)
      pushLog('SYS', message)
    } finally {
      pickingRef.current = false
      setPicking(false)
    }
  }

  const setSimulator = async (enabled: boolean) => {
    const active = modeRef.current === 'simulator'
    if (enabled === active) return
    if (!enabled) {
      stopSimulator(true)
      return
    }
    if (pickingRef.current) return
    if (modeRef.current === 'open') {
      await disconnect(false)
      pushLog('SYS', '已斷開串口，改由模擬器接手')
    }
    startSimulator()
  }

  const writeNow = async (wire: string) => {
    const mode = modeRef.current
    if (mode !== 'open' && mode !== 'simulator') {
      pushLog('SYS', '尚未連線，指令未送出')
      return
    }
    pushLog('TX', wire)
    if (mode === 'simulator') {
      const simulator = simulatorRef.current
      if (!simulator) return
      const result = simulator.handle(wire)
      applyPose(simulator.pose())
      if (!result.recognized) {
        pushLog('SYS', '模擬器不認識這個指令。可用 C2、S、Waaa eee、R、L、U、D、A、E')
        return
      }
      if (result.reply) {
        pushLog('RX', result.reply)
        const reported = parsePositionLine(result.reply)
        if (reported) applyPose(reported)
      }
      return
    }
    const session = sessionRef.current
    if (!session) {
      pushLog('SYS', '串口尚未開啟')
      return
    }
    try {
      await session.write(wire)
    } catch (error) {
      const message = `送出失敗：${errorText(error)}`
      setFault(message)
      pushLog('SYS', message)
    }
  }

  const enqueue = (task: () => Promise<void>, dropIfBusy = false) => {
    if (dropIfBusy && depthRef.current > 0) return
    depthRef.current += 1
    const run = async () => {
      try {
        await task()
      } finally {
        depthRef.current -= 1
      }
    }
    chainRef.current = chainRef.current.then(run, run)
  }

  const bumpEpoch = () => {
    epochRef.current += 1
  }

  const send = (command: string, ending?: LineEnding) => {
    const wire = ending ? appendLineEnding(command, ending) : appendCarriageReturn(command)
    if (!wire) return
    if (!isAscii(wire)) {
      pushLog('SYS', 'GS-232B 只接受 ASCII，指令未送出')
      return
    }
    bumpEpoch()
    enqueue(() => writeNow(wire))
  }

  const sendAutoGoto = (azimuthDeg: number, elevationDeg: number) => {
    const epoch = epochRef.current
    enqueue(async () => {
      if (epochRef.current !== epoch) return
      if (modeRef.current !== 'open' && modeRef.current !== 'simulator') return
      await writeNow(encodeGoto(azimuthDeg, elevationDeg))
    })
  }

  const jog = (command: 'U' | 'D' | 'L' | 'R') => {
    bumpEpoch()
    enqueue(() => writeNow(encodeJog(command)))
  }

  const stopMotion = () => {
    bumpEpoch()
    enqueue(() => writeNow(encodeStop()))
  }

  const goto = (azimuthDeg: number, elevationDeg: number) => {
    bumpEpoch()
    enqueue(() => writeNow(encodeGoto(azimuthDeg, elevationDeg)))
  }

  const park = () => {
    bumpEpoch()
    enqueue(() => writeNow(encodeGoto(0, 0)))
  }

  useEffect(() => {
    if (status !== 'open' && status !== 'simulator') return
    const timer = window.setInterval(() => {
      enqueue(async () => {
        if (modeRef.current !== 'open' && modeRef.current !== 'simulator') return
        await writeNow(encodeQuery())
      }, true)
    }, pollIntervalMs)
    return () => window.clearInterval(timer)
  }, [status, pollIntervalMs])

  const changeBaudRate = (value: number) => {
    if (!isBaudRate(value) || pickingRef.current || modeRef.current === 'open') return
    setBaudRate(value)
  }

  const changePollInterval = (value: number) => {
    if (!Number.isFinite(value)) return
    setPollIntervalMs(Math.min(5000, Math.max(100, Math.round(value))))
  }

  return {
    status,
    fault,
    picking,
    serialSupported: serialAvailable(),
    serialTransport: serialTransport(),
    baudRate,
    setBaudRate: changeBaudRate,
    pollIntervalMs,
    setPollIntervalMs: changePollInterval,
    position,
    logs,
    connect,
    disconnect: () => disconnect(true),
    setSimulator,
    send,
    sendAutoGoto,
    jog,
    stopMotion,
    goto,
    park,
    cancelPendingAuto: bumpEpoch,
    emergencyStop: stopMotion,
    note: (text: string) => pushLog('SYS', text),
  }
}

function samePose(current: RotatorPose | null, next: RotatorPose): boolean {
  if (!current) return false
  return Math.abs(current.azimuthDeg - next.azimuthDeg) < 0.02 && Math.abs(current.elevationDeg - next.elevationDeg) < 0.02
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '未知錯誤'
}
