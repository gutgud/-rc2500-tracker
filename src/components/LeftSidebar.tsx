import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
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
  const [tleText, setTleText] = useState('')
  const [minElevation, setMinElevation] = useState(0)
  const query = catalog.query.trim().toLowerCase()
  const visible = catalog.satellites.filter((sat) => {
    if (!query) return true
    return sat.name.toLowerCase().includes(query) || sat.noradId.toLowerCase().includes(query)
  })
  const hasOnline = catalog.satellites.some((sat) => sat.source === 'celestrak')

  return (
    <aside className="flex min-h-0 min-w-0 flex-col border-r border-cyan-950 bg-radar-panel/75">
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-2 px-3 pt-3 pb-2">
          <h2 className="text-[11px] font-semibold tracking-[0.16em] text-cyan-200/80 uppercase">衛星清單</h2>
          <span className="font-mono text-[10px] text-radar-dim" data-testid="satellite-count">
            {visible.length}/{catalog.satellites.length}
          </span>
        </header>
        <div className="grid grid-cols-2 gap-1.5 px-3">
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
          <button
            type="button"
            className={`${buttonClass} col-span-2`}
            disabled={catalog.loadingGroup !== null}
            onClick={catalog.loadSample}
          >
            離線 ISS 樣本
          </button>
        </div>
        <div className="px-3 pt-2">
          <input
            className={fieldClass}
            value={catalog.query}
            placeholder="搜尋名稱或 NORAD"
            onChange={(event) => catalog.setQuery(event.target.value)}
          />
        </div>
        {catalog.message ? (
          <p className={`mx-3 mt-2 text-[11px] leading-4 ${catalog.messageTone === 'error' ? 'text-radar-amber' : 'text-radar-dim'}`} role="status">
            {catalog.message}
          </p>
        ) : null}
        <div className="mt-2 min-h-0 flex-1 overflow-auto px-2">
          {visible.length === 0 ? (
            <p className="px-1 py-4 text-xs leading-5 text-radar-dim">
              尚未載入衛星。可從 CelesTrak 抓取 ISS、太空站、氣象或業餘衛星，也可以貼上 TLE。
            </p>
          ) : (
            <ul className="space-y-1 pb-2">
              {visible.map((sat) => {
                const selected = sat.noradId === catalog.selectedId
                return (
                  <li
                    key={sat.noradId}
                    className={`flex items-stretch rounded-md border ${selected ? 'border-cyan-500/70 bg-cyan-950/40' : 'border-transparent hover:bg-white/5'}`}
                  >
                    <button type="button" className="min-w-0 flex-1 px-2 py-1.5 text-left" onClick={() => catalog.select(sat.noradId)}>
                      <span className="block truncate text-xs text-slate-100">{sat.name}</span>
                      <span className="font-mono text-[10px] text-radar-dim">
                        {sat.noradId} · {sourceLabel[sat.source]}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="px-2 text-sm text-slate-500 hover:text-radar-red"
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
        {hasOnline ? (
          <div className="px-3 pb-2">
            <button type="button" className={buttonClass} onClick={catalog.clearOnline}>
              清除線上清單
            </button>
          </div>
        ) : null}
      </div>

      <form
        className="shrink-0 border-t border-cyan-950 px-3 py-2"
        onSubmit={(event) => {
          event.preventDefault()
          catalog.addManual(tleText)
        }}
      >
        <label className="block text-[11px] tracking-[0.14em] text-cyan-200/80 uppercase">
          手動貼上 TLE
          <textarea
            className={`${fieldClass} mt-1 h-20 resize-none text-[11px] leading-4`}
            spellCheck={false}
            value={tleText}
            placeholder={'名稱\n1 25544U ...\n2 25544 ...'}
            onChange={(event) => setTleText(event.target.value)}
          />
        </label>
        <button type="submit" className={`${buttonClass} mt-2`} disabled={catalog.loadingGroup !== null}>
          加入衛星
        </button>
      </form>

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
