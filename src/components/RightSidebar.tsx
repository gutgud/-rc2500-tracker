import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Crosshair, OctagonX, Square } from 'lucide-react'
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { ControlMode } from '../controlMode.ts'
import type { Ic705Link } from '../hooks/useIc705Link.ts'
import { parseGoto } from '../hardware/autoTrack.ts'
import { azimuthDelta, normalizeAzimuth } from '../lib/angles.ts'
import { formatAzimuth, formatElevation, formatKm, formatTleAge, formatUtcDateTime } from '../lib/format.ts'
import type { LookSample, ObserverSite, Satellite } from '../types/tracking.ts'
import { DopplerPanel } from './DopplerPanel.tsx'
import { Ic705Panel } from './Ic705Panel.tsx'
import { Panel } from './Panel.tsx'
import { buttonClass, buttonDangerClass, buttonOnClass, fieldClass, sectionTitleClass } from './ui.ts'

export function RightSidebar({
  satellite,
  observer,
  look,
  epoch,
  error,
  now,
  wallNow,
  onStartRehearsal,
  rotator,
  controlMode,
  radio,
  manualPanel,
  phonePanel,
  linked,
  keyboardJog,
  onKeyboardJog,
  heldJog,
  autoTrack,
  onAutoTrack,
  deadbandText,
  onDeadbandText,
  intervalText,
  onIntervalText,
  pollIntervalMs,
  onPollIntervalMs,
  trackNotice,
  onJogStart,
  onJogStop,
  onGoto,
  onPark,
  onStop,
}: {
  satellite: Satellite | null
  observer: ObserverSite | null
  look: LookSample | null
  epoch: Date | null
  error: string | null
  now: Date
  wallNow: Date
  onStartRehearsal: (startMs: number, endMs: number) => void
  rotator: { azimuthDeg: number; elevationDeg: number } | null
  controlMode: ControlMode
  radio: Ic705Link
  manualPanel: ReactNode
  phonePanel: ReactNode
  linked: boolean
  keyboardJog: boolean
  onKeyboardJog: (enabled: boolean) => void
  heldJog: 'U' | 'D' | 'L' | 'R' | null
  autoTrack: boolean
  onAutoTrack: (enabled: boolean) => void
  deadbandText: string
  onDeadbandText: (value: string) => void
  intervalText: string
  onIntervalText: (value: string) => void
  pollIntervalMs: number
  onPollIntervalMs: (value: number) => void
  trackNotice: string | null
  onJogStart: (command: 'U' | 'D' | 'L' | 'R') => void
  onJogStop: () => void
  onGoto: (azimuthDeg: number, elevationDeg: number) => void
  onPark: () => void
  onStop: () => void
}) {
  const [radioDoppler, setRadioDoppler] = useState<{ rxFreqMhz: number | null; txFreqMhz: number | null } | null>(null)
  const [gotoAzimuth, setGotoAzimuth] = useState('')
  const [gotoElevation, setGotoElevation] = useState('')
  const [gotoError, setGotoError] = useState<string | null>(null)
  const age = epoch ? formatTleAge(epoch, now) : null

  return (
    <Panel title="遙測與控制" icon={<Crosshair size={14} className="text-radar-label" />} className="border-radar-line md:border-l">
      <div className="space-y-4 px-3 py-3">
        <section>
          <h3 className="text-sm text-radar-ink">{satellite?.name ?? '未選擇衛星'}</h3>
          <p className="font-mono text-[11px] text-radar-dim">
            {satellite ? `NORAD ${satellite.noradId}` : 'NORAD —'}
            {epoch ? ` · 曆元 ${formatUtcDateTime(epoch)}` : ''}
          </p>
          {age ? <p className={`text-[11px] ${age.stale ? 'text-radar-amber' : 'text-radar-dim'}`}>TLE 曆元 {age.text}{age.stale ? '，軌道誤差可能偏大' : ''}</p> : null}
          {error ? <p className="mt-1 text-xs text-radar-amber">{error}</p> : null}
        </section>

        <section>
          <h3 className={`mb-2 ${sectionTitleClass}`}>即時角度</h3>
          <table className="w-full border-collapse text-left font-mono text-xs">
            <thead className="text-[10px] tracking-wide text-radar-dim">
              <tr>
                <th className="py-1 font-medium" />
                <th className="py-1 font-medium">方位角</th>
                <th className="py-1 font-medium">仰角</th>
              </tr>
            </thead>
            <tbody>
              <tr className="metric text-radar-ink tabular-nums">
                <th className="py-1 pr-2 font-sans text-[11px] font-medium text-radar-dim">目標</th>
                <td data-testid="target-az">{look ? formatAzimuth(look.azimuthDeg) : '—'}</td>
                <td data-testid="target-el">{look ? formatElevation(look.elevationDeg) : '—'}</td>
              </tr>
              <tr className="text-radar-label tabular-nums">
                <th className="py-1 pr-2 font-sans text-[11px] font-medium text-radar-dim">{aimRowLabel(controlMode)}</th>
                <td data-testid="rotator-az">{rotator ? formatAzimuth(rotator.azimuthDeg) : '—'}</td>
                <td data-testid="rotator-el">{rotator ? formatElevation(rotator.elevationDeg) : '—'}</td>
              </tr>
              <tr>
                <th className="py-1 pr-2 font-sans text-[11px] font-medium text-radar-dim">誤差</th>
                <td data-testid="rotator-az-error">{look && rotator ? formatSigned(azimuthDelta(rotator.azimuthDeg, look.azimuthDeg)) : '—'}</td>
                <td data-testid="rotator-el-error">{look && rotator ? formatSigned(look.elevationDeg - rotator.elevationDeg) : '—'}</td>
              </tr>
            </tbody>
          </table>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div>
              <dt className="text-[10px] text-radar-dim">斜距</dt>
              <dd className="font-mono text-radar-ink tabular-nums">{look ? `${formatKm(look.rangeKm)} km` : '—'}</dd>
            </div>
            <div>
              <dt className="text-[10px] text-radar-dim">軌道高度</dt>
              <dd className="font-mono text-radar-ink tabular-nums">{look ? `${formatKm(look.altitudeKm)} km` : '—'}</dd>
            </div>
          </dl>
          {controlMode === 'rotator' || controlMode === 'simulator' ? (
            <p className="mt-2 text-[10px] leading-4 text-radar-dim">連線後每 {pollIntervalMs} ms 送出 C2。仰角低於 0° 時不會送出追蹤指令。</p>
          ) : null}
        </section>

        <DopplerPanel
          satellite={satellite}
          observer={observer}
          effectiveTime={now}
          onReading={(reading) => {
            const rxFreqMhz = reading?.rxFreqMhz ?? null
            const txFreqMhz = reading?.txFreqMhz ?? null
            setRadioDoppler((current) => (current?.rxFreqMhz === rxFreqMhz && current?.txFreqMhz === txFreqMhz ? current : { rxFreqMhz, txFreqMhz }))
          }}
        />
        <Ic705Panel radio={radio} rxFreqMhz={radioDoppler?.rxFreqMhz ?? null} txFreqMhz={radioDoppler?.txFreqMhz ?? null} dopplerPush={controlMode !== 'ic705'} />

        {controlMode === 'manual' ? (
          manualPanel
        ) : controlMode === 'phone' ? (
          phonePanel
        ) : (
        <>
        <section className={`space-y-2 rounded-md border p-3 ${autoTrack ? 'border-radar-green-line bg-radar-green-soft' : 'border-radar-line bg-radar-surface/40'}`}>
          <h3 className={sectionTitleClass}>自動追蹤</h3>
          <label className={`flex items-center gap-2 text-sm font-medium ${autoTrack ? 'text-radar-green' : 'text-radar-ink'}`}>
            <input
              type="checkbox"
              className="accent-radar-green"
              data-testid="auto-track"
              checked={autoTrack}
              disabled={!linked}
              onChange={(event) => onAutoTrack(event.target.checked)}
            />
            自動追蹤 (Auto Track)
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="text-[11px] text-radar-dim">
              C2（ms）
              <input
                className={`${fieldClass} mt-1`}
                type="number"
                min={100}
                max={5000}
                step={100}
                aria-label="C2 輪詢間隔"
                data-testid="poll-interval"
                value={pollIntervalMs}
                onChange={(event) => onPollIntervalMs(Number(event.target.value))}
              />
            </label>
            <label className="text-[11px] text-radar-dim">
              死區（度）
              <input
                className={`${fieldClass} mt-1`}
                inputMode="decimal"
                aria-label="死區"
                data-testid="deadband"
                value={deadbandText}
                onChange={(event) => onDeadbandText(event.target.value)}
              />
            </label>
            <label className="text-[11px] text-radar-dim">
              間隔（ms）
              <input
                className={`${fieldClass} mt-1`}
                inputMode="numeric"
                aria-label="移動指令間隔"
                data-testid="command-interval"
                value={intervalText}
                onChange={(event) => onIntervalText(event.target.value)}
              />
            </label>
          </div>
          {trackNotice ? (
            <p className="text-xs text-radar-amber" data-testid="track-notice">
              {trackNotice}
            </p>
          ) : null}
        </section>

        <section className="rounded-md border border-radar-line bg-radar-surface/40 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className={sectionTitleClass}>手動控制</h3>
            <label className="ml-auto flex min-h-9 items-center gap-2 text-[11px] font-medium text-radar-ink">
              <input
                type="checkbox"
                className="size-4 accent-radar-green"
                data-testid="keyboard-jog"
                checked={keyboardJog}
                onChange={(event) => onKeyboardJog(event.target.checked)}
              />
              鍵盤方向鍵控制
            </label>
            {keyboardJog ? (
              <span className="text-[11px] text-radar-label" data-testid="keyboard-jog-hint">
                ↑↓←→ 控制 · 放開停止
              </span>
            ) : null}
          </div>
          <div className="mb-2 grid grid-cols-2 gap-2">
            <LiveAngle label="雲台方位角 AZ" value={rotator ? `${normalizeAzimuth(rotator.azimuthDeg).toFixed(1)}°` : '—'} testId="rotator-live-az" />
            <LiveAngle label="雲台仰角 EL" value={rotator ? `${rotator.elevationDeg.toFixed(1)}°` : '—'} testId="rotator-live-el" />
          </div>
          <div className="mx-auto grid w-40 grid-cols-3 gap-2">
            <span />
            <PadButton label="仰角上升" command="U" pressed={heldJog === 'U'} disabled={!linked} onDown={onJogStart} onUp={onJogStop}><ArrowUp size={15} /></PadButton>
            <span />
            <PadButton label="方位逆時針" command="L" pressed={heldJog === 'L'} disabled={!linked} onDown={onJogStart} onUp={onJogStop}><ArrowLeft size={15} /></PadButton>
            <button type="button" aria-label="停止 S" className={`${buttonClass} h-12 flex-col gap-0 px-0`} disabled={!linked} onClick={onStop}>
              <Square size={14} />
              <span className="font-mono text-[9px]">S</span>
            </button>
            <PadButton label="方位順時針" command="R" pressed={heldJog === 'R'} disabled={!linked} onDown={onJogStart} onUp={onJogStop}><ArrowRight size={15} /></PadButton>
            <span />
            <PadButton label="仰角下降" command="D" pressed={heldJog === 'D'} disabled={!linked} onDown={onJogStart} onUp={onJogStop}><ArrowDown size={15} /></PadButton>
            <span />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_auto]">
            <input className={fieldClass} placeholder="Az 000" aria-label="前往方位角" data-testid="goto-azimuth" value={gotoAzimuth} disabled={!linked} onChange={(event) => setGotoAzimuth(event.target.value)} />
            <input className={fieldClass} placeholder="El 000" aria-label="前往仰角" data-testid="goto-elevation" value={gotoElevation} disabled={!linked} onChange={(event) => setGotoElevation(event.target.value)} />
            <button
              type="button"
              className={`${buttonClass} col-span-2 md:col-span-1`}
              data-testid="goto-submit"
              disabled={!linked}
              onClick={() => {
                const parsed = parseGoto(gotoAzimuth, gotoElevation)
                if (typeof parsed === 'string') {
                  setGotoError(parsed)
                  return
                }
                setGotoError(null)
                onGoto(parsed.azimuthDeg, parsed.elevationDeg)
              }}
            >
              執行 GoTo
            </button>
          </div>
          {gotoError ? <p className="mt-2 text-xs text-radar-amber">{gotoError}</p> : null}
          <button type="button" className={`${buttonClass} mt-2 w-full`} data-testid="park" disabled={!linked} onClick={onPark}>
            歸零 000 / 000
          </button>
          <button
            type="button"
            data-testid="emergency-stop-side"
            className={`${buttonDangerClass} mt-2 w-full px-3 py-2`}
            onClick={onStop}
          >
            <OctagonX size={14} />
            緊急停止
          </button>
        </section>
        </>
        )}

        <CustomRehearsal wallNow={wallNow} onStart={onStartRehearsal} />

        {satellite ? (
          <details className="text-[11px] text-radar-dim">
            <summary className="cursor-pointer text-radar-label">原始 TLE</summary>
            <pre className="mt-2 overflow-auto font-mono text-[10px] leading-4 text-radar-label">{satellite.name}{'\n'}{satellite.line1}{'\n'}{satellite.line2}</pre>
          </details>
        ) : null}
      </div>
    </Panel>
  )
}

