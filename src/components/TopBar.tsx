import { OctagonX, Plug, Satellite, Unplug } from 'lucide-react'
import { BAUD_RATES, type BaudRate } from '../hardware/portOptions.ts'
import type { LinkStatus } from '../hooks/useRotatorLink.ts'
import { formatClock, formatUtcClock } from '../lib/format.ts'
import type { ObserverSite } from '../types/tracking.ts'
import { ObserverEditor } from './ObserverEditor.tsx'

export function TopBar({
  now,
  site,
  error,
  locating,
  onSave,
  onLocate,
  link,
}: {
  now: Date
  site: ObserverSite | null
  error: string | null
  locating: boolean
  onSave: (site: ObserverSite) => boolean
  onLocate: (fallbackAltitudeM: number) => void
  link: {
    status: LinkStatus
    picking: boolean
    serialSupported: boolean
    baudRate: BaudRate
    setBaudRate: (baudRate: number) => void
    connect: () => void
    disconnect: () => void
    setSimulator: (enabled: boolean) => void
    emergencyStop: () => void
  }
}) {
  const connectDisabled = link.picking || (link.status !== 'open' && !link.serialSupported)
  return (
    <header className="z-40 shrink-0 overflow-x-hidden border-b border-cyan-950 bg-[#080e18]/95">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5 md:flex-nowrap md:gap-3 md:px-3 md:py-2">
      <div className="flex min-w-0 items-center gap-2 md:shrink-0 md:pr-2">
        <Satellite size={18} className="shrink-0 text-radar-cyan" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-wide text-slate-100">RC2500 衛星追蹤</div>
          <div className="hidden text-[10px] tracking-[0.14em] text-radar-dim uppercase md:block">Phase 4 · 追蹤</div>
        </div>
      </div>
      <div className="min-w-0 font-mono text-[10px] leading-tight text-radar-dim md:shrink-0 md:text-[11px] md:leading-4">
        <div>本地 {formatClock(now)}</div>
        <div>UTC {formatUtcClock(now)}</div>
      </div>
      <ObserverEditor site={site} error={error} locating={locating} onSave={onSave} onLocate={onLocate} />
      <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 md:ml-auto md:w-auto md:flex-nowrap md:gap-2">
        <span className="font-mono text-[10px] text-radar-dim" data-testid="link-status">
          {statusLabel(link.status)}
        </span>
        <span className="hidden text-[10px] text-radar-dim md:inline">瀏覽器直連 (Web Serial API)</span>
        <label className="flex items-center gap-1 text-[10px] text-radar-dim">
          bps
          <select
            aria-label="波特率"
            data-testid="baud-rate"
            className="rounded-md border border-cyan-900 bg-[#07101c] px-1.5 py-1.5 font-mono text-[11px] text-slate-100 disabled:text-slate-500"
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
          title={link.serialSupported ? '瀏覽器直連 (Web Serial API)' : '需要 Chrome 或 Edge 的 Web Serial'}
          className="inline-flex items-center gap-1.5 rounded-md border border-cyan-800 px-2.5 py-1.5 text-xs text-cyan-50 disabled:cursor-not-allowed disabled:text-slate-500"
          onClick={() => (link.status === 'open' ? link.disconnect() : link.connect())}
        >
          {link.status === 'open' ? <Unplug size={14} /> : <Plug size={14} />}
          {link.picking ? '選擇串口…' : link.status === 'open' ? '斷開串口' : '連接串口'}
        </button>
        <label className="inline-flex items-center gap-2 rounded-md border border-cyan-900 px-2.5 py-1.5 text-xs text-slate-200">
          <input
            type="checkbox"
            className="accent-cyan-400"
            data-testid="simulator-toggle"
            checked={link.status === 'simulator'}
            disabled={link.picking}
            onChange={(event) => void link.setSimulator(event.target.checked)}
          />
          <span className="md:hidden">模擬器</span>
          <span className="hidden md:inline">模擬器模式 (Simulator)</span>
        </label>
        <button
          type="button"
          data-testid="emergency-stop"
          title="關閉自動追蹤並送出 S"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-rose-600 px-2.5 py-1.5 text-xs font-bold tracking-wide text-white shadow-[0_0_18px_rgba(244,63,94,0.35)] md:px-3"
          onClick={() => link.emergencyStop()}
        >
          <OctagonX size={14} />
          緊急停止
        </button>
      </div>
      </div>
    </header>
  )
}

function statusLabel(status: LinkStatus): string {
  if (status === 'open') return '已連線'
  if (status === 'simulator') return '模擬中'
  return '未連線'
}
