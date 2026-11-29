/** Raw CelesTrak TLE text. The active catalog is too large for localStorage. */
const DB_NAME = 'rc2500.tleCache'
const DB_VERSION = 1
const STORE = 'groups'

export const TLE_CACHE_TTL_MS = 6 * 60 * 60 * 1000

export interface TleCacheEntry {
  groupId: string
  text: string
  fetchedAt: number
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'groupId' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('無法開啟 TLE 快取'))
  })
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('TLE 快取讀寫失敗'))
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('TLE 快取交易失敗'))
    transaction.onabort = () => reject(transaction.error ?? new Error('TLE 快取交易已中止'))
  })
}

function isCacheEntry(value: unknown): value is TleCacheEntry {
  if (!value || typeof value !== 'object') return false
  const entry = value as Partial<TleCacheEntry>
  return typeof entry.groupId === 'string' && typeof entry.text === 'string' && typeof entry.fetchedAt === 'number'
}

export function markFetchedAt(): number {
  return Date.now()
}

export function isTleCacheFresh(entry: TleCacheEntry, now = markFetchedAt()): boolean {
  const age = now - entry.fetchedAt
  return age >= 0 && age < TLE_CACHE_TTL_MS
}

export async function readTleCache(groupId: string): Promise<TleCacheEntry | null> {
  try {
    const db = await openDatabase()
    try {
      const transaction = db.transaction(STORE, 'readonly')
      const value = await requestResult(transaction.objectStore(STORE).get(groupId))
      await transactionDone(transaction)
      return isCacheEntry(value) ? value : null
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

export async function writeTleCache(entry: TleCacheEntry): Promise<void> {
  const db = await openDatabase()
  try {
    const transaction = db.transaction(STORE, 'readwrite')
    transaction.objectStore(STORE).put(entry)
    await transactionDone(transaction)
  } finally {
    db.close()
  }
}