function CustomRehearsal({ wallNow, onStart }: { wallNow: Date; onStart: (startMs: number, endMs: number) => void }) {
  const [startText, setStartText] = useState(() => localInputValue(wallNow))
  const [endText, setEndText] = useState(() => localInputValue(new Date(wallNow.getTime() + 30 * 60 * 1000)))
  const [formError, setFormError] = useState<string | null>(null)

  return (
    <details className="rounded-md border border-radar-line bg-radar-surface/40 p-3">
      <summary className="cursor-pointer text-[11px] tracking-[0.14em] text-radar-amber uppercase">自訂模擬時間</summary>
      <form
        className="mt-3 space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          const startMs = localInputMs(startText)
          const endMs = localInputMs(endText)
          if (startMs == null || endMs == null) {
            setFormError('請選擇起始與結束時間')
            return
          }
          if (endMs <= startMs) {
            setFormError('結束時間必須晚於起始時間')
            return
          }
          setFormError(null)
          onStart(startMs, endMs)
        }}
      >
        <label className="block text-[11px] text-radar-dim">
          起始
          <input
            className={`${fieldClass} mt-1`}
            type="datetime-local"
            aria-label="模擬起始時間"
            data-testid="rehearsal-start"
            value={startText}
            onChange={(event) => setStartText(event.target.value)}
          />
        </label>
        <label className="block text-[11px] text-radar-dim">
          結束
          <input
            className={`${fieldClass} mt-1`}
            type="datetime-local"
            aria-label="模擬結束時間"
            data-testid="rehearsal-end"
            value={endText}
            onChange={(event) => setEndText(event.target.value)}
          />
        </label>
        {formError ? <p className="text-xs text-radar-amber">{formError}</p> : null}
        <button type="submit" className={buttonClass} data-testid="rehearsal-custom">
          以這段時間預演
        </button>
        <p className="text-[10px] leading-4 text-radar-dim">預演會先暫停。播放後，已開啟的自動追蹤會依模擬時間驅動雲台。</p>
      </form>
    </details>
  )
}

function localInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function localInputMs(value: string): number | null {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? ms : null
}

function LiveAngle({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="min-w-0 rounded-md border border-radar-line bg-radar-panel px-2 py-1.5">
      <div className="text-[10px] leading-4 text-radar-dim">{label}</div>
      <div className="metric font-mono text-lg font-semibold text-radar-ink tabular-nums" data-testid={testId}>
        {value}
      </div>
    </div>
  )
}

function aimRowLabel(mode: ControlMode): string {
  if (mode === 'manual') return '天線'
  if (mode === 'phone') return '手機'
  return '雲台'
}

function formatSigned(deg: number): string {
  return `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}`
}

function PadButton({
  label,
  command,
  pressed,
  disabled,
  onDown,
  onUp,
  children,
}: {
  label: string
  command: 'U' | 'D' | 'L' | 'R'
  pressed: boolean
  disabled: boolean
  onDown: (command: 'U' | 'D' | 'L' | 'R') => void
  onUp: () => void
  children: ReactNode
}) {
  const held = useRef(false)
  const release = () => {
    if (!held.current) return
    held.current = false
    onUp()
  }
  const press = (event: PointerEvent<HTMLButtonElement>) => {
    if (disabled || held.current) return
    event.preventDefault()
    held.current = true
    onDown(command)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 指標已結束時仍要送出點動；放開與移出按鈕會送停止。
    }
  }
  return (
    <button
      type="button"
      aria-label={`${label} ${command}`}
      aria-pressed={pressed}
      className={`${pressed ? buttonOnClass : buttonClass} h-12 touch-none flex-col gap-0 px-0`}
      disabled={disabled}
      onPointerDown={press}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
      <span className="font-mono text-[9px]">{command}</span>
    </button>
  )
}
