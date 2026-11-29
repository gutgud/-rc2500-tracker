import { Play, RefreshCw } from 'lucide-react'
import { formatAzimuth, formatClock, formatDateTime, formatDay, formatDuration, formatElevation } from '../lib/format.ts'
import { describePassCountdown, passTiming, type PassCountdownKind } from '../lib/passSelect.ts'
import type { PassPrediction } from '../types/tracking.ts'
import { buttonClass } from './ui.ts'

export function PassList({
  passes,
  now,
  computing,
  computedAt,
  error,
  ready,
  minElevation,
  selectedIndex,
  onSelect,
  onMinElevation,
  onRefresh,
  onRehearse,
}: {
  passes: PassPrediction[]
  now: Date
  computing: boolean
  computedAt: Date | null
  error: string | null
  ready: boolean
  minElevation: number
  selectedIndex: number
  onSelect: (index: number) => void
  onMinElevation: (value: number) => void
  onRefresh: () => void
  onRehearse: (index: number) => void
}) {
  const rows = passes
    .map((pass, index) => ({ pass, index }))
    .filter(({ pass }) => pass.maxElevationDeg + 1e-6 >= minElevation)

  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
        <h2 className="text-[11px] font-semibold tracking-[0.16em] text-radar-dim uppercase">過境預報</h2>
        <span className="font-mono text-[10px] text-radar-dim" data-testid="pass-count">
          {ready ? `${rows.length}` : '—'}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <label className="flex items-center gap-1 text-[10px] text-radar-dim">
            最低仰角
            <select
              className="rounded border border-radar-line bg-radar-surface px-1 py-0.5 font-mono text-[11px] text-radar-ink tabular-nums"
              value={minElevation}
              onChange={(event) => onMinElevation(Number(event.target.value))}
            >
              <option value={0}>0°</option>
              <option value={10}>10°</option>
              <option value={20}>20°</option>
              <option value={30}>30°</option>
            </select>
          </label>
          <button type="button" className={buttonClass} disabled={!ready || computing} onClick={onRefresh}>
            <RefreshCw size={12} className={computing ? 'animate-spin' : ''} />
            更新
          </button>
        </div>
      </header>
      <PassCountdownBar pass={selectedIndex >= 0 ? (passes[selectedIndex] ?? null) : null} index={selectedIndex} now={now} ready={ready && passes.length > 0} />
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-2" data-testid="pass-list">
        {!ready ? (
          <p className="px-1 text-xs leading-5 text-radar-dim">設定觀測站並選擇衛星後，計算未來 24 小時、地平線 0° 以上的過境。</p>
        ) : error ? (
          <p className="px-1 text-xs text-radar-amber">{error}</p>
        ) : computing && rows.length === 0 ? (
          <p className="px-1 text-xs text-radar-dim">計算未來 24 小時過境…</p>
        ) : rows.length === 0 ? (
          <p className="px-1 text-xs text-radar-dim">未來 24 小時沒有仰角達到 {minElevation}° 的過境。</p>
        ) : (
          <table className="w-full border-collapse text-left text-[10px]">
            <thead className="sticky top-0 bg-radar-panel text-radar-dim">
              <tr>
                <th className="px-1 py-1 font-medium">#</th>
                <th className="px-1 py-1 font-medium">AOS</th>
                <th className="px-1 py-1 font-medium">MAX</th>
                <th className="px-1 py-1 font-medium">LOS</th>
                <th className="px-1 py-1 font-medium">歷時</th>
                <th className="px-1 py-1 font-medium" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ pass, index }) => {
                const timing = passTiming(pass, now)
                const selected = index === selectedIndex
                const duration = pass.aos && pass.los ? formatDuration(pass.los.getTime() - pass.aos.getTime()) : '—'
                return (
                  <tr
                    key={`${pass.aos?.toISOString() ?? 'open'}-${pass.los?.toISOString() ?? 'open'}-${index}`}
                    data-testid={`pass-row-${index}`}
                    aria-selected={selected}
                    className={`cursor-pointer border-t border-radar-line ${
                      selected ? 'bg-radar-row' : 'hover:bg-radar-hover'
                    } ${timing === 'past' ? 'opacity-55' : ''}`}
                    onClick={() => onSelect(index)}
                  >
                    <th className={`px-1 py-1.5 font-mono font-medium ${timing === 'current' ? 'text-radar-green' : 'text-radar-dim'}`}>
                      {index + 1}
                    </th>
                    <td className="px-1 py-1.5 font-mono text-radar-ink tabular-nums">
                      <TimeStamp date={pass.aos} fallback="已升起" azimuth={pass.aosAzimuthDeg} />
                    </td>
                    <td className="px-1 py-1.5 font-mono text-radar-ink tabular-nums">
                      <div>{formatClock(pass.maxElevationTime)}</div>
                      <div>El {formatElevation(pass.maxElevationDeg)}°</div>
                    </td>
                    <td className="px-1 py-1.5 font-mono text-radar-ink tabular-nums">
                      <TimeStamp date={pass.los} fallback="未落下" azimuth={pass.losAzimuthDeg} />
                    </td>
                    <td className="px-1 py-1.5 font-mono text-radar-dim">{duration}</td>
                    <td className="px-1 py-1.5">
                      <button
                        type="button"
                        className="inline-flex items-center gap-0.5 rounded border border-radar-amber-line bg-radar-amber-soft px-1 py-0.5 text-[10px] font-semibold text-radar-amber hover:bg-radar-hover disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={`預演過境 ${index + 1}`}
                        title={pass.aos && pass.los ? '從 AOS 預演到 LOS' : '這筆過境沒有完整的 AOS 與 LOS'}
                        disabled={pass.aos == null || pass.los == null}
                        data-testid={`rehearse-pass-${index}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          onRehearse(index)
                        }}
                      >
                        <Play size={10} />
                        預演
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {computedAt ? (
          <p className="mt-2 px-1 text-[10px] text-radar-mute">
            計算於 {formatDateTime(computedAt)} · 本地時間 · 點列可在雷達圖與地圖畫出該次過境
            {computing ? ' · 更新中' : ''}
          </p>
        ) : null}
      </div>
    </section>
  )
}

function PassCountdownBar({
  pass,
  index,
  now,
  ready,
}: {
  pass: PassPrediction | null
  index: number
  now: Date
  ready: boolean
}) {
  const countdown = ready ? describePassCountdown(pass, index, now) : { kind: 'empty' as const, label: '無可倒數的過境預報', time: '' }
  return (
    <div
      className={`mx-2 mb-1 flex h-8 shrink-0 items-center gap-2 overflow-hidden rounded-md border px-2 whitespace-nowrap ${countdownClass(countdown.kind)}`}
      data-testid="pass-countdown"
      data-countdown={countdown.kind}
    >
      {countdown.kind === 'wait' || countdown.kind === 'active' ? (
        <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums">過境 #{index + 1}</span>
      ) : null}
      <span className={`min-w-0 truncate text-[11px] ${countdown.kind === 'done' ? 'font-mono font-semibold tabular-nums' : 'font-medium'}`}>{countdown.label}</span>
      {countdown.time ? (
        <span className="ml-auto shrink-0 text-right font-mono text-sm font-semibold tabular-nums" data-testid="pass-countdown-time">
          {countdown.time}
        </span>
      ) : null}
    </div>
  )
}

function countdownClass(kind: PassCountdownKind): string {
  if (kind === 'active') return 'border-radar-green-line bg-radar-green-soft text-radar-green'
  if (kind === 'done') return 'border-radar-line bg-radar-surface text-radar-mute'
  if (kind === 'wait') return 'border-radar-line bg-radar-surface text-radar-ink'
  return 'border-radar-line bg-radar-surface text-radar-dim'
}

function TimeStamp({ date, fallback, azimuth }: { date: Date | null; fallback: string; azimuth: number | null }) {
  if (!date) return <div>{fallback}</div>
  return (
    <>
      <div className="text-radar-dim">{formatDay(date)}</div>
      <div>{formatClock(date)}</div>
      {azimuth == null ? null : <div className="text-radar-dim">Az {formatAzimuth(azimuth)}</div>}
    </>
  )
}
