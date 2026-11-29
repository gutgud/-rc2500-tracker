export interface SatnogsTransmitter {
  uuid: string
  description: string
  mode: string
  alive: boolean
  status: string
  uplinkHz: number | null
  downlinkHz: number | null
}

export interface TransmitterCatalog {
  noradId: string
  transmitters: SatnogsTransmitter[]
  activeOnly: boolean
}

const cache = new Map<string, TransmitterCatalog>()
const pending = new Map<string, Promise<TransmitterCatalog>>()

const STATUS_LABEL: Record<string, string> = {
  active: '活躍',
  inactive: '未活躍',
  invalid: '無效',
}

export function satnogsTransmitterUrl(noradId: string): string {
  const params = new URLSearchParams({
    format: 'json',
    satellite__norad_cat_id: catalogId(noradId),
  })
  return `https://db.satnogs.org/api/transmitters/?${params.toString()}`
}

export function peekTransmitterCache(noradId: string): TransmitterCatalog | null {
  return cache.get(catalogId(noradId)) ?? null
}

export async function loadTransmitters(noradId: string, options?: { force?: boolean }): Promise<TransmitterCatalog> {
  const key = catalogId(noradId)
  if (!options?.force) {
    const cached = cache.get(key)
    if (cached) return cached
    const existing = pending.get(key)
    if (existing) return existing
  }
  const task = fetchCatalog(key).finally(() => {
    if (pending.get(key) === task) pending.delete(key)
  })
  pending.set(key, task)
  return task
}

export function transmitterOptionLabel(transmitter: SatnogsTransmitter, markStatus: boolean): string {
  const description = transmitter.description.trim()
  const mode = transmitter.mode.trim()
  const name = description || mode || '未命名轉發器'
  const titled =
    description && mode && !description.toLowerCase().includes(mode.toLowerCase()) ? `${description} ${mode}` : name
  const hz = transmitter.downlinkHz ?? transmitter.uplinkHz
  const frequency = hz == null ? '無頻率' : `${(hz / 1e6).toFixed(3)} MHz`
  const status = markStatus ? `（${STATUS_LABEL[transmitter.status] ?? transmitter.status}）` : ''
  return `${titled} - ${frequency}${status}`
}

function catalogId(noradId: string): string {
  const trimmed = noradId.trim()
  return /^\d+$/.test(trimmed) ? String(Number(trimmed)) : trimmed
}

async function fetchCatalog(noradId: string): Promise<TransmitterCatalog> {
  let payload: unknown
  try {
    payload = await readJson(satnogsTransmitterUrl(noradId))
  } catch {
    const official = new URL(satnogsTransmitterUrl(noradId))
    try {
      payload = await readJson(`/satnogs${official.pathname}${official.search}`)
    } catch {
      throw new Error('無法連線 SatNOGS。請檢查網路，或改為自訂頻率。')
    }
  }
  const catalog = parseCatalog(noradId, payload)
  cache.set(noradId, catalog)
  return catalog
}

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`SatNOGS 回應 HTTP ${response.status}`)
  return response.json() as Promise<unknown>
}

function parseCatalog(noradId: string, payload: unknown): TransmitterCatalog {
  if (!Array.isArray(payload)) throw new Error('無法解析 SatNOGS 轉發器清單')
  const parsed = payload.flatMap((item) => {
    const transmitter = parseTransmitter(item)
    return transmitter ? [transmitter] : []
  })
  const active = parsed.filter((transmitter) => transmitter.alive || transmitter.status === 'active')
  const activeOnly = active.length > 0
  const transmitters = (activeOnly ? active : parsed).sort(
    (a, b) => a.description.localeCompare(b.description, 'en') || a.uuid.localeCompare(b.uuid),
  )
  return { noradId, transmitters, activeOnly }
}

function parseTransmitter(value: unknown): SatnogsTransmitter | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.uuid !== 'string' || !record.uuid) return null
  return {
    uuid: record.uuid,
    description: typeof record.description === 'string' ? record.description : '',
    mode: typeof record.mode === 'string' ? record.mode : '',
    alive: record.alive === true,
    status: typeof record.status === 'string' ? record.status : '',
    uplinkHz: hertz(record.uplink_low) ?? hertz(record.uplink_high),
    downlinkHz: hertz(record.downlink_low) ?? hertz(record.downlink_high),
  }
}

function hertz(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}
