import { useEffect, useRef, useState } from 'react'
import { decideTrack, readBoundedNumber, type TrackPose } from '../hardware/autoTrack.ts'

export function useAutoTrack(input: {
  linked: boolean
  look: TrackPose | null
  rotator: TrackPose | null
  sendGoto: (azimuthDeg: number, elevationDeg: number) => void
  cancelPending: () => void
}) {
  const [enabled, setEnabled] = useState(false)
  const [deadbandText, setDeadbandText] = useState('1.0')
  const [intervalText, setIntervalText] = useState('1000')
  const [notice, setNotice] = useState<string | null>(null)
  const enabledRef = useRef(false)
  const lastCommandRef = useRef(0)
  const sendRef = useRef(input.sendGoto)
  const cancelRef = useRef(input.cancelPending)

  const deadbandDeg = readBoundedNumber(deadbandText, 1, 0, 30)
  const intervalMs = readBoundedNumber(intervalText, 1000, 200, 10_000)

  const disarm = () => {
    if (!enabledRef.current) return
    enabledRef.current = false
    setEnabled(false)
    setNotice(null)
    cancelRef.current()
  }

  const setAutoTrack = (next: boolean) => {
    if (next && !input.linked) return
    if (!next) {
      if (enabledRef.current) cancelRef.current()
      enabledRef.current = false
      setEnabled(false)
      setNotice(null)
      return
    }
    lastCommandRef.current = 0
    enabledRef.current = true
    setEnabled(true)
  }

  useEffect(() => {
    sendRef.current = input.sendGoto
    cancelRef.current = input.cancelPending
  })

  useEffect(() => {
    if (input.linked) return
    if (!enabledRef.current) return
    enabledRef.current = false
    setEnabled(false)
    setNotice(null)
    cancelRef.current()
  }, [input.linked])

  useEffect(() => {
    if (!enabled || !enabledRef.current) {
      setNotice(null)
      return
    }
    const decision = decideTrack({
      look: input.look,
      rotator: input.rotator,
      deadbandDeg,
      intervalMs,
      nowMs: Date.now(),
      lastCommandMs: lastCommandRef.current,
    })
    setNotice(decision.message)
    if (decision.action !== 'goto' || !enabledRef.current) return
    // Interval stays on wall time so a 10x rehearsal cannot exceed one W command per interval.
    lastCommandRef.current = Date.now()
    sendRef.current(decision.azimuthDeg, decision.elevationDeg)
  }, [enabled, input.look, input.rotator, deadbandDeg, intervalMs])

  return {
    enabled,
    setAutoTrack,
    disarm,
    deadbandText,
    setDeadbandText,
    intervalText,
    setIntervalText,
    notice,
  }
}
