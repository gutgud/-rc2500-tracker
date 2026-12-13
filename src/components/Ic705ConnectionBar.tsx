import { Capacitor } from '@capacitor/core'
import type { Ic705Link } from '../hooks/useIc705Link.ts'
import { IC705_BAUD_RATES, isIc705BaudRate, type RadioModel } from '../utils/icomCiv.ts'
import { buttonClass, buttonOnClass, buttonPrimaryClass, fieldClass } from './ui.ts'

const MODELS: RadioModel[] = ['IC-705', 'IC-7300']

export function Ic705ConnectionBar({ radio }: { radio: Ic705Link }) {
  const connected = radio.status === 'open'
  const android = Capacitor.getPlatform() === 'android'
  const radioName = radio.radioModel
  const statusLabel = radio.picking ? '選擇中' : connected ? '已連線' : '未連線'
  const hint = connected && radio.activeTransport === 'usb-otg'
    ? `USB OTG CI-V（${radioName}），與雲台連線分開。`
    : radio.native
      ? '經典藍牙 SPP，與雲台連線分開。'
      : radio.transport === 'web-serial'
        ? '瀏覽器直連 (Web Serial API)，與雲台連線分開。'
        : '需要 Chrome 或 Edge 的 Web Serial。'
  return (
    <div>
      <div className="mb-2" data-testid="civ-radio-model">
        <p className="text-[11px] text-radar-dim">電台機型</p>
        <div className="mt-1 grid grid-cols-2 gap-2" role="group" aria-label="電台機型">
          {MODELS.map((model) => (
            <button
              key={model}
              type="button"
              className={`min-h-11 ${radio.radioModel === model ? buttonOnClass : buttonClass}`}
              data-testid={`civ-model-${model === 'IC-705' ? '705' : '7300'}`}
              aria-pressed={radio.radioModel === model}
              disabled={connected || radio.picking}
              onClick={() => radio.setRadioModel(model)}
            >
              {model}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className={`font-mono text-[10px] ${connected ? 'text-radar-green' : 'text-radar-dim'}`} data-testid="civ-status">
          {statusLabel}
          {radio.label ? ` · ${radio.label}` : ''}
        </span>
        {android ? (
          <>
            <label className="min-w-0 text-[11px] text-radar-dim">
              USB Port
              <select
                className={`${fieldClass} mt-1 text-xs`}
                aria-label="USB Port"
                data-testid="civ-usb-port"
                value={radio.radioModel === 'IC-7300' ? 0 : radio.usbPortIndex}
                disabled={connected || radio.picking || radio.radioModel === 'IC-7300'}
                onChange={(event) => radio.setUsbPortIndex(event.target.value === '1' ? 1 : 0)}
              >
                <option value={0}>Port 0（CI-V）</option>
                <option value={1}>Port 1</option>
              </select>
            </label>
            <button
              type="button"
              className={`min-h-11 ${buttonPrimaryClass}`}
              data-testid="civ-usb-connect"
              disabled={radio.picking || connected}
              onClick={() => void radio.connectUsb()}
            >
              {radio.picking ? '連線中…' : `USB OTG 連線`}
            </button>
            <button
              type="button"
              className={`min-h-11 ${buttonClass}`}
              data-testid="civ-bt-connect"
              disabled={radio.picking || connected}
              onClick={() => void radio.connect()}
            >
              藍牙連線
            </button>
            {connected ? (
              <button type="button" className={`min-h-11 ${buttonClass}`} data-testid="civ-connect" onClick={() => void radio.disconnect()}>
                斷開
              </button>
            ) : null}
          </>
        ) : (
          <button
            type="button"
            className={`min-h-11 ${connected ? buttonClass : buttonPrimaryClass}`}
            data-testid="civ-connect"
            disabled={radio.picking || (!connected && !radio.supported)}
            onClick={() => (connected ? void radio.disconnect() : void radio.connect())}
          >
            {radio.picking ? '選擇串口…' : connected ? '斷開' : `連接 ${radioName}`}
          </button>
        )}
      </div>
      <p className="mt-1 text-[10px] leading-4 text-radar-dim">{hint}</p>
      {radio.fault ? (
        <p className="mt-1 text-[11px] leading-4 break-words text-radar-amber" data-testid="civ-fault">
          {radio.fault}
        </p>
      ) : null}
      <details className="mt-2" data-testid="civ-settings">
        <summary className="cursor-pointer text-[11px] text-radar-dim">CI-V 設定</summary>
        <div className={`mt-2 grid gap-2 ${radio.native && radio.activeTransport !== 'usb-otg' && !android ? 'grid-cols-1' : 'grid-cols-2'}`}>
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
          {radio.native && !android ? null : (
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
