import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { formatAzimuth, formatElevation, formatLat, formatLon } from '../lib/format.ts'
import { splitGroundTrack } from '../lib/track.ts'
import type { LookSample, ObserverSite } from '../types/tracking.ts'

const TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
const TILE_ATTRIBUTION = 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ'

export function GroundTrackMap({
  observer,
  live,
  groundTrack,
  passTrack,
  active,
  fitKey,
}: {
  observer: ObserverSite | null
  live: LookSample | null
  groundTrack: LookSample[]
  passTrack: LookSample[]
  active: boolean
  fitKey: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tracksRef = useRef<L.LayerGroup | null>(null)
  const liveMarkerRef = useRef<L.CircleMarker | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const map = L.map(container, { zoomControl: true, worldCopyJump: true, minZoom: 2 })
    map.setView([23, 121], 2)
    L.tileLayer(TILE_URL, {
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
      tracksRef.current = null
      liveMarkerRef.current = null
    }
  }, [])

  useEffect(() => {
    const tracks = tracksRef.current
    if (!tracks) return
    tracks.clearLayers()
    for (const segment of splitGroundTrack(groundTrack)) {
      L.polyline(toLatLngs(segment), { color: '#64748b', weight: 1.4, opacity: 0.85 }).addTo(tracks)
    }
    if (passTrack.length > 1) {
      L.polyline(toLatLngs(passTrack), { color: '#67e8f9', weight: 3, opacity: 0.95 }).addTo(tracks)
    }
    if (observer) {
      L.circleMarker([observer.latitudeDeg, observer.longitudeDeg], {
        radius: 6,
        color: '#fbbf24',
        weight: 2,
        fillColor: '#fbbf24',
        fillOpacity: 0.95,
      })
        .bindTooltip('觀測站')
        .addTo(tracks)
    }
  }, [groundTrack, observer, passTrack])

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
    if (!liveMarkerRef.current) {
      liveMarkerRef.current = L.circleMarker(latLng, {
        radius: 7,
        color: '#4ade80',
        weight: 2,
        fillColor: '#4ade80',
        fillOpacity: 1,
      })
        .bindTooltip(tip)
        .addTo(map)
      return
    }
    liveMarkerRef.current.setLatLng(latLng)
    liveMarkerRef.current.setTooltipContent(tip)
  }, [live])

  return (
    <div className="relative h-full w-full" data-testid="ground-map">
      <div ref={containerRef} className="absolute inset-0" />
      <div className="pointer-events-none absolute bottom-2 left-2 z-[500] rounded bg-[#07101c]/85 px-2 py-1 text-[10px] text-radar-dim">
        灰線 24 小時軌跡 · 青線選取過境 · 綠點衛星 · 黃點觀測站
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
