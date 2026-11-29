import { Compass, Square } from 'lucide-react'
import { azimuthDelta } from '../lib/angles.ts'
import { formatAzimuth, formatElevation } from '../lib/format.ts'
import type { PhoneSensorStatus } from '../hooks/usePhoneOrientation.ts'
import type { PhoneMount } from '../utils/phoneOrientation.ts'
import type { LookSample } from '../types/tracking.ts'
import { buttonClass, buttonOnClass, fieldClass, sectionTitleClass } from './ui.ts'

const ALIGN_DEG = 1

export function PhoneSensorPanel({
  status,
  message,
  mount,
  pose,
  accuracyDeg,
  azimuthTrimDeg,
  elevationTrimDeg,
  canZero,
  look,
  onListen,
  onDenied,
  onStop,
  onMount,
  onZeroAzimuth,
  onZeroElevation,
  onTrim,
  onClear,
}: {
  status: PhoneSensorStatus
  message: string | null
  mount: PhoneMount
  pose: { azimuthDeg: number; elevationDeg: number } | null
  accuracyDeg: number | null
  azimuthTrimDeg: number
  elevationTrimDeg: number
  canZero: boolean
  look: LookSample | null
  onListen: () => void
  onDenied: (message: string) => void
  onStop: () => void
  onMount: (mount: PhoneMount) => void
  onZeroAzimuth: () => void
  onZeroElevation: () => void
  onTrim: (patch: { azimuthTrimDeg?: number; elevationTrimDeg?: number }) => void
  onClear: () => void
}) {
  const running = status === 'running'
  const deltaAz = look && pose ? azimuthDelta(pose.azimuthDeg, look.azimuthDeg) : null
  const deltaEl = look && pose ? look.elevationDeg - pose.elevationDeg : null
  const aligned = deltaAz != null && deltaEl != null && Math.abs(deltaAz) <= ALIGN_DEG && Math.abs(deltaEl) <= ALIGN_DEG && look != null && look.elevationDeg >= 0

  return (
    <section className="space-y-3 rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="phone-panel">
      <div className="flex items-center gap-2">
        <h3 className={sectionTitleClass}>手機感測器</h3>
        <span className={`ml-auto font-mono text-[10px] ${statusClass(status)}`} data-testid="phone-status">
          {statusLabel(status)}
        </span>
      </div>
      <button
        type="button"
        className={`${buttonClass} min-h-9 w-full`}
        data-testid="phone-enable"
        onClick={() => {
          if (running) {
            onStop()
            return
          }
          void enablePhoneSensor(onListen, onDenied)
        }}
      >
        {running ? <Square size={14} /> : <Compass size={14} />}
        {running ? '停止' : '啟用手機感測器'}
      </button>
      {message ? <p className="text-[11px] leading-4 text-radar-amber">{message}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={`${mount === 'flat' ? buttonOnClass : buttonClass} min-h-9 whitespace-normal px-1.5 text-center leading-4`} data-testid="phone-mount-flat" onClick={() => onMount('flat')}>
          平放天線 (機頂指星)
        </button>
        <button type="button" className={`${mount === 'handheld' ? buttonOnClass : buttonClass} min-h-9 whitespace-normal px-1.5 text-center leading-4`} data-testid="phone-mount-handheld" onClick={() => onMount('handheld')}>
          手持瞄準 (機背指星)
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Reading label="方位角 AZ" value={pose ? formatAzimuth(pose.azimuthDeg) : '—'} testId="phone-az" />
        <Reading label="仰角 EL" value={pose ? formatElevation(pose.elevationDeg) : '—'} testId="phone-el" />
        <Reading label="ΔAz" value={deltaAz == null ? '—' : formatSigned(deltaAz)} testId="phone-delta-az" />
        <Reading label="ΔEl" value={deltaEl == null ? '—' : formatSigned(deltaEl)} testId="phone-delta-el" />
      </div>
      {aligned ? (
        <p className="rounded-md border border-radar-green-line bg-radar-green-soft px-2 py-1.5 text-center text-sm font-semibold text-radar-green" data-testid="phone-aligned">
          已對準目標
        </p>
      ) : (
        <p className="text-[11px] text-radar-dim">與目標衛星相差 1.0° 以內，且目標在地平線上時顯示已對準。</p>
      )}
      {accuracyDeg != null ? (
        <p className="font-mono text-[11px] text-radar-label tabular-nums" data-testid="phone-accuracy">
          羅盤誤差 ±{Math.round(accuracyDeg)}°
        </p>
      ) : null}
      <details className="rounded-md border border-radar-line bg-radar-panel">
        <summary className="cursor-pointer px-2 py-2 text-[11px] font-medium text-radar-ink">水平 / 方位歸零校準</summary>
        <div className="space-y-2 px-2 pb-2">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={`${buttonClass} min-h-9`} data-testid="phone-zero-az" disabled={!canZero} onClick={onZeroAzimuth}>
              正北歸零
            </button>
            <button type="button" className={`${buttonClass} min-h-9`} data-testid="phone-zero-el" disabled={!canZero} onClick={onZeroElevation}>
              水平歸零
            </button>
          </div>
          <TrimField
            label="方位偏移"
            value={azimuthTrimDeg}
            testId="phone-trim-az"
            onChange={(azimuthTrimDeg) => onTrim({ azimuthTrimDeg })}
          />
          <TrimField
            label="仰角偏移"
            value={elevationTrimDeg}
            testId="phone-trim-el"
            onChange={(elevationTrimDeg) => onTrim({ elevationTrimDeg })}
          />
          <button type="button" className={`${buttonClass} w-full`} onClick={onClear}>
            清除校準
          </button>
        </div>
      </details>
    </section>
  )
}

function TrimField({ label, value, testId, onChange }: { label: string; value: number; testId: string; onChange: (value: number) => void }) {
  return (
    <label className="block text-[11px] text-radar-dim">
      {label}
      <span className="mt-1 flex items-center gap-1">
        <button type="button" className={`${buttonClass} min-h-9 w-9 shrink-0 px-0`} aria-label={`${label}減 1 度`} onClick={() => onChange(value - 1)}>
          −
        </button>
        <input
          className={fieldClass}
          type="number"
          step="0.5"
          inputMode="decimal"
          aria-label={label}
          data-testid={testId}
          value={Number(value.toFixed(1))}
          onChange={(event) => {
            const next = Number(event.target.value)
            if (Number.isFinite(next)) onChange(next)
          }}
        />
        <button type="button" className={`${buttonClass} min-h-9 w-9 shrink-0 px-0`} aria-label={`${label}加 1 度`} onClick={() => onChange(value + 1)}>
          ＋
        </button>
      </span>
    </label>
  )
}

function Reading({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-md border border-radar-line bg-radar-panel px-2 py-1.5">
      <div className="text-[10px] text-radar-dim">{label}</div>
      <div className="metric font-mono text-lg font-semibold text-radar-ink tabular-nums" data-testid={testId}>
        {value}
      </div>
    </div>
  )
}

function statusLabel(status: PhoneSensorStatus): string {
  if (status === 'running') return '運作中'
  if (status === 'denied') return '權限被拒'
  return '未啟用'
}

function statusClass(status: PhoneSensorStatus): string {
  if (status === 'running') return 'text-radar-green'
  if (status === 'denied') return 'text-radar-red'
  return 'text-radar-dim'
}

function formatSigned(deg: number): string {
  return `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`
}

async function enablePhoneSensor(onListen: () => void, onDenied: (message: string) => void) {
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
    try {
      const result = await (DeviceOrientationEvent as any).requestPermission()
      if (result !== 'granted') {
        onDenied('已拒絕動作與方向權限。請到瀏覽器設定允許此網站使用動作與方向，然後再按啟用。')
        return
      }
    } catch {
      onDenied('無法取得動作與方向權限。請到瀏覽器設定允許此網站使用動作與方向，然後再按啟用。')
      return
    }
  }
  onListen()
}
