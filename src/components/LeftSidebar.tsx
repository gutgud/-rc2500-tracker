import { RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { CATALOGS } from '../lib/celestrak.ts'
import type { useCatalog } from '../hooks/useCatalog.ts'
import type { usePasses } from '../hooks/usePasses.ts'
import { PassList } from './PassList.tsx'
import { buttonClass, fieldClass } from './ui.ts'

const sourceLabel = {
  celestrak: '線上',
  manual: '手動',
  sample: '樣本',
} as const

const SPLIT_KEY = 'rc2500.sidebarSplit'
const SPLIT_MIN = 20
const SPLIT_MAX = 80

function readSplit(): number {
  try {
    const value = Number(localStorage.getItem(SPLIT_KEY))
    if (Number.isFinite(value)) return clampSplit(value)
  } catch {
    // Private mode can block storage. The default split still applies.
  }
  return 50
}

function clampSplit(value: number): number {
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, value))
}

export function LeftSidebar({
  catalog,
  passes,
  hasObserver,
  now,
  selectedPassIndex,
  onSelectPass,
}: {
  catalog: ReturnType<typeof useCatalog>
  passes: ReturnType<typeof usePasses>
  hasObserver: boolean
  now: Date
  selectedPassIndex: number
  onSelectPass: (index: number) => void
}) {
  const [minElevation, setMinElevation] = useState(0)
  const [split, setSplit] = useState(readSplit)
  const asideRef = useRef<HTMLElement>(null)
  const query = catalog.query.trim().toLowerCase()
  const visible = catalog.satellites.filter((sat) => {
    if (!query) return true
    return sat.name.toLowerCase().includes(query) || sat.noradId.toLowerCase().includes(query)
  })
  const hasOnline = catalog.satellites.some((sat) => sat.source === 'celestrak')

  useEffect(() => {
    try {
      localStorage.setItem(SPLIT_KEY, String(split))
    } catch {
      // Ignore storage failures. The current drag position stays on screen.
    }
  }, [split])

  const startSplitDrag = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    const aside = asideRef.current
    if (!aside) return
    const move = (ev: globalThis.MouseEvent) => {
      const rect = aside.getBoundingClientRect()
      if (rect.height <= 0) return
      setSplit(clampSplit(((ev.clientY - rect.top) / rect.height) * 100))
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <aside ref={asideRef} className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-cyan-950 bg-radar-panel/75 md:border-r">
      <section className="flex min-h-0 flex-col overflow-hidden" style={{ flex: `0 0 ${split}%` }}>
        <header className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
          <h2 className="text-[11px] font-semibold tracking-[0.16em] text-cyan-200/80 uppercase">衛星清單</h2>
          <span className="font-mono text-[10px] text-radar-dim" data-testid="satellite-count">
            {visible.length}/{catalog.satellites.length}
          </span>
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 rounded border border-cyan-900 px-1.5 py-0.5 text-[10px] text-cyan-100 hover:border-cyan-400 disabled:cursor-not-allowed disabled:border-cyan-950 disabled:text-slate-600"
            aria-label="清除線上清單"
            disabled={!hasOnline}
            onClick={catalog.clearOnline}
          >
            <Trash2 size={11} />
            清除
          </button>
        </header>
        <div className="grid shrink-0 grid-cols-3 gap-2 px-3">
          {CATALOGS.map((group) => (
            <button
              key={group.id}
              type="button"
              className={buttonClass}
              disabled={catalog.loadingGroup !== null}
              onClick={() => void catalog.loadGroup(group.id)}
            >
              {catalog.loadingGroup === group.id ? <RefreshCw size={12} className="animate-spin" /> : null}
              {group.label}
            </button>
          ))}
        </div>
        <div className="shrink-0 px-3 pt-2">
          <input
            className={fieldClass}
            aria-label="搜尋名稱或 NORAD"
            value={catalog.query}
            placeholder="搜尋名稱或 NORAD"
            onChange={(event) => catalog.setQuery(event.target.value)}
          />
        </div>
        <p
          className={`mx-3 mt-2 h-4 shrink-0 truncate text-[11px] leading-4 ${catalog.messageTone === 'error' ? 'text-radar-amber' : 'text-radar-dim'}`}
          role="status"
        >
          {catalog.message ?? ''}
        </p>
        <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-2" data-testid="satellite-list">
          {visible.length === 0 ? (
            <p className="px-1 py-4 text-xs leading-5 text-radar-dim">尚未載入衛星。請選擇 ISS、業餘或氣象。</p>
          ) : (
            <ul className="space-y-1 pb-2">
              {visible.map((sat) => {
                const selected = sat.noradId === catalog.selectedId
                return (
                  <li
                    key={sat.noradId}
                    className={`flex items-stretch rounded-md border ${selected ? 'border-cyan-500/70 bg-cyan-950/40' : 'border-transparent hover:bg-white/5'}`}
                  >
                    <button type="button" className="flex-1 px-2 py-1.5 text-left" onClick={() => catalog.select(sat.noradId)}>
                      <span className="block text-xs leading-4 break-words text-slate-100">{sat.name}</span>
                      <span className="block font-mono text-[10px] leading-4 break-all text-radar-dim">
                        {sat.noradId} · {sourceLabel[sat.source]}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="shrink-0 px-2 text-sm text-slate-500 hover:text-radar-red"
                      aria-label={`移除 ${sat.name}`}
                      onClick={() => catalog.remove(sat.noradId)}
                    >
                      ×
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-valuemin={SPLIT_MIN}
        aria-valuemax={SPLIT_MAX}
        aria-valuenow={Math.round(split)}
        aria-label="調整衛星清單高度"
        data-testid="sidebar-split"
        title="上下拖曳調整高度"
        className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center bg-cyan-950/40 hover:bg-cyan-800/70"
        onMouseDown={startSplitDrag}
      >
        <span className="h-0.5 w-8 rounded-full bg-cyan-700 group-hover:bg-cyan-200" />
      </div>

      <PassList
        passes={passes.passes}
        now={now}
        computing={passes.computing}
        computedAt={passes.computedAt}
        error={passes.error}
        ready={hasObserver && catalog.selected != null}
        minElevation={minElevation}
        selectedIndex={selectedPassIndex}
        onSelect={onSelectPass}
        onMinElevation={setMinElevation}
        onRefresh={passes.refresh}
      />
    </aside>
  )
}
