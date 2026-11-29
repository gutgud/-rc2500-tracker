export interface CatalogGroup {
  id: string
  label: string
  url: string
}

const BASE = 'https://celestrak.org/NORAD/elements/gp.php'

export const CATALOGS: CatalogGroup[] = [
  { id: 'iss', label: 'ISS', url: `${BASE}?CATNR=25544&FORMAT=tle` },
  { id: 'stations', label: '太空站', url: `${BASE}?GROUP=stations&FORMAT=tle` },
  { id: 'weather', label: '氣象', url: `${BASE}?GROUP=weather&FORMAT=tle` },
  { id: 'amateur', label: '業餘', url: `${BASE}?GROUP=amateur&FORMAT=tle` },
]

export async function fetchCelestrak(group: CatalogGroup, signal: AbortSignal): Promise<string> {
  let response: Response
  try {
    response = await fetch(group.url, { signal, cache: 'no-store' })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new Error('無法連線 CelesTrak。請檢查網路，或貼上 TLE／使用離線樣本。')
  }
  if (!response.ok) throw new Error(`CelesTrak 回應 HTTP ${response.status}`)
  return response.text()
}
