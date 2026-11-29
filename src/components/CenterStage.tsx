import { useState, type ReactNode } from 'react'
import { formatAzimuth, formatElevation, formatKm, formatLat, formatLon } from '../lib/format.ts'
import type { LookSample, ObserverSite, Satellite } from '../types/tracking.ts'
import { GroundTrackMap } from './GroundTrackMap.tsx'
import { PolarSkyPlot } from './PolarSkyPlot.tsx'

type StageView = 'polar' | 'ground'

export function CenterStage({
  satellite,
  observer,
  look,
  error,
  passTracks = [],
  fallbackTrack = [],
  selectedPassIndex,
  fitKey,
  rotator,
  aimLabel = '雲台',
  banner,
}: {
  satellite: Satellite | null
  observer: ObserverSite | null
  look: LookSample | null
  error: string | null
  passTracks?: LookSample[][]
  fallbackTrack?: LookSample[]
  selectedPassIndex: number
  fitKey: string
  rotator: { azimuthDeg: number; elevationDeg: number } | null
  aimLabel?: string
  banner?: ReactNode
}) {
  const [view, setView] = useState<StageView>('polar')
  const empty = emptyMessage(satellite, observer != null, error)
  const passTrack = selectedPassIndex >= 0 ? (passTracks[selectedPassIndex] ?? []) : []
  const mapTrack = passTrack.length > 0 ? passTrack : fallbackTrack

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col bg-radar-bg">
      {banner ? <div className="hidden md:contents">{banner}</div> : null}
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-radar-line px-3 py-2">
        <h2 className="text-[11px] font-semibold tracking-[0.16em] text-radar-dim uppercase">主視覺</h2>
        {selectedPassIndex >= 0 ? (
          <span className="font-mono text-[10px] text-radar-dim">過境 #{selectedPassIndex + 1}</span>
        ) : null}
        <div className="ml-auto flex rounded-md border border-radar-line bg-radar-surface p-0.5">
          <ViewTab active={view === 'polar'} onClick={() => setView('polar')}>
            極座標雷達
          </ViewTab>
          <ViewTab active={view === 'ground'} onClick={() => setView('ground')}>
            地面軌跡
          </ViewTab>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        <div className={view === 'polar' ? 'absolute inset-0' : 'hidden'}>
          {satellite && observer ? (
            <PolarSkyPlot live={look} passTrack={passTrack} rotator={rotator} aimLabel={aimLabel} />
          ) : (
            <p className="p-6 text-sm text-radar-amber">{empty}</p>
          )}
        </div>
        <div className={view === 'ground' ? 'absolute inset-0' : 'hidden'}>
          <GroundTrackMap
            observer={observer}
            live={look}
            passTrack={mapTrack}
            active={view === 'ground'}
            fitKey={fitKey}
          />
        </div>
      </div>
      <div className="shrink-0 border-t border-radar-line px-3 py-3 md:px-4">
        {look ? (
          <div className="grid grid-cols-3 gap-2 md:gap-3">
            <Readout label="方位角 Az" value={formatAzimuth(look.azimuthDeg)} unit="°" testId="azimuth" tone="value" />
            <Readout
              label="仰角 El"
              value={formatElevation(look.elevationDeg)}
              unit="°"
              testId="elevation"
              tone={look.visible ? 'green' : 'amber'}
            />
            <Readout label="斜距" value={formatKm(look.rangeKm)} unit="km" testId="range-km" tone="value" />
          </div>
        ) : (
          <p className="text-sm text-radar-amber" data-testid="engine-empty">
            {empty}
          </p>
        )}
        <p className="mt-2 text-[11px] leading-5 break-words text-radar-dim">
          {look ? (
            <>
              <span className={look.visible ? 'text-radar-green' : 'warn-chip text-radar-amber'}>
                {look.visible ? '可見' : '地平線下，雷達圖不畫出地平線以下的位置'}
              </span>
              {` · 高度 ${formatKm(look.altitudeKm)} km · 星下點 ${formatLat(look.latitudeDeg)} ${formatLon(look.longitudeDeg)}`}
            </>
          ) : (
            '方位角自真北順時針，仰角自地平線向上。'
          )}
        </p>
      </div>
    </section>
  )
}

function emptyMessage(satellite: Satellite | null, observerReady: boolean, error: string | null): string {
  if (!observerReady && !satellite) return '請設定觀測站，並從左側選擇 ISS、業餘或氣象載入衛星'
  if (!observerReady) return '請先設定觀測站'
  if (!satellite) return '請從左側選擇 ISS、業餘或氣象載入衛星'
  return error ?? '沒有軌道解'
}

function ViewTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded px-2.5 py-1 text-[11px] ${active ? 'bg-radar-on font-semibold text-radar-on-ink' : 'text-radar-dim hover:text-radar-ink'}`}
    >
      {children}
    </button>
  )
}

function Readout({
  label,
  value,
  unit,
  testId,
  tone,
}: {
  label: string
  value: string
  unit: string
  testId: string
  tone: 'value' | 'green' | 'amber'
}) {
  const color = tone === 'green' ? 'text-radar-green' : tone === 'amber' ? 'text-radar-amber' : 'text-radar-ink'
  return (
    <div>
      <div className="text-[10px] tracking-[0.14em] text-radar-dim uppercase">{label}</div>
      <div className={`metric font-mono text-xl tabular-nums md:text-3xl ${color}`} data-testid={testId}>
        {value}
        <span className="ml-1 text-sm text-radar-dim">{unit}</span>
      </div>
    </div>
  )
}
