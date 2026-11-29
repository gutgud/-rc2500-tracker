import { Pause, Play } from 'lucide-react'
import { formatClock, formatDay, formatUtcClock } from '../lib/format.ts'
import { REHEARSAL_SPEEDS, type RehearsalSpeed } from '../hooks/useVirtualClock.ts'

export function RehearsalBar({
  time,
  startMs,
  endMs,
  playing,
  speed,
  atEnd,
  onTogglePlay,
  onSpeed,
  onScrub,
  onLive,
}: {
  time: Date
  startMs: number
  endMs: number
  playing: boolean
  speed: RehearsalSpeed
  atEnd: boolean
  onTogglePlay: () => void
  onSpeed: (speed: RehearsalSpeed) => void
  onScrub: (ms: number) => void
  onLive: () => void
}) {
  return (
    <div
      className="shrink-0 border-b border-radar-amber-line bg-radar-amber-soft px-2 py-1.5 text-radar-amber"
      data-testid="rehearsal-bar"
      role="region"
      aria-label="模擬時間預演"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold tracking-wide">模擬時間預演中</span>
        {atEnd ? <span className="text-[10px] text-radar-label">已暫停於終點</span> : null}
        <button
          type="button"
          className="inline-flex min-h-8 items-center gap-1 rounded-md bg-radar-amber px-2 py-1 text-[11px] font-semibold text-radar-accent-ink"
          data-testid="rehearsal-play"
          onClick={onTogglePlay}
        >
          {playing ? <Pause size={12} /> : <Play size={12} />}
          {playing ? '暫停' : '播放'}
        </button>
        <div className="flex items-center gap-1" role="group" aria-label="倍速">
          {REHEARSAL_SPEEDS.map((item) => (
            <button
              key={item}
              type="button"
              className={`min-h-8 rounded-md px-1.5 py-1 font-mono text-[11px] tabular-nums ${item === speed ? 'bg-radar-amber font-semibold text-radar-accent-ink' : 'border border-radar-edge bg-radar-surface text-radar-label'}`}
              aria-pressed={item === speed}
              onClick={() => onSpeed(item)}
            >
              {item}x
            </button>
          ))}
        </div>
        <button
          type="button"
          className="min-h-8 rounded-md border border-radar-edge bg-radar-surface px-2 py-1 text-[11px] text-radar-label md:ml-auto"
          data-testid="rehearsal-live"
          onClick={onLive}
        >
          結束並返回即時
        </button>
      </div>
      <input
        className="mt-1.5 h-2 w-full min-w-0 accent-radar-amber"
        type="range"
        min={startMs}
        max={endMs}
        step={1}
        value={Math.min(endMs, Math.max(startMs, time.getTime()))}
        aria-label="模擬時間軸"
        data-testid="rehearsal-scrub"
        onChange={(event) => onScrub(Number(event.target.value))}
      />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 font-mono text-[10px] leading-4 text-radar-label tabular-nums">
        <span>本地 {formatDay(time)} {formatClock(time)}</span>
        <span>UTC {formatUtcClock(time)}</span>
      </div>
    </div>
  )
}
