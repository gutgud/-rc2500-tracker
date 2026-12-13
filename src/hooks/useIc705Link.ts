import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'
import {
  civAvailable,
  civTransport,
  DEFAULT_IC705_BAUD,
  isCivSelectionCancelled,
  isIc705BaudRate,
  openIc705,
  parseCivAddress,
  type CivSession,
  type CivTransport,
  type Ic705BaudRate,
  type AgcSpeed,
  type Duplex,
  type FilterSlot,
  type MeterReading,
  type PreampLevel,
  type RadioModel,
  type RadioMode,
  type TunerState,
} from '../utils/icomCiv.ts'

export type Ic705Status = 'idle' | 'open'

const RADIO_MODEL_KEY = 'rc2500.radio.model'

function loadRadioModel(): RadioModel {
  try {
    const saved = localStorage.getItem(RADIO_MODEL_KEY)
    if (saved === 'IC-7300' || saved === 'IC-705') return saved
  } catch {
    // private mode
  }
  return 'IC-705'
}

function defaultAddress(model: RadioModel): string {
  return model === 'IC-7300' ? '94' : 'A4'
}

export type Ic705Link = {
  native: boolean
  transport: CivTransport | 'none'
  supported: boolean
  status: Ic705Status
  picking: boolean
  label: string | null
  fault: string | null
  setFault: (message: string | null) => void
  radioModel: RadioModel
  setRadioModel: (model: RadioModel) => void
  baudRate: Ic705BaudRate
  setBaudRate: (baudRate: Ic705BaudRate) => void
  addressText: string
  setAddressText: (value: string) => void
  frequencyHz: number | null
  mode: RadioMode | null
  activeTransport: CivTransport | 'none'
  usbPortIndex: 0 | 1
  setUsbPortIndex: (index: 0 | 1) => void
  connect: () => Promise<void>
  connectUsb: () => Promise<void>
  disconnect: () => Promise<void>
  setFrequency: CivSession['setFrequency']
  tuneHz: (hz: number) => Promise<void>
  setMode: (mode: RadioMode) => Promise<void>
  sync: () => Promise<void>
  readFrequency: () => Promise<void>
  readMode: () => Promise<void>
  readSMeter: () => Promise<number>
  readSwr: () => Promise<number>
  readPoMeter: () => Promise<MeterReading>
  readAlcMeter: () => Promise<MeterReading>
  setRitEnabled: (on: boolean) => Promise<void>
  setRitOffset: (hz: number) => Promise<void>
  setFilter: (modeByte: number, filter: FilterSlot) => Promise<void>
  setAgc: (speed: AgcSpeed) => Promise<void>
  setDuplex: (dir: Duplex) => Promise<void>
  setToneEnabled: (on: boolean) => Promise<void>
  setToneFreq: (hz10: number) => Promise<void>
  sendCwMessage: (text: string) => Promise<void>
  setAfGain: (percent: number) => Promise<void>
  setRfGain: (percent: number) => Promise<void>
  setSquelch: (percent: number) => Promise<void>
  setRfPower: (percent: number) => Promise<void>
  setPreamp: (level: PreampLevel) => Promise<void>
  setTuner: (state: TunerState) => Promise<void>
  setDataMode: (enabled: boolean, filter?: FilterSlot) => Promise<void>
  setFt8Preset: (freqHz: number) => Promise<void>
  setAttenuator: (on: boolean) => Promise<void>
  setNb: (on: boolean) => Promise<void>
  setNr: (on: boolean) => Promise<void>
  selectVfo: (vfo: 'A' | 'B') => Promise<void>
  swapVfo: () => Promise<void>
  setSplit: (on: boolean) => Promise<void>
  setPtt: (tx: boolean) => Promise<void>
}

