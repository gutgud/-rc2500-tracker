import { LocateFixed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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
        onClick={() => setOpen((value) => !value)}
        className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-cyan-950 px-2 py-1 text-left hover:border-cyan-700 md:gap-2 md:px-2.5 md:py-1.5"
      >
        <LocateFixed size={14} className={`shrink-0 ${site ? 'text-radar-cyan' : 'text-radar-amber'}`} />
        <span className="min-w-0 font-mono text-[10px] leading-tight break-words md:text-xs md:whitespace-nowrap" data-testid="observer-coords">
          {site ? `${formatLat(site.latitudeDeg)}  ${formatLon(site.longitudeDeg)}  ${formatMeters(site.altitudeM)}` : '觀測站未設定'}
        </span>
      </button>
      {open ? (
        <ObserverForm
          key={siteKey}
          site={site}
          error={error}
          locating={locating}
          onSave={onSave}
          onLocate={onLocate}
          onClose={() => setOpen(false)}
        />
      ) : null}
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

  return (
    <>
      <button
        type="button"
        aria-label="關閉觀測站設定"
        className="fixed inset-0 z-30 cursor-default bg-black/25"
        onClick={onClose}
      />
      <form
            className="z-40 rounded-lg border border-cyan-800 bg-[#0c1728] p-3 shadow-2xl max-md:fixed max-md:top-20 max-md:right-2 max-md:left-2 md:absolute md:top-full md:left-0 md:mt-2 md:w-80"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <p className="mb-2 text-xs text-radar-dim">東經、北緯為正。海拔單位為公尺，會存入這個瀏覽器。</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] text-radar-dim">
                緯度
                <input
                  ref={latRef}
                  className={`${fieldClass} mt-1`}
                  inputMode="decimal"
                  value={lat}
                  placeholder="25.0330"
                  onChange={(event) => setLat(event.target.value)}
                />
              </label>
              <label className="block text-[11px] text-radar-dim">
                經度
                <input
                  className={`${fieldClass} mt-1`}
                  inputMode="decimal"
                  value={lon}
                  placeholder="121.5654"
                  onChange={(event) => setLon(event.target.value)}
                />
              </label>
            </div>
            <label className="mt-2 block text-[11px] text-radar-dim">
              海拔（公尺）
              <input
                className={`${fieldClass} mt-1`}
                inputMode="decimal"
                value={alt}
                placeholder="10"
                onChange={(event) => setAlt(event.target.value)}
              />
            </label>
            {formError || error ? <p className="mt-2 text-xs text-radar-amber">{formError ?? error}</p> : null}
            <div className="mt-3 flex gap-2">
              <button type="submit" className={buttonClass}>
                儲存
              </button>
              <button
                type="button"
                className={buttonClass}
                disabled={locating}
                onClick={() => onLocate(Number.isFinite(draftAltitude) ? draftAltitude : 0)}
              >
                {locating ? '定位中…' : '使用目前位置'}
              </button>
            </div>
      </form>
    </>
  )
}
