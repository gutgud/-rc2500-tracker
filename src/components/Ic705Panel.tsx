import { useEffect, useRef, useState } from 'react'
import type { Ic705Link } from '../hooks/useIc705Link.ts'
import { formatFrequencyMhz } from '../utils/doppler.ts'
import type { RadioMode } from '../utils/icomCiv.ts'
import { Ic705ConnectionBar } from './Ic705ConnectionBar.tsx'
import { buttonClass, buttonOnClass, buttonPrimaryClass, fieldClass } from './ui.ts'

type SyncTarget = 'rx' | 'tx'

const MODES: RadioMode[] = ['FM', 'USB', 'LSB', 'CW']

const FT8_BANDS: { id: string; label: string; mhz: number; ic705Only?: boolean }[] = [
  { id: '80m', label: '80m', mhz: 3.573 },
  { id: '40m', label: '40m', mhz: 7.074 },
  { id: '20m', label: '20m', mhz: 14.074 },
  { id: '15m', label: '15m', mhz: 21.074 },
  { id: '10m', label: '10m', mhz: 28.074 },
  { id: '6m', label: '6m', mhz: 50.313 },
  { id: '2m', label: '2m', mhz: 144.174, ic705Only: true },
]

export function Ic705Panel({
  radio,
  rxFreqMhz,
  txFreqMhz,
  dopplerPush = true,
}: {
  radio: Ic705Link
  rxFreqMhz: number | null
  txFreqMhz: number | null
  dopplerPush?: boolean
}) {
  const [autoTrack, setAutoTrack] = useState(false)
  const [target, setTarget] = useState<SyncTarget>('rx')
  const [sentHz, setSentHz] = useState<number | null>(null)
  const [dataMode, setDataMode] = useState(false)
  const [jtdxNote, setJtdxNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sendRef = useRef(radio.setFrequency)
  const faultRef = useRef(radio.setFault)
  useEffect(() => {
    sendRef.current = radio.setFrequency
    faultRef.current = radio.setFault
  })

  const targetMhz = target === 'rx' ? rxFreqMhz : txFreqMhz
  const connected = radio.status === 'open'
  const is7300 = radio.radioModel === 'IC-7300'
  const ft8Bands = FT8_BANDS.filter((band) => !band.ic705Only || !is7300)
  const jtdxCivAddress = is7300 ? '94' : 'A4'

  if (!connected && dataMode) setDataMode(false)

  useEffect(() => {
    if (!dopplerPush || !connected || !autoTrack) return
    if (targetMhz == null || targetMhz <= 0) return
    const hz = targetMhz * 1e6
    let cancel = false
    let retry = 0
    const attempt = () => {
      if (cancel) return
      void sendRef.current(hz)
        .then((result) => {
          if (cancel) return
          if (result.status === 'sent') {
            setSentHz(result.hz)
            faultRef.current(null)
            return
          }
          if (result.status === 'throttled') retry = window.setTimeout(attempt, result.retryInMs)
        })
        .catch((error: unknown) => {
          if (cancel) return
          faultRef.current(`送出失敗：${error instanceof Error ? error.message : '未知錯誤'}`)
        })
    }
    attempt()
    return () => {
      cancel = true
      window.clearTimeout(retry)
    }
  }, [dopplerPush, connected, autoTrack, targetMhz])

  const selectMode = async (next: RadioMode) => {
    try {
      await radio.setMode(next)
    } catch (error) {
      radio.setFault(`模式設定失敗：${error instanceof Error ? error.message : '未知錯誤'}`)
    }
  }

  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
      radio.setFault(null)
    } catch (error) {
      radio.setFault(error instanceof Error ? error.message : '未知錯誤')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className={`min-w-0 rounded-md border p-3 ${autoTrack && connected && dopplerPush ? 'border-radar-green-line bg-radar-green-soft' : 'border-radar-line bg-radar-surface/40'}`}
      data-testid="civ-panel"
    >
      <h3 className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">電台控制 ({radio.radioModel} CI-V)</h3>
      <div className="mt-2">
        <Ic705ConnectionBar radio={radio} />
      </div>
      {dopplerPush ? null : <p className="mt-2 text-[11px] leading-4 text-radar-dim">IC-705 操作模式中，衛星多普勒不會改寫電台頻率。</p>}

      <label className={`mt-3 flex items-center gap-2 text-sm font-medium ${autoTrack ? 'text-radar-green' : 'text-radar-ink'}`}>
        <input
          type="checkbox"
          className="accent-radar-green"
          data-testid="civ-auto"
          checked={autoTrack}
          disabled={!dopplerPush}
          onChange={(event) => setAutoTrack(event.target.checked)}
        />
        多普勒自動追頻
      </label>
      <label className="mt-2 block min-w-0 text-[11px] text-radar-dim">
        同步目標
        <select
          className={`${fieldClass} mt-1 text-xs`}
          aria-label="同步目標"
          data-testid="civ-target"
          value={target}
          disabled={!dopplerPush}
          onChange={(event) => setTarget(event.target.value === 'tx' ? 'tx' : 'rx')}
        >
          <option value="rx">下行 RX</option>
          <option value="tx">上行 TX</option>
        </select>
      </label>

      <div className="mt-2 grid grid-cols-4 gap-1">
        {MODES.map((item) => (
          <button
            key={item}
            type="button"
            className={`min-h-11 ${radio.mode === item ? buttonOnClass : buttonClass}`}
            data-testid={`civ-mode-${item.toLowerCase()}`}
            aria-pressed={radio.mode === item}
            disabled={!connected}
            onClick={() => void selectMode(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="mt-3 min-w-0">
        <div className="text-[10px] text-radar-dim">推送目標頻率</div>
        <p className="metric min-w-0 font-mono text-xl leading-tight tracking-tight break-all text-radar-ink tabular-nums md:text-2xl" data-testid="civ-frequency">
          {targetMhz == null ? '—' : formatFrequencyMhz(targetMhz)}
        </p>
        <p className="mt-1 font-mono text-[10px] text-radar-dim tabular-nums" data-testid="civ-sent">
          {sentHz == null ? '尚未推送' : `上次送出 ${formatFrequencyMhz(sentHz / 1e6)}`}
        </p>
      </div>

      <div className="mt-3 border-t border-radar-line pt-3" data-testid="civ-ft8">
        <div className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">FT8 / JTDX</div>
        <p className="mt-1 text-[11px] leading-4 text-radar-dim">
          頂部模式選「電台／FT8」可見完整遙控面板；此處可直接切 FT8 頻率與 USB-D。
        </p>
        <div className="mt-2 grid grid-cols-3 gap-1">
          {ft8Bands.map((band) => {
            const hz = Math.round(band.mhz * 1e6)
            const selected = dataMode && radio.mode === 'USB' && radio.frequencyHz != null && Math.abs(radio.frequencyHz - hz) < 1
            return (
              <button
                key={band.id}
                type="button"
                className={`min-h-11 flex-col px-1 ${selected ? buttonOnClass : buttonClass}`}
                data-testid={`civ-ft8-${band.id}`}
                aria-pressed={selected}
                disabled={!connected || busy}
                onClick={() =>
                  void run(async () => {
                    await radio.setFt8Preset(hz)
                    setDataMode(true)
                    setJtdxNote(null)
                  })
                }
              >
                <span>{band.label}</span>
                <span className="font-mono text-[10px] tabular-nums">{band.mhz.toFixed(3)}</span>
              </button>
            )
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          <button
            type="button"
            className={`min-h-11 px-2 ${dataMode ? buttonOnClass : buttonClass}`}
            data-testid="civ-usb-d"
            aria-pressed={dataMode}
            disabled={!connected || busy}
            onClick={() =>
              void run(async () => {
                const next = !dataMode
                await radio.setDataMode(next, 1)
                setDataMode(next)
                setJtdxNote(null)
              })
            }
          >
            USB-D {dataMode ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            className={`min-h-11 px-2 ${buttonPrimaryClass}`}
            data-testid="civ-release-jtdx"
            disabled={busy}
            onClick={() => {
              void radio.disconnect().then(() => {
                setJtdxNote(`串口已釋放，現在可開啟 JTDX 連線至 ${radio.radioModel}`)
              })
            }}
          >
            交給 JTDX
          </button>
        </div>
        <p className="mt-2 font-mono text-[10px] leading-4 text-radar-dim tabular-nums" data-testid="civ-jtdx-tips">
          {radio.radioModel} · CI-V {jtdxCivAddress} · 19200 · Data/Pkt · USB Audio CODEC
        </p>
        {jtdxNote ? <p className="mt-1 text-[11px] leading-4 text-radar-green" data-testid="civ-jtdx-note">{jtdxNote}</p> : null}
      </div>
    </section>
  )
}
