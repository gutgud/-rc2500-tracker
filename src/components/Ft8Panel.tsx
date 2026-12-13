import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { Ic705Link } from '../hooks/useIc705Link.ts'
import {
  autoSeqStatusLabel,
  createQsoLogEntry,
  downloadAdif,
  FT8_AUTO_SEQ_KEY,
  formatFt8Report,
  loadQsoLog,
  mergeFt8ActivityList,
  parseDirectedToMe,
  parseDxFromCq,
  pickStrongestDirected,
  resolveClickReply,
  saveQsoLog,
  slotParityFromUtcHms,
  type AutoSeqStatus,
  type Ft8QsoLogEntry,
} from '../utils/ft8AutoSeq.ts'
import {
  buildStandardFt8Messages,
  encodeFt8Message,
  formatFt8Utc,
  formatSyncedUtcClock,
  FT8_AUDIO_MAX_HZ,
  FT8_AUDIO_MIN_HZ,
  FT8_PTT_OFF_S,
  FT8_SLOT_POLL_MS,
  FT8_TX_ARM_WINDOW_S,
  FT8_TX_DURATION_S,
  ft8SlotState,
  Ft8RxSlotRecorder,
  getClockOffsetMs,
  getSyncedNowMs,
  listFt8AudioDevices,
  pickUsbAudioCodec,
  playFt8Waveform,
  selfTestDecodeViaWorker,
  setClockOffsetMs,
  synthesizeFt8Waveform,
  type Ft8Decode,
  type Ft8SlotParity,
} from '../utils/ft8Engine.ts'
import { setCivConsoleQuiet } from '../utils/icomCiv.ts'
import { Ic705ConnectionBar } from './Ic705ConnectionBar.tsx'
import { buttonClass, buttonDangerClass, buttonOnClass, buttonPrimaryClass, fieldClass } from './ui.ts'

const CALL_KEY = 'rc2500.ft8.callsign'
const GRID_KEY = 'rc2500.ft8.grid'
const BAND_KEY = 'rc2500.ft8.bandMhz'
const WATERFALL_ROWS = 120
const WATERFALL_COLS = 400
const MAX_ACTIVITY_ROWS = 200
/** WSJT-X Tx 索引：Tx1=0 … Tx6(CQ)=5 */
const TX_CQ = 5
const TX_REPORT = 1
const TX_R_REPORT = 2
const TX_RR73 = 3
const TX_73 = 4
const TX_GRID_REPLY = 0

/** 等到校正後的絕對時間到達 targetMs（或 halt）。 */
function waitUntilSynced(targetMs: number, shouldAbort: () => boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const tick = () => {
      if (shouldAbort()) {
        resolve(false)
        return
      }
      if (getSyncedNowMs() >= targetMs) {
        resolve(true)
        return
      }
      const remain = Math.max(4, Math.min(FT8_SLOT_POLL_MS, targetMs - getSyncedNowMs()))
      window.setTimeout(tick, remain)
    }
    tick()
  })
}

const FT8_BANDS: { id: string; label: string; mhz: number; ic705Only?: boolean }[] = [
  { id: '80m', label: '80m', mhz: 3.573 },
  { id: '40m', label: '40m', mhz: 7.074 },
  { id: '20m', label: '20m', mhz: 14.074 },
  { id: '15m', label: '15m', mhz: 21.074 },
  { id: '10m', label: '10m', mhz: 28.074 },
  { id: '6m', label: '6m', mhz: 50.313 },
  { id: '2m', label: '2m', mhz: 144.174, ic705Only: true },
]

function loadText(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

function saveText(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // private mode
  }
}

