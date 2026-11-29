import { useEffect, useMemo, useRef, useState } from 'react'

export const REHEARSAL_SPEEDS = [1, 2, 5, 10] as const
export type RehearsalSpeed = (typeof REHEARSAL_SPEEDS)[number]

export type ClockMode = 'live' | 'simulation'

const TICK_MS = 100

/**
 * Wall-clock time and rehearsal time stay separate from the serial simulator.
 * Auto-track still sends GS-232B commands on the real command interval.
 */
export function useVirtualClock(onReachEnd: () => void) {
  const [wall, setWall] = useState(() => new Date())
  const [mode, setMode] = useState<ClockMode>('live')
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<RehearsalSpeed>(1)
  const [range, setRange] = useState<{ startMs: number; endMs: number } | null>(null)
  const [simMs, setSimMs] = useState<number | null>(null)
  const simRef = useRef<number | null>(null)
  const speedRef = useRef<RehearsalSpeed>(1)
  const endRef = useRef<number | null>(null)
  const finishedRef = useRef(false)
  const onEndRef = useRef(onReachEnd)
  useEffect(() => {
    onEndRef.current = onReachEnd
  })

  useEffect(() => {
    const id = window.setInterval(() => setWall(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (mode !== 'simulation' || !playing) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const delta = now - last
      last = now
      const end = endRef.current
      const current = simRef.current
      if (current == null || end == null) return
      const next = current + delta * speedRef.current
      if (next >= end) {
        simRef.current = end
        setSimMs(end)
        setPlaying(false)
        if (!finishedRef.current) {
          finishedRef.current = true
          onEndRef.current()
        }
        return
      }
      simRef.current = next
      setSimMs(next)
    }, TICK_MS)
    return () => window.clearInterval(id)
  }, [mode, playing])

  const effectiveMs = mode === 'simulation' && simMs != null ? simMs : wall.getTime()
  const effective = useMemo(() => new Date(effectiveMs), [effectiveMs])

  const begin = (startMs: number, endMs: number) => {
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return false
    finishedRef.current = false
    endRef.current = endMs
    simRef.current = startMs
    speedRef.current = 1
    setRange({ startMs, endMs })
    setSimMs(startMs)
    setSpeed(1)
    setPlaying(false)
    setMode('simulation')
    return true
  }

  const scrub = (ms: number) => {
    const start = range?.startMs
    const end = endRef.current
    if (start == null || end == null) return
    const next = Math.min(end, Math.max(start, ms))
    simRef.current = next
    setSimMs(next)
    if (next >= end) {
      setPlaying(false)
      if (!finishedRef.current) {
        finishedRef.current = true
        onEndRef.current()
      }
      return
    }
    finishedRef.current = false
  }

  const togglePlay = () => {
    const end = endRef.current
    const atEnd = end != null && simRef.current != null && simRef.current >= end
    if (!playing && atEnd && range) {
      simRef.current = range.startMs
      setSimMs(range.startMs)
      finishedRef.current = false
    }
    setPlaying((current) => !current)
  }

  const changeSpeed = (next: RehearsalSpeed) => {
    speedRef.current = next
    setSpeed(next)
  }

  const returnToLive = () => {
    finishedRef.current = false
    endRef.current = null
    simRef.current = null
    setPlaying(false)
    setRange(null)
    setSimMs(null)
    setMode('live')
  }

  return {
    wall,
    effective,
    mode,
    playing,
    speed,
    range,
    atEnd: mode === 'simulation' && range != null && simMs != null && simMs >= range.endMs,
    begin,
    scrub,
    togglePlay,
    changeSpeed,
    returnToLive,
  }
}
