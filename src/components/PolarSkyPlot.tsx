import { formatAzimuth, formatElevation } from '../lib/format.ts'
import { projectSky } from '../lib/sky.ts'
import type { LookSample } from '../types/tracking.ts'

const CX = 200
const CY = 200
const RADIUS = 152

export function PolarSkyPlot({
  live,
  passTrack,
  rotator,
  aimLabel = '雲台',
}: {
  live: LookSample | null
  passTrack: LookSample[]
  rotator: { azimuthDeg: number; elevationDeg: number } | null
  aimLabel?: string
}) {
  const livePoint = live ? projectSky(live.azimuthDeg, live.elevationDeg, CX, CY, RADIUS) : null
  const rotatorPoint = rotator ? projectSky(rotator.azimuthDeg, rotator.elevationDeg, CX, CY, RADIUS) : null
  const aos = passTrack[0] ?? null
  const los = passTrack.length > 1 ? passTrack[passTrack.length - 1] : null
  const peak = passTrack.reduce<LookSample | null>((best, sample) => {
    if (!best || sample.elevationDeg > best.elevationDeg) return sample
    return best
  }, null)
  const aosPoint = aos ? projectSky(aos.azimuthDeg, aos.elevationDeg, CX, CY, RADIUS) : null
  const losPoint = los ? projectSky(los.azimuthDeg, los.elevationDeg, CX, CY, RADIUS) : null
  const peakPoint = peak ? projectSky(peak.azimuthDeg, peak.elevationDeg, CX, CY, RADIUS) : null

  return (
    <div className="flex h-full min-h-0 w-full flex-col" data-testid="polar-sky">
      <svg viewBox="0 0 400 400" className="min-h-0 w-full flex-1" role="img" aria-label="極座標天空圖，頂端為北 0 度，右側為東 90 度">
        <circle className="sky-disk" cx={CX} cy={CY} r={RADIUS} />
        {[30, 60].map((elevation) => {
          const ring = ((90 - elevation) / 90) * RADIUS
          return (
            <g key={elevation}>
              <circle className="sky-ring" cx={CX} cy={CY} r={ring} />
              <text className="sky-tick" x={CX + 6} y={CY - ring - 2} fontSize="9">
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
              className={cardinal ? 'sky-spoke sky-spoke-cardinal' : 'sky-spoke'}
              x1={CX}
              y1={CY}
              x2={end.x}
              y2={end.y}
            />
          )
        })}
        <text className="sky-tick" x={CX} y={CY + 4} textAnchor="middle" fontSize="9">
          90°
        </text>
        <CompassLabel x={CX} y={CY - RADIUS - 8} label="N" degrees="0°" testId="compass-n" />
        <CompassLabel x={CX + RADIUS + 18} y={CY + 4} label="E" degrees="90°" testId="compass-e" />
        <CompassLabel x={CX} y={CY + RADIUS + 18} label="S" degrees="180°" testId="compass-s" />
        <CompassLabel x={CX - RADIUS - 18} y={CY + 4} label="W" degrees="270°" testId="compass-w" />
        <SkyPath samples={passTrack} />
        {aosPoint ? <EventMark x={aosPoint.x} y={aosPoint.y} label="AOS" testId="polar-aos" /> : null}
        {losPoint ? <EventMark x={losPoint.x} y={losPoint.y} label="LOS" testId="polar-los" /> : null}
        {peakPoint ? <EventMark x={peakPoint.x} y={peakPoint.y} label="MAX" testId="polar-max" /> : null}
        {rotatorPoint ? <Crosshair x={rotatorPoint.x} y={rotatorPoint.y} /> : null}
        {livePoint && live ? (
          <g>
            <circle className="sky-sat" cx={livePoint.x} cy={livePoint.y} r="4.5" />
            <text className="sky-label" x={livePoint.x + 8} y={livePoint.y - 8} fontSize="9" fontFamily="ui-monospace, monospace">
              {formatAzimuth(live.azimuthDeg)} / {formatElevation(live.elevationDeg)}
            </text>
          </g>
        ) : null}
      </svg>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[10px] text-radar-dim">
        <LegendSwatch className="bg-radar-track" />
        過境軌跡
        <LegendSwatch className="bg-radar-sat" />
        衛星
        <span className="inline-block h-2.5 w-2.5 rounded-full border border-radar-aim-ring bg-radar-aim" />
        {aimLabel}
        <span className="ml-auto">頂端 N 0° · 右 E 90° · 外圈地平線</span>
      </div>
    </div>
  )
}

function SkyPath({ samples }: { samples: LookSample[] }) {
  const points = pathPoints(samples)
  if (!points) return null
  return <polyline className="sky-track" points={points} strokeLinejoin="round" strokeLinecap="round" />
}

function EventMark({ x, y, label, testId }: { x: number; y: number; label: string; testId: string }) {
  const dx = x - CX
  const dy = y - CY
  const length = Math.hypot(dx, dy) || 1
  const labelX = x - (dx / length) * 14
  const labelY = y - (dy / length) * 14
  return (
    <g data-testid={testId}>
      <circle className="sky-event" cx={x} cy={y} r="3.5" />
      <text className="sky-event-label" x={labelX} y={labelY} textAnchor="middle">
        {label}
      </text>
    </g>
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
    <g data-testid="rotator-crosshair">
      <circle className="sky-aim" cx={x} cy={y} r="4.5" />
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
      className="sky-compass"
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
  return <span className={`inline-block h-1.5 w-4 rounded ${className}`} />
}
