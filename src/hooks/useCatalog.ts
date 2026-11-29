import { useEffect, useMemo, useRef, useState } from 'react'
import { SAMPLE_ISS_TLE } from '../data/sampleIss.ts'
import { CATALOGS, fetchCelestrak } from '../lib/celestrak.ts'
import {
  loadSelectedSnapshot,
  loadStoredSatellites,
  saveSelectedSnapshot,
  saveStoredSatellites,
} from '../lib/storage.ts'
import { parseTleText } from '../lib/tle.ts'
import type { Satellite } from '../types/tracking.ts'

export type CatalogTone = 'info' | 'error'

function sortSatellites(satellites: Satellite[]): Satellite[] {
  return [...satellites].sort(
    (a, b) => a.name.localeCompare(b.name, 'en') || a.noradId.localeCompare(b.noradId),
  )
}

function mergeSatellites(current: Satellite[], incoming: Satellite[]): Satellite[] {
  const map = new Map(current.map((sat) => [sat.noradId, sat]))
  for (const sat of incoming) map.set(sat.noradId, sat)
  return sortSatellites([...map.values()])
}

function initialSatellites(): { satellites: Satellite[]; selectedId: string | null } {
  const stored = loadStoredSatellites()
  const selected = loadSelectedSnapshot()
  const satellites =
    selected && !stored.some((sat) => sat.noradId === selected.noradId)
      ? sortSatellites([...stored, selected])
      : sortSatellites(stored)
  const selectedId =
    selected && satellites.some((sat) => sat.noradId === selected.noradId) ? selected.noradId : null
  return { satellites, selectedId }
}

export function useCatalog() {
  const [boot] = useState(initialSatellites)
  const [satellites, setSatellites] = useState(boot.satellites)
  const [selectedId, setSelectedId] = useState(boot.selectedId)
  const [query, setQuery] = useState('')
  const [loadingGroup, setLoadingGroup] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [messageTone, setMessageTone] = useState<CatalogTone>('info')
  const abortRef = useRef<AbortController | null>(null)

  const selected = useMemo(
    () => satellites.find((sat) => sat.noradId === selectedId) ?? null,
    [satellites, selectedId],
  )

  useEffect(() => {
    saveStoredSatellites(satellites)
  }, [satellites])

  useEffect(() => {
    saveSelectedSnapshot(selected)
  }, [selected])

  useEffect(() => () => abortRef.current?.abort(), [])

  const report = (text: string, tone: CatalogTone) => {
    setMessage(text)
    setMessageTone(tone)
  }

  const loadGroup = async (groupId: string) => {
    const group = CATALOGS.find((item) => item.id === groupId)
    if (!group) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoadingGroup(groupId)
    try {
      const text = await fetchCelestrak(group, controller.signal)
      const parsed = parseTleText(text, 'celestrak')
      const first = parsed.satellites[0]
      if (!first) throw new Error(parsed.errors[0] ?? 'CelesTrak 沒有回傳可解析的 TLE')
      setSatellites((prev) => mergeSatellites(prev, parsed.satellites))
      setSelectedId((current) => (parsed.satellites.length === 1 ? first.noradId : current ?? first.noradId))
      const skipped = parsed.errors.length > 0 ? `，略過 ${parsed.errors.length} 筆` : ''
      report(`已從 CelesTrak 載入 ${group.label}，共 ${parsed.satellites.length} 筆${skipped}`, 'info')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      report(error instanceof Error ? error.message : 'CelesTrak 載入失敗', 'error')
    } finally {
      if (abortRef.current === controller) setLoadingGroup(null)
    }
  }

  const loadSample = () => {
    const parsed = parseTleText(SAMPLE_ISS_TLE, 'sample')
    const first = parsed.satellites[0]
    if (!first) {
      report('內建 ISS 樣本無法解析', 'error')
      return
    }
    setSatellites((prev) => mergeSatellites(prev, parsed.satellites))
    setSelectedId(first.noradId)
    report('已載入內建 ISS 樣本。曆元會過期，追蹤前請改從 CelesTrak 更新。', 'info')
  }

  const addManual = (text: string) => {
    const parsed = parseTleText(text, 'manual')
    const first = parsed.satellites[0]
    if (!first) {
      report(parsed.errors[0] ?? '沒有解析到有效的 TLE', 'error')
      return
    }
    setSatellites((prev) => mergeSatellites(prev, parsed.satellites))
    setSelectedId(first.noradId)
    const skipped = parsed.errors.length > 0 ? `，略過 ${parsed.errors.length} 筆（${parsed.errors[0]}）` : ''
    report(`已加入 ${parsed.satellites.length} 筆衛星${skipped}`, parsed.errors.length > 0 ? 'error' : 'info')
  }

  const select = (noradId: string) => setSelectedId(noradId)

  const remove = (noradId: string) => {
    setSatellites((prev) => prev.filter((sat) => sat.noradId !== noradId))
    setSelectedId((current) => (current === noradId ? null : current))
  }

  const clearOnline = () => {
    const onlineIds = new Set(satellites.filter((sat) => sat.source === 'celestrak').map((sat) => sat.noradId))
    setSatellites((prev) => prev.filter((sat) => sat.source !== 'celestrak'))
    setSelectedId((current) => (current && onlineIds.has(current) ? null : current))
    report('已清除線上載入的衛星', 'info')
  }

  return {
    satellites,
    selected,
    selectedId,
    query,
    setQuery,
    loadingGroup,
    message,
    messageTone,
    select,
    remove,
    loadGroup,
    loadSample,
    addManual,
    clearOnline,
  }
}
