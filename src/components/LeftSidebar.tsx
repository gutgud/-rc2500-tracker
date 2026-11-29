import { RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { useCatalog } from '../hooks/useCatalog.ts'
import type { usePasses } from '../hooks/usePasses.ts'
import { MORE_CATALOGS, PRIMARY_CATALOGS, type CatalogGroup } from '../lib/celestrak.ts'
import { PassList } from './PassList.tsx'
import { buttonClass, buttonOnClass, fieldClass } from './ui.ts'

const LIST_PAGE = 80
const SEARCH_DEBOUNCE_MS = 150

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

function useDebouncedValue(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}

const countFormat = new Intl.NumberFormat('en-US')

function CatalogButton({
  group,
  catalog,
  compact = false,
}: {
  group: CatalogGroup
  catalog: ReturnType<typeof useCatalog>
  compact?: boolean
}) {
  const loading = catalog.loadingGroup === group.id
  const active = catalog.loadedGroupId === group.id
  const tone = active ? buttonOnClass : buttonClass
  return (
    <button
      type="button"
      className={compact ? `${tone} min-w-0 gap-0.5 px-1 py-1 text-[10px] leading-tight` : tone}
      data-testid={`catalog-${group.id}`}
      title={group.id === 'last-30-days' ? '近 30 日新發射' : group.label}
      disabled={catalog.loadingGroup !== null}
      onClick={() => void catalog.loadGroup(group.id)}
    >
      {loading ? <RefreshCw size={compact ? 10 : 12} className="shrink-0 animate-spin" /> : null}
      <span className="truncate">{group.label}</span>
    </button>
  )
}

export function LeftSidebar({
  catalog,
  passes,
  hasObserver,
  now,
  selectedPassIndex,
  onSelectPass,
  onRehearsePass,
}: {
  catalog: ReturnType<typeof useCatalog>
  passes: ReturnType<typeof usePasses>
  hasObserver: boolean
  now: Date
  selectedPassIndex: number
  onSelectPass: (index: number) => void
  onRehearsePass: (index: number) => void
}) {
  const [minElevation, setMinElevation] = useState(0)
  const [split, setSplit] = useState(readSplit)
  const [query, setQuery] = useState('')
  const [listWindow, setListWindow] = useState({
    query: '',
    satellites: catalog.satellites,
    limit: LIST_PAGE,
  })
  const asideRef = useRef<HTMLElement>(null)
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS)
  const windowMatches = listWindow.query === debouncedQuery && listWindow.satellites === catalog.satellites
  if (!windowMatches) {
    setListWindow({ query: debouncedQuery, satellites: catalog.satellites, limit: LIST_PAGE })
  }
  const renderLimit = windowMatches ? listWindow.limit : LIST_PAGE
  const visible = useMemo(() => {
    const needle = debouncedQuery.trim().toLowerCase()
    if (!needle) return catalog.satellites
    return catalog.satellites.filter(
      (sat) => sat.name.toLowerCase().includes(needle) || sat.noradId.toLowerCase().includes(needle),
    )
  }, [catalog.satellites, debouncedQuery])
  const shown = visible.slice(0, renderLimit)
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
    <aside ref={asideRef} className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-radar-line bg-radar-panel md:border-r">
      <section className="flex min-h-0 flex-col overflow-hidden" style={{ flex: `0 0 ${split}%` }}>
        <header className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
          <h2 className="text-[11px] font-semibold tracking-[0.16em] text-radar-dim uppercase">衛星清單</h2>
          <span className="font-mono text-[10px] text-radar-dim" data-testid="satellite-count">
            {visible.length}/{catalog.satellites.length}
          </span>
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 rounded border border-radar-edge bg-radar-surface px-1.5 py-0.5 text-[10px] text-radar-label hover:bg-radar-hover disabled:cursor-not-allowed disabled:border-radar-line disabled:bg-transparent disabled:text-radar-mute"
            aria-label="清除線上清單"
            disabled={!hasOnline}
            onClick={catalog.clearOnline}
          >
            <Trash2 size={11} />
            清除
          </button>
        </header>
        <div className="shrink-0 space-y-1.5 px-3">
          <div className="grid grid-cols-3 gap-2">
            {PRIMARY_CATALOGS.map((group) => (
              <CatalogButton key={group.id} group={group} catalog={catalog} />
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {MORE_CATALOGS.map((group) => (
              <CatalogButton key={group.id} group={group} catalog={catalog} compact />
            ))}
          </div>
        </div>
        <div className="shrink-0 px-3 pt-2">
          <input
            className={fieldClass}
            aria-label="搜尋名稱或 NORAD"
            value={query}
            placeholder="搜尋名稱或 NORAD"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="mx-3 mt-2 flex h-4 shrink-0 items-center gap-1">
          <p
            className={`min-w-0 flex-1 truncate text-[11px] leading-4 ${catalog.messageTone === 'error' ? 'text-radar-amber' : 'text-radar-dim'}`}
            role="status"
            data-testid="catalog-status"
          >
            {catalog.message ?? ''}
          </p>
          <button
            type="button"
            className="inline-flex size-4 shrink-0 items-center justify-center rounded text-radar-label hover:text-radar-ink disabled:cursor-not-allowed disabled:text-radar-mute"
            aria-label="強制更新"
            title="略過快取，向 CelesTrak 重新下載"
            data-testid="catalog-force-refresh"
            disabled={catalog.loadingGroup !== null || catalog.loadedGroupId === null}
            onClick={() => void catalog.forceRefresh()}
          >
            <RefreshCw size={12} className={catalog.loadingGroup ? 'animate-spin' : ''} />
          </button>
        </div>
        <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-2" data-testid="satellite-list">
          {catalog.satellites.length === 0 ? (
            <p className="px-1 py-4 text-xs leading-5 text-radar-dim">尚未載入衛星。請選擇上方分類。</p>
          ) : shown.length === 0 ? (
            <p className="px-1 py-4 text-xs leading-5 text-radar-dim">沒有符合的衛星。</p>
          ) : (
            <ul className="space-y-1 pb-2">
              {shown.map((sat) => {
                const selected = sat.noradId === catalog.selectedId
                return (
                  <li
                    key={sat.noradId}
                    className={`flex items-stretch rounded-md border ${selected ? 'border-transparent bg-radar-on' : 'border-transparent hover:bg-radar-hover'}`}
                  >
                    <button type="button" className="flex-1 px-2 py-1.5 text-left" onClick={() => catalog.select(sat.noradId)}>
                      <span className={`block text-xs leading-4 break-words ${selected ? 'font-semibold text-radar-on-ink' : 'text-radar-ink'}`}>{sat.name}</span>
                      <span className={`block font-mono text-[10px] leading-4 break-all tabular-nums ${selected ? 'text-radar-on-dim' : 'text-radar-dim'}`}>
                        {sat.noradId} · {sourceLabel[sat.source]}
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`shrink-0 px-2 text-sm hover:text-radar-red ${selected ? 'text-radar-on-dim' : 'text-radar-mute'}`}
                      aria-label={`移除 ${sat.name}`}
                      onClick={() => catalog.remove(sat.noradId)}
                    >
                      ×
                    </button>
                  </li>
                )
              })}
              {visible.length > shown.length ? (
                <li className="px-1 pt-1 pb-2 text-center">
                  <p className="text-[11px] leading-4 text-radar-dim" data-testid="satellite-render-hint">
                    顯示前 {countFormat.format(shown.length)} / 共 {countFormat.format(visible.length)} 筆，請輸入名稱或 NORAD 縮小範圍
                  </p>
                  <button
                    type="button"
                    className={`${buttonClass} mt-1.5 w-full px-2 py-1 text-[11px]`}
                    data-testid="satellite-load-more"
                    onClick={() =>
                      setListWindow((current) => ({
                        query: debouncedQuery,
                        satellites: catalog.satellites,
                        limit: current.limit + LIST_PAGE,
                      }))
                    }
                  >
                    載入更多 (+80)
                  </button>
                </li>
              ) : null}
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
        className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center bg-radar-bg hover:bg-radar-hover"
        onMouseDown={startSplitDrag}
      >
        <span className="h-0.5 w-8 rounded bg-radar-split group-hover:bg-radar-label" />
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
        onRehearse={onRehearsePass}
      />
    </aside>
  )
}
