import { Bluetooth, BluetoothOff } from 'lucide-react'
import { azimuthDelta } from '../lib/angles.ts'
import { formatAzimuth, formatElevation } from '../lib/format.ts'
import type { Wt901Axis, Wt901Calibration } from '../hardware/wt901.ts'
import type { Wt901Status } from '../hooks/useWt901.ts'
import type { LookSample } from '../types/tracking.ts'
import { buttonClass, fieldClass, sectionTitleClass } from './ui.ts'

const ALIGN_DEG = 1

export function Wt901Panel({
  supported,
  status,
  message,
  sample,
  pose,
  calibration,
  look,
  onConnect,
  onDisconnect,
  onCalibration,
  onZeroAzimuth,
  onZeroElevation,
  onClearCalibration,
}: {
  supported: boolean
  status: Wt901Status
  message: string | null
  sample: { rollDeg: number; pitchDeg: number; yawDeg: number } | null
  pose: { azimuthDeg: number; elevationDeg: number } | null
  calibration: Wt901Calibration
  look: LookSample | null
  onConnect: () => void
  onDisconnect: () => void
  onCalibration: (patch: Partial<Wt901Calibration>) => void
  onZeroAzimuth: () => void
  onZeroElevation: () => void
  onClearCalibration: () => void
}) {
  const deltaAz = look && pose ? azimuthDelta(pose.azimuthDeg, look.azimuthDeg) : null
  const deltaEl = look && pose ? look.elevationDeg - pose.elevationDeg : null
  const aligned = deltaAz != null && deltaEl != null && Math.abs(deltaAz) <= ALIGN_DEG && Math.abs(deltaEl) <= ALIGN_DEG && look != null && look.elevationDeg >= 0
  const connected = status === 'open'

  return (
    <section className="space-y-3 rounded-md border border-radar-line bg-radar-surface/40 p-3" data-testid="wt901-panel">
      <div className="flex items-center gap-2">
        <h3 className={sectionTitleClass}>WT9011DCL</h3>
        <span className={`ml-auto font-mono text-[10px] ${statusClass(status)}`} data-testid="wt901-status">
          {statusLabel(status, supported)}
        </span>
      </div>
      <button
        type="button"
        className={`${buttonClass} min-h-9 w-full`}
        data-testid="wt901-connect"
        disabled={!supported || status === 'connecting'}
        onClick={() => (connected ? onDisconnect() : onConnect())}
      >
        {connected ? <BluetoothOff size={14} /> : <Bluetooth size={14} />}
        {status === 'connecting' ? '選擇裝置…' : connected ? '斷開藍牙' : '連接 WT9011DCL'}
      </button>
      {message ? <p className="text-[11px] leading-4 text-radar-dim">{message}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <Reading label="方位角 AZ" value={pose ? formatAzimuth(pose.azimuthDeg) : '—'} testId="wt901-az" />
        <Reading label="仰角 EL" value={pose ? formatElevation(pose.elevationDeg) : '—'} testId="wt901-el" />
        <Reading label="ΔAz" value={deltaAz == null ? '—' : formatSigned(deltaAz)} testId="wt901-delta-az" />
        <Reading label="ΔEl" value={deltaEl == null ? '—' : formatSigned(deltaEl)} testId="wt901-delta-el" />
      </div>
      {aligned ? (
        <p className="rounded-md border border-radar-green-line bg-radar-green-soft px-2 py-1.5 text-center text-sm font-semibold text-radar-green" data-testid="wt901-aligned">
          已對準目標
        </p>
      ) : (
        <p className="text-[11px] text-radar-dim">與目標衛星相差 1.0° 以內，且目標在地平線上時顯示已對準。</p>
      )}
      <details className="rounded-md border border-radar-line bg-radar-panel">
        <summary className="cursor-pointer px-2 py-2 text-[11px] font-medium text-radar-ink">軸向與水平／正北歸零校準</summary>
        <div className="space-y-2 px-2 pb-2">
          <AxisField label="方位軸" value={calibration.azimuthAxis} testId="wt901-az-axis" onChange={(azimuthAxis) => onCalibration({ azimuthAxis })} />
          <AxisField
            label="仰角軸"
            value={calibration.elevationAxis}
            testId="wt901-el-axis"
            options={ELEVATION_AXES}
            onChange={(elevationAxis) => onCalibration({ elevationAxis })}
          />
          <label className="flex items-center gap-2 text-[11px] text-radar-label">
            <input type="checkbox" className="accent-radar-on" checked={calibration.azimuthSign === -1} onChange={(event) => onCalibration({ azimuthSign: event.target.checked ? -1 : 1 })} />
            方位反向
          </label>
          <label className="flex items-center gap-2 text-[11px] text-radar-label">
            <input type="checkbox" className="accent-radar-on" checked={calibration.elevationSign === -1} onChange={(event) => onCalibration({ elevationSign: event.target.checked ? -1 : 1 })} />
            仰角反向
          </label>
          <p className="font-mono text-[10px] text-radar-dim tabular-nums">
            航向 {sample ? sample.yawDeg.toFixed(1) : '—'} · 俯仰 {sample ? sample.pitchDeg.toFixed(1) : '—'} · 橫滾 {sample ? sample.rollDeg.toFixed(1) : '—'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={`${buttonClass} min-h-9`} data-testid="wt901-zero-az" disabled={!sample} onClick={onZeroAzimuth}>
              正北歸零
            </button>
            <button type="button" className={`${buttonClass} min-h-9`} data-testid="wt901-zero-el" disabled={!sample} onClick={onZeroElevation}>
              水平歸零
            </button>
          </div>
          <button type="button" className={`${buttonClass} w-full`} onClick={onClearCalibration}>
            清除校準
          </button>
        </div>
      </details>
    </section>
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

const AZIMUTH_AXES: { value: Wt901Axis; label: string }[] = [
  { value: 'yaw', label: '航向角' },
  { value: 'pitch', label: '俯仰角' },
  { value: 'roll', label: '橫滾角' },
]

const ELEVATION_AXES: { value: Wt901Axis; label: string }[] = [
  { value: 'roll', label: '橫滾角 (Roll / X軸，預設)' },
  { value: 'pitch', label: '俯仰角' },
  { value: 'yaw', label: '航向角' },
]

function AxisField({
  label,
  value,
  testId,
  options = AZIMUTH_AXES,
  onChange,
}: {
  label: string
  value: Wt901Axis
  testId: string
  options?: { value: Wt901Axis; label: string }[]
  onChange: (axis: Wt901Axis) => void
}) {
  return (
    <label className="block text-[11px] text-radar-dim">
      {label}
      <select className={`${fieldClass} mt-1`} data-testid={testId} value={value} onChange={(event) => onChange(event.target.value as Wt901Axis)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function statusLabel(status: Wt901Status, supported: boolean): string {
  if (!supported) return '不支援藍牙'
  if (status === 'connecting') return '連線中'
  if (status === 'open') return '已連線'
  if (status === 'error') return '未連線'
  return '未連線'
}

function statusClass(status: Wt901Status): string {
  if (status === 'open') return 'text-radar-green'
  if (status === 'error') return 'text-radar-red'
  if (status === 'connecting') return 'text-radar-amber'
  return 'text-radar-dim'
}

function formatSigned(deg: number): string {
  return `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`
}
