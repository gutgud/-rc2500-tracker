import { useEffect, useMemo, useRef, useState } from 'react'
import { lookupBuiltinFrequencies, mhzToHz, type BuiltinFrequency } from '../data/builtinFrequencies.ts'
import { satrecFromTle } from '../lib/orbit.ts'
import type { ObserverSite, Satellite } from '../types/tracking.ts'
import {
  computeDoppler,
  formatFrequencyMhz,
  formatRangeRate,
  formatShiftKhz,
  parseBaseMhz,
  type DopplerReading,
} from '../utils/doppler.ts'
import {
  loadTransmitters,
  peekTransmitterCache,
  transmitterOptionLabel,
  type SatnogsTransmitter,
  type TransmitterCatalog,
} from '../utils/satnogs.ts'
import { fieldClass } from './ui.ts'

const CUSTOM = 'custom'

interface FrequencyEntry {
  uuid: string
  name: string
  mode: string
  downlinkHz: number | null
  uplinkHz: number | null
  ctcss: string | null
  source: 'builtin' | 'satnogs'
  alive: boolean
  status: string
}

interface PanelState {
  noradId: string | null
  selection: string
  downlink: string
  uplink: string
  touched: boolean
  builtin: FrequencyEntry[]
  online: FrequencyEntry[]
  activeOnly: boolean
  phase: 'idle' | 'loading' | 'ready' | 'error'
  onlinePhase: 'idle' | 'loading' | 'ready' | 'error'
  errorText: string | null
}

function hzToMhzInput(hz: number | null): string {
  if (hz == null) return ''
  return (hz / 1e6).toFixed(6)
}

function builtinEntries(noradId: string): FrequencyEntry[] {
  return lookupBuiltinFrequencies(noradId).map((item, index) => fromBuiltin(noradId, item, index))
}

function fromBuiltin(noradId: string, item: BuiltinFrequency, index: number): FrequencyEntry {
  return {
    uuid: `builtin:${noradId.trim()}:${index}`,
    name: item.name,
    mode: item.mode,
    downlinkHz: mhzToHz(item.downlinkMHz),
    uplinkHz: mhzToHz(item.uplinkMHz),
    ctcss: item.ctcss,
    source: 'builtin',
    alive: true,
    status: 'active',
  }
}

function fromSatnogs(transmitter: SatnogsTransmitter): FrequencyEntry {
  return {
    uuid: transmitter.uuid,
    name: transmitter.description,
    mode: transmitter.mode,
    downlinkHz: transmitter.downlinkHz,
    uplinkHz: transmitter.uplinkHz,
    ctcss: null,
    source: 'satnogs',
    alive: transmitter.alive,
    status: transmitter.status,
  }
}

function preferredEntry(entries: FrequencyEntry[]): FrequencyEntry | undefined {
  return (
    entries.find((item) => item.downlinkHz != null && item.uplinkHz != null) ??
    entries.find((item) => item.downlinkHz != null || item.uplinkHz != null) ??
    entries[0]
  )
}

function initialState(noradId: string | null): PanelState {
  const builtin = noradId ? builtinEntries(noradId) : []
  const cached = noradId ? peekTransmitterCache(noradId) : null
  const online = cached?.transmitters.map(fromSatnogs) ?? []
  const first = builtin[0] ?? preferredEntry(online)
  const ready = builtin.length > 0 || online.length > 0
  return {
    noradId,
    selection: first?.uuid ?? CUSTOM,
    downlink: hzToMhzInput(first?.downlinkHz ?? null),
    uplink: hzToMhzInput(first?.uplinkHz ?? null),
    touched: false,
    builtin,
    online,
    activeOnly: cached?.activeOnly ?? true,
    phase: ready ? 'ready' : noradId ? 'loading' : 'idle',
    onlinePhase: cached ? 'ready' : noradId ? 'loading' : 'idle',
    errorText: null,
  }
}

