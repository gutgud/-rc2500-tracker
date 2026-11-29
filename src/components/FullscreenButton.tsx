import { Maximize, Minimize } from 'lucide-react'
import { useEffect, useState } from 'react'

const buttonClass =
  'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border border-radar-edge bg-radar-surface px-2.5 py-1.5 text-xs font-semibold text-radar-ink hover:bg-radar-hover'

export function FullscreenButton() {
  const [supported] = useState(fullscreenSupported)
  const [active, setActive] = useState(false)

  useEffect(() => {
    if (!supported) return
    const sync = () => setActive(isFullscreen())
    sync()
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [supported])

  if (!supported) return null

  return (
    <button
      type="button"
      data-testid="fullscreen-toggle"
      aria-pressed={active}
      className={buttonClass}
      onClick={() => void toggleFullscreen()}
    >
      {active ? <Minimize size={15} /> : <Maximize size={15} />}
      {active ? '退出全螢幕' : '全螢幕'}
    </button>
  )
}

function fullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false
  return document.fullscreenEnabled || !!(document as any).webkitFullscreenEnabled
}

function isFullscreen(): boolean {
  return !!(document.fullscreenElement || (document as any).webkitFullscreenElement)
}

async function toggleFullscreen() {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void }
  const doc = document as Document & { webkitExitFullscreen?: () => void }
  try {
    if (!isFullscreen()) {
      if (root.requestFullscreen) await root.requestFullscreen()
      else root.webkitRequestFullscreen?.()
      return
    }
    if (document.exitFullscreen) await document.exitFullscreen()
    else doc.webkitExitFullscreen?.()
  } catch {
    // 瀏覽器拒絕全螢幕時維持目前畫面，按鈕仍由 fullscreenchange 同步。
  }
}
