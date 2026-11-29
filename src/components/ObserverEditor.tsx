import { LocateFixed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatLat, formatLon, formatMeters } from '../lib/format.ts'
import type { ObserverSite } from '../types/tracking.ts'
import { buttonClass, fieldClass } from './ui.ts'

export function ObserverEditor({
  site,
  error,
  locating,
  onSave,
  onLocate,
}: {
  site: ObserverSite | null
  error: string | null
  locating: boolean
  onSave: (site: ObserverSite) => boolean
  onLocate: (fallbackAltitudeM: number) => void
}) {
  const [open, setOpen] = useState(site == null)
  const siteKey = site ? `${site.latitudeDeg}|${site.longitudeDeg}|${site.altitudeM}` : 'empty'

  return (
    <div className="relative min-w-0 max-w-full">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-radar-line bg-radar-surface px-2 py-1 text-left text-radar-label hover:bg-radar-hover md:gap-2 md:px-2.5 md:py-1.5"
      >
        <LocateFixed size={14} className={`shrink-0 ${site ? 'text-radar-label' : 'text-radar-amber'}`} />
        <span className="min-w-0 font-mono text-[10px] leading-tight break-words md:text-xs md:whitespace-nowrap" data-testid="observer-coords">
          {site ? `${formatLat(site.latitudeDeg)}  ${formatLon(site.longitudeDeg)}  ${formatMeters(site.altitudeM)}` : '觀測站未設定'}
        </span>
      </button>
      {open
        ? createPortal(
            <ObserverForm
              key={siteKey}
              site={site}
              error={error}
              locating={locating}
              onSave={onSave}
              onLocate={onLocate}
              onClose={() => setOpen(false)}
            />,
            document.body,
          )
        : null}
    </div>
  )
}

function ObserverForm({
  site,
  error,
  locating,
  onSave,
  onLocate,
  onClose,
}: {
  site: ObserverSite | null
  error: string | null
  locating: boolean
  onSave: (site: ObserverSite) => boolean
  onLocate: (fallbackAltitudeM: number) => void
  onClose: () => void
}) {
  const [lat, setLat] = useState(site ? String(site.latitudeDeg) : '')
  const [lon, setLon] = useState(site ? String(site.longitudeDeg) : '')
  const [alt, setAlt] = useState(site ? String(site.altitudeM) : '')
  const [formError, setFormError] = useState<string | null>(null)
  const latRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    latRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = () => {
    setFormError(null)
    if (!lat.trim() || !lon.trim() || !alt.trim()) {
      setFormError('請填寫緯度、經度與海拔')
      return
    }
    const ok = onSave({
      latitudeDeg: Number(lat),
      longitudeDeg: Number(lon),
      altitudeM: Number(alt),
    })
    if (ok) onClose()
  }

  const draftAltitude = Number(alt)
  const gpsAvailable = typeof navigator !== 'undefined' && 'geolocation' in navigator

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="flex min-h-full items-center justify-center p-4">
      <form
          role="dialog"
          aria-modal="true"
          aria-labelledby="observer-dialog-title"
          data-testid="observer-dialog"
          className="w-full max-w-md rounded-md border border-radar-line bg-radar-panel p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
          onClick={(event) => event.stopPropagation()}
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="observer-dialog-title" className="text-base font-semibold text-radar-ink">
                觀測站位置設定
              </h2>
              <p className="mt-1 text-xs leading-5 text-radar-dim">東經、北緯為正。設定會存入這個瀏覽器。</p>
            </div>
            <button
              type="button"
              aria-label="關閉"
              className="shrink-0 rounded-md px-2 py-0.5 text-xl leading-none text-radar-label hover:bg-radar-hover hover:text-radar-ink"
              onClick={onClose}
            >
              ×
            </button>
          </div>
          <div className="space-y-3">
            <label className="block text-sm text-radar-label">
              緯度 (Latitude)
              <input
                ref={latRef}
                className={`${fieldClass} mt-1.5`}
                inputMode="decimal"
                aria-label="緯度 (Latitude)"
                value={lat}
                placeholder="25.0330"
                onChange={(event) => setLat(event.target.value)}
              />
            </label>
            <label className="block text-sm text-radar-label">
              經度 (Longitude)
              <input
                className={`${fieldClass} mt-1.5`}
                inputMode="decimal"
                aria-label="經度 (Longitude)"
                value={lon}
                placeholder="121.5654"
                onChange={(event) => setLon(event.target.value)}
              />
            </label>
            <label className="block text-sm text-radar-label">
              海拔高度 (Altitude, m)
              <input
                className={`${fieldClass} mt-1.5`}
                inputMode="decimal"
                aria-label="海拔高度 (Altitude, m)"
                value={alt}
                placeholder="10"
                onChange={(event) => setAlt(event.target.value)}
              />
            </label>
          </div>
          {formError || error ? <p className="mt-3 text-xs text-radar-amber">{formError ?? error}</p> : null}
          <div className="mt-5 flex flex-col gap-2">
            {gpsAvailable ? (
              <button
                type="button"
                className={buttonClass}
                disabled={locating}
                onClick={() => onLocate(Number.isFinite(draftAltitude) ? draftAltitude : 0)}
              >
                {locating ? '定位中…' : '使用瀏覽器 GPS 定位'}
              </button>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={buttonClass} onClick={onClose}>
                取消
              </button>
              <button type="submit" className={buttonClass}>
                儲存並套用
              </button>
            </div>
          </div>
      </form>
      </div>
    </div>
  )
}
