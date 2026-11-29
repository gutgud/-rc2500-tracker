export interface CatalogGroup {
  id: string
  label: string
  url: string
}

const BASE = 'https://celestrak.org/NORAD/elements/gp.php'

export const PRIMARY_CATALOGS: CatalogGroup[] = [
  { id: 'iss', label: 'ISS', url: `${BASE}?CATNR=25544&FORMAT=tle` },
  { id: 'amateur', label: '業餘', url: `${BASE}?GROUP=amateur&FORMAT=tle` },
  { id: 'weather', label: '氣象', url: `${BASE}?GROUP=weather&FORMAT=tle` },
]

export const MORE_CATALOGS: CatalogGroup[] = [
  { id: 'satnogs', label: 'SatNOGS', url: `${BASE}?GROUP=satnogs&FORMAT=tle` },
  { id: 'last-30-days', label: '新發射', url: `${BASE}?GROUP=last-30-days&FORMAT=tle` },
  { id: 'cubesat', label: 'CubeSats', url: `${BASE}?GROUP=cubesat&FORMAT=tle` },
  { id: 'active', label: '全部活躍', url: `${BASE}?GROUP=active&FORMAT=tle` },
]

export const CATALOGS: CatalogGroup[] = [...PRIMARY_CATALOGS, ...MORE_CATALOGS]

export async function fetchCelestrak(group: CatalogGroup, signal: AbortSignal): Promise<string> {
  let response: Response
  try {
    response = await fetch(group.url, { signal, cache: 'no-store' })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new Error('無法連線 CelesTrak。請檢查網路。')
  }
  if (!response.ok) throw new Error(`CelesTrak 回應 HTTP ${response.status}`)
  return response.text()
}
