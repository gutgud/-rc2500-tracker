import { Mail } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { buttonClass } from './ui.ts'

const EMAIL = 'vr2yim@gmail.com'

export function ContactButton() {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        data-testid="contact-open"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border border-radar-edge bg-radar-surface px-2.5 py-1.5 text-xs font-semibold text-radar-ink hover:bg-radar-hover"
        onClick={() => setOpen(true)}
      >
        <Mail size={15} />
        聯絡資料
      </button>
      {open ? createPortal(<ContactDialog onClose={close} />, document.body) : null}
    </>
  )
}

function ContactDialog({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copyEmail = () => {
    if (copyWithCommand(EMAIL)) {
      setCopied(true)
      return
    }
    void navigator.clipboard.writeText(EMAIL).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="contact-dialog-title"
        data-testid="contact-dialog"
        className="w-full max-w-md rounded-md border border-radar-line bg-radar-panel p-5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id="contact-dialog-title" className="text-base font-semibold text-radar-ink">
            聯絡資料
          </h2>
          <button
            type="button"
            aria-label="關閉"
            data-testid="contact-close"
            className="shrink-0 rounded-md px-2 py-0.5 text-xl leading-none text-radar-label hover:bg-radar-hover hover:text-radar-ink"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <section className="space-y-3 rounded-md border border-radar-line bg-radar-surface/40 p-3">
          <h3 className="text-[11px] tracking-[0.14em] text-radar-dim uppercase">個人聯絡方式</h3>
          <p className="font-mono text-lg font-semibold text-radar-ink tabular-nums" data-testid="contact-callsign">
            VR2YIM
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`mailto:${EMAIL}`}
              data-testid="contact-email"
              className="font-mono text-sm break-all text-radar-ink hover:underline"
            >
              Email : {EMAIL}
            </a>
            <button type="button" className={`${buttonClass} min-h-9 shrink-0`} data-testid="contact-copy" onClick={copyEmail}>
              {copied ? '已複製' : '複製'}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

function copyWithCommand(text: string): boolean {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.left = '-9999px'
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  area.remove()
  return ok
}
