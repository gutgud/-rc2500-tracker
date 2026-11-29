import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { themeColor, useTheme } from '../hooks/useTheme.ts'
import { formatAzimuth, formatElevation, formatLat, formatLon } from '../lib/format.ts'
import { splitGroundTrack } from '../lib/track.ts'
import type { LookSample, ObserverSite } from '../types/tracking.ts'

const TILES = {
  dark: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  light: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
}
const TILE_ATTRIBUTION = 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ'

export function GroundTrackMap({
  observer,
  live,
  passTrack,
  active,
  fitKey,
}: {
  observer: ObserverSite | null
  live: LookSample | null
  passTrack: LookSample[]
  active: boolean
  fitKey: string
}) {
  const { theme } = useTheme()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileRef = useRef<L.TileLayer | null>(null)
  const tracksRef = useRef<L.LayerGroup | null>(null)
  const liveMarkerRef = useRef<L.CircleMarker | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const map = L.map(container, { zoomControl: true, worldCopyJump: true, minZoom: 2 })
    map.setView([23, 121], 2)
    tileRef.current = L.tileLayer(TILES[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'], {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 16,
    }).addTo(map)
    tracksRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize()
    })
    resizeObserver.observe(container)
    return () => {
      resizeObserver.disconnect()
      map.remove()
      mapRef.current = null
      tileRef.current = null
      tracksRef.current = null
      liveMarkerRef.current = null
    }
  }, [])

  useEffect(() => {
    tileRef.current?.setUrl(TILES[theme])
  }, [theme])

  useEffect(() => {
    const tracks = tracksRef.current
    if (!tracks) return
    tracks.clearLayers()
    const daylight = theme === 'light'
    for (const segment of splitGroundTrack(passTrack)) {
      L.polyline(toLatLngs(segment), { color: themeColor('--color-radar-track'), weight: daylight ? 3 : 2.4, opacity: 0.95 }).addTo(tracks)
    }
    if (observer) {
      L.circleMarker([observer.latitudeDeg, observer.longitudeDeg], {
        radius: 6,
        color: themeColor('--color-radar-aim-ring'),
        weight: daylight ? 2 : 1,
        fillColor: themeColor('--color-radar-aim'),
        fillOpacity: 1,
      })
        .bindTooltip('觀測站')
        .addTo(tracks)
    }
  }, [observer, passTrack, theme])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !active) return
    const frame = window.requestAnimationFrame(() => {
      map.invalidateSize()
      fitMap(map, observer, passTrack)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [active, fitKey, observer, passTrack])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!live) {
      liveMarkerRef.current?.remove()
      liveMarkerRef.current = null
      return
    }
    const latLng = L.latLng(live.latitudeDeg, live.longitudeDeg)
    const tip = `星下點 ${formatLat(live.latitudeDeg)} ${formatLon(live.longitudeDeg)} · ${formatAzimuth(live.azimuthDeg)} / ${formatElevation(live.elevationDeg)}`
    const style = {
      radius: 7,
      color: themeColor('--color-radar-sat-ring'),
      weight: theme === 'light' ? 2 : 1,
      fillColor: themeColor('--color-radar-sat'),
      fillOpacity: 1,
    }
    if (!liveMarkerRef.current) {
      liveMarkerRef.current = L.circleMarker(latLng, style).bindTooltip(tip).addTo(map)
      return
    }
    liveMarkerRef.current.setLatLng(latLng)
    liveMarkerRef.current.setStyle(style)
    liveMarkerRef.current.setTooltipContent(tip)
  }, [live, theme])

  return (
    <div className="relative h-full w-full" data-testid="ground-map">
      <div ref={containerRef} className="absolute inset-0" />
      <div className="pointer-events-none absolute bottom-2 left-2 z-[500] rounded bg-radar-panel/90 px-2 py-1 text-[10px] text-radar-dim">
        {theme === 'light' ? '橙線選取過境 · 藍點衛星 · 橙點觀測站' : '白線選取過境 · 白點衛星 · 琥珀點觀測站'}
      </div>
    </div>
  )
}

function toLatLngs(samples: LookSample[]): L.LatLngExpression[] {
  return samples.map((sample) => [sample.latitudeDeg, sample.longitudeDeg])
}

function fitMap(map: L.Map, observer: ObserverSite | null, passTrack: LookSample[]) {
  const bounds = L.latLngBounds([])
  if (observer) bounds.extend([observer.latitudeDeg, observer.longitudeDeg])
  for (const sample of passTrack) bounds.extend([sample.latitudeDeg, sample.longitudeDeg])
  if (!bounds.isValid()) return
  const northEast = bounds.getNorthEast()
  const southWest = bounds.getSouthWest()
  if (northEast.equals(southWest)) map.setView(northEast, 4)
  else map.fitBounds(bounds, { padding: [28, 28], maxZoom: 5 })
}
