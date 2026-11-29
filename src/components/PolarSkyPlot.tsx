import { formatAzimuth, formatElevation } from '../lib/format.ts'
import { projectSky } from '../lib/sky.ts'
import type { LookSample } from '../types/tracking.ts'

const CX = 200
const CY = 200
const RADIUS = 152

export function PolarSkyPlot({
  live,
  passTracks,
  selectedIndex,
  rotator,
}: {
  live: LookSample | null
  passTracks: LookSample[][]
  selectedIndex: number
  rotator: { azimuthDeg: number; elevationDeg: number } | null
}) {
  const selected = passTracks[selectedIndex] ?? []
  const livePoint = live ? projectSky(live.azimuthDeg, live.elevationDeg, CX, CY, RADIUS) : null
  const rotatorPoint = rotator ? projectSky(rotator.azimuthDeg, rotator.elevationDeg, CX, CY, RADIUS) : null
  const peak = selected.reduce<LookSample | null>((best, sample) => {
    if (!best || sample.elevationDeg > best.elevationDeg) return sample
    return best
  }, null)
  const peakPoint = peak ? projectSky(peak.azimuthDeg, peak.elevationDeg, CX, CY, RADIUS) : null

  return (
    <div className="flex h-full min-h-0 w-full flex-col" data-testid="polar-sky">
      <svg viewBox="0 0 400 400" className="min-h-0 w-full flex-1" role="img" aria-label="極座標天空圖，頂端為北 0 度，右側為東 90 度">
        <circle cx={CX} cy={CY} r={RADIUS} fill="#07101c" stroke="#155e75" strokeWidth="1.2" />
        {[30, 60].map((elevation) => {
          const ring = ((90 - elevation) / 90) * RADIUS
          return (
            <g key={elevation}>
              <circle cx={CX} cy={CY} r={ring} fill="none" stroke="#155e75" strokeOpacity="0.55" />
              <text x={CX + 6} y={CY - ring - 2} fill="#8aa0b4" fontSize="9">
                {elevation}°
              </text>
            </g>
          )
        })}
        {Array.from({ length: 12 }, (_, index) => index * 30).map((azimuth) => {
          const end = projectSky(azimuth, 0, CX, CY, RADIUS)
          if (!end) return null
          const cardinal = azimuth % 90 === 0
          return (
            <line
              key={azimuth}
              x1={CX}
              y1={CY}
              x2={end.x}
              y2={end.y}
              stroke={cardinal ? '#1d6f86' : '#134e63'}
              strokeOpacity={cardinal ? 0.9 : 0.45}
            />
          )
        })}
        <text x={CX} y={CY + 4} textAnchor="middle" fill="#8aa0b4" fontSize="9">
          90°
        </text>
        <CompassLabel x={CX} y={CY - RADIUS - 8} label="N" degrees="0°" testId="compass-n" />
        <CompassLabel x={CX + RADIUS + 18} y={CY + 4} label="E" degrees="90°" testId="compass-e" />
        <CompassLabel x={CX} y={CY + RADIUS + 18} label="S" degrees="180°" testId="compass-s" />
        <CompassLabel x={CX - RADIUS - 18} y={CY + 4} label="W" degrees="270°" testId="compass-w" />
        {passTracks.map((track, index) =>
          index === selectedIndex ? null : <SkyPath key={index} samples={track} selected={false} />,
        )}
        <SkyPath samples={selected} selected />
        {peakPoint ? <circle cx={peakPoint.x} cy={peakPoint.y} r="3.5" fill="none" stroke="#fbbf24" strokeWidth="1.4" /> : null}
        {rotatorPoint ? <Crosshair x={rotatorPoint.x} y={rotatorPoint.y} /> : null}
        {livePoint && live ? (
          <g>
            <circle cx={livePoint.x} cy={livePoint.y} r="8" fill="#4ade80" fillOpacity="0.25" />
            <circle cx={livePoint.x} cy={livePoint.y} r="4.5" fill="#4ade80" stroke="#052e16" strokeWidth="1" />
            <text x={livePoint.x + 8} y={livePoint.y - 8} fill="#bbf7d0" fontSize="9" fontFamily="ui-monospace, monospace">
              {formatAzimuth(live.azimuthDeg)} / {formatElevation(live.elevationDeg)}
            </text>
          </g>
        ) : null}
      </svg>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[10px] text-radar-dim">
        <LegendSwatch className="bg-cyan-300" />
        過境軌跡
        <LegendSwatch className="bg-radar-green" />
        衛星
        <span className="inline-block h-2.5 w-2.5 rounded-full border border-rose-400" />
        雲台
        <span className="ml-auto">頂端 N 0° · 右 E 90° · 外圈地平線</span>
      </div>
    </div>
  )
}

function SkyPath({ samples, selected }: { samples: LookSample[]; selected: boolean }) {
  const points = pathPoints(samples)
  if (!points) return null
  return (
    <polyline
      points={points}
      fill="none"
      stroke={selected ? '#67e8f9' : '#155e75'}
      strokeWidth={selected ? 2.2 : 1}
      strokeLinejoin="round"
      strokeLinecap="round"
      opacity={selected ? 1 : 0.85}
    />
  )
}

function pathPoints(samples: LookSample[]): string {
  const parts: string[] = []
  for (const sample of samples) {
    const point = projectSky(sample.azimuthDeg, sample.elevationDeg, CX, CY, RADIUS)
    if (!point) continue
    parts.push(`${point.x.toFixed(1)},${point.y.toFixed(1)}`)
  }
  return parts.join(' ')
}

function Crosshair({ x, y }: { x: number; y: number }) {
  return (
    <g stroke="#fb7185" strokeWidth="1.5" data-testid="rotator-crosshair">
      <circle cx={x} cy={y} r="7" fill="none" />
      <line x1={x - 11} y1={y} x2={x + 11} y2={y} />
      <line x1={x} y1={y - 11} x2={x} y2={y + 11} />
    </g>
  )
}

function CompassLabel({
  x,
  y,
  label,
  degrees,
  testId,
}: {
  x: number
  y: number
  label: string
  degrees: string
  testId: string
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      fill="#a5f3fc"
      fontSize="14"
      fontWeight="700"
      data-testid={testId}
      aria-label={`${label} ${degrees}`}
    >
      {label}
    </text>
  )
}

function LegendSwatch({ className }: { className: string }) {
  return <span className={`inline-block h-1.5 w-4 rounded-full ${className}`} />
}
