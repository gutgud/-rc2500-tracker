import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Capacitor } from '@capacitor/core'
import type { Ic705Link } from '../hooks/useIc705Link.ts'
import { UsbAudioBridge } from '../plugins/androidUsbRadio.ts'
import { formatFrequencyMhz } from '../utils/doppler.ts'
import { radioModeByte, sMeterLabel, swrFromMeter, type AgcSpeed, type Duplex, type FilterSlot, type MeterReading, type PreampLevel, type RadioMode } from '../utils/icomCiv.ts'
import { Ic705ConnectionBar } from './Ic705ConnectionBar.tsx'
import { buttonClass, buttonDangerClass, buttonOnClass, buttonPrimaryClass, fieldClass } from './ui.ts'

const ALL_MODES: RadioMode[] = ['FM', 'USB', 'LSB', 'CW', 'AM', 'WFM', 'DV']
const IC7300_MODES: RadioMode[] = ['FM', 'USB', 'LSB', 'CW', 'AM']
const LEVEL_DEBOUNCE_MS = 150
const TOT_MS = 180_000
const METER_FULL_SCALE = 241
const MEMORY_KEY = 'rc2500.ic705.memories'
const QSO_KEY = 'rc2500.ic705.qso'
const AGC_ORDER: AgcSpeed[] = ['FAST', 'MID', 'SLOW']
const DUPLEX_OPTIONS: { id: Duplex; label: string }[] = [
  { id: 'SIMPLEX', label: '單工' },
  { id: 'DUP-', label: 'DUP-' },
  { id: 'DUP+', label: 'DUP+' },
]
const CTCSS_TONES = [670, 885, 1000, 1109, 1230, 1413]
const CW_PRESETS = ['CQ DE VR2YIM', '599 TU', '73']
const AUDIO_ROUTE_KEY = 'rc2500.ic705.audio'
const FEEDBACK_RX_MESSAGE = '為防止音訊迴授（Feedback），電台接收輸入必須為 USB Audio CODEC'

const STEPS = [
  { hz: 100, label: '100 Hz' },
  { hz: 1_000, label: '1 kHz' },
  { hz: 5_000, label: '5 kHz' },
  { hz: 12_500, label: '12.5 kHz' },
  { hz: 25_000, label: '25 kHz' },
  { hz: 100_000, label: '100 kHz' },
  { hz: 1_000_000, label: '1 MHz' },
] as const

const BANDS: { id: string; label: string; mhz: number; mode: RadioMode }[] = [
  { id: '160m', label: '160m', mhz: 1.84, mode: 'LSB' },
  { id: '80m', label: '80m', mhz: 3.573, mode: 'LSB' },
  { id: '40m', label: '40m', mhz: 7.074, mode: 'LSB' },
  { id: '20m', label: '20m', mhz: 14.074, mode: 'USB' },
  { id: '15m', label: '15m', mhz: 21.074, mode: 'USB' },
  { id: '10m', label: '10m', mhz: 28.074, mode: 'USB' },
  { id: '6m', label: '6m', mhz: 50.313, mode: 'USB' },
  { id: '2m', label: '2m', mhz: 145, mode: 'FM' },
  { id: '70cm', label: '70cm', mhz: 433, mode: 'FM' },
]

const FT8_BANDS: { id: string; label: string; mhz: number; ic705Only?: boolean }[] = [
  { id: 'ft8-80m', label: '80m', mhz: 3.573 },
  { id: 'ft8-40m', label: '40m', mhz: 7.074 },
  { id: 'ft8-20m', label: '20m', mhz: 14.074 },
  { id: 'ft8-15m', label: '15m', mhz: 21.074 },
  { id: 'ft8-10m', label: '10m', mhz: 28.074 },
  { id: 'ft8-6m', label: '6m', mhz: 50.313 },
  { id: 'ft8-2m', label: '2m', mhz: 144.174, ic705Only: true },
]

const METER_TICKS = [
  { raw: 0, label: 'S0' },
  { raw: 120, label: 'S9' },
  { raw: 145, label: '+20' },
  { raw: 193, label: '+40' },
  { raw: 241, label: '+60' },
]

const BUILTIN_MEMORIES: MemoryChannel[] = [
  { id: 'builtin-iss', name: 'ISS 下行', hz: 145_800_000, mode: 'FM' },
  { id: 'builtin-2m', name: '2m 呼叫', hz: 145_000_000, mode: 'FM' },
  { id: 'builtin-70cm', name: '70cm 呼叫', hz: 433_000_000, mode: 'FM' },
]

type MemoryChannel = { id: string; name: string; hz: number; mode: RadioMode }
type LevelKey = 'af' | 'rf' | 'sql' | 'power'
type AudioChoice = { deviceId: string; label: string }
type AudioRoute = { rx: string; speaker: string; mic: string; tx: string }
type RoutedAudio = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>
  sinkId?: string
}

const LEVELS: { key: LevelKey; label: string; testId: string }[] = [
  { key: 'af', label: 'AF 音量', testId: 'ic705-af' },
  { key: 'rf', label: 'RF 增益', testId: 'ic705-rf' },
  { key: 'sql', label: 'SQL 靜噪', testId: 'ic705-sql' },
  { key: 'power', label: 'RF 功率', testId: 'ic705-power' },
]