export function Ft8Panel({ radio }: { radio: Ic705Link }) {
  const is7300 = radio.radioModel === 'IC-7300'
  const bands = FT8_BANDS.filter((band) => !band.ic705Only || !is7300)
  const connected = radio.status === 'open'

  const [callsign, setCallsign] = useState(() => loadText(CALL_KEY, 'VR2YIM'))
  const [grid, setGrid] = useState(() => loadText(GRID_KEY, 'OL72'))
  const [dxCall, setDxCall] = useState('')
  const [dxGrid, setDxGrid] = useState('')
  const [report, setReport] = useState('+00')
  const [rcvdReport, setRcvdReport] = useState('')
  const [txIndex, setTxIndex] = useState(TX_CQ)
  const [txEven, setTxEven] = useState(true)
  const [enableTx, setEnableTx] = useState(false)
  const [autoSeq, setAutoSeq] = useState(() => loadText(FT8_AUTO_SEQ_KEY, '1') !== '0')
  const [autoSeqStatus, setAutoSeqStatus] = useState<AutoSeqStatus>('idle')
  const [qsoLog, setQsoLog] = useState<Ft8QsoLogEntry[]>(() => loadQsoLog())
  const [bandMhz, setBandMhz] = useState(() => {
    const raw = Number(loadText(BAND_KEY, '14.074'))
    return Number.isFinite(raw) && raw > 0 ? raw : 14.074
  })
  const [transmitting, setTransmitting] = useState(false)
  const [rxHz, setRxHz] = useState(1500)
  const [txHz, setTxHz] = useState(1500)
  const [holdTx, setHoldTx] = useState(false)
  const [decodes, setDecodes] = useState<Ft8Decode[]>([])
  const [slotProgress, setSlotProgress] = useState(0)
  const [slotParity, setSlotParity] = useState<Ft8SlotParity>('even')
  const [slotElapsed, setSlotElapsed] = useState(0)
  const [utcClock, setUtcClock] = useState(() => formatSyncedUtcClock(getSyncedNowMs()))
  const [clockOffsetMs, setClockOffsetMsState] = useState(() => getClockOffsetMs())
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [selfTesting, setSelfTesting] = useState(false)
  const [rxDeviceId, setRxDeviceId] = useState('')
  const [txDeviceId, setTxDeviceId] = useState('')
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([])
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([])
  const [inputLevelDb, setInputLevelDb] = useState(-80)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const decodeListRef = useRef<HTMLDivElement | null>(null)
  const waterfallRef = useRef<Uint8ClampedArray[]>([])
  const recorderRef = useRef<Ft8RxSlotRecorder | null>(null)
  const stopTxAudioRef = useRef<(() => void) | null>(null)
  const enableTxRef = useRef(false)
  const autoSeqRef = useRef(true)
  const txEvenRef = useRef(true)
  const txIndexRef = useRef(TX_CQ)
  const txHzRef = useRef(1500)
  const messagesRef = useRef<string[]>([])
  const lastTxSlotIndexRef = useRef<number | null>(null)
  const haltRef = useRef(false)
  const rxHzRef = useRef(rxHz)
  const holdTxRef = useRef(holdTx)
  rxHzRef.current = rxHz
  holdTxRef.current = holdTx
  const txMarkerRef = useRef(txHz)
  const transmittingRef = useRef(false)
  txMarkerRef.current = txHz
  transmittingRef.current = transmitting
  const callsignRef = useRef(callsign)
  const dxCallRef = useRef(dxCall)
  const dxGridRef = useRef(dxGrid)
  const reportRef = useRef(report)
  const rcvdReportRef = useRef(rcvdReport)
  const bandMhzRef = useRef(bandMhz)
  const qsoLockedRef = useRef(false)
  const sentRr73Ref = useRef(false)
  const awaitTx5CompleteRef = useRef(false)
  const processAutoSeqRef = useRef<(found: Ft8Decode[]) => void>(() => {})

  const messages = useMemo(
    () => buildStandardFt8Messages({ callsign, grid }, dxCall, report),
    [callsign, grid, dxCall, report],
  )
  messagesRef.current = messages
  enableTxRef.current = enableTx
  autoSeqRef.current = autoSeq
  txEvenRef.current = txEven
  txIndexRef.current = txIndex
  txHzRef.current = txHz
  callsignRef.current = callsign
  dxCallRef.current = dxCall
  dxGridRef.current = dxGrid
  reportRef.current = report
  rcvdReportRef.current = rcvdReport
  bandMhzRef.current = bandMhz

  useEffect(() => {
    saveText(CALL_KEY, callsign.trim().toUpperCase())
  }, [callsign])
  useEffect(() => {
    saveText(GRID_KEY, grid.trim().toUpperCase())
  }, [grid])
  useEffect(() => {
    saveText(FT8_AUTO_SEQ_KEY, autoSeq ? '1' : '0')
  }, [autoSeq])
  useEffect(() => {
    saveText(BAND_KEY, String(bandMhz))
  }, [bandMhz])

  useEffect(() => {
    // FT8 頁面暫停高頻 CI-V／電平 console，方便觀察 [FT8 AUDIO]／[FT8 RX]。
    setCivConsoleQuiet(true)
    return () => setCivConsoleQuiet(false)
  }, [])

  useEffect(() => {
    const tick = () => {
      const now = getSyncedNowMs()
      const slot = ft8SlotState(now)
      setSlotProgress(slot.progress)
      setSlotParity(slot.parity)
      setSlotElapsed(slot.elapsedS)
      setUtcClock(formatSyncedUtcClock(now))
    }
    tick()
    const id = window.setInterval(tick, FT8_SLOT_POLL_MS)
    return () => window.clearInterval(id)
  }, [clockOffsetMs])

  const adjustClockOffset = (deltaMs: number) => {
    const next = setClockOffsetMs(getClockOffsetMs() + deltaMs)
    setClockOffsetMsState(next)
    setNote(`時間校正 ${next >= 0 ? '+' : ''}${next} ms（對照對方 DT≈0）`)
  }

  const resetClockOffset = () => {
    const next = setClockOffsetMs(0)
    setClockOffsetMsState(next)
    setNote('時間校正已歸零')
  }

  useEffect(() => {
    let cancel = false
    void listFt8AudioDevices().then((devices) => {
      if (cancel) return
      setAudioInputs(devices.inputs)
      setAudioOutputs(devices.outputs)
      const rx = pickUsbAudioCodec(devices.inputs)
      const tx = pickUsbAudioCodec(devices.outputs)
      if (rx) setRxDeviceId((prev) => prev || rx.deviceId)
      if (tx) setTxDeviceId((prev) => prev || tx.deviceId)
    })
    return () => {
      cancel = true
    }
  }, [])

  const finishQso = (reason: string) => {
    const entry = createQsoLogEntry({
      dxCall: dxCallRef.current || 'UNKNOWN',
      dxGrid: dxGridRef.current,
      freqMhz: bandMhzRef.current,
      sentDb: reportRef.current || '+00',
      rcvdDb: rcvdReportRef.current || '+00',
      utcMs: getSyncedNowMs(),
    })
    setQsoLog((prev) => {
      const next = [entry, ...prev].slice(0, 500)
      saveQsoLog(next)
      return next
    })
    setAutoSeqStatus('done')
    setEnableTx(false)
    enableTxRef.current = false
    qsoLockedRef.current = false
    sentRr73Ref.current = false
    awaitTx5CompleteRef.current = false
    setNote(`QSO 已記錄：${entry.dxCall}${entry.dxGrid ? ` @ ${entry.dxGrid}` : ''} · ${reason}`)
  }

  const scrollActivityToBottom = () => {
    window.requestAnimationFrame(() => {
      const el = decodeListRef.current
      if (!el) return
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    })
  }

  const appendActivity = (incoming: Ft8Decode[]) => {
    if (incoming.length === 0) return
    setDecodes((prev) => mergeFt8ActivityList(prev, incoming, MAX_ACTIVITY_ROWS))
    scrollActivityToBottom()
  }

  processAutoSeqRef.current = (found: Ft8Decode[]) => {
    // 本台 TX 列不參與 Auto Seq
    const rxFound = found.filter((item) => !item.isTx)
    if (!autoSeqRef.current || !enableTxRef.current || rxFound.length === 0) return
    const my = callsignRef.current.trim().toUpperCase()
    if (!my) return

    // a) 呼叫 CQ 時收到對方回覆網格 → 鎖定最強一站，改 Tx2
    if (!qsoLockedRef.current && txIndexRef.current === TX_CQ) {
      const hit = pickStrongestDirected(rxFound, my, ['grid'])
      if (!hit) return
      const sent = formatFt8Report(hit.decode.snrDb)
      qsoLockedRef.current = true
      sentRr73Ref.current = false
      awaitTx5CompleteRef.current = false
      setDxCall(hit.directed.dxCall)
      setDxGrid(hit.directed.grid)
      setReport(sent)
      setRcvdReport('')
      setTxIndex(TX_REPORT)
      setAutoSeqStatus('in_progress')
      setRxHz(Math.round(hit.decode.freqHz))
      if (!holdTxRef.current) setTxHz(Math.round(hit.decode.freqHz))
      setNote(`Auto Seq：鎖定 ${hit.directed.dxCall}${hit.directed.grid ? ` @ ${hit.directed.grid}` : ''} → Tx2 ${sent}`)
      return
    }

    if (!qsoLockedRef.current) return
    const dx = dxCallRef.current.trim().toUpperCase()
    if (!dx) return

    // 只處理鎖定對象、且指向本台的訊息
    const directedHits = rxFound
      .map((decode) => {
        const directed = parseDirectedToMe(decode.message, my)
        if (!directed || directed.dxCall !== dx) return null
        return { decode, directed }
      })
      .filter((item): item is NonNullable<typeof item> => item != null)
      .sort((a, b) => b.decode.snrDb - a.decode.snrDb)

    const hit = directedHits[0]
    if (!hit) return

    switch (hit.directed.kind) {
      case 'grid': {
        // 已鎖定後再收到網格：更新網格並確保進入 Tx2
        if (hit.directed.grid) setDxGrid(hit.directed.grid)
        if (txIndexRef.current === TX_CQ || txIndexRef.current === TX_GRID_REPLY) {
          const sent = formatFt8Report(hit.decode.snrDb)
          setReport(sent)
          setTxIndex(TX_REPORT)
          setNote(`Auto Seq：${dx} 網格 → Tx2 ${sent}`)
        }
        break
      }
      case 'report': {
        // b) 對方信號報告 → Tx3
        setRcvdReport(hit.directed.report)
        setTxIndex(TX_R_REPORT)
        setAutoSeqStatus('in_progress')
        setNote(`Auto Seq：收到報告 ${hit.directed.report} → Tx3 R${reportRef.current || '+00'}`)
        break
      }
      case 'r_report': {
        // c) 對方確認報告 → Tx4 RR73
        setRcvdReport(hit.directed.report)
        setTxIndex(TX_RR73)
        setAutoSeqStatus('in_progress')
        setNote(`Auto Seq：收到 R${hit.directed.report} → Tx4 RR73`)
        break
      }
      case 'rrr':
      case 'rr73': {
        // d) 對方結束確認 → Tx5；發射完成後寫日誌並停發
        setTxIndex(TX_73)
        awaitTx5CompleteRef.current = true
        setAutoSeqStatus('in_progress')
        setNote(`Auto Seq：收到 ${hit.directed.kind === 'rrr' ? 'RRR' : 'RR73'} → Tx5 73`)
        break
      }
      case 'seventy_three': {
        // e) 對方 73，且我方已發過 RR73 → 立刻寫日誌並停發
        if (sentRr73Ref.current) {
          finishQso('對方 73')
        }
        break
      }
      default:
        break
    }
  }

  useEffect(() => {
    const recorder = new Ft8RxSlotRecorder()
    recorderRef.current = recorder
    recorder.onDecode = (found, slotStartMs) => {
      if (found.length === 0) return
      const stamped = found.map((item) => ({
        ...item,
        utc: item.utc || formatFt8Utc(slotStartMs),
        isTx: false,
      }))
      // utc+message 合併去重；舊上新下
      appendActivity(stamped)
      processAutoSeqRef.current(stamped)
    }
    recorder.onSpectrum = (bins) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const sampleRate = recorder.getAnalyserSampleRate()
      const row = new Uint8ClampedArray(WATERFALL_COLS * 4)
      for (let x = 0; x < WATERFALL_COLS; x += 1) {
        const hz = FT8_AUDIO_MIN_HZ + (x / (WATERFALL_COLS - 1)) * (FT8_AUDIO_MAX_HZ - FT8_AUDIO_MIN_HZ)
        const bin = Math.round((hz / sampleRate) * 2 * bins.length)
        const db = bins[Math.min(bins.length - 1, Math.max(0, bin))] ?? -120
        const norm = Math.min(1, Math.max(0, (db + 100) / 70))
        const v = Math.round(norm * 255)
        const i = x * 4
        row[i] = Math.round(v * 0.2)
        row[i + 1] = Math.round(v * 0.85)
        row[i + 2] = Math.round(40 + v * 0.5)
        row[i + 3] = 255
      }
      const rows = waterfallRef.current
      rows.unshift(row)
      if (rows.length > WATERFALL_ROWS) rows.length = WATERFALL_ROWS
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const image = ctx.createImageData(WATERFALL_COLS, WATERFALL_ROWS)
      for (let y = 0; y < rows.length; y += 1) {
        image.data.set(rows[y]!, y * WATERFALL_COLS * 4)
      }
      ctx.putImageData(image, 0, 0)
      // RX / TX 標記
      const rxX = ((rxHzRef.current - FT8_AUDIO_MIN_HZ) / (FT8_AUDIO_MAX_HZ - FT8_AUDIO_MIN_HZ)) * WATERFALL_COLS
      const txX = ((txMarkerRef.current - FT8_AUDIO_MIN_HZ) / (FT8_AUDIO_MAX_HZ - FT8_AUDIO_MIN_HZ)) * WATERFALL_COLS
      ctx.strokeStyle = '#22c55e'
      ctx.beginPath()
      ctx.moveTo(rxX, 0)
      ctx.lineTo(rxX, WATERFALL_ROWS)
      ctx.stroke()
      ctx.strokeStyle = '#ef4444'
      ctx.beginPath()
      ctx.moveTo(txX, 0)
      ctx.lineTo(txX, WATERFALL_ROWS)
      ctx.stroke()
    }
    recorder.onLevelDb = (dbFs) => {
      setInputLevelDb(dbFs)
    }

    void recorder.start(rxDeviceId || undefined).catch((error: unknown) => {
      setInputLevelDb(-80)
      setNote(error instanceof Error ? error.message : '無法開啟接收音訊')
    })

    return () => {
      void recorder.stop()
      recorderRef.current = null
      setInputLevelDb(-80)
    }
  }, [rxDeviceId])

  const haltTx = async () => {
    haltRef.current = true
    setEnableTx(false)
    enableTxRef.current = false
    lastTxSlotIndexRef.current = null
    awaitTx5CompleteRef.current = false
    stopTxAudioRef.current?.()
    stopTxAudioRef.current = null
    setTransmitting(false)
    if (autoSeqStatus === 'calling_cq' || autoSeqStatus === 'in_progress') {
      setAutoSeqStatus('idle')
    }
    try {
      if (radio.status === 'open') await radio.setPtt(false)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void haltTx()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // haltTx 讀取 refs／最新 radio，掛載一次即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!enableTx || !connected) return
    const id = window.setInterval(() => {
      if (!enableTxRef.current || haltRef.current || transmittingRef.current) return
      const slot = ft8SlotState(getSyncedNowMs())
      const wantEven = txEvenRef.current
      if ((wantEven && slot.parity !== 'even') || (!wantEven && slot.parity !== 'odd')) return
      // 嚴格對齊時隙 0.00–0.05s，錯過則等下一輪
      if (slot.elapsedS < 0 || slot.elapsedS > FT8_TX_ARM_WINDOW_S) return
      if (lastTxSlotIndexRef.current === slot.slotIndex) return
      lastTxSlotIndexRef.current = slot.slotIndex
      void runTransmit(slot.slotStartMs)
    }, FT8_SLOT_POLL_MS)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enableTx, connected, clockOffsetMs])

  const runTransmit = async (slotStartMs: number) => {
    if (radio.status !== 'open') {
      setNote('請先連線電台')
      return
    }
    haltRef.current = false
    const sentIndex = txIndexRef.current
    const text = messagesRef.current[sentIndex] ?? messagesRef.current[TX_CQ] ?? 'CQ'
    const utc = formatFt8Utc(slotStartMs)
    // 仿 WSJT-X：本台發射立即寫入左邊列表（琥珀色／isTx）
    appendActivity([
      {
        utc,
        snrDb: 0,
        dt: 0,
        freqHz: txHzRef.current,
        message: text,
        isTx: true,
      },
    ])
    const tones = encodeFt8Message(text)
    const sampleRate = 48000
    const samples = synthesizeFt8Waveform(tones, txHzRef.current, sampleRate)
    const audioStopAt = slotStartMs + FT8_TX_DURATION_S * 1000
    const pttOffAt = slotStartMs + FT8_PTT_OFF_S * 1000
    setTransmitting(true)
    setNote(`發射：${text} · 時隙 ${utc}`)
    let completed = false
    try {
      await radio.setPtt(true)
      if (haltRef.current) return
      const playback = await playFt8Waveform({
        samples,
        sampleRate,
        outputDeviceId: txDeviceId || undefined,
      })
      stopTxAudioRef.current = playback.stop
      const reachedAudioEnd = await waitUntilSynced(audioStopAt, () => haltRef.current)
      playback.stop()
      stopTxAudioRef.current = null
      if (!reachedAudioEnd || haltRef.current) return
      await waitUntilSynced(pttOffAt, () => haltRef.current)
      if (!haltRef.current) completed = true
    } catch (error) {
      setNote(error instanceof Error ? error.message : '發射失敗')
    } finally {
      try {
        await radio.setPtt(false)
      } catch {
        // ignore
      }
      setTransmitting(false)
      stopTxAudioRef.current = null
      if (completed) {
        if (sentIndex === TX_RR73) sentRr73Ref.current = true
        if (sentIndex === TX_CQ && autoSeqRef.current) setAutoSeqStatus('calling_cq')
        if (sentIndex === TX_73 && awaitTx5CompleteRef.current) {
          finishQso('已發 Tx5 73')
        }
      }
    }
  }

  const applyBand = (mhz: number) => {
    void (async () => {
      if (busy) return
      setBusy(true)
      try {
        await radio.setFt8Preset(Math.round(mhz * 1e6))
        setBandMhz(mhz)
        setNote(`已切到 ${mhz.toFixed(3)} MHz USB-D`)
      } catch (error) {
        radio.setFault(error instanceof Error ? error.message : '切換波段失敗')
      } finally {
        setBusy(false)
      }
    })()
  }

  const onWaterfallClick = (event: MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = ((event.clientX - rect.left) / rect.width) * WATERFALL_COLS
    const hz = Math.round(FT8_AUDIO_MIN_HZ + (x / (WATERFALL_COLS - 1)) * (FT8_AUDIO_MAX_HZ - FT8_AUDIO_MIN_HZ))
    const clipped = Math.min(FT8_AUDIO_MAX_HZ, Math.max(FT8_AUDIO_MIN_HZ, hz))
    setRxHz(clipped)
    if (!holdTx) setTxHz(clipped)
  }

  const runSelfTest = () => {
    setSelfTesting(true)
    void (async () => {
      try {
        // 48 kHz + DT/頻偏/雜訊，走與實機相同的 Worker 降採樣解碼路徑
        const { results: found, stats } = await selfTestDecodeViaWorker('CQ VR2YIM OL72', txHz)
        console.log(
          `[FT8 RX] inputRate=${stats.inputRate}, rawSamples=${stats.rawSamples}, resampled12kSamples=${stats.resampled12kSamples}, ` +
            `rms=${stats.rms.toFixed(6)}, candidates=${stats.candidates}, topScore=${stats.topScore.toFixed(3)}, decoded=${found.length} (self-test)`,
        )
        if (found.length === 0) {
          setNote(
            `自我迴環失敗：12k 樣本 ${stats.resampled12kSamples}、candidates=${stats.candidates}、topScore=${stats.topScore.toFixed(3)}`,
          )
          return
        }
        appendActivity(
          found.map((item) => ({
            ...item,
            utc: item.utc === 'TEST' ? formatFt8Utc(getSyncedNowMs()) : item.utc,
            isTx: false,
          })),
        )
        setNote(
          `自我迴環成功（48k→12k=${stats.resampled12kSamples}）：${found.map((item) => item.message).join(' · ')}`,
        )
      } catch (error) {
        setNote(error instanceof Error ? error.message : '自我迴環失敗')
      } finally {
        setSelfTesting(false)
      }
    })()
  }

  /** 單擊左邊接收紀錄 → 鎖定對方、選 Tx、對側時隙、開 Auto Seq＋Enable TX。 */
  const handleSelectStationToReply = (item: Ft8Decode) => {
    if (item.isTx) return
    const my = callsign.trim().toUpperCase()
    const plan = resolveClickReply(item, my)
    if (!plan) {
      setNote('無法從該訊息解析回覆對象')
      return
    }
    if (!connected) {
      setNote('請先連線電台後再啟用發射')
    }
    setDxCall(plan.dxCall)
    if (plan.dxGrid) setDxGrid(plan.dxGrid)
    setReport(plan.report)
    setRcvdReport(plan.rcvdReport)
    setTxIndex(plan.txIndex)
    qsoLockedRef.current = true
    sentRr73Ref.current = false
    awaitTx5CompleteRef.current = false
    setAutoSeq(true)
    autoSeqRef.current = true
    setAutoSeqStatus('in_progress')
    const theirParity = slotParityFromUtcHms(item.utc)
    const replyEven = theirParity ? theirParity !== 'even' : slotParity !== 'even'
    setTxEven(replyEven)
    setRxHz(Math.round(item.freqHz))
    if (!holdTxRef.current) setTxHz(Math.round(item.freqHz))
    haltRef.current = false
    lastTxSlotIndexRef.current = null
    if (connected) {
      setEnableTx(true)
      enableTxRef.current = true
      setNote(
        `${plan.note} · 對側${replyEven ? '偶數' : '奇數'}時隙 · Auto Seq 進行中 · ${plan.dxCall}`,
      )
    } else {
      setNote(`${plan.note} · 已填入 ${plan.dxCall}（請連線後按 Enable TX）`)
    }
  }

  const myCall = callsign.trim().toUpperCase()
  const txLabels = ['Tx1 回覆網格', 'Tx2 報告', 'Tx3 R報告', 'Tx4 RR73', 'Tx5 73', 'Tx6 CQ']
  const selectedDx = dxCall.trim().toUpperCase()

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="ft8-panel">
      <div className="shrink-0 border-b border-radar-line bg-radar-surface/40 px-3 py-2">
        <div className="mx-auto grid w-full max-w-[1600px] gap-3 lg:grid-cols-[280px_1fr_220px]">
          <div>
            <Ic705ConnectionBar radio={radio} />
          </div>
          <div>
            <p className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">FT8 波段</p>
            <div className="mt-1 grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-7">
              {bands.map((band) => (
                <button
                  key={band.id}
                  type="button"
                  className={`min-h-11 flex-col ${buttonClass}`}
                  data-testid={`ft8-band-${band.id}`}
                  disabled={!connected || busy}
                  onClick={() => applyBand(band.mhz)}
                >
                  <span>{band.label}</span>
                  <span className="font-mono text-[10px] tabular-nums">{band.mhz.toFixed(3)}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">UTC 時隙</p>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-radar-ink" data-testid="ft8-utc-clock">
              {utcClock}
            </p>
            <div className="mt-1 h-3 overflow-hidden rounded bg-radar-plot" data-testid="ft8-slot-bar">
              <div
                className={`h-full ${slotParity === 'even' ? 'bg-radar-green' : 'bg-radar-amber'}`}
                style={{ width: `${Math.round(slotProgress * 100)}%` }}
              />
            </div>
            <p className="mt-1 font-mono text-[11px] text-radar-dim tabular-nums" data-testid="ft8-slot-label">
              {slotParity === 'even' ? '偶數時隙 (00/30)' : '奇數時隙 (15/45)'} · {slotElapsed.toFixed(1)}s
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1" data-testid="ft8-clock-offset">
              <span className="text-[10px] text-radar-mute">時間校正 (ms)</span>
              <button
                type="button"
                className={`min-h-8 px-2 text-[11px] ${buttonClass}`}
                data-testid="ft8-clock-offset-minus"
                onClick={() => adjustClockOffset(-100)}
              >
                −100
              </button>
              <button
                type="button"
                className={`min-h-8 px-2 text-[11px] ${clockOffsetMs === 0 ? buttonOnClass : buttonClass}`}
                data-testid="ft8-clock-offset-zero"
                onClick={resetClockOffset}
              >
                0
              </button>
              <button
                type="button"
                className={`min-h-8 px-2 text-[11px] ${buttonClass}`}
                data-testid="ft8-clock-offset-plus"
                onClick={() => adjustClockOffset(100)}
              >
                +100
              </button>
              <span className="font-mono text-[11px] tabular-nums text-radar-dim" data-testid="ft8-clock-offset-value">
                {clockOffsetMs >= 0 ? '+' : ''}
                {clockOffsetMs}
              </span>
            </div>
          </div>
        </div>
        {note ? <p className="mx-auto mt-2 max-w-[1600px] text-[11px] text-radar-amber" data-testid="ft8-note">{note}</p> : null}
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
        <div className="mx-auto grid w-full max-w-[1600px] gap-3">
          <section className="rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="ft8-waterfall">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">音訊瀑布圖 200–3000 Hz</h2>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-radar-dim">
                <span className="font-mono text-radar-green tabular-nums">RX {rxHz} Hz</span>
                <span className="font-mono text-radar-red tabular-nums">TX {txHz} Hz</span>
                <label className="inline-flex items-center gap-1">
                  <input type="checkbox" className="accent-radar-green" data-testid="ft8-hold-tx" checked={holdTx} onChange={(e) => setHoldTx(e.target.checked)} />
                  Hold Tx Freq
                </label>
              </div>
            </div>
            <canvas
              ref={canvasRef}
              width={WATERFALL_COLS}
              height={WATERFALL_ROWS}
              className="mt-2 h-48 w-full cursor-crosshair rounded border border-radar-line bg-black"
              data-testid="ft8-waterfall-canvas"
              onClick={onWaterfallClick}
            />
            <div className="mt-2 grid gap-2 md:grid-cols-[1fr_1fr_minmax(180px,220px)]">
              <label className="text-[11px] text-radar-dim">
                接收輸入（USB Audio CODEC）
                <select className={`${fieldClass} mt-1 text-xs`} data-testid="ft8-rx-device" value={rxDeviceId} onChange={(e) => setRxDeviceId(e.target.value)}>
                  <option value="">預設輸入</option>
                  {audioInputs.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>{device.label || device.deviceId}</option>
                  ))}
                </select>
              </label>
              <label className="text-[11px] text-radar-dim">
                發射輸出（USB Audio CODEC）
                <select className={`${fieldClass} mt-1 text-xs`} data-testid="ft8-tx-device" value={txDeviceId} onChange={(e) => setTxDeviceId(e.target.value)}>
                  <option value="">預設輸出</option>
                  {audioOutputs.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>{device.label || device.deviceId}</option>
                  ))}
                </select>
              </label>
              <div className="text-[11px] text-radar-dim" data-testid="ft8-input-level">
                <div className="flex items-center justify-between gap-2">
                  <span>輸入電平</span>
                  <span className="font-mono tabular-nums text-radar-ink" data-testid="ft8-input-level-db">
                    {inputLevelDb <= -79.5 ? '— dB' : `${inputLevelDb.toFixed(1)} dB`}
                  </span>
                </div>
                <div className="mt-1 h-3 overflow-hidden rounded bg-radar-plot" aria-hidden>
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      inputLevelDb > -6 ? 'bg-radar-red' : inputLevelDb > -20 ? 'bg-radar-amber' : 'bg-radar-green'
                    }`}
                    style={{ width: `${Math.round(Math.min(1, Math.max(0, (inputLevelDb + 80) / 80)) * 100)}%` }}
                    data-testid="ft8-input-level-bar"
                  />
                </div>
                <p className="mt-1 text-[10px] leading-3 text-radar-mute">AEC／NS／AGC 已關閉 · 單聲道原始 PCM</p>
              </div>
            </div>
          </section>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="ft8-rx-list">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">Band Activity / Rx Frequency</h2>
                <button
                  type="button"
                  className={`min-h-9 px-2 ${buttonClass}`}
                  data-testid="ft8-self-test"
                  disabled={selfTesting}
                  onClick={runSelfTest}
                >
                  {selfTesting ? '測試中…' : '測試解碼（自我迴環）'}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-radar-dim">
                單擊接收列即可鎖定對方並啟用 Auto Seq＋Enable TX；本台發射以琥珀色標示。同週期 utc+message 去重（留最高 SNR）。
              </p>
              <div ref={decodeListRef} className="mt-2 max-h-80 overflow-auto font-mono text-[11px]" data-testid="ft8-activity-scroll">
                <div className="sticky top-0 z-10 grid grid-cols-[64px_40px_48px_56px_1fr] gap-1 border-b border-radar-line bg-radar-surface px-1 py-1 text-radar-dim">
                  <span>UTC</span><span>dB</span><span>DT</span><span>Freq</span><span>Message</span>
                </div>
                {decodes.length === 0 ? (
                  <p className="px-1 py-3 text-radar-dim">尚無解碼（純 TS 解碼器已就緒，等待訊號或按自我迴環測試）</p>
                ) : (
                  decodes.map((item, index) => {
                    const isTx = item.isTx === true
                    const isCq = !isTx && /\bCQ\b/.test(item.message)
                    const mentionsMe = !isTx && myCall && item.message.toUpperCase().includes(myCall)
                    const cqCall = !isTx ? parseDxFromCq(item.message)?.call : undefined
                    const directedDx = !isTx ? parseDirectedToMe(item.message, myCall)?.dxCall : undefined
                    const otherSender = !isTx
                      ? (() => {
                          const parts = item.message.trim().toUpperCase().split(/\s+/)
                          return parts.length >= 2 && parts[0] !== 'CQ' ? parts[1] : undefined
                        })()
                      : undefined
                    const rowDx = cqCall || directedDx || otherSender || ''
                    const isSelected = Boolean(selectedDx && rowDx === selectedDx)
                    const tone = isTx
                      ? 'bg-radar-amber/25 text-radar-amber'
                      : isSelected
                        ? 'bg-radar-green-soft text-radar-ink ring-1 ring-inset ring-radar-green'
                        : isCq
                          ? 'text-radar-green'
                          : mentionsMe
                            ? 'text-radar-red'
                            : 'text-radar-ink'
                    return (
                      <button
                        key={`${item.utc}_${item.message}_${isTx ? 'tx' : 'rx'}_${index}`}
                        type="button"
                        className={`grid w-full grid-cols-[64px_40px_48px_56px_1fr] gap-1 px-1 py-1 text-left ${
                          isTx ? tone : `cursor-pointer hover:bg-radar-hover ${tone}`
                        }`}
                        data-testid={`ft8-decode-${index}`}
                        data-tx={isTx ? '1' : '0'}
                        disabled={isTx}
                        onClick={() => handleSelectStationToReply(item)}
                      >
                        <span>{item.utc}</span>
                        <span>{isTx ? 'TX' : item.snrDb}</span>
                        <span>{item.dt.toFixed(1)}</span>
                        <span>{Math.round(item.freqHz)}</span>
                        <span className="truncate">{item.message}</span>
                      </button>
                    )
                  })
                )}
              </div>
            </section>

            <section className="rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="ft8-tx">
              <h2 className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">發射控制 Tx1–Tx6</h2>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="text-[11px] text-radar-dim">
                  本台呼號
                  <input className={`${fieldClass} mt-1 uppercase`} data-testid="ft8-callsign" value={callsign} maxLength={12} onChange={(e) => setCallsign(e.target.value.toUpperCase())} />
                </label>
                <label className="text-[11px] text-radar-dim">
                  網格 Grid
                  <input className={`${fieldClass} mt-1 uppercase`} data-testid="ft8-grid" value={grid} maxLength={6} onChange={(e) => setGrid(e.target.value.toUpperCase())} />
                </label>
                <label className="text-[11px] text-radar-dim">
                  對方呼號
                  <input className={`${fieldClass} mt-1 uppercase`} data-testid="ft8-dx" value={dxCall} maxLength={12} onChange={(e) => setDxCall(e.target.value.toUpperCase())} />
                </label>
                <label className="text-[11px] text-radar-dim">
                  報告
                  <input className={`${fieldClass} mt-1`} data-testid="ft8-report" value={report} maxLength={4} onChange={(e) => setReport(e.target.value)} />
                </label>
              </div>

              <div className="mt-3 grid gap-1">
                {messages.map((message, index) => (
                  <label key={`${index}-${message}`} className={`flex min-h-10 items-center gap-2 rounded-md border px-2 ${txIndex === index ? 'border-radar-green bg-radar-green-soft' : 'border-radar-line'}`}>
                    <input
                      type="radio"
                      name="ft8-tx-msg"
                      data-testid={`ft8-tx${index + 1}`}
                      checked={txIndex === index}
                      onChange={() => setTxIndex(index)}
                    />
                    <span className="font-mono text-[11px] text-radar-dim">{txLabels[index] ?? `Tx${index + 1}`}</span>
                    <span className="font-mono text-xs text-radar-ink">{message}</span>
                  </label>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={`min-h-11 px-3 ${txEven ? buttonOnClass : buttonClass}`}
                  data-testid="ft8-tx-even"
                  aria-pressed={txEven}
                  onClick={() => setTxEven(true)}
                >
                  Tx Even/1st
                </button>
                <button
                  type="button"
                  className={`min-h-11 px-3 ${!txEven ? buttonOnClass : buttonClass}`}
                  data-testid="ft8-tx-odd"
                  aria-pressed={!txEven}
                  onClick={() => setTxEven(false)}
                >
                  Tx Odd/2nd
                </button>
                <label className="inline-flex min-h-11 items-center gap-2 rounded-md border border-radar-line px-2 text-[11px] text-radar-dim">
                  <input
                    type="checkbox"
                    className="accent-radar-green"
                    data-testid="ft8-auto-seq"
                    checked={autoSeq}
                    onChange={(e) => setAutoSeq(e.target.checked)}
                  />
                  Auto Seq（自動通聯）
                </label>
                <span className="font-mono text-[11px] text-radar-ink" data-testid="ft8-auto-seq-status">
                  狀態：{autoSeqStatusLabel(autoSeqStatus)}
                  {dxCall ? ` · ${dxCall}` : ''}
                  {rcvdReport ? ` · Rcvd ${rcvdReport}` : ''}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={`min-h-14 text-sm ${enableTx ? buttonOnClass : buttonPrimaryClass}`}
                  data-testid="ft8-enable-tx"
                  disabled={!connected || busy}
                  onClick={() => {
                    haltRef.current = false
                    lastTxSlotIndexRef.current = null
                    setEnableTx(true)
                    if (autoSeq && txIndex === TX_CQ) {
                      qsoLockedRef.current = false
                      sentRr73Ref.current = false
                      awaitTx5CompleteRef.current = false
                      setAutoSeqStatus('calling_cq')
                      setNote('Enable TX + Auto Seq：呼叫 CQ，等待對方回覆網格')
                    } else if (autoSeq && dxCall.trim()) {
                      qsoLockedRef.current = true
                      setAutoSeqStatus('in_progress')
                      setNote('Enable TX + Auto Seq：進行中，等待對方回覆')
                    } else {
                      setNote('Enable TX：等待指定時隙 0.00–0.05s 發射')
                    }
                  }}
                >
                  Enable TX{transmitting ? ' · 發射中' : enableTx ? ' · 待機' : ''}
                </button>
                <button
                  type="button"
                  className={`min-h-14 text-sm ${buttonDangerClass}`}
                  data-testid="ft8-halt-tx"
                  onClick={() => void haltTx()}
                >
                  Halt TX
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-4 text-radar-dim">
                啟用後只在所選 UTC 時隙 0.00–0.05s PTT ON，音訊於 12.64s 結束、12.80s PTT OFF。Auto Seq 依 WSJT-X 順序自動推進 Tx2–Tx5 並寫入 QSO 日誌。Esc 或 Halt 立即停發。
              </p>
            </section>
          </div>

          <section className="rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="ft8-qso-log">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">已完成 QSO 日誌</h2>
              <button
                type="button"
                className={`min-h-9 px-2 ${buttonClass}`}
                data-testid="ft8-export-adif"
                disabled={qsoLog.length === 0}
                onClick={() => {
                  downloadAdif(qsoLog)
                  setNote(`已匯出 ADIF（${qsoLog.length} 筆）`)
                }}
              >
                匯出 ADIF (.adi)
              </button>
            </div>
            <p className="mt-1 text-[11px] text-radar-dim">
              存於本機 · 頻率 {bandMhz.toFixed(3)} MHz · 模式 FT8 · 可匯入 LoTW／QRZ／Club Log
            </p>
            <div className="mt-2 max-h-48 overflow-auto font-mono text-[11px]">
              <div className="sticky top-0 grid grid-cols-[120px_72px_48px_72px_56px_56px] gap-1 border-b border-radar-line bg-radar-surface px-1 py-1 text-radar-dim">
                <span>UTC</span>
                <span>Call</span>
                <span>Grid</span>
                <span>MHz</span>
                <span>Sent</span>
                <span>Rcvd</span>
              </div>
              {qsoLog.length === 0 ? (
                <p className="px-1 py-3 text-radar-dim">尚無完成的通聯（Auto Seq 走完 Tx5／對方 73 後自動寫入）</p>
              ) : (
                qsoLog.map((qso) => {
                  const d = new Date(qso.utcIso)
                  const stamp = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}`
                  return (
                    <div
                      key={qso.id}
                      className="grid grid-cols-[120px_72px_48px_72px_56px_56px] gap-1 px-1 py-1 text-radar-ink"
                      data-testid={`ft8-qso-${qso.id}`}
                    >
                      <span>{stamp}</span>
                      <span>{qso.dxCall}</span>
                      <span>{qso.dxGrid || '—'}</span>
                      <span>{qso.freqMhz.toFixed(3)}</span>
                      <span>{qso.sentDb}</span>
                      <span>{qso.rcvdDb}</span>
                    </div>
                  )
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
