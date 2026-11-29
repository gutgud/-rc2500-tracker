import { ChevronDown, ChevronUp, Terminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatWire, type LineEnding } from '../hardware/gs232b.ts'
import type { SerialLogEntry } from '../hooks/useRotatorLink.ts'
import { buttonClass, fieldClass } from './ui.ts'

export function SerialDrawer({
  open,
  onToggle,
  baudRate,
  logs,
  onSend,
}: {
  open: boolean
  onToggle: () => void
  baudRate: number
  logs: SerialLogEntry[]
  onSend: (command: string, ending: LineEnding) => void
}) {
  const [command, setCommand] = useState('')
  const [ending, setEnding] = useState<LineEnding>('cr')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = logRef.current
    if (!node) return
    node.scrollTop = node.scrollHeight
  }, [logs, open])

  return (
    <section className="shrink-0 border-t border-radar-line bg-radar-panel">
      <button type="button" className="flex h-9 w-full min-w-0 items-center gap-2 px-3 text-left" onClick={onToggle} aria-expanded={open}>
        <Terminal size={14} className="shrink-0 text-radar-label" />
        <span className="min-w-0 truncate text-[11px] font-semibold tracking-[0.16em] text-radar-dim uppercase">GS-232B Serial Console</span>
        <span className="shrink-0 font-mono text-[10px] text-radar-dim">{baudRate} 8N1</span>
        <span className="ml-auto flex items-center gap-1 text-[11px] text-radar-dim">
          {open ? '收合' : '展開'}
          {open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </span>
      </button>
      {open ? (
        <div className="border-t border-radar-line px-3 py-2">
          <div ref={logRef} className="h-28 overflow-auto rounded-md bg-radar-bg p-2 font-mono text-[11px] leading-5" data-testid="serial-log">
            {logs.length === 0 ? (
              <p className="text-radar-mute">尚無紀錄。RX 原始字元會立刻顯示，即使還沒有換行。&lt;CR&gt; 是 \r，&lt;LF&gt; 是 \n。</p>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} data-testid="serial-log-line">
                  <span className="text-radar-mute">{formatStamp(entry.at)}</span>{' '}
                  <span className={directionClass(entry.direction)}>{entry.direction}</span>{' '}
                  <span className="text-radar-ink">{formatWire(entry.text)}</span>
                </div>
              ))
            )}
          </div>
          <form
            className="mt-2 flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              onSend(command, ending)
              setCommand('')
            }}
          >
            <input
              className={`${fieldClass} min-w-0 flex-1 basis-full sm:basis-auto`}
              value={command}
              placeholder="C2 或 W180 045，結尾依換行符選項附加"
              aria-label="手動串口指令"
              data-testid="serial-command"
              onChange={(event) => setCommand(event.target.value)}
            />
            <select
              aria-label="換行符"
              data-testid="line-ending"
              className="shrink-0 rounded-md border border-radar-line bg-radar-surface px-2 py-1.5 font-mono text-[11px] text-radar-ink"
              value={ending}
              onChange={(event) => setEnding(event.target.value === 'crlf' ? 'crlf' : 'cr')}
            >
              <option value="cr">CR (\r)</option>
              <option value="crlf">CRLF (\r\n)</option>
            </select>
            <button type="submit" className={`${buttonClass} shrink-0`} data-testid="serial-send">
              送出
            </button>
          </form>
        </div>
      ) : null}
    </section>
  )
}

function formatStamp(date: Date): string {
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  const second = String(date.getSeconds()).padStart(2, '0')
  const millis = String(date.getMilliseconds()).padStart(3, '0')
  return `${hour}:${minute}:${second}.${millis}`
}

function directionClass(direction: SerialLogEntry['direction']): string {
  if (direction === 'TX') return 'text-radar-label'
  if (direction === 'RX') return 'text-radar-green'
  return 'text-radar-amber'
}