import type { Schema } from '../types/schema'

const CURRENT_KEY = 'dbv_current'
const TAB_KEY = 'dbv_tab'
const SESSION_VERSION = 2
export const SAVES_KEY = 'dbv_saves'
let currentKey = CURRENT_KEY
let initialCopy: CurrentSession | null = null

export interface CurrentSession {
  v: number
  schema: Schema
  positions: Record<string, { x: number; y: number }>
  activeLayoutId?: string | null
  namedSave?: { id: string; name: string; savedAt?: string }
  updatedAt?: string
}

function isDraft(key: string) {
  return key === CURRENT_KEY || key.startsWith(CURRENT_KEY + ':')
}

function readSession(key: string): CurrentSession | null {
  try {
    const raw = localStorage.getItem(key)
    const parsed: CurrentSession | null = raw && JSON.parse(raw)
    return parsed?.v === SESSION_VERSION && Array.isArray(parsed.schema?.tables) ? parsed : null
  } catch { return null }
}

// Duplicating a tab also copies sessionStorage. A Web Lock lasts until this
// document closes, so only one live document can ever write a given draft.
function claimDraft(key: string) {
  return new Promise<boolean>((resolve, reject) => {
    navigator.locks.request(key, { ifAvailable: true }, lock => {
      resolve(!!lock)
      if (lock) return new Promise<void>(() => {})
    }).catch(reject)
  })
}

export async function initializeSession() {
  const preferred = sessionStorage.getItem(TAB_KEY)
  const previous = preferred && isDraft(preferred) ? preferred : undefined
  let key = previous
  if (navigator.locks) {
    // Restore a single closed draft automatically. Additional windows start
    // at the project picker. Several closed drafts are offered there too.
    if (!key) {
      const drafts = Object.keys(localStorage).filter(isDraft)
      if (drafts.length === 1) key = drafts[0]
    }
    if (key && !await claimDraft(key)) key = undefined
  } else {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
    if (navigation?.type !== 'reload') key = undefined
  }
  if (!key) {
    // randomUUID is unavailable on plain HTTP, e.g. a LAN preview.
    const id = crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
    key = CURRENT_KEY + ':' + id
    if (navigator.locks) await claimDraft(key)
    if (previous) initialCopy = readSession(previous)
  }
  sessionStorage.setItem(TAB_KEY, key)
  currentKey = key
}

export function saveCurrentSession(data: Omit<CurrentSession, 'v'>) {
  try {
    localStorage.setItem(currentKey, JSON.stringify({ ...data, v: SESSION_VERSION, updatedAt: new Date().toISOString() }))
    initialCopy = null
    return true
  } catch {
    // Keep the editor usable when several large drafts fill browser storage.
    return false
  }
}

export function loadCurrentSession() {
  return readSession(currentKey) ?? initialCopy
}

export function clearCurrentSession() {
  initialCopy = null
  localStorage.removeItem(currentKey)
}

export async function getDrafts() {
  const active = new Set((await navigator.locks?.query())?.held?.map(lock => lock.name))
  return Object.keys(localStorage).filter(key => isDraft(key) && key !== currentKey && !active.has(key))
    .flatMap(key => {
      const draft = readSession(key)
      if (!draft) return []
      return [{ key, name: draft.namedSave?.name ?? draft.schema.tables[0]?.name, updatedAt: draft.updatedAt }]
    })
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
}

export function restoreDraft(key: string) {
  if (!isDraft(key) || !readSession(key)) return
  sessionStorage.setItem(TAB_KEY, key)
  window.location.reload()
}

// Only explicit saves are shared. Serialize read-modify-write operations
// across windows, including writes to two different projects in the list.
export interface SavedDB {
  id: string
  name: string
  savedAt: string
  tableCount: number
  schema: Schema
  positions: Record<string, { x: number; y: number }>
}

export function getSaves(): SavedDB[] {
  try {
    const raw = localStorage.getItem(SAVES_KEY)
    return raw ? JSON.parse(raw) : []
  } catch { return [] }
}

function updateSaves<T>(write: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request(SAVES_KEY, write) : Promise.resolve(write())
}

export function saveDB(
  name: string,
  schema: Schema,
  positions: SavedDB['positions'],
  previous?: CurrentSession['namedSave']
) {
  return updateSaves(() => {
    const saves = getSaves()
    const idx = saves.findIndex(s => s.id === previous?.id)
    // A changed or deleted entry must never be silently overwritten.
    if (previous && (idx < 0 || (previous.savedAt && previous.savedAt !== saves[idx].savedAt))) return null
    const lastWrite = idx < 0 ? 0 : Date.parse(saves[idx].savedAt) || 0
    const savedAt = new Date(Math.max(Date.now(), lastWrite + 1)).toISOString()
    const entry: SavedDB = {
      id: previous?.id ?? crypto.randomUUID(),
      name, savedAt, tableCount: schema.tables.length, schema, positions,
    }
    if (idx >= 0) saves[idx] = entry
    else saves.unshift(entry)
    localStorage.setItem(SAVES_KEY, JSON.stringify(saves))
    return { id: entry.id, name, savedAt }
  })
}

export function deleteDB(id: string) {
  return updateSaves(() => {
    const saves = getSaves().filter(s => s.id !== id)
    localStorage.setItem(SAVES_KEY, JSON.stringify(saves))
  })
}
