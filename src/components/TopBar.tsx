import { Moon, OctagonX, Plug, Satellite, Sun, Unplug } from 'lucide-react'
import { CONTROL_MODE_OPTIONS, type ControlMode } from '../controlMode.ts'
import { BAUD_RATES, type BaudRate } from '../hardware/portOptions.ts'
import type { PhoneSensorStatus } from '../hooks/usePhoneOrientation.ts'
import type { LinkStatus } from '../hooks/useRotatorLink.ts'
import { formatClock, formatUtcClock } from '../lib/format.ts'
import type { ObserverSite } from '../types/tracking.ts'
import { ContactButton } from './ContactButton.tsx'
import { FullscreenButton } from './FullscreenButton.tsx'
import { ObserverEditor } from './ObserverEditor.tsx'
import { useTheme } from '../hooks/useTheme.ts'
import { buttonPrimaryClass } from './ui.ts'

export function TopBar({
  now,
  site,
  error,
  locating,
  onSave,
  onLocate,
  link,
  controlMode,
  onControlMode,
  sensorConnected,
  phoneStatus,
  radioConnected,
}: {
  now: Date
  site: ObserverSite | null
  error: string | null
  locating: boolean
  onSave: (site: ObserverSite) => boolean
  onLocate: (fallbackAltitudeM: number) => void
  link: {
    status: LinkStatus
    fault: string | null
    picking: boolean
    serialSupported: boolean
    serialTransport: 'web-serial' | 'bluetooth-spp' | 'none'
    baudRate: BaudRate
    setBaudRate: (baudRate: number) => void
    connect: () => void
    disconnect: () => void
    emergencyStop: () => void
  }
  controlMode: ControlMode
  onControlMode: (mode: ControlMode) => void
  sensorConnected: boolean
  phoneStatus: PhoneSensorStatus
  radioConnected: boolean
}) {
  const connectDisabled = link.picking || (link.status !== 'open' && !link.serialSupported)
  const bluetooth = link.serialTransport === 'bluetooth-spp'
  const { theme, toggle } = useTheme()
  const toDaylight = theme === 'dark'
  return (
    <header className="z-40 shrink-0 overflow-x-hidden border-b border-radar-line bg-radar-panel pt-[env(safe-area-inset-top)]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5 md:gap-3 md:px-3 md:py-2">
      <div className="flex min-w-0 items-center gap-2 md:shrink-0 md:pr-2">
        <Satellite size={18} className="shrink-0 text-radar-label" />
        <div className="text-sm font-semibold leading-5 tracking-wide text-radar-ink">VR2YIM 的衛星追蹤</div>
      </div>
      <div className="min-w-0 font-mono text-[10px] leading-tight text-radar-dim md:shrink-0 md:text-[11px] md:leading-4">
        <div>本地 {formatClock(now)}</div>
        <div>UTC {formatUtcClock(now)}</div>
      </div>
      <ObserverEditor site={site} error={error} locating={locating} onSave={onSave} onLocate={onLocate} />
      <div className="flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 md:ml-auto md:w-auto md:max-w-full md:justify-end md:gap-2">
        <span className={`font-mono text-[10px] tabular-nums ${statusClass(controlMode, link.status, sensorConnected, phoneStatus, radioConnected)}`} data-testid="link-status">
          {statusLabel(controlMode, link.status, sensorConnected, phoneStatus, radioConnected)}
        </span>
        {link.fault ? (
          <span className="min-w-0 max-w-full truncate text-[10px] text-radar-amber" data-testid="link-fault" title={link.fault}>
            {link.fault}
          </span>
        ) : null}
        {controlMode === 'rotator' && !bluetooth ? <span className="hidden text-[10px] text-radar-dim md:inline">瀏覽器直連 (Web Serial API)</span> : null}
        {controlMode === 'rotator' && bluetooth ? <span className="hidden text-[10px] text-radar-dim md:inline">經典藍牙 SPP</span> : null}
        {controlMode === 'rotator' ? (
        <>
        <label className="flex items-center gap-1 text-[10px] text-radar-dim">
          bps
          <select
            aria-label="波特率"
            data-testid="baud-rate"
            className="rounded-md border border-radar-line bg-radar-surface px-1.5 py-1.5 font-mono text-[11px] text-radar-ink tabular-nums disabled:text-radar-mute"
            value={link.baudRate}
            disabled={link.status === 'open' || link.picking}
            onChange={(event) => link.setBaudRate(Number(event.target.value))}
          >
            {BAUD_RATES.map((rate) => (
              <option key={rate} value={rate}>
                {rate}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          data-testid="connect-serial"
          disabled={connectDisabled}
          title={bluetooth ? '藍牙雲台 (SPP)' : link.serialSupported ? '瀏覽器直連 (Web Serial API)' : '需要 Chrome 或 Edge 的 Web Serial'}
          className={buttonPrimaryClass}
          onClick={() => (link.status === 'open' ? link.disconnect() : link.connect())}
        >
          {link.status === 'open' ? <Unplug size={14} /> : <Plug size={14} />}
          {link.picking ? (bluetooth ? '選擇藍牙…' : '選擇串口…') : link.status === 'open' ? (bluetooth ? '斷開藍牙' : '斷開串口') : bluetooth ? '連接藍牙' : '連接串口'}
        </button>
        </>
        ) : null}
        <label className="flex min-h-9 items-center gap-1 text-[10px] text-radar-dim">
          <span className="sr-only">控制模式</span>
          <select
            aria-label="控制模式"
            data-testid="control-mode"
            className="max-w-[46vw] min-h-9 rounded-md border border-radar-edge bg-radar-surface px-2 py-1.5 text-xs font-semibold text-radar-ink md:max-w-none"
            value={controlMode}
            disabled={link.picking}
            onChange={(event) => onControlMode(event.target.value as ControlMode)}
          >
            {CONTROL_MODE_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          data-testid="theme-toggle"
          aria-pressed={theme === 'light'}
          aria-label={toDaylight ? '切換為日間模式' : '切換為夜間模式'}
          title={toDaylight ? '日間模式' : '夜間模式'}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border border-radar-edge bg-radar-surface px-2.5 py-1.5 text-xs font-semibold text-radar-ink hover:bg-radar-hover"
          onClick={toggle}
        >
          {toDaylight ? <Sun size={15} /> : <Moon size={15} />}
          {toDaylight ? '日間' : '夜間'}
        </button>
        <FullscreenButton />
        <button
          type="button"
          data-testid="emergency-stop"
          title="關閉自動追蹤並送出 S"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-radar-red px-2.5 py-1.5 text-xs font-bold tracking-wide text-white md:px-3"
          onClick={() => link.emergencyStop()}
        >
          <OctagonX size={14} />
          緊急停止
        </button>
        <ContactButton />
      </div>
      </div>
    </header>
  )
}

function statusLabel(mode: ControlMode, status: LinkStatus, sensorConnected: boolean, phoneStatus: PhoneSensorStatus, radioConnected: boolean): string {
  if (mode === 'simulator') return '模擬中'
  if (mode === 'manual') return sensorConnected ? '感測器已連線' : '手動'
  if (mode === 'phone') return phoneStatus === 'running' ? '手機感測中' : phoneStatus === 'denied' ? '權限被拒' : '手機'
  if (mode === 'ic705' || mode === 'ft8') return radioConnected ? '電台已連線' : '電台未連線'
  if (status === 'open') return '已連線'
  return '未連線'
}

function statusClass(mode: ControlMode, status: LinkStatus, sensorConnected: boolean, phoneStatus: PhoneSensorStatus, radioConnected: boolean): string {
  if (mode === 'simulator') return 'text-radar-amber'
  if (mode === 'manual') return sensorConnected ? 'text-radar-green' : 'text-radar-label'
  if (mode === 'phone') return phoneStatus === 'running' ? 'text-radar-green' : phoneStatus === 'denied' ? 'text-radar-red' : 'text-radar-label'
  if (mode === 'ic705' || mode === 'ft8') return radioConnected ? 'text-radar-green' : 'text-radar-label'
  if (status === 'open') return 'text-radar-green'
  return 'text-radar-red'
}
