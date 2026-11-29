import { useEffect, useMemo, useRef, useState } from 'react'
import { SAMPLE_ISS_TLE } from '../data/sampleIss.ts'
import { CATALOGS, fetchCelestrak } from '../lib/celestrak.ts'
import {
  loadSelectedSnapshot,
  loadStoredSatellites,
  saveSelectedSnapshot,
  saveStoredSatellites,
} from '../lib/storage.ts'
import { parseTleText, type TleParseResult } from '../lib/tle.ts'
import type { Satellite } from '../types/tracking.ts'
import { isTleCacheFresh, markFetchedAt, readTleCache, writeTleCache } from '../utils/tleCache.ts'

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

function formatCacheClock(ms: number): string {
  const date = new Date(ms)
  const hour = String(date.getHours()).padStart(2, '0')
  const minute = String(date.getMinutes()).padStart(2, '0')
  return `${hour}:${minute}`
}

export function useCatalog() {
  const [boot] = useState(initialSatellites)
  const [satellites, setSatellites] = useState(boot.satellites)
  const [selectedId, setSelectedId] = useState(boot.selectedId)
  const [loadingGroup, setLoadingGroup] = useState<string | null>(null)
  const [loadedGroupId, setLoadedGroupId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [messageTone, setMessageTone] = useState<CatalogTone>('info')
  const abortRef = useRef<AbortController | null>(null)
  const generationRef = useRef(0)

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

  useEffect(
    () => () => {
      generationRef.current += 1
      abortRef.current?.abort()
    },
    [],
  )

  const report = (text: string, tone: CatalogTone) => {
    setMessage(text)
    setMessageTone(tone)
  }

  const publish = (parsed: TleParseResult, status: string) => {
    const first = parsed.satellites[0]
    if (!first) return
    setSatellites((prev) => mergeSatellites(prev, parsed.satellites))
    setSelectedId((current) => (parsed.satellites.length === 1 ? first.noradId : (current ?? first.noradId)))
    report(status, 'info')
  }

  const loadGroup = async (groupId: string, force = false) => {
    const group = CATALOGS.find((item) => item.id === groupId)
    if (!group) return
    const generation = ++generationRef.current
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoadingGroup(groupId)
    setLoadedGroupId(groupId)
    const stale = () => generation !== generationRef.current

    try {
      if (!force) {
        const cached = await readTleCache(groupId)
        if (stale()) return
        if (cached && isTleCacheFresh(cached)) {
          const parsed = parseTleText(cached.text, 'celestrak')
          if (parsed.satellites.length > 0) {
            publish(parsed, `已從本機快取載入（更新於 ${formatCacheClock(cached.fetchedAt)}）`)
            return
          }
        }
      }

      if (stale()) return
      const text = await fetchCelestrak(group, controller.signal)
      const parsed = parseTleText(text, 'celestrak')
      const first = parsed.satellites[0]
      if (!first) throw new Error(parsed.errors[0] ?? 'CelesTrak 沒有回傳可解析的 TLE')
      const fetchedAt = markFetchedAt()
      try {
        await writeTleCache({ groupId, text, fetchedAt })
      } catch {
        // A blocked IndexedDB still leaves the downloaded elements on screen.
      }
      if (stale()) return
      publish(parsed, '已從 CelesTrak 更新')
    } catch (error) {
      if (stale()) return
      if (error instanceof DOMException && error.name === 'AbortError') return
      const reason = error instanceof Error ? error.message : 'CelesTrak 載入失敗'
      if (groupId === 'iss') {
        applySampleIss(`${reason} `)
        return
      }
      report(reason, 'error')
    } finally {
      if (!stale()) setLoadingGroup(null)
    }
  }

  const applySampleIss = (reason: string) => {
    const parsed = parseTleText(SAMPLE_ISS_TLE, 'sample')
    const first = parsed.satellites[0]
    if (!first) {
      report(reason, 'error')
      return
    }
    setSatellites((prev) => mergeSatellites(prev, parsed.satellites))
    setSelectedId(first.noradId)
    report(`${reason}已改用內建 ISS 樣本。`, 'error')
  }

  const forceRefresh = () => {
    if (!loadedGroupId) return Promise.resolve()
    return loadGroup(loadedGroupId, true)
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
    loadingGroup,
    loadedGroupId,
    message,
    messageTone,
    select,
    remove,
    loadGroup,
    forceRefresh,
    clearOnline,
  }
}