function shiftClass(shiftMhz: number): string {
  if (shiftMhz > 0) return 'border-radar-green-line bg-radar-green-soft text-radar-green'
  if (shiftMhz < 0) return 'border-radar-amber-line bg-radar-amber-soft text-radar-amber'
  return 'border-radar-line text-radar-mute'
}

function optionLabel(entry: FrequencyEntry, markStatus: boolean): string {
  if (entry.source === 'builtin') return `[內置] ${entry.name}`
  return transmitterOptionLabel(
    {
      uuid: entry.uuid,
      description: entry.name,
      mode: entry.mode,
      alive: entry.alive,
      status: entry.status,
      uplinkHz: entry.uplinkHz,
      downlinkHz: entry.downlinkHz,
    },
    markStatus,
  )
}

function applyOnline(noradId: string, catalog: TransmitterCatalog) {
  return (current: PanelState): PanelState => {
    if (current.noradId !== noradId) return current
    const online = catalog.transmitters.map(fromSatnogs)
    const keep = current.touched || current.selection !== CUSTOM || current.downlink !== '' || current.uplink !== ''
    const first = current.builtin[0] ?? preferredEntry(online)
    return {
      ...current,
      online,
      activeOnly: catalog.activeOnly,
      phase: 'ready',
      onlinePhase: 'ready',
      errorText: null,
      selection: keep ? current.selection : (first?.uuid ?? CUSTOM),
      downlink: keep ? current.downlink : hzToMhzInput(first?.downlinkHz ?? null),
      uplink: keep ? current.uplink : hzToMhzInput(first?.uplinkHz ?? null),
    }
  }
}