export function Ic705RemotePanel({ radio }: { radio: Ic705Link }) {
  const isConnected = radio.status === 'open'
  const [draft, setDraft] = useState('')
  const [stepHz, setStepHz] = useState<number>(1_000)
  const [autoSync, setAutoSync] = useState(true)
  const [isConnOpen, setIsConnOpen] = useState(true)
  const [busy, setBusy] = useState(false)
  const [sMeterRaw, setSMeterRaw] = useState<number | null>(null)
  const [swrRaw, setSwrRaw] = useState<number | null>(null)
  const [vfo, setVfo] = useState<'A' | 'B' | null>(null)
  const [splitOn, setSplitOn] = useState(false)
  const [preamp, setPreamp] = useState<PreampLevel>(0)
  const [tunerOn, setTunerOn] = useState(false)
  const [dataMode, setDataMode] = useState(false)
  const [jtdxNote, setJtdxNote] = useState<string | null>(null)
  const [att, setAtt] = useState(false)
  const [nb, setNb] = useState(false)
  const [nr, setNr] = useState(false)
  const [ritOn, setRitOn] = useState(false)
  const [ritHz, setRitHz] = useState(0)
  const [filter, setFilter] = useState<FilterSlot>(1)
  const [agc, setAgc] = useState<AgcSpeed>('MID')
  const [duplex, setDuplex] = useState<Duplex>('SIMPLEX')
  const [toneOn, setToneOn] = useState(false)
  const [toneHz10, setToneHz10] = useState(885)
  const [cwText, setCwText] = useState('CQ DE VR2YIM')
  const [poMeter, setPoMeter] = useState<MeterReading | null>(null)
  const [qsoOpen, setQsoOpen] = useState(false)
  const [levels, setLevels] = useState({ af: 50, rf: 100, sql: 0, power: 10 })
  const [memories, setMemories] = useState<MemoryChannel[]>(loadMemories)
  const [naming, setNaming] = useState(false)
  const [memoryName, setMemoryName] = useState('')
  const [inputs, setInputs] = useState<AudioChoice[]>([])
  const [outputs, setOutputs] = useState<AudioChoice[]>([])
  const [rxInputId, setRxInputId] = useState('')
  const [speakerId, setSpeakerId] = useState('')
  const [micId, setMicId] = useState('')
  const [txOutputId, setTxOutputId] = useState('')
  const [scanning, setScanning] = useState(false)
  const [monitorOn, setMonitorOn] = useState(false)
  const [monitorVolume, setMonitorVolume] = useState(50)
  const [holding, setHolding] = useState(false)
  const [latched, setLatched] = useState(false)
  const [transmitting, setTransmitting] = useState(false)
  const [audioNote, setAudioNote] = useState<string | null>(null)
  const canRouteAudio = audioSinkSupported()

  const wasConnectedRef = useRef(false)
  const faultRef = useRef(radio.setFault)
  const readFrequencyRef = useRef(radio.readFrequency)
  const readModeRef = useRef(radio.readMode)
  const readSMeterRef = useRef(radio.readSMeter)
  const readSwrRef = useRef(radio.readSwr)
  const readPoRef = useRef(radio.readPoMeter)
  const setPttRef = useRef(radio.setPtt)
  const sendLevelRef = useRef({ af: radio.setAfGain, rf: radio.setRfGain, sql: radio.setSquelch, power: radio.setRfPower })
  const connectedRef = useRef(false)
  const unmountedRef = useRef(false)
  const pointerDownRef = useRef(false)
  const latchedRef = useRef(false)
  const pttDesiredRef = useRef(false)
  const isTransmittingRef = useRef(false)
  const startingRef = useRef(false)
  const txGenRef = useRef(0)
  const totTimerRef = useRef(0)
  const monitorWantedRef = useRef(false)
  const monitorVolumeRef = useRef(50)
  const devicesRef = useRef<AudioRoute>({ rx: '', speaker: '', mic: '', tx: '' })
  const catalogRef = useRef<MediaDeviceInfo[]>([])
  const audioEpochRef = useRef(0)
  const audioTouchedRef = useRef(false)
  const rxAudioRef = useRef<RoutedAudio | null>(null)
  const rxStreamRef = useRef<MediaStream | null>(null)
  const txAudioRef = useRef<RoutedAudio | null>(null)
  const txStreamRef = useRef<MediaStream | null>(null)
  const releaseHoldRef = useRef(() => {})
  const forceStopRef = useRef(() => {})
  const levelTimer = useRef<Partial<Record<LevelKey, number>>>({})
  const levelPending = useRef<Partial<Record<LevelKey, number>>>({})
  const levelSent = useRef<Partial<Record<LevelKey, number>>>({})
  const stopTxRef = useRef(async () => {})
  const stopMonitorRef = useRef(() => {})
  const flushLevelsRef = useRef(() => {})
  const nativeUsbAudioRef = useRef(false)

  if (!isConnected && (holding || latched || transmitting || vfo != null || splitOn || preamp !== 0 || tunerOn || dataMode || att || nb || nr || sMeterRaw !== null || swrRaw !== null || ritOn || ritHz !== 0 || filter !== 1 || agc !== 'MID' || duplex !== 'SIMPLEX' || toneOn || poMeter != null)) {
    setHolding(false)
    setLatched(false)
    setTransmitting(false)
    setVfo(null)
    setSplitOn(false)
    setPreamp(0)
    setTunerOn(false)
    setDataMode(false)
    setAtt(false)
    setNb(false)
    setNr(false)
    setSMeterRaw(null)
    setSwrRaw(null)
    setRitOn(false)
    setRitHz(0)
    setFilter(1)
    setAgc('MID')
    setDuplex('SIMPLEX')
    setToneOn(false)
    setPoMeter(null)
  }

  const stopMonitor = () => {
    const audio = rxAudioRef.current
    const stream = rxStreamRef.current
    rxAudioRef.current = null
    rxStreamRef.current = null
    stream?.getTracks().forEach((track) => track.stop())
    if (!audio) return
    audio.pause()
    audio.srcObject = null
  }

  const silenceRx = () => {
    const audio = rxAudioRef.current
    if (!audio) return
    audio.muted = true
    audio.volume = 0
  }

  const restoreRx = () => {
    const audio = rxAudioRef.current
    if (!audio || !monitorWantedRef.current) return
    audio.muted = false
    audio.volume = monitorVolumeRef.current / 100
    if (!audio.paused) return
    void audio.play().catch((error: unknown) => {
      if (!unmountedRef.current) setAudioNote(error instanceof Error ? error.message : '無法恢復監聽')
    })
  }

  const releaseTx = (audio: RoutedAudio | null, stream: MediaStream | null) => {
    if (audio && txAudioRef.current === audio) txAudioRef.current = null
    if (stream && txStreamRef.current === stream) txStreamRef.current = null
    stream?.getTracks().forEach((track) => track.stop())
    if (!audio) return
    audio.muted = true
    audio.pause()
    audio.srcObject = null
  }

  const clearTot = () => {
    if (!totTimerRef.current) return
    window.clearTimeout(totTimerRef.current)
    totTimerRef.current = 0
  }

  const armTot = () => {
    if (totTimerRef.current) return
    totTimerRef.current = window.setTimeout(() => {
      totTimerRef.current = 0
      if (!unmountedRef.current) setAudioNote('發射超過 180 秒，已自動停止')
      forceStopRef.current()
    }, TOT_MS)
  }

  const flushLevel = (key: LevelKey) => {
    const timer = levelTimer.current[key]
    if (timer != null) window.clearTimeout(timer)
    delete levelTimer.current[key]
    const percent = levelPending.current[key]
    if (percent == null || levelSent.current[key] === percent) return
    levelSent.current[key] = percent
    void sendLevelRef.current[key](percent).catch((error: unknown) => {
      if (!unmountedRef.current) faultRef.current(error instanceof Error ? error.message : '未知錯誤')
    })
  }

  const stopTx = async () => {
    pttDesiredRef.current = false
    isTransmittingRef.current = false
    pointerDownRef.current = false
    txGenRef.current += 1
    clearTot()
    if (!unmountedRef.current) {
      setTransmitting(false)
      setHolding(false)
    }
    const audio = txAudioRef.current
    const stream = txStreamRef.current
    txAudioRef.current = null
    txStreamRef.current = null
    try {
      stream?.getTracks().forEach((track) => track.stop())
      if (audio) {
        audio.muted = true
        audio.pause()
        audio.srcObject = null
      }
      if (nativeUsbAudioRef.current) await UsbAudioBridge.stopTxAudio()
    } finally {
      try {
        await setPttRef.current(false)
        console.log('[PTT] TX OFF')
      } catch (error) {
        if (!unmountedRef.current) faultRef.current(error instanceof Error ? error.message : '停止發射失敗')
      }
      restoreRx()
    }
  }

  const noteAudio = (message: string | null) => {
    if (!unmountedRef.current) setAudioNote(message)
  }

  const routeTxMic = async (gen: number) => {
    const outputId = devicesRef.current.tx.trim()
    const blocked = txPlaybackBlocked(outputId, devicesRef.current.speaker, devicesRef.current.mic, catalogRef.current)
    if (blocked) {
      noteAudio(blocked)
      return
    }
    if (!audioSinkSupported()) {
      noteAudio('此瀏覽器不能指定音訊輸出，已中止咪高峰播放，避免迴授到 Mac 喇叭')
      return
    }

    const micId = devicesRef.current.mic
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(micId ? { deviceId: { exact: micId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    })
    if (gen !== txGenRef.current) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }
    if (!pttDesiredRef.current) {
      stream.getTracks().forEach((track) => track.stop())
      await stopTx()
      return
    }

    const audio = new Audio() as RoutedAudio
    audio.autoplay = false
    audio.muted = true
    audio.volume = 0
    audio.srcObject = stream
    txAudioRef.current = audio
    txStreamRef.current = stream
    const abandoned = () => txAudioRef.current !== audio || gen !== txGenRef.current || !pttDesiredRef.current

    if (typeof audio.setSinkId !== 'function') {
      releaseTx(audio, stream)
      noteAudio('無法指定發射輸出，已中止咪高峰播放，避免迴授到 Mac 喇叭')
      return
    }

    try {
      await audio.setSinkId(outputId)
    } catch (error) {
      const dropped = abandoned()
      releaseTx(audio, stream)
      if (dropped) {
        if (gen === txGenRef.current && !pttDesiredRef.current) await stopTx()
        return
      }
      const detail = error instanceof Error ? error.message : 'setSinkId 失敗'
      noteAudio(`無法把咪高峰送到電台（${detail}）。已中止播放，避免迴授到 Mac 喇叭`)
      return
    }

    if (abandoned()) {
      if (txAudioRef.current === audio) releaseTx(audio, stream)
      if (gen === txGenRef.current && !pttDesiredRef.current) await stopTx()
      return
    }
    if ('sinkId' in audio && audio.sinkId !== outputId) {
      releaseTx(audio, stream)
      noteAudio('發射輸出沒有切到電台，已中止播放，避免迴授到 Mac 喇叭')
      return
    }

    try {
      await audio.play()
    } catch (error) {
      const dropped = abandoned()
      releaseTx(audio, stream)
      if (dropped) {
        if (gen === txGenRef.current && !pttDesiredRef.current) await stopTx()
        return
      }
      const detail = error instanceof Error ? error.message : '播放失敗'
      noteAudio(`咪高峰無法送到電台（${detail}）。已中止播放，避免迴授到 Mac 喇叭`)
      return
    }

    if (txAudioRef.current !== audio) return
    if (gen !== txGenRef.current) {
      releaseTx(audio, stream)
      return
    }
    if (!pttDesiredRef.current) {
      await stopTx()
      return
    }
    if ('sinkId' in audio && audio.sinkId !== outputId) {
      releaseTx(audio, stream)
      noteAudio('發射輸出沒有切到電台，已中止播放，避免迴授到 Mac 喇叭')
      return
    }
    audio.volume = 1
    audio.muted = false
    noteAudio(null)
  }

  const startTx = async () => {
    pttDesiredRef.current = true
    isTransmittingRef.current = true
    silenceRx()
    if (!unmountedRef.current) setTransmitting(true)
    if (!connectedRef.current) {
      await stopTx()
      if (!unmountedRef.current) faultRef.current('電台尚未連線')
      return
    }
    if (startingRef.current) return
    startingRef.current = true
    const gen = ++txGenRef.current
    armTot()
    try {
      try {
        await setPttRef.current(true)
        console.log('[PTT] TX ON')
      } catch (error) {
        if (!unmountedRef.current && gen === txGenRef.current) {
          faultRef.current(error instanceof Error ? error.message : '發射指令失敗')
        }
      }
      if (gen !== txGenRef.current) return
      if (!pttDesiredRef.current) {
        await stopTx()
        return
      }
      try {
        if (nativeUsbAudioRef.current) await UsbAudioBridge.startTxAudio()
        else await routeTxMic(gen)
      } catch (error) {
        if (!unmountedRef.current && gen === txGenRef.current) {
          setAudioNote(error instanceof Error ? error.message : '咪高峰路由失敗')
        }
      }
      if (gen !== txGenRef.current) return
      if (!pttDesiredRef.current) await stopTx()
    } finally {
      startingRef.current = false
      if (pttDesiredRef.current && gen !== txGenRef.current) void startTx()
    }
  }

  const releaseHold = () => {
    if (!pointerDownRef.current) return
    pointerDownRef.current = false
    if (!unmountedRef.current) setHolding(false)
    if (latchedRef.current) return
    void stopTx()
  }

  const forceStop = () => {
    latchedRef.current = false
    pointerDownRef.current = false
    if (!unmountedRef.current) {
      setLatched(false)
      setHolding(false)
    }
    void stopTx()
  }

  useEffect(() => {
    faultRef.current = radio.setFault
    readFrequencyRef.current = radio.readFrequency
    readModeRef.current = radio.readMode
    readSMeterRef.current = radio.readSMeter
    readSwrRef.current = radio.readSwr
    readPoRef.current = radio.readPoMeter
    setPttRef.current = radio.setPtt
    sendLevelRef.current = { af: radio.setAfGain, rf: radio.setRfGain, sql: radio.setSquelch, power: radio.setRfPower }
    connectedRef.current = isConnected
    latchedRef.current = latched
    isTransmittingRef.current = transmitting || pttDesiredRef.current
    nativeUsbAudioRef.current = Capacitor.getPlatform() === 'android' && radio.activeTransport === 'usb-otg'
    monitorWantedRef.current = monitorOn
    monitorVolumeRef.current = monitorVolume
    devicesRef.current = { rx: rxInputId, speaker: speakerId, mic: micId, tx: txOutputId }
    stopTxRef.current = stopTx
    releaseHoldRef.current = releaseHold
    forceStopRef.current = forceStop
    stopMonitorRef.current = stopMonitor
    flushLevelsRef.current = () => {
      for (const item of LEVELS) flushLevel(item.key)
    }
  })

  useEffect(() => {
    const media = navigator.mediaDevices
    if (!media?.enumerateDevices) return
    const epoch = audioEpochRef.current
    let cancel = false
    void media.enumerateDevices().then((found) => {
      if (cancel || unmountedRef.current || audioTouchedRef.current || epoch !== audioEpochRef.current) return
      if (!found.some((device) => device.deviceId !== '')) return
      catalogRef.current = found
      setInputs(toChoices(found, 'audioinput'))
      setOutputs(toChoices(found, 'audiooutput'))
      const saved = loadAudioRoute()
      if (!saved) return
      const next = {
        rx: deviceStillThere(found, 'audioinput', saved.rx),
        speaker: deviceStillThere(found, 'audiooutput', saved.speaker),
        mic: deviceStillThere(found, 'audioinput', saved.mic),
        tx: deviceStillThere(found, 'audiooutput', saved.tx),
      }
      devicesRef.current = next
      setRxInputId(next.rx)
      setSpeakerId(next.speaker)
      setMicId(next.mic)
      setTxOutputId(next.tx)
      if (next.rx !== saved.rx || next.speaker !== saved.speaker || next.mic !== saved.mic || next.tx !== saved.tx) {
        writeAudioRoute(next)
      }
    }).catch(() => {
      // 尚未授權時不覆寫已選裝置。
    })
    return () => {
      cancel = true
    }
  }, [])

  const pullRadio = async (withRadio: boolean) => {
    let succeeded = false
    let fault: string | null = null
    const fail = (error: unknown) => {
      if (fault == null) fault = readError(error)
    }
    if (withRadio) {
      try {
        await readFrequencyRef.current()
        succeeded = true
      } catch (error) {
        fail(error)
      }
      try {
        await readModeRef.current()
        succeeded = true
      } catch (error) {
        fail(error)
      }
    }
    if (isTransmittingRef.current) {
      try {
        const reflected = await readSwrRef.current()
        if (!unmountedRef.current) setSwrRaw(reflected)
        succeeded = true
      } catch (error) {
        fail(error)
      }
      try {
        const po = await readPoRef.current()
        if (!unmountedRef.current) setPoMeter(po)
        succeeded = true
      } catch (error) {
        fail(error)
      }
    } else {
      try {
        const meter = await readSMeterRef.current()
        if (!unmountedRef.current) setSMeterRaw(meter)
        succeeded = true
      } catch (error) {
        fail(error)
      }
      try {
        const reflected = await readSwrRef.current()
        if (!unmountedRef.current) setSwrRaw(reflected)
        succeeded = true
      } catch (error) {
        fail(error)
      }
    }
    if (unmountedRef.current) return
    if (succeeded) faultRef.current(null)
    else if (fault) faultRef.current(fault)
  }

  // 掛在面板最外層：連線卡片收合不會卸載這條迴圈。
  useEffect(() => {
    if (!isConnected || !autoSync) return
    let cancelled = false
    let tick = 0
    let timerId = 0
    console.log('[AUTO-SYNC] started')

    const pollLoop = async () => {
      if (cancelled) return
      let succeeded = false
      let fault: string | null = null
      const note = (err: unknown) => {
        console.warn('[AUTO-SYNC] poll error:', err)
        if (fault == null) fault = readError(err)
      }
      try {
        if (isTransmittingRef.current) {
          try {
            const reflected = await readSwrRef.current()
            if (!cancelled) setSwrRaw(reflected)
            succeeded = true
          } catch (err) {
            note(err)
          }
          try {
            const po = await readPoRef.current()
            if (!cancelled && !unmountedRef.current) setPoMeter(po)
            succeeded = true
          } catch (err) {
            note(err)
          }
        } else {
          try {
            const val = await readSMeterRef.current()
            if (!cancelled) setSMeterRaw(val)
            succeeded = true
          } catch (err) {
            note(err)
          }
          if (tick % 2 === 0) {
            try {
              await readFrequencyRef.current()
              succeeded = true
            } catch (err) {
              note(err)
            }
            try {
              await readModeRef.current()
              succeeded = true
            } catch (err) {
              note(err)
            }
            try {
              const reflected = await readSwrRef.current()
              if (!cancelled) setSwrRaw(reflected)
              succeeded = true
            } catch (err) {
              note(err)
            }
          }
        }
        if (!cancelled && !unmountedRef.current) {
          if (succeeded) faultRef.current(null)
          else if (fault) faultRef.current(fault)
        }
      } catch (err) {
        console.warn('[AUTO-SYNC] poll error:', err)
      } finally {
        tick += 1
        if (!cancelled) {
          timerId = window.setTimeout(pollLoop, isTransmittingRef.current ? 250 : 500)
        }
      }
    }

    void pollLoop()
    return () => {
      cancelled = true
      window.clearTimeout(timerId)
      console.log('[AUTO-SYNC] stopped')
    }
  }, [isConnected, autoSync])

  useEffect(() => {
    const becameConnected = isConnected && !wasConnectedRef.current
    if (becameConnected) setIsConnOpen(false)
    if (!isConnected && wasConnectedRef.current) setIsConnOpen(true)
    wasConnectedRef.current = isConnected
  }, [isConnected])

  useEffect(() => {
    if (isConnected) return
    if (Capacitor.getPlatform() === 'android') {
      void UsbAudioBridge.stopMonitor().catch(() => {})
      void UsbAudioBridge.stopTxAudio().catch(() => {})
    }
    if (!pointerDownRef.current && !latchedRef.current && !pttDesiredRef.current && txAudioRef.current == null && txStreamRef.current == null) return
    latchedRef.current = false
    void stopTxRef.current()
  }, [isConnected])

  useEffect(() => {
    const endHold = () => {
      if (!pttDesiredRef.current && !isTransmittingRef.current) return
      releaseHoldRef.current()
    }
    const onBlur = () => {
      if (!pttDesiredRef.current && !isTransmittingRef.current) return
      forceStopRef.current()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      forceStopRef.current()
    }
    const onHide = () => {
      monitorWantedRef.current = false
      stopMonitorRef.current()
      flushLevelsRef.current()
      if (!unmountedRef.current) setMonitorOn(false)
      forceStopRef.current()
    }
    unmountedRef.current = false
    window.addEventListener('pointerup', endHold)
    window.addEventListener('pointercancel', endHold)
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pagehide', onHide)
    return () => {
      unmountedRef.current = true
      window.removeEventListener('pointerup', endHold)
      window.removeEventListener('pointercancel', endHold)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pagehide', onHide)
      monitorWantedRef.current = false
      stopMonitorRef.current()
      flushLevelsRef.current()
      latchedRef.current = false
      void stopTxRef.current()
    }
  }, [])

  const run = async (action: () => Promise<void>) => {
    if (!isConnected || busy) return
    setBusy(true)
    try {
      await action()
    } catch (error) {
      radio.setFault(error instanceof Error ? error.message : '未知錯誤')
    } finally {
      setBusy(false)
    }
  }

  const runControl = async (action: () => Promise<void>) => {
    if (!isConnected) return
    try {
      await action()
    } catch (error) {
      radio.setFault(error instanceof Error ? error.message : '未知錯誤')
    }
  }

  const applyRit = (hz: number) => {
    void runControl(async () => {
      await radio.setRitOffset(hz)
      setRitHz(hz)
    })
  }

  const cycleFilter = () => {
    const mode = radio.mode
    if (mode == null) {
      radio.setFault('請先同步模式')
      return
    }
    const next = (filter === 3 ? 1 : filter + 1) as FilterSlot
    void runControl(async () => {
      await radio.setFilter(radioModeByte(mode), next)
      setFilter(next)
    })
  }

  const cycleAgc = () => {
    const next = AGC_ORDER[(AGC_ORDER.indexOf(agc) + 1) % AGC_ORDER.length] ?? 'MID'
    void runControl(async () => {
      await radio.setAgc(next)
      setAgc(next)
    })
  }

  const sendCw = (text: string) => {
    void runControl(async () => {
      await radio.sendCwMessage(text)
      if (text !== '') setCwText(text)
    })
  }

  const applyDraft = () => {
    const hz = mhzTextToHz(draft)
    if (hz == null) {
      radio.setFault('請輸入大於 0 的 MHz，例如 14.074 或 433.5')
      return
    }
    void run(() => radio.tuneHz(hz))
  }

  const step = (direction: -1 | 1) => {
    const current = radio.frequencyHz
    if (current == null) return
    void run(() => radio.tuneHz(current + direction * stepHz))
  }

  const queueLevel = (key: LevelKey, percent: number) => {
    setLevels((current) => ({ ...current, [key]: percent }))
    levelPending.current[key] = percent
    const existing = levelTimer.current[key]
    if (existing != null) window.clearTimeout(existing)
    levelTimer.current[key] = window.setTimeout(() => flushLevel(key), LEVEL_DEBOUNCE_MS)
  }

  const startMonitor = async (rxId: string, speaker: string) => {
    stopMonitor()
    const blocked = monitorFeedback(rxId, speaker, catalogRef.current)
    if (blocked) throw new Error(blocked)
    if (!speaker) throw new Error('請先選擇 Mac 播放喇叭')
    if (!audioSinkSupported()) throw new Error('此瀏覽器不能指定喇叭輸出')
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: rxId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    })
    const audio = new Audio() as RoutedAudio
    audio.autoplay = false
    audio.muted = true
    audio.volume = 0
    audio.srcObject = stream
    rxAudioRef.current = audio
    rxStreamRef.current = stream
    try {
      if (typeof audio.setSinkId !== 'function') throw new Error('此瀏覽器不能指定喇叭輸出')
      await audio.setSinkId(speaker)
      if (!monitorWantedRef.current || rxAudioRef.current !== audio) {
        stopMonitor()
        return
      }
      if (pttDesiredRef.current) return
      audio.muted = false
      audio.volume = monitorVolumeRef.current / 100
      await audio.play()
    } catch (error) {
      stopMonitor()
      throw error
    }
  }

  const failMonitor = (error: unknown) => {
    monitorWantedRef.current = false
    setMonitorOn(false)
    setAudioNote(error instanceof Error ? error.message : '無法開啟監聽')
  }

  const toggleMonitor = () => {
    if (nativeUsbAudioRef.current) {
      const next = !monitorOn
      monitorWantedRef.current = next
      setMonitorOn(next)
      setAudioNote(null)
      if (!next) {
        void UsbAudioBridge.stopMonitor()
        return
      }
      void UsbAudioBridge.startMonitor({ volume: monitorVolumeRef.current / 100 }).catch(failMonitor)
      return
    }
    const next = !monitorOn
    if (next) {
      const blocked = monitorFeedback(devicesRef.current.rx, devicesRef.current.speaker, catalogRef.current)
      if (blocked) {
        monitorWantedRef.current = false
        setMonitorOn(false)
        setAudioNote(blocked)
        return
      }
    }
    monitorWantedRef.current = next
    setMonitorOn(next)
    setAudioNote(null)
    if (!next) {
      stopMonitor()
      return
    }
    void startMonitor(devicesRef.current.rx, devicesRef.current.speaker).catch(failMonitor)
  }

  const commitAudioRoute = (patch: Partial<AudioRoute>): AudioRoute => {
    audioTouchedRef.current = true
    const next = { ...devicesRef.current, ...patch }
    devicesRef.current = next
    writeAudioRoute(next)
    return next
  }

  const scanAudio = async () => {
    if (nativeUsbAudioRef.current) {
      setScanning(true)
      setAudioNote(null)
      try {
        const found = await UsbAudioBridge.getAudioDevices()
        if (found.usbInput && found.builtinSpeaker) {
          monitorWantedRef.current = true
          setMonitorOn(true)
          await UsbAudioBridge.startMonitor({ volume: monitorVolumeRef.current / 100 })
          setAudioNote(found.usbOutput && found.builtinMic ? null : '已開啟手機喇叭監聽。發射前還需要手機咪與 USB 音訊輸出。')
        } else {
          monitorWantedRef.current = false
          setMonitorOn(false)
          await UsbAudioBridge.stopMonitor()
          setAudioNote('為防止音訊迴授（Feedback），電台接收輸入必須為 USB Audio CODEC')
        }
      } catch (error) {
        monitorWantedRef.current = false
        setMonitorOn(false)
        setAudioNote(error instanceof Error ? error.message : '無法掃描 USB 音訊')
      } finally {
        setScanning(false)
      }
      return
    }
    const media = navigator.mediaDevices
    if (!media?.enumerateDevices || !media.getUserMedia) {
      setAudioNote('這個環境不能列舉音訊裝置')
      return
    }
    setScanning(true)
    setAudioNote(null)
    const epoch = ++audioEpochRef.current
    try {
      const temp = await media.getUserMedia({ audio: true })
      temp.getTracks().forEach((track) => track.stop())
      if (epoch !== audioEpochRef.current) return
      const found = await media.enumerateDevices()
      catalogRef.current = found
      setInputs(toChoices(found, 'audioinput'))
      setOutputs(toChoices(found, 'audiooutput'))
      const next = pairAudioDevices(found)
      audioTouchedRef.current = true
      devicesRef.current = next
      writeAudioRoute(next)
      setRxInputId(next.rx)
      setSpeakerId(next.speaker)
      setMicId(next.mic)
      setTxOutputId(next.tx)
      const matchedRxInputId = next.rx
      const matchedMacSpeakerId = next.speaker
      const blocked = monitorFeedback(matchedRxInputId, matchedMacSpeakerId, found)
      if (matchedRxInputId && matchedMacSpeakerId && !blocked) {
        monitorWantedRef.current = true
        setMonitorOn(true)
        void startMonitor(matchedRxInputId, matchedMacSpeakerId).catch(failMonitor)
      } else {
        monitorWantedRef.current = false
        setMonitorOn(false)
        stopMonitor()
        if (matchedRxInputId && blocked) setAudioNote(blocked)
      }
    } catch (error) {
      setAudioNote(error instanceof Error ? error.message : '無法取得音訊裝置')
    } finally {
      setScanning(false)
    }
  }

  const onPttDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (!isConnected) return
    event.preventDefault()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 指標可能已經結束。
    }
    pointerDownRef.current = true
    setHolding(true)
    void startTx()
  }

  const onPttRelease = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        // 指標可能已經結束。
      }
    }
    releaseHold()
  }

  const toggleLatch = () => {
    if (!isConnected) return
    const next = !latchedRef.current
    latchedRef.current = next
    setLatched(next)
    if (next) {
      void startTx()
      return
    }
    void stopTx()
  }

  const saveMemory = () => {
    const name = memoryName.trim()
    if (!name) {
      radio.setFault('請輸入頻道名稱')
      return
    }
    if (radio.frequencyHz == null || radio.mode == null) {
      radio.setFault('請先同步或設定目前頻率與模式')
      return
    }
    const next = [{ id: memoryId(), name: name.slice(0, 32), hz: radio.frequencyHz, mode: radio.mode }, ...memories]
    setMemories(next)
    writeMemories(next)
    setMemoryName('')
    setNaming(false)
    radio.setFault(null)
  }

  const pttHot = holding || latched || transmitting
  const preampLabel = preamp === 0 ? 'OFF' : preamp === 1 ? 'P.AMP1' : 'P.AMP2'
  const androidUsbAudio = Capacitor.getPlatform() === 'android' && radio.activeTransport === 'usb-otg'
  const is7300 = radio.radioModel === 'IC-7300'
  const modes = is7300 ? IC7300_MODES : ALL_MODES
  const bands = is7300 ? BANDS.filter((band) => band.id !== '2m' && band.id !== '70cm') : BANDS
  const ft8Bands = FT8_BANDS.filter((band) => !band.ic705Only || !is7300)
  const jtdxCivAddress = is7300 ? '94' : 'A4'

  const applyFt8Band = (mhz: number) => {
    void run(async () => {
      await radio.setFt8Preset(Math.round(mhz * 1e6))
      setDataMode(true)
      setPreamp(0)
      setAtt(false)
      setNb(false)
      setNr(false)
      setFilter(1)
      setJtdxNote(null)
    })
  }

  const toggleDataMode = () => {
    void runControl(async () => {
      const next = !dataMode
      await radio.setDataMode(next, 1)
      setDataMode(next)
      setJtdxNote(null)
    })
  }

  const releaseForJtdx = () => {
    monitorWantedRef.current = false
    setMonitorOn(false)
    stopMonitor()
    if (Capacitor.getPlatform() === 'android') {
      void UsbAudioBridge.stopMonitor().catch(() => {})
      void UsbAudioBridge.stopTxAudio().catch(() => {})
    }
    void stopTxRef.current()
    void radio.disconnect().then(() => {
      if (!unmountedRef.current) {
        setJtdxNote(`串口已釋放，現在可開啟 JTDX 連線至 ${radio.radioModel}`)
      }
    })
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" data-testid="ic705-remote">
      <div className="mx-auto grid w-full max-w-[1600px] grid-cols-1 items-start gap-3 lg:grid-cols-12">
        <div className="grid gap-3 lg:col-span-4" data-testid="ic705-col-left">
        <section className="rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="ic705-conn-card">
          <div
            className="flex cursor-pointer items-center justify-between gap-2 select-none"
            role="button"
            tabIndex={0}
            aria-expanded={isConnOpen}
            data-testid="ic705-conn-toggle"
            onClick={() => setIsConnOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              setIsConnOpen((open) => !open)
            }}
          >
            <span className="text-[11px] text-radar-dim">{isConnOpen ? '▼ 連線狀態與同步' : '▶ 連線狀態與同步'}</span>
            {isConnOpen ? null : (
              <span className="flex items-center gap-2">
                <span className={`font-mono text-[10px] ${isConnected ? 'text-radar-green' : 'text-radar-dim'}`} data-testid="ic705-conn-compact">
                  {radio.picking ? '選擇中' : isConnected ? '已連線' : '未連線'}
                </span>
                {isConnected ? (
                  <button
                    type="button"
                    className="inline-flex min-h-7 items-center rounded-md border border-radar-edge bg-radar-surface px-2 text-[10px] font-medium text-radar-label"
                    data-testid="ic705-conn-disconnect"
                    onClick={(event) => {
                      event.stopPropagation()
                      void radio.disconnect()
                    }}
                  >
                    斷開
                  </button>
                ) : null}
              </span>
            )}
          </div>
          {isConnOpen ? (
            <>
              <div className="mt-2">
                <Ic705ConnectionBar radio={radio} />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={`min-h-12 ${buttonPrimaryClass}`}
                  data-testid="ic705-sync"
                  disabled={!isConnected || busy}
                  onClick={() => {
                    if (!isConnected || busy) return
                    setBusy(true)
                    void pullRadio(true).finally(() => setBusy(false))
                  }}
                >
                  同步電台狀態
                </button>
                <label className={`flex min-h-12 items-center gap-2 text-sm font-medium ${autoSync ? 'text-radar-green' : 'text-radar-ink'}`}>
                  <input
                    type="checkbox"
                    className="accent-radar-green"
                    data-testid="ic705-poll"
                    checked={autoSync}
                    disabled={!isConnected}
                    onChange={(event) => setAutoSync(event.target.checked)}
                  />
                  自動同步電台狀態
                </label>
              </div>
              <p className="mt-2 text-[11px] leading-4 text-radar-dim">連線後即開始同步。接收時每 500 ms 更新 S 表，並約每 1 秒更新頻率與模式；發射時每 250 ms 更新 SWR 與輸出功率。</p>
            </>
          ) : null}
        </section>

        <Block title="VFO 頻率">
          <div className="mt-2">
            <SignalMeter sMeterRaw={sMeterRaw} swrRaw={swrRaw} transmitting={transmitting} po={poMeter} />
          </div>
          <p className="metric mt-2 font-mono text-4xl leading-tight tracking-tight break-all text-radar-ink tabular-nums lg:text-5xl" data-testid="ic705-vfo">
            {radio.frequencyHz == null ? '— MHz' : formatFrequencyMhz(radio.frequencyHz / 1e6)}
          </p>
          <form
            className="mt-3 flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              applyDraft()
            }}
          >
            <label className="min-w-0 flex-1 text-[11px] text-radar-dim">
              直接輸入頻率 (MHz)
              <input
                className={`${fieldClass} mt-1`}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                placeholder="14.074"
                aria-label="直接輸入頻率"
                data-testid="ic705-frequency-input"
                value={draft}
                disabled={!isConnected}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
            <button type="submit" className={`min-h-12 ${buttonClass}`} data-testid="ic705-frequency-apply" disabled={!isConnected || busy}>
              設定
            </button>
          </form>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <button type="button" className={`min-h-12 min-w-12 text-lg ${buttonClass}`} data-testid="ic705-step-down" disabled={!isConnected || radio.frequencyHz == null || busy} onClick={() => step(-1)}>
              −
            </button>
            <button type="button" className={`min-h-12 min-w-12 text-lg ${buttonClass}`} data-testid="ic705-step-up" disabled={!isConnected || radio.frequencyHz == null || busy} onClick={() => step(1)}>
              +
            </button>
            <label className="min-w-0 flex-1 text-[11px] text-radar-dim">
              步進
              <select
                className={`${fieldClass} mt-1 text-xs`}
                aria-label="步進"
                data-testid="ic705-step"
                value={stepHz}
                onChange={(event) => setStepHz(Number(event.target.value))}
              >
                {STEPS.map((item) => (
                  <option key={item.hz} value={item.hz}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="ic705-rit">
            <button
              type="button"
              className={`min-h-9 px-2 text-[11px] ${ritOn ? buttonOnClass : buttonClass}`}
              data-testid="ic705-rit-toggle"
              aria-pressed={ritOn}
              disabled={!isConnected}
              onClick={() => void runControl(async () => {
                const next = !ritOn
                await radio.setRitEnabled(next)
                setRitOn(next)
              })}
            >
              RIT
            </button>
            <span className="font-mono text-[11px] text-radar-ink tabular-nums" data-testid="ic705-rit-hz">{formatRit(ritHz)}</span>
            <button type="button" className={`min-h-9 px-2 text-[11px] ${buttonClass}`} data-testid="ic705-rit-minus" disabled={!isConnected} onClick={() => applyRit(-100)}>-100Hz</button>
            <button type="button" className={`min-h-9 px-2 text-[11px] ${ritHz === 0 ? buttonOnClass : buttonClass}`} data-testid="ic705-rit-zero" disabled={!isConnected} onClick={() => applyRit(0)}>0</button>
            <button type="button" className={`min-h-9 px-2 text-[11px] ${buttonClass}`} data-testid="ic705-rit-plus" disabled={!isConnected} onClick={() => applyRit(100)}>+100Hz</button>
          </div>
        </Block>

        <Block title="VFO 與抗干擾">
          <div className="mt-2 grid grid-cols-4 gap-2 lg:grid-cols-5">
            <ToggleButton testId="ic705-vfo-a" pressed={vfo === 'A'} disabled={!isConnected} onClick={() => void runControl(async () => { await radio.selectVfo('A'); setVfo('A'); await radio.sync() })}>
              VFO A
            </ToggleButton>
            <ToggleButton testId="ic705-vfo-b" pressed={vfo === 'B'} disabled={!isConnected} onClick={() => void runControl(async () => { await radio.selectVfo('B'); setVfo('B'); await radio.sync() })}>
              VFO B
            </ToggleButton>
            <ToggleButton testId="ic705-vfo-swap" pressed={false} disabled={!isConnected} onClick={() => void runControl(async () => { await radio.swapVfo(); await radio.sync() })}>
              A↔B
            </ToggleButton>
            <ToggleButton testId="ic705-split" pressed={splitOn} disabled={!isConnected} onClick={() => void runControl(async () => { const next = !splitOn; await radio.setSplit(next); setSplitOn(next) })}>
              SPLIT
            </ToggleButton>
            <ToggleButton testId="ic705-preamp" pressed={preamp !== 0} disabled={!isConnected} onClick={() => void runControl(async () => { const next = ((preamp + 1) % 3) as PreampLevel; await radio.setPreamp(next); setPreamp(next) })}>
              <span>P.AMP</span>
              <span className="font-mono text-[10px]">{preampLabel}</span>
            </ToggleButton>
            {is7300 ? (
              <>
                <ToggleButton
                  testId="ic705-tuner"
                  pressed={tunerOn}
                  disabled={!isConnected}
                  onClick={() => void runControl(async () => {
                    const next = !tunerOn
                    await radio.setTuner(next ? 'ON' : 'OFF')
                    setTunerOn(next)
                  })}
                >
                  <span>TUNER</span>
                  <span className="font-mono text-[10px]">{tunerOn ? 'ON' : 'OFF'}</span>
                </ToggleButton>
                <ToggleButton
                  testId="ic705-tune"
                  pressed={false}
                  disabled={!isConnected}
                  onClick={() => void runControl(async () => {
                    await radio.setTuner('TUNE')
                    setTunerOn(true)
                  })}
                >
                  TUNE
                </ToggleButton>
              </>
            ) : null}
            <ToggleButton testId="ic705-att" pressed={att} disabled={!isConnected} onClick={() => void runControl(async () => { const next = !att; await radio.setAttenuator(next); setAtt(next) })}>
              ATT
            </ToggleButton>
            <ToggleButton testId="ic705-nb" pressed={nb} disabled={!isConnected} onClick={() => void runControl(async () => { const next = !nb; await radio.setNb(next); setNb(next) })}>
              NB
            </ToggleButton>
            <ToggleButton testId="ic705-nr" pressed={nr} disabled={!isConnected} onClick={() => void runControl(async () => { const next = !nr; await radio.setNr(next); setNr(next) })}>
              NR
            </ToggleButton>
            <ToggleButton testId="ic705-filter" pressed={filter !== 1} disabled={!isConnected || radio.mode == null} onClick={cycleFilter}>
              <span>FIL</span>
              <span className="font-mono text-[10px]">FIL{filter}</span>
            </ToggleButton>
            <ToggleButton testId="ic705-agc" pressed={agc !== 'MID'} disabled={!isConnected} onClick={cycleAgc}>
              <span>AGC</span>
              <span className="font-mono text-[10px]">{agc}</span>
            </ToggleButton>
          </div>
        </Block>
        </div>

        <div className="grid gap-3 lg:col-span-4" data-testid="ic705-col-mid">
        <Block
          title="模式"
          extra={(
            <button type="button" className={`min-h-8 px-2 text-[11px] ${buttonClass}`} data-testid="ic705-qso-open" onClick={() => setQsoOpen(true)}>
              記錄 QSO
            </button>
          )}
        >
          <div className="mt-2 grid grid-cols-4 gap-2">
            {modes.map((item) => (
              <button
                key={item}
                type="button"
                className={`min-h-12 ${radio.mode === item ? buttonOnClass : buttonClass}`}
                data-testid={`remote-mode-${item.toLowerCase()}`}
                aria-pressed={radio.mode === item}
                disabled={!isConnected || busy}
                onClick={() => void run(() => radio.setMode(item))}
              >
                {item}
              </button>
            ))}
          </div>
          {radio.mode === 'FM' ? (
            <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="ic705-fm-tools">
              {DUPLEX_OPTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`min-h-9 px-2 text-[11px] ${duplex === item.id ? buttonOnClass : buttonClass}`}
                  data-testid={`ic705-duplex-${item.id === 'SIMPLEX' ? 'simplex' : item.id === 'DUP-' ? 'minus' : 'plus'}`}
                  aria-pressed={duplex === item.id}
                  disabled={!isConnected}
                  onClick={() => void runControl(async () => {
                    await radio.setDuplex(item.id)
                    setDuplex(item.id)
                  })}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                className={`min-h-9 px-2 text-[11px] ${toneOn ? buttonOnClass : buttonClass}`}
                data-testid="ic705-tone"
                aria-pressed={toneOn}
                disabled={!isConnected}
                onClick={() => void runControl(async () => {
                  const next = !toneOn
                  await radio.setToneEnabled(next)
                  setToneOn(next)
                })}
              >
                Tone
              </button>
              <label className="min-w-0 text-[11px] text-radar-dim">
                CTCSS
                <select
                  className={`${fieldClass} mt-1 text-xs`}
                  aria-label="CTCSS 亞音頻"
                  data-testid="ic705-ctcss"
                  value={toneHz10}
                  disabled={!isConnected}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    void runControl(async () => {
                      await radio.setToneFreq(next)
                      setToneHz10(next)
                    })
                  }}
                >
                  {CTCSS_TONES.map((tone) => (
                    <option key={tone} value={tone}>{formatTone(tone)}</option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
          {radio.mode === 'CW' ? (
            <div className="mt-2 grid gap-2" data-testid="ic705-cw-tools">
              <div className="flex flex-wrap gap-2">
                {CW_PRESETS.map((preset) => (
                  <button key={preset} type="button" className={`min-h-9 px-2 text-[11px] ${buttonClass}`} data-testid={`ic705-cw-${preset === 'CQ DE VR2YIM' ? 'cq' : preset === '599 TU' ? '599' : '73'}`} disabled={!isConnected} onClick={() => sendCw(preset)}>
                    {preset}
                  </button>
                ))}
                <button type="button" className={`min-h-9 px-2 text-[11px] ${buttonClass}`} data-testid="ic705-cw-stop" disabled={!isConnected} onClick={() => sendCw('')}>
                  停止
                </button>
              </div>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  sendCw(cwText)
                }}
              >
                <input
                  className={`${fieldClass} font-mono text-xs uppercase`}
                  aria-label="自訂 CW 發報"
                  data-testid="ic705-cw-text"
                  maxLength={30}
                  value={cwText}
                  disabled={!isConnected}
                  onChange={(event) => setCwText(event.target.value.toUpperCase())}
                />
                <button type="submit" className={`min-h-9 shrink-0 px-2 text-[11px] ${buttonPrimaryClass}`} data-testid="ic705-cw-send" disabled={!isConnected}>
                  發報
                </button>
              </form>
            </div>
          ) : null}
        </Block>

        <Block title="波段">
          <div className="mt-2 grid grid-cols-3 gap-2">
            {bands.map((band) => {
              const selected = radio.mode === band.mode && radio.frequencyHz != null && Math.abs(radio.frequencyHz - Math.round(band.mhz * 1e6)) < 1
              return (
                <button
                  key={band.id}
                  type="button"
                  className={`min-h-14 flex-col lg:min-h-11 ${selected ? buttonOnClass : buttonClass}`}
                  data-testid={`ic705-band-${band.id}`}
                  aria-pressed={selected}
                  disabled={!isConnected || busy}
                  onClick={() =>
                    void run(async () => {
                      await radio.tuneHz(Math.round(band.mhz * 1e6))
                      await radio.setMode(band.mode)
                    })
                  }
                >
                  <span>{band.label}</span>
                  <span className="font-mono text-[10px] tabular-nums">{band.mode}</span>
                </button>
              )
            })}
          </div>
        </Block>

        <Block title="FT8 / JTDX" testId="ic705-ft8">
          <p className="mt-2 text-[11px] leading-4 text-radar-dim">
            一鍵切到標準 FT8 頻率並進入 USB-D；要用 JTDX 前請先釋放串口，避免兩邊搶同一條 CI-V。
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {ft8Bands.map((band) => {
              const hz = Math.round(band.mhz * 1e6)
              const selected = dataMode && radio.mode === 'USB' && radio.frequencyHz != null && Math.abs(radio.frequencyHz - hz) < 1
              return (
                <button
                  key={band.id}
                  type="button"
                  className={`min-h-14 flex-col lg:min-h-11 ${selected ? buttonOnClass : buttonClass}`}
                  data-testid={`ic705-ft8-${band.id}`}
                  aria-pressed={selected}
                  disabled={!isConnected || busy}
                  onClick={() => applyFt8Band(band.mhz)}
                >
                  <span>{band.label}</span>
                  <span className="font-mono text-[10px] tabular-nums">{band.mhz.toFixed(3)}</span>
                </button>
              )
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={`min-h-12 px-3 ${dataMode ? buttonOnClass : buttonClass}`}
              data-testid="ic705-usb-d"
              aria-pressed={dataMode}
              disabled={!isConnected || busy}
              onClick={toggleDataMode}
            >
              USB-D {dataMode ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className={`min-h-12 px-3 ${buttonPrimaryClass}`}
              data-testid="ic705-release-jtdx"
              disabled={busy}
              onClick={releaseForJtdx}
            >
              交給 JTDX（釋放串口與音訊）
            </button>
          </div>
          <div className="mt-3 rounded-md border border-radar-line bg-radar-plot/40 p-2 text-[11px] leading-4 text-radar-dim" data-testid="ic705-jtdx-tips">
            <p className="font-medium text-radar-ink">JTDX 參數速查（{radio.radioModel}）</p>
            <p className="mt-1 font-mono tabular-nums">CI-V 地址 {jtdxCivAddress} · 鮑率 19200 · 模式 Data/Pkt · 聲卡 USB Audio CODEC</p>
          </div>
          {jtdxNote ? <p className="mt-2 text-[11px] leading-4 text-radar-green" data-testid="ic705-jtdx-note">{jtdxNote}</p> : null}
        </Block>

        <Block title="音量與增益">
          <p className="mt-2 text-[11px] leading-4 text-radar-dim">拖動後約 150 ms 送出。打開面板時不會改動電台上的電平。</p>
          <div className="mt-2 grid gap-2 lg:grid-cols-2">
            {LEVELS.map((item) => (
              <label key={item.key} className="block text-[11px] text-radar-dim">
                <span className="flex items-baseline justify-between gap-3">
                  <span>{item.label}</span>
                  <span className="font-mono text-sm text-radar-ink tabular-nums">{levels[item.key]}%</span>
                </span>
                <input
                  type="range"
                  className="mt-1 h-11 w-full cursor-pointer accent-radar-green disabled:cursor-not-allowed disabled:opacity-60 lg:h-8"
                  min={0}
                  max={100}
                  step={1}
                  aria-label={item.label}
                  data-testid={item.testId}
                  value={levels[item.key]}
                  disabled={!isConnected}
                  onChange={(event) => queueLevel(item.key, Number(event.target.value))}
                  onPointerUp={() => flushLevel(item.key)}
                  onBlur={() => flushLevel(item.key)}
                />
              </label>
            ))}
          </div>
        </Block>

        <Block title="常用頻道" testId="ic705-memories">
          <div className="mt-2 grid max-h-64 gap-2 overflow-y-auto pr-1 lg:max-h-24">
            {[...BUILTIN_MEMORIES, ...memories].map((item) => {
              const custom = memories.some((memory) => memory.id === item.id)
              return (
                <div key={item.id} className="flex gap-2">
                  <button
                    type="button"
                    className={`min-h-14 flex-1 flex-col ${buttonClass}`}
                    data-testid={`ic705-memory-${item.id}`}
                    disabled={!isConnected || busy}
                    onClick={() =>
                      void run(async () => {
                        await radio.tuneHz(item.hz)
                        await radio.setMode(item.mode)
                      })
                    }
                  >
                    <span>{item.name}</span>
                    <span className="font-mono text-[10px] tabular-nums">
                      {formatFrequencyMhz(item.hz / 1e6)} {item.mode}
                    </span>
                  </button>
                  {custom ? (
                    <button
                      type="button"
                      className={`min-h-14 min-w-14 ${buttonClass}`}
                      aria-label={`刪除 ${item.name}`}
                      data-testid={`ic705-memory-delete-${item.id}`}
                      onClick={() => {
                        const next = memories.filter((memory) => memory.id !== item.id)
                        setMemories(next)
                        writeMemories(next)
                      }}
                    >
                      刪除
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
          {naming ? (
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                saveMemory()
              }}
            >
              <label className="min-w-0 flex-1 text-[11px] text-radar-dim">
                頻道名稱
                <input
                  className={`${fieldClass} mt-1 font-sans`}
                  aria-label="頻道名稱"
                  data-testid="ic705-memory-name"
                  maxLength={32}
                  value={memoryName}
                  onChange={(event) => setMemoryName(event.target.value)}
                />
              </label>
              <button type="submit" className={`min-h-12 ${buttonPrimaryClass}`} data-testid="ic705-memory-save">
                儲存
              </button>
              <button type="button" className={`min-h-12 ${buttonClass}`} onClick={() => { setNaming(false); setMemoryName('') }}>
                取消
              </button>
            </form>
          ) : (
            <button
              type="button"
              className={`mt-3 min-h-12 ${buttonClass}`}
              data-testid="ic705-memory-add"
              disabled={!isConnected}
              onClick={() => {
                if (radio.frequencyHz == null || radio.mode == null) {
                  radio.setFault('請先同步或設定目前頻率與模式')
                  return
                }
                setNaming(true)
              }}
            >
              + 儲存目前頻率
            </button>
          )}
        </Block>
        </div>

        <div className="grid content-start gap-3 lg:col-span-4" data-testid="ic705-col-right">
        <Block title={androidUsbAudio ? '手機 USB 音訊與 PTT' : '電腦 USB 雙向音訊與 PTT'} testId="ic705-audio">
          {androidUsbAudio ? (
            <>
              <p className="mt-2 text-[11px] leading-4 text-radar-dim">
                監聽從 IC-705 USB 音訊送到手機喇叭。發射時先切斷喇叭，再把手機咪送到電台 USB 輸出。
              </p>
              <button type="button" className={`mt-3 min-h-12 ${buttonClass}`} data-testid="ic705-audio-scan" disabled={scanning || transmitting} onClick={() => void scanAudio()}>
                {scanning ? '掃描中…' : '掃描 USB 音訊裝置'}
              </button>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className={`flex min-h-12 items-center gap-2 text-sm font-medium ${monitorOn ? 'text-radar-green' : 'text-radar-ink'}`}>
                  <input type="checkbox" className="accent-radar-green" data-testid="ic705-monitor" checked={monitorOn} disabled={transmitting} onChange={toggleMonitor} />
                  手機喇叭監聽
                </label>
              </div>
              <label className="mt-2 block text-[11px] text-radar-dim">
                <span className="flex items-baseline justify-between gap-3">
                  <span>監聽音量</span>
                  <span className="font-mono text-sm text-radar-ink tabular-nums">{monitorVolume}%</span>
                </span>
                <input
                  type="range"
                  className="mt-1 h-11 w-full cursor-pointer accent-radar-green"
                  min={0}
                  max={100}
                  step={1}
                  aria-label="監聽音量"
                  data-testid="ic705-monitor-volume"
                  value={monitorVolume}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    monitorVolumeRef.current = next
                    setMonitorVolume(next)
                    void UsbAudioBridge.setMonitorVolume({ volume: next / 100 }).catch(() => {})
                  }}
                />
              </label>
            </>
          ) : (
            <>
          <p className="mt-2 text-[11px] leading-4 text-radar-dim">
            {Capacitor.getPlatform() === 'android'
              ? '藍牙連線只送 CI-V。要用手機喇叭與咪高峰，請改用 USB OTG 連線。'
              : canRouteAudio
              ? '監聽從電台接收輸入送到 Mac 喇叭，並關閉回音消除。發射時先切斷喇叭；咪高峰必須成功切到電台發射輸出才會播放。'
              : '此瀏覽器不能指定音訊輸出。按住發射只送 CI-V PTT，不會把咪高峰播到 Mac 喇叭。'}
          </p>
          <button type="button" className={`mt-3 min-h-12 ${buttonClass}`} data-testid="ic705-audio-scan" disabled={scanning || transmitting} onClick={() => void scanAudio()}>
            {scanning ? '掃描中…' : '掃描音訊裝置'}
          </button>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <DeviceSelect label="電台接收輸入" testId="ic705-rx-input" value={rxInputId} options={inputs} disabled={transmitting} onChange={(next) => {
              setRxInputId(next)
              const route = commitAudioRoute({ rx: next })
              if (!monitorWantedRef.current) return
              void startMonitor(route.rx, route.speaker).catch(failMonitor)
            }} />
            <DeviceSelect label="Mac 播放喇叭" testId="ic705-speaker" value={speakerId} options={outputs} disabled={transmitting} onChange={(next) => {
              setSpeakerId(next)
              const route = commitAudioRoute({ speaker: next })
              const blocked = monitorWantedRef.current ? monitorFeedback(route.rx, route.speaker, catalogRef.current) : null
              if (blocked) {
                monitorWantedRef.current = false
                setMonitorOn(false)
                stopMonitor()
                setAudioNote(blocked)
                return
              }
              const audio = rxAudioRef.current
              if (!audio || !next || typeof audio.setSinkId !== 'function') return
              void audio.setSinkId(next).catch((error: unknown) => {
                setAudioNote(error instanceof Error ? error.message : '無法切換喇叭')
              })
            }} />
            <DeviceSelect label="Mac 講話咪高峰" testId="ic705-mic" value={micId} options={inputs} disabled={transmitting} onChange={(next) => {
              setMicId(next)
              commitAudioRoute({ mic: next })
            }} />
            <DeviceSelect label="電台發射輸出" testId="ic705-tx-output" value={txOutputId} options={outputs} disabled={transmitting} onChange={(next) => {
              setTxOutputId(next)
              commitAudioRoute({ tx: next })
            }} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className={`flex min-h-12 items-center gap-2 text-sm font-medium ${monitorOn ? 'text-radar-green' : 'text-radar-ink'}`}>
              <input type="checkbox" className="accent-radar-green" data-testid="ic705-monitor" checked={monitorOn} disabled={transmitting} onChange={toggleMonitor} />
              Mac 喇叭監聽
            </label>
          </div>
          <label className="mt-2 block text-[11px] text-radar-dim">
            <span className="flex items-baseline justify-between gap-3">
              <span>監聽音量</span>
              <span className="font-mono text-sm text-radar-ink tabular-nums">{monitorVolume}%</span>
            </span>
            <input
              type="range"
              className="mt-1 h-11 w-full cursor-pointer accent-radar-green"
              min={0}
              max={100}
              step={1}
              aria-label="監聽音量"
              data-testid="ic705-monitor-volume"
              value={monitorVolume}
              onChange={(event) => {
                const next = Number(event.target.value)
                monitorVolumeRef.current = next
                setMonitorVolume(next)
                const audio = rxAudioRef.current
                if (audio && !pttDesiredRef.current) audio.volume = next / 100
              }}
            />
          </label>
            </>
          )}
          {audioNote ? <p className="mt-2 text-[11px] leading-4 text-radar-amber" data-testid="ic705-audio-note">{audioNote}</p> : null}
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
            <button
              type="button"
              className={`min-h-24 w-full touch-none px-4 text-base select-none disabled:opacity-50 ${pttHot ? 'rounded-md bg-radar-red font-bold text-white ring-2 ring-radar-red-line' : buttonDangerClass}`}
              data-testid="ic705-ptt"
              aria-pressed={pttHot}
              disabled={!isConnected}
              onContextMenu={(event) => event.preventDefault()}
              onPointerDown={onPttDown}
              onPointerUp={onPttRelease}
              onPointerCancel={onPttRelease}
            >
              {pttHot ? '發射中' : '按住發射 (PTT)'}
            </button>
            <button
              type="button"
              className={`min-h-14 sm:min-w-28 ${latched ? buttonOnClass : buttonClass}`}
              data-testid="ic705-ptt-lock"
              aria-pressed={latched}
              disabled={!isConnected}
              onClick={toggleLatch}
            >
              {latched ? '解除鎖定' : '鎖定發射'}
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-4 text-radar-dim">放開、Esc、視窗失焦或連續 180 秒都會停止發射。</p>
        </Block>
        </div>
      </div>
      {qsoOpen ? createPortal(
        <QsoDialog
          hz={radio.frequencyHz}
          mode={radio.mode}
          onClose={() => setQsoOpen(false)}
          onFault={radio.setFault}
        />,
        document.body,
      ) : null}
    </div>
  )
}

function Block({ title, children, testId, extra }: { title: string; children: ReactNode; testId?: string; extra?: ReactNode }) {
  return (
    <section className="rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  )
}

function ToggleButton({
  children,
  pressed,
  disabled,
  testId,
  onClick,
}: {
  children: ReactNode
  pressed: boolean
  disabled: boolean
  testId: string
  onClick: () => void
}) {
  return (
    <button type="button" className={`min-h-14 flex-col px-1 ${pressed ? buttonOnClass : buttonClass}`} data-testid={testId} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  )
}

function SignalMeter({ sMeterRaw, swrRaw, transmitting, po }: { sMeterRaw: number | null; swrRaw: number | null; transmitting: boolean; po: MeterReading | null }) {
  const raw = transmitting ? (po == null ? null : po.raw) : sMeterRaw
  const scale = transmitting ? 255 : METER_FULL_SCALE
  const width = raw !== null ? Math.min(100, (raw / scale) * 100) : 0
  const barColor = raw === null || raw <= 120 ? '#22c55e' : raw <= 193 ? '#f59e0b' : '#ef4444'
  const swrValue = swrRaw !== null ? swrFromMeter(swrRaw) : null
  const swrText = swrValue === null ? '—' : swrValue >= 10 ? '>10' : swrValue.toFixed(2)
  const left = transmitting ? (po == null ? 'Po —' : `Po ${po.raw}`) : (sMeterRaw !== null ? sMeterLabel(sMeterRaw) : 'S —')
  const right = `SWR ${swrText}`
  return (
    <div data-testid="ic705-meter">
      <div className="flex items-baseline justify-between gap-3 font-mono text-sm text-radar-ink tabular-nums">
        <span data-testid={transmitting ? 'ic705-po' : 'ic705-smeter'}>{left}</span>
        <span data-testid="ic705-swr">{right}</span>
      </div>
      <div className="mt-2 h-4 overflow-hidden rounded-sm bg-radar-plot" role="meter" aria-label={transmitting ? 'Po' : 'S-Meter'} aria-valuemin={0} aria-valuemax={scale} aria-valuenow={raw ?? 0} aria-valuetext={left}>
        <div style={{ width: `${width}%`, height: '100%', backgroundColor: barColor }} />
      </div>
      {transmitting ? null : <div className="relative mt-1 h-4 font-mono text-[10px] text-radar-dim">
        {METER_TICKS.map((tick) => (
          <span key={tick.label} className="absolute whitespace-nowrap" style={tickStyle(tick.raw)}>
            {tick.label}
          </span>
        ))}
      </div>}
    </div>
  )
}

function DeviceSelect({
  label,
  testId,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  testId: string
  value: string
  options: AudioChoice[]
  disabled: boolean
  onChange: (deviceId: string) => void
}) {
  return (
    <label className="min-w-0 text-[11px] text-radar-dim">
      {label}
      <select className={`${fieldClass} mt-1 font-sans text-xs`} aria-label={label} data-testid={testId} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="">{options.length === 0 ? '掃描後選擇' : '未選擇'}</option>
        {options.map((option) => (
          <option key={option.deviceId} value={option.deviceId}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function tickStyle(raw: number): CSSProperties {
  if (raw <= 0) return { left: 0 }
  if (raw >= METER_FULL_SCALE) return { right: 0 }
  return { left: `${(raw / METER_FULL_SCALE) * 100}%`, transform: 'translateX(-50%)' }
}

function audioSinkSupported(): boolean {
  return typeof HTMLAudioElement !== 'undefined' && 'setSinkId' in HTMLAudioElement.prototype
}

function toChoices(devices: MediaDeviceInfo[], kind: MediaDeviceKind): AudioChoice[] {
  return devices.filter((device) => device.kind === kind).map((device) => ({
    deviceId: device.deviceId,
    label: device.label || (kind === 'audioinput' ? '未命名輸入' : '未命名輸出'),
  }))
}

function isRadioAudio(device: { label: string }): boolean {
  return /usb audio codec|08bb:2901|ic-705/i.test(device.label)
}

function isConcreteDevice(device: { deviceId: string }): boolean {
  return device.deviceId !== 'default' && device.deviceId !== 'communications'
}

function pairAudioDevices(devices: MediaDeviceInfo[]): AudioRoute {
  return {
    rx: pickRadio(devices, 'audioinput'),
    tx: pickRadio(devices, 'audiooutput'),
    speaker: pickRanked(devices, 'audiooutput', speakerRank),
    mic: pickRanked(devices, 'audioinput', micRank),
  }
}

function pickRadio(devices: MediaDeviceInfo[], kind: MediaDeviceKind): string {
  return devices.find((device) => device.kind === kind && device.deviceId !== '' && isConcreteDevice(device) && isRadioAudio(device))?.deviceId ?? ''
}

function pickRanked(devices: MediaDeviceInfo[], kind: MediaDeviceKind, rank: (label: string) => number): string {
  let best: MediaDeviceInfo | null = null
  let bestRank = Number.POSITIVE_INFINITY
  for (const device of devices) {
    if (device.kind !== kind || device.deviceId === '' || !isConcreteDevice(device) || isRadioAudio(device)) continue
    const score = rank(device.label)
    if (score < bestRank) {
      best = device
      bestRank = score
    }
  }
  return best?.deviceId ?? ''
}

function speakerRank(label: string): number {
  if (/headphone|headset|耳機|airpods|earpods/i.test(label)) return 0
  if (/built-?in|macbook|internal speakers|內建|內置/i.test(label)) return 1
  return 2
}

function micRank(label: string): number {
  if (/headset|headphone|外接|external microphone|airpods|earpods|耳機/i.test(label)) return 0
  if (/built-?in|macbook|internal microphone|內建|內置/i.test(label)) return 1
  return 2
}

function monitorFeedback(rxId: string, speakerId: string, devices: MediaDeviceInfo[]): string | null {
  const rx = devices.find((device) => device.kind === 'audioinput' && device.deviceId === rxId)
  const speaker = devices.find((device) => device.kind === 'audiooutput' && device.deviceId === speakerId)
  const rxIsRadio = rx != null && isRadioAudio(rx)
  const speakerIsRadio = speaker != null && isRadioAudio(speaker)
  const sameGroup = rx != null && speaker != null && rx.groupId !== '' && rx.groupId === speaker.groupId
  const sameNonRadioHardware = sameGroup && !rxIsRadio && !speakerIsRadio
  const builtinLoop = speaker != null && !rxIsRadio && /built-?in|macbook|internal speakers|內建|內置/i.test(speaker.label)
  if (!rxId || !rxIsRadio || sameNonRadioHardware || builtinLoop) return FEEDBACK_RX_MESSAGE
  return null
}

function txPlaybackBlocked(txId: string, speakerId: string, micId: string, devices: MediaDeviceInfo[]): string | null {
  const tx = devices.find((device) => device.kind === 'audiooutput' && device.deviceId === txId)
  const mic = devices.find((device) => device.kind === 'audioinput' && device.deviceId === micId)
  if (!txId || tx == null || !isConcreteDevice(tx)) return '尚未連接電台音訊輸出，已中止咪高峰播放，只保留 CI-V PTT'
  if (txId === speakerId) return '發射輸出與 Mac 播放喇叭相同，已中止咪高峰播放，避免本機迴授'
  const sameNonRadioHardware = mic != null && !isRadioAudio(tx) && !isRadioAudio(mic) && tx.groupId !== '' && tx.groupId === mic.groupId
  if (sameNonRadioHardware) return '發射輸出與 Mac 咪高峰屬同一非電台裝置，已中止咪高峰播放，避免本機迴授'
  if (!isRadioAudio(tx)) return '發射輸出不是電台 USB Audio CODEC，已中止咪高峰播放，避免迴授到 Mac 喇叭'
  if (!micId || mic == null || !isConcreteDevice(mic) || isRadioAudio(mic)) return '尚未選擇 Mac 咪高峰，已中止咪高峰播放，避免送出預設或電台裝置'
  return null
}

function deviceStillThere(devices: MediaDeviceInfo[], kind: MediaDeviceKind, id: string): string {
  if (!id) return ''
  return devices.some((device) => device.kind === kind && device.deviceId === id) ? id : ''
}

function loadAudioRoute(): AudioRoute | null {
  try {
    const raw = localStorage.getItem(AUDIO_ROUTE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<AudioRoute>
    if (!parsed || typeof parsed !== 'object') return null
    return {
      rx: typeof parsed.rx === 'string' ? parsed.rx : '',
      speaker: typeof parsed.speaker === 'string' ? parsed.speaker : '',
      mic: typeof parsed.mic === 'string' ? parsed.mic : '',
      tx: typeof parsed.tx === 'string' ? parsed.tx : '',
    }
  } catch {
    return null
  }
}

function writeAudioRoute(route: AudioRoute) {
  try {
    localStorage.setItem(AUDIO_ROUTE_KEY, JSON.stringify(route))
  } catch {
    // 私人瀏覽或磁碟已滿時，這次畫面仍使用剛配對的裝置。
  }
}

function loadMemories(): MemoryChannel[] {
  try {
    const raw = localStorage.getItem(MEMORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const record = item as Partial<MemoryChannel>
      const hz = Number(record.hz)
      if (typeof record.id !== 'string' || typeof record.name !== 'string' || !isRadioMode(record.mode)) return []
      if (!Number.isFinite(hz) || hz <= 0) return []
      return [{ id: record.id, name: record.name.slice(0, 32), hz: Math.round(hz), mode: record.mode }]
    })
  } catch {
    return []
  }
}

function writeMemories(memories: MemoryChannel[]) {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(memories))
  } catch {
    // 私人瀏覽或磁碟已滿時，頻道仍留在這次畫面。
  }
}

function isRadioMode(value: unknown): value is RadioMode {
  return typeof value === 'string' && (ALL_MODES as readonly string[]).includes(value)
}

function memoryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `custom-${Math.random().toString(16).slice(2)}`
}

function mhzTextToHz(text: string): number | null {
  const value = Number(text.trim())
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round(value * 1e6)
}

function readError(error: unknown): string {
  const message = error instanceof Error ? error.message : '未知錯誤'
  return message.startsWith('讀取失敗') || message.startsWith('送出失敗') ? message : `讀取失敗：${message}`
}

function formatRit(hz: number): string {
  return `${hz > 0 ? '+' : ''}${hz} Hz`
}

function formatTone(hz10: number): string {
  const sign = hz10 < 0 ? '-' : ''
  const abs = Math.abs(hz10)
  return `${sign}${Math.floor(abs / 10)}.${abs % 10} Hz`
}

type QsoEntry = {
  id: string
  call: string
  rstSent: string
  rstRcvd: string
  note: string
  hz: number | null
  mode: RadioMode | null
  utc: string
}

function QsoDialog({
  hz,
  mode,
  onClose,
  onFault,
}: {
  hz: number | null
  mode: RadioMode | null
  onClose: () => void
  onFault: (message: string | null) => void
}) {
  const [entries, setEntries] = useState<QsoEntry[]>(loadQso)
  const [call, setCall] = useState('')
  const [rstSent, setRstSent] = useState(mode === 'CW' ? '599' : '59')
  const [rstRcvd, setRstRcvd] = useState(mode === 'CW' ? '599' : '59')
  const [note, setNote] = useState('')
  const [openedAt] = useState(() => new Date())
  const stamp = utcParts(openedAt)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const save = () => {
    const cleaned = call.trim().toUpperCase()
    if (!cleaned) {
      onFault('請輸入對方呼號')
      return
    }
    const next: QsoEntry = {
      id: memoryId(),
      call: cleaned.slice(0, 16),
      rstSent: rstSent.trim().slice(0, 6),
      rstRcvd: rstRcvd.trim().slice(0, 6),
      note: note.trim().slice(0, 80),
      hz,
      mode,
      utc: openedAt.toISOString(),
    }
    const stored = [next, ...entries].slice(0, 200)
    setEntries(stored)
    writeQso(stored)
    setCall('')
    onFault(null)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qso-dialog-title"
        data-testid="ic705-qso-dialog"
        className="flex max-h-[80vh] w-full max-w-md flex-col rounded-md border border-radar-line bg-radar-panel p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="qso-dialog-title" className="text-base font-semibold text-radar-ink">記錄 QSO</h2>
          <button type="button" aria-label="關閉" className="shrink-0 rounded-md px-2 py-0.5 text-xl leading-none text-radar-label hover:bg-radar-hover hover:text-radar-ink" onClick={onClose}>×</button>
        </div>
        <p className="font-mono text-xs text-radar-dim tabular-nums" data-testid="ic705-qso-meta">
          {hz == null ? '頻率 —' : formatFrequencyMhz(hz / 1e6)} · {mode ?? '模式 —'} · {stamp.label}
        </p>
        <form
          className="mt-3 grid grid-cols-2 gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <label className="col-span-2 text-[11px] text-radar-dim">
            對方呼號
            <input className={`${fieldClass} mt-1 uppercase`} aria-label="對方呼號" data-testid="ic705-qso-call" maxLength={16} value={call} onChange={(event) => setCall(event.target.value.toUpperCase())} />
          </label>
          <label className="text-[11px] text-radar-dim">
            RST 發送
            <input className={`${fieldClass} mt-1`} aria-label="RST 發送" data-testid="ic705-qso-rst-sent" maxLength={6} value={rstSent} onChange={(event) => setRstSent(event.target.value)} />
          </label>
          <label className="text-[11px] text-radar-dim">
            RST 接收
            <input className={`${fieldClass} mt-1`} aria-label="RST 接收" data-testid="ic705-qso-rst-rcvd" maxLength={6} value={rstRcvd} onChange={(event) => setRstRcvd(event.target.value)} />
          </label>
          <label className="col-span-2 text-[11px] text-radar-dim">
            備註
            <input className={`${fieldClass} mt-1 font-sans`} aria-label="備註" data-testid="ic705-qso-note" maxLength={80} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <button type="submit" className={`min-h-11 ${buttonPrimaryClass}`} data-testid="ic705-qso-save">儲存</button>
          <button type="button" className={`min-h-11 ${buttonClass}`} data-testid="ic705-qso-export" disabled={entries.length === 0} onClick={() => exportAdif(entries)}>匯出 ADIF</button>
        </form>
        <ul className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto text-[11px] text-radar-dim">
          {entries.length === 0 ? <li>尚未有通聯紀錄。</li> : entries.map((entry) => (
            <li key={entry.id} className="font-mono tabular-nums">
              {entry.call} {entry.rstSent}/{entry.rstRcvd} {entry.mode ?? '—'} {entry.hz == null ? '' : formatFrequencyMhz(entry.hz / 1e6)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function loadQso(): QsoEntry[] {
  try {
    const raw = localStorage.getItem(QSO_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const record = item as Partial<QsoEntry>
      if (typeof record.id !== 'string' || typeof record.call !== 'string' || typeof record.utc !== 'string') return []
      const hz = record.hz == null ? null : Number(record.hz)
      return [{
        id: record.id,
        call: record.call.slice(0, 16),
        rstSent: typeof record.rstSent === 'string' ? record.rstSent.slice(0, 6) : '',
        rstRcvd: typeof record.rstRcvd === 'string' ? record.rstRcvd.slice(0, 6) : '',
        note: typeof record.note === 'string' ? record.note.slice(0, 80) : '',
        hz: hz != null && Number.isFinite(hz) && hz > 0 ? Math.round(hz) : null,
        mode: isRadioMode(record.mode) ? record.mode : null,
        utc: record.utc,
      }]
    })
  } catch {
    return []
  }
}

function writeQso(entries: QsoEntry[]) {
  try {
    localStorage.setItem(QSO_KEY, JSON.stringify(entries))
  } catch {
    // 私人瀏覽或磁碟已滿時，這次畫面仍保留剛記下的通聯。
  }
}

function utcParts(date: Date): { date: string; time: string; label: string } {
  const year = date.getUTCFullYear().toString()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  const hour = String(date.getUTCHours()).padStart(2, '0')
  const minute = String(date.getUTCMinutes()).padStart(2, '0')
  const second = String(date.getUTCSeconds()).padStart(2, '0')
  return {
    date: `${year}${month}${day}`,
    time: `${hour}${minute}${second}`,
    label: `${year}-${month}-${day} ${hour}:${minute}:${second} UTC`,
  }
}

function adifMode(mode: RadioMode): string {
  if (mode === 'WFM') return 'FM'
  if (mode === 'DV') return 'DIGITALVOICE'
  return mode
}

function adifField(name: string, value: string): string {
  return `<${name}:${value.length}>${value}`
}

function exportAdif(entries: QsoEntry[]) {
  const records = entries.map((entry) => {
    const when = utcParts(new Date(entry.utc))
    const fields = [
      adifField('CALL', entry.call),
      adifField('QSO_DATE', when.date),
      adifField('TIME_ON', when.time),
      adifField('STATION_CALLSIGN', 'VR2YIM'),
    ]
    if (entry.mode) fields.push(adifField('MODE', adifMode(entry.mode)))
    if (entry.hz != null) fields.push(adifField('FREQ', (entry.hz / 1e6).toFixed(6)))
    if (entry.rstSent) fields.push(adifField('RST_SENT', entry.rstSent))
    if (entry.rstRcvd) fields.push(adifField('RST_RCVD', entry.rstRcvd))
    if (entry.note) fields.push(adifField('COMMENT', entry.note))
    return `${fields.join('')}<EOR>`
  })
  const text = `ADIF export from RC2500\n<ADIF_VER:5>3.1.4\n<PROGRAMID:6>RC2500\n<EOH>\n${records.join('\n')}\n`
  const blob = new Blob([text], { type: 'text/plain' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'rc2500-qso.adi'
  link.click()
  URL.revokeObjectURL(url)
}
