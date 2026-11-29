import { useEffect, useRef, useState } from 'react'

export type JogCommand = 'U' | 'D' | 'L' | 'R'

const KEY_TO_COMMAND: Record<string, JogCommand> = {
  ArrowUp: 'U',
  ArrowDown: 'D',
  ArrowLeft: 'L',
  ArrowRight: 'R',
}

export function useKeyboardJog({
  enabled,
  canSend,
  onJog,
  onStop,
}: {
  enabled: boolean
  canSend: boolean
  onJog: (command: JogCommand) => void
  onStop: () => void
}) {
  const [held, setHeld] = useState<JogCommand | null>(null)
  const heldRef = useRef<JogCommand | null>(null)
  const onJogRef = useRef(onJog)
  const onStopRef = useRef(onStop)
  const canSendRef = useRef(canSend)

  useEffect(() => {
    onJogRef.current = onJog
    onStopRef.current = onStop
    canSendRef.current = canSend
  })

  useEffect(() => {
    if (canSend || !heldRef.current) return
    heldRef.current = null
    setHeld(null)
  }, [canSend])

  useEffect(() => {
    const release = () => {
      if (!heldRef.current) return
      heldRef.current = null
      setHeld(null)
      onStopRef.current()
    }

    if (!enabled) {
      release()
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const command = KEY_TO_COMMAND[event.key]
      if (!command) return
      if (shouldIgnoreKeys()) {
        release()
        return
      }
      event.preventDefault()
      if (event.repeat || heldRef.current === command || !canSendRef.current) return
      heldRef.current = command
      setHeld(command)
      onJogRef.current(command)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      const command = KEY_TO_COMMAND[event.key]
      if (!command || heldRef.current !== command) return
      if (!shouldIgnoreKeys()) event.preventDefault()
      release()
    }

    const onFocusIn = () => {
      if (shouldIgnoreKeys()) release()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', release)
    document.addEventListener('focusin', onFocusIn)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', release)
      document.removeEventListener('focusin', onFocusIn)
      release()
    }
  }, [enabled])

  return held
}

function shouldIgnoreKeys(): boolean {
  const active = document.activeElement
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) return true
  if (active instanceof HTMLInputElement && isTextEntry(active.type)) return true
  return document.querySelector('[aria-modal="true"]') != null
}

function isTextEntry(type: string): boolean {
  return type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'submit' && type !== 'reset' && type !== 'file' && type !== 'range' && type !== 'color'
}