export function useIc705Link(): Ic705Link {
  const native = Capacitor.isNativePlatform()
  const transport = civTransport()
  const supported = civAvailable()
  const [status, setStatus] = useState<Ic705Status>('idle')
  const [picking, setPicking] = useState(false)
  const [label, setLabel] = useState<string | null>(null)
  const [fault, setFault] = useState<string | null>(null)
  const [radioModel, setRadioModelState] = useState<RadioModel>(loadRadioModel)
  const [baudRate, setBaudRate] = useState<Ic705BaudRate>(DEFAULT_IC705_BAUD)
  const [addressText, setAddressText] = useState(() => defaultAddress(loadRadioModel()))
  const [frequencyHz, setFrequencyHz] = useState<number | null>(null)
  const [mode, setModeState] = useState<RadioMode | null>(null)
  const [activeTransport, setActiveTransport] = useState<CivTransport | 'none'>('none')
  const [usbPortIndex, setUsbPortIndex] = useState<0 | 1>(0)
  const sessionRef = useRef<CivSession | null>(null)
  const statusRef = useRef<Ic705Status>('idle')
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      const session = sessionRef.current
      sessionRef.current = null
      void session?.close()
    }
  }, [])

  const connect = () => openLink(native ? 'bluetooth' : 'web')

  const setRadioModel = (model: RadioModel) => {
    if (model === radioModel) return
    setRadioModelState(model)
    try {
      localStorage.setItem(RADIO_MODEL_KEY, model)
    } catch {
      // private mode
    }
    if (statusRef.current !== 'open') {
      setAddressText(defaultAddress(model))
      if (model === 'IC-7300') setUsbPortIndex(0)
    }
  }

  const connectUsb = () => {
    if (!native) {
      setFault('USB OTG 只在 Android App 提供')
      return Promise.resolve()
    }
    return openLink('usb')
  }

  const openLink = async (link: 'web' | 'bluetooth' | 'usb') => {
    if (picking || statusRef.current === 'open') return
    if (link !== 'usb' && !supported) {
      setFault(native ? '這台裝置無法使用藍牙串口' : '這個瀏覽器沒有 Web Serial，請改用 Chrome 或 Edge')
      return
    }
    const civAddress = parseCivAddress(addressText)
    if (civAddress == null) {
      setFault('CI-V 地址請輸入 00 到 FF 的十六進位，例如 A4')
      return
    }
    setFault(null)
    setPicking(true)
    const opened: { current: CivSession | null } = { current: null }
    try {
      const session = await openIc705({
        baudRate,
        civAddress,
        link,
        portIndex: radioModel === 'IC-7300' ? 0 : usbPortIndex,
        onDisconnect: (message) => {
          if (!aliveRef.current || opened.current == null || sessionRef.current !== opened.current) return
          sessionRef.current = null
          statusRef.current = 'idle'
          setStatus('idle')
          setLabel(null)
          setActiveTransport('none')
          setFrequencyHz(null)
          setModeState(null)
          setFault(message)
        },
      })
      if (!aliveRef.current) {
        await session.close()
        return
      }
      opened.current = session
      sessionRef.current = session
      statusRef.current = 'open'
      setLabel(session.label)
      setActiveTransport(session.transport)
      setStatus('open')
      setFault(null)
    } catch (error) {
      if (!aliveRef.current) return
      if (isCivSelectionCancelled(error)) {
        setFault(link === 'usb' ? '已取消 USB 權限' : native ? '已取消選擇藍牙電台' : '已取消選擇串口')
        return
      }
      setFault(`連線失敗：${errorText(error)}`)
    } finally {
      if (aliveRef.current) setPicking(false)
    }
  }

  const disconnect = async () => {
    const session = sessionRef.current
    sessionRef.current = null
    statusRef.current = 'idle'
    setStatus('idle')
    setLabel(null)
    setActiveTransport('none')
    setFrequencyHz(null)
    setModeState(null)
    setPicking(false)
    try {
      await session?.close()
    } catch (error) {
      setFault(`斷開時發生錯誤：${errorText(error)}`)
    }
  }

  const setFrequency: CivSession['setFrequency'] = async (hz, options) => {
    const session = sessionRef.current
    if (!session || statusRef.current !== 'open') throw new Error('電台尚未連線')
    const result = await session.setFrequency(hz, options)
    if (aliveRef.current && result.status === 'sent') setFrequencyHz(result.hz)
    return result
  }

  const tuneHz = async (hz: number) => {
    const result = await setFrequency(hz, { immediate: true })
    if (result.status === 'unchanged') throw new Error('頻率超出可設定範圍')
  }

  const setMode = async (next: RadioMode) => {
    const session = sessionRef.current
    if (!session || statusRef.current !== 'open') throw new Error('電台尚未連線')
    await session.setMode(next)
    if (aliveRef.current) {
      setModeState(next)
      setFault(null)
    }
  }

  const requireSession = () => {
    const session = sessionRef.current
    if (!session || statusRef.current !== 'open') throw new Error('電台尚未連線')
    return session
  }

  const readFrequency = async () => {
    const session = requireSession()
    const hz = await session.readFrequency()
    if (aliveRef.current) setFrequencyHz(hz)
  }

  const readMode = async () => {
    const session = requireSession()
    const next = await session.readMode()
    if (aliveRef.current) setModeState(next)
  }

  const sync = async () => {
    await readFrequency()
    await readMode()
    if (aliveRef.current) setFault(null)
  }

  const control = async (action: (session: CivSession) => Promise<void>) => {
    const session = requireSession()
    await action(session)
    if (aliveRef.current) setFault(null)
  }

  const readSMeter = () => requireSession().readSMeter()
  const readSwr = () => requireSession().readSwr()
  const readPoMeter = () => requireSession().readPoMeter()
  const readAlcMeter = () => requireSession().readAlcMeter()
  const setAfGain = (percent: number) => control((session) => session.setAfGain(percent))
  const setRfGain = (percent: number) => control((session) => session.setRfGain(percent))
  const setSquelch = (percent: number) => control((session) => session.setSquelch(percent))
  const setRfPower = (percent: number) => control((session) => session.setRfPower(percent))
  const setPreamp = (level: PreampLevel) => control((session) => session.setPreamp(level))
  const setTuner = (state: TunerState) => control((session) => session.setTuner(state))
  const setDataMode = (enabled: boolean, filter: FilterSlot = 1) => control((session) => session.setDataMode(enabled, filter))
  const setFt8Preset = async (freqHz: number) => {
    const session = requireSession()
    await session.setFt8Preset(freqHz)
    if (aliveRef.current) {
      setFrequencyHz(Math.round(freqHz))
      setModeState('USB')
      setFault(null)
    }
  }
  const setAttenuator = (on: boolean) => control((session) => session.setAttenuator(on))
  const setNb = (on: boolean) => control((session) => session.setNb(on))
  const setNr = (on: boolean) => control((session) => session.setNr(on))
  const selectVfo = (vfo: 'A' | 'B') => control((session) => session.selectVfo(vfo))
  const swapVfo = () => control((session) => session.swapVfo())
  const setSplit = (on: boolean) => control((session) => session.setSplit(on))
  const setRitEnabled = (on: boolean) => control((session) => session.setRitEnabled(on))
  const setRitOffset = (hz: number) => control((session) => session.setRitOffset(hz))
  const setFilter = (modeByte: number, filter: FilterSlot) => control((session) => session.setFilter(modeByte, filter))
  const setAgc = (speed: AgcSpeed) => control((session) => session.setAgc(speed))
  const setDuplex = (dir: Duplex) => control((session) => session.setDuplex(dir))
  const setToneEnabled = (on: boolean) => control((session) => session.setToneEnabled(on))
  const setToneFreq = (hz10: number) => control((session) => session.setToneFreq(hz10))
  const sendCwMessage = (text: string) => control((session) => session.sendCwMessage(text))
  const setPtt = async (tx: boolean) => {
    const session = sessionRef.current
    if (!session || statusRef.current !== 'open') {
      if (!tx) return
      throw new Error('電台尚未連線')
    }
    await session.setPtt(tx)
  }

  return {
    native,
    transport,
    supported,
    status,
    picking,
    label,
    fault,
    setFault,
    radioModel,
    setRadioModel,
    baudRate,
    setBaudRate: (next) => {
      if (isIc705BaudRate(next)) setBaudRate(next)
    },
    addressText,
    setAddressText,
    frequencyHz,
    mode,
    activeTransport,
    usbPortIndex,
    setUsbPortIndex,
    connect,
    connectUsb,
    disconnect,
    setFrequency,
    tuneHz,
    setMode,
    sync,
    readFrequency,
    readMode,
    readSMeter,
    readSwr,
    readPoMeter,
    readAlcMeter,
    setAfGain,
    setRfGain,
    setSquelch,
    setRfPower,
    setPreamp,
    setTuner,
    setDataMode,
    setFt8Preset,
    setAttenuator,
    setNb,
    setNr,
    selectVfo,
    swapVfo,
    setSplit,
    setRitEnabled,
    setRitOffset,
    setFilter,
    setAgc,
    setDuplex,
    setToneEnabled,
    setToneFreq,
    sendCwMessage,
    setPtt,
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '未知錯誤'
}