export function DopplerPanel({
  satellite,
  observer,
  effectiveTime,
  onReading,
}: {
  satellite: Satellite | null
  observer: ObserverSite | null
  effectiveTime: Date
  onReading?: (reading: DopplerReading | null) => void
}) {
  const noradId = satellite?.noradId ?? null
  const [state, setState] = useState(() => initialState(noradId))
  const view = state.noradId === noradId ? state : initialState(noradId)
  if (state.noradId !== noradId) setState(view)

  useEffect(() => {
    if (!noradId) return
    let cancel = false
    loadTransmitters(noradId)
      .then((catalog) => {
        if (!cancel) setState(applyOnline(noradId, catalog))
      })
      .catch((error: unknown) => {
        if (cancel) return
        const message = error instanceof Error ? error.message : '無法連線 SatNOGS。可直接輸入基準頻率。'
        setState((current) => {
          if (current.noradId !== noradId) return current
          if (current.builtin.length > 0) return { ...current, onlinePhase: 'error', errorText: message, phase: 'ready' }
          return { ...current, phase: 'error', onlinePhase: 'error', errorText: message, online: [] }
        })
      })
    return () => {
      cancel = true
    }
  }, [noradId])

  const satrec = useMemo(() => {
    if (!satellite) return null
    try {
      return satrecFromTle(satellite.line1, satellite.line2)
    } catch {
      return null
    }
  }, [satellite])

  const reading = useMemo(() => {
    if (!satrec || !observer) return null
    return computeDoppler(satrec, observer, effectiveTime, {
      downlinkMhz: parseBaseMhz(view.downlink),
      uplinkMhz: parseBaseMhz(view.uplink),
    })
  }, [satrec, observer, effectiveTime, view.downlink, view.uplink])

  const onReadingRef = useRef(onReading)
  useEffect(() => {
    onReadingRef.current = onReading
  })
  useEffect(() => {
    onReadingRef.current?.(reading)
  }, [reading])

  const transmitters = [...view.builtin, ...view.online]
  const known = transmitters.some((transmitter) => transmitter.uuid === view.selection)
  const selectValue = view.selection !== CUSTOM && !known ? CUSTOM : view.selection
  const selected = transmitters.find((transmitter) => transmitter.uuid === selectValue)
  const ctcss = selected?.ctcss && selected.ctcss !== '無' ? selected.ctcss : null
  const status = statusText(noradId, view)

  const selectTransmitter = (uuid: string) => {
    if (uuid === CUSTOM) {
      setState((current) => ({ ...current, selection: CUSTOM, touched: true }))
      return
    }
    const transmitter = transmitters.find((item) => item.uuid === uuid)
    setState((current) => ({
      ...current,
      selection: uuid,
      touched: true,
      downlink: hzToMhzInput(transmitter?.downlinkHz ?? null),
      uplink: hzToMhzInput(transmitter?.uplinkHz ?? null),
    }))
  }

  const editBase = (field: 'downlink' | 'uplink', value: string) => {
    setState((current) => ({ ...current, [field]: value, selection: CUSTOM, touched: true }))
  }

  const syncOnline = () => {
    if (!noradId) return
    setState((current) => (current.noradId === noradId ? { ...current, onlinePhase: 'loading', errorText: null } : current))
    loadTransmitters(noradId, { force: true })
      .then((catalog) => setState(applyOnline(noradId, catalog)))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : '無法連線 SatNOGS。可直接輸入基準頻率。'
        setState((current) => {
          if (current.noradId !== noradId) return current
          if (current.builtin.length > 0) return { ...current, onlinePhase: 'error', errorText: message, phase: 'ready' }
          return { ...current, phase: 'error', onlinePhase: 'error', errorText: message }
        })
      })
  }

  return (
    <section className="min-w-0 rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="doppler-panel">
      <h3 className="text-[11px] tracking-[0.14em] text-radar-mute uppercase">多普勒頻率 (Doppler)</h3>
      <label className="mt-2 block min-w-0 text-[11px] text-radar-dim">
        轉發器
        <select
          className={`${fieldClass} mt-1 max-w-full truncate text-xs`}
          aria-label="轉發器"
          data-testid="doppler-transmitter"
          value={selectValue}
          disabled={!satellite}
          onChange={(event) => selectTransmitter(event.target.value)}
        >
          {transmitters.map((transmitter) => (
            <option key={transmitter.uuid} value={transmitter.uuid}>
              {optionLabel(transmitter, view.activeOnly === false && transmitter.source === 'satnogs')}
            </option>
          ))}
          <option value={CUSTOM}>自訂頻率</option>
        </select>
      </label>
      <div className="mt-1 flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-[10px] leading-4 text-radar-dim" data-testid="doppler-status">
          {status}
        </p>
        {view.builtin.length > 0 ? (
          <button
            type="button"
            className="shrink-0 rounded border border-radar-edge bg-radar-surface px-1.5 py-0.5 text-[10px] text-radar-label hover:bg-radar-hover disabled:cursor-not-allowed disabled:text-radar-mute"
            data-testid="doppler-sync"
            disabled={!satellite || view.onlinePhase === 'loading'}
            onClick={syncOnline}
          >
            {view.onlinePhase === 'loading' ? '同步中' : '同步線上頻率'}
          </button>
        ) : null}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="min-w-0 text-[11px] text-radar-dim">
          下行基準 (MHz)
          <input
            className={`${fieldClass} mt-1`}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.000001"
            aria-label="下行基準 (MHz)"
            data-testid="doppler-downlink"
            value={view.downlink}
            disabled={!satellite}
            onChange={(event) => editBase('downlink', event.target.value)}
          />
        </label>
        <label className="min-w-0 text-[11px] text-radar-dim">
          上行基準 (MHz)
          <input
            className={`${fieldClass} mt-1`}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.000001"
            aria-label="上行基準 (MHz)"
            data-testid="doppler-uplink"
            value={view.uplink}
            disabled={!satellite}
            onChange={(event) => editBase('uplink', event.target.value)}
          />
        </label>
      </div>
      {ctcss ? (
        <p
          className="mt-2 inline-flex max-w-full rounded border border-radar-amber-line bg-radar-amber-soft px-2 py-0.5 text-[11px] leading-4 font-semibold break-words text-radar-amber"
          data-testid="doppler-ctcss"
        >
          啞音：{ctcss}
        </p>
      ) : null}
      <div className="mt-3 space-y-2">
        <FrequencyReadout
          label="即時接收 RX"
          frequency={reading?.rxFreqMhz ?? null}
          shift={reading?.rxShiftMhz ?? null}
          frequencyTestId="doppler-rx"
          shiftTestId="doppler-rx-shift"
        />
        <FrequencyReadout
          label="即時發射 TX"
          frequency={reading?.txFreqMhz ?? null}
          shift={reading?.txShiftMhz ?? null}
          frequencyTestId="doppler-tx"
          shiftTestId="doppler-tx-shift"
        />
      </div>
      <p className={`mt-2 font-mono text-xs ${rateClass(reading?.rangeRateKmS ?? null)}`} data-testid="doppler-rate">
        {rateText(satellite, observer, reading?.rangeRateKmS ?? null)}
      </p>
      <p className="mt-1 text-[10px] leading-4 text-radar-dim">依目前運算時間計算，預演時會跟著時間軸變化。</p>
    </section>
  )
}

