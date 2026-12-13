import { useEffect, useRef, useState } from 'react'
import type { Ic705Link } from '../hooks/useIc705Link.ts'
import { formatFrequencyMhz } from '../utils/doppler.ts'
import type { RadioMode } from '../utils/icomCiv.ts'
import { Ic705ConnectionBar } from './Ic705ConnectionBar.tsx'
import { buttonClass, buttonOnClass, fieldClass } from './ui.ts'

type SyncTarget = 'rx' | 'tx'

const MODES: RadioMode[] = ['FM', 'USB', 'LSB', 'CW']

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
  const sendRef = useRef(radio.setFrequency)
  const faultRef = useRef(radio.setFault)
  useEffect(() => {
    sendRef.current = radio.setFrequency
    faultRef.current = radio.setFault
  })

  const targetMhz = target === 'rx' ? rxFreqMhz : txFreqMhz
  const connected = radio.status === 'open'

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
    </section>
  )
}
