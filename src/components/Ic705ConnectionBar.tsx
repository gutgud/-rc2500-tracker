import type { Ic705Link } from '../hooks/useIc705Link.ts'
import { IC705_BAUD_RATES, isIc705BaudRate } from '../utils/icomCiv.ts'
import { buttonClass, buttonPrimaryClass, fieldClass } from './ui.ts'

export function Ic705ConnectionBar({ radio }: { radio: Ic705Link }) {
  const connected = radio.status === 'open'
  const statusLabel = radio.picking ? '選擇中' : connected ? '已連線' : '未連線'
  return (
    <div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className={`font-mono text-[10px] ${connected ? 'text-radar-green' : 'text-radar-dim'}`} data-testid="civ-status">
          {statusLabel}
          {radio.label ? ` · ${radio.label}` : ''}
        </span>
        <button
          type="button"
          className={`min-h-11 ${connected ? buttonClass : buttonPrimaryClass}`}
          data-testid="civ-connect"
          disabled={radio.picking || (!connected && !radio.supported)}
          onClick={() => (connected ? void radio.disconnect() : void radio.connect())}
        >
          {radio.picking ? (radio.native ? '選擇藍牙…' : '選擇串口…') : connected ? '斷開' : '連接 IC-705'}
        </button>
      </div>
      <p className="mt-1 text-[10px] leading-4 text-radar-dim">
        {radio.native ? '經典藍牙 SPP，與雲台連線分開。' : radio.transport === 'web-serial' ? '瀏覽器直連 (Web Serial API)，與雲台連線分開。' : '需要 Chrome 或 Edge 的 Web Serial。'}
      </p>
      {radio.fault ? (
        <p className="mt-1 text-[11px] leading-4 break-words text-radar-amber" data-testid="civ-fault">
          {radio.fault}
        </p>
      ) : null}
      <details className="mt-2" data-testid="civ-settings">
        <summary className="cursor-pointer text-[11px] text-radar-dim">CI-V 設定</summary>
        <div className={`mt-2 grid gap-2 ${radio.native ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <label className="min-w-0 text-[11px] text-radar-dim">
            CI-V 地址
            <input
              className={`${fieldClass} mt-1 uppercase`}
              aria-label="CI-V 地址"
              data-testid="civ-address"
              value={radio.addressText}
              maxLength={4}
              spellCheck={false}
              disabled={connected || radio.picking}
              onChange={(event) => radio.setAddressText(event.target.value)}
              onBlur={() => radio.setAddressText(radio.addressText.trim().replace(/^0x/i, '').toUpperCase())}
            />
          </label>
          {radio.native ? null : (
            <label className="min-w-0 text-[11px] text-radar-dim">
              鮑率
              <select
                className={`${fieldClass} mt-1 text-xs`}
                aria-label="CI-V 鮑率"
                data-testid="civ-baud"
                value={radio.baudRate}
                disabled={connected || radio.picking}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (isIc705BaudRate(next)) radio.setBaudRate(next)
                }}
              >
                {IC705_BAUD_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </details>
    </div>
  )
}