function FrequencyReadout({
  label,
  frequency,
  shift,
  frequencyTestId,
  shiftTestId,
}: {
  label: string
  frequency: number | null
  shift: number | null
  frequencyTestId: string
  shiftTestId: string
}) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] text-radar-dim">{label}</div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="metric min-w-0 font-mono text-xl leading-tight tracking-tight break-all text-radar-ink tabular-nums md:text-2xl" data-testid={frequencyTestId}>
          {frequency == null ? '—' : formatFrequencyMhz(frequency)}
        </p>
        {shift == null ? null : (
          <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px] ${shiftClass(shift)}`} data-testid={shiftTestId}>
            {formatShiftKhz(shift)}
          </span>
        )}
      </div>
    </div>
  )
}

function statusText(noradId: string | null, state: PanelState): string {
  if (!noradId) return '請先選擇衛星。'
  if (state.builtin.length > 0) {
    const built = `已載入 ${state.builtin.length} 筆內置頻率`
    if (state.onlinePhase === 'loading') {
      return state.online.length > 0 ? `${built}，另附加 ${state.online.length} 筆線上轉發器。` : built
    }
    if (state.onlinePhase === 'error') return `${built}。線上補充暫時無法更新。`
    if (state.online.length > 0) return `${built}，另附加 ${state.online.length} 筆線上轉發器。`
    if (state.onlinePhase === 'ready') return `${built}。線上沒有更多轉發器。`
    return built
  }
  if (state.phase === 'loading' || state.onlinePhase === 'loading') return '正在讀取 SatNOGS 轉發器…'
  if (state.phase === 'error') return state.errorText ?? '無法連線 SatNOGS。可直接輸入基準頻率。'
  if (state.online.length === 0) return 'SatNOGS 沒有這顆衛星的轉發器。可直接輸入基準頻率。'
  if (!state.activeOnly) return `已列出全部 ${state.online.length} 筆並標示狀態。`
  return `已載入 ${state.online.length} 個活躍轉發器。`
}

function rateText(satellite: Satellite | null, observer: ObserverSite | null, rangeRateKmS: number | null): string {
  if (!satellite) return '請先選擇衛星'
  if (!observer) return '請先設定觀測站'
  if (rangeRateKmS == null) return '無法計算徑向速度'
  return formatRangeRate(rangeRateKmS)
}

function rateClass(rangeRateKmS: number | null): string {
  if (rangeRateKmS == null) return 'text-radar-dim'
  if (rangeRateKmS < -0.005) return 'text-radar-green'
  if (rangeRateKmS > 0.005) return 'text-radar-amber'
  return 'text-radar-dim'
}
