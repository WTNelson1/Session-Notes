// Encrypted multi-device sync via a private GitHub gist.
// Strategy: pull remote snapshot → merge per-record (last-write-wins on
// updatedAt, tombstones carry deletions) → write merged locally → push.

import { db, TABLES, type BaseRec, type TableName } from './db'
import { encryptJSON, decryptJSON } from './crypto'
import { getSetting, setSetting, syncConfigured } from './settings'
import { pushShare, shareOn } from './share'

const FILE_NAME = 'anchor-data.enc.json'
const API = 'https://api.github.com'

interface SyncedSettings {
  apiKey: string
  aboutMe?: string
  /** apiKey's LWW stamp. In blobs written before the stamps were split, this
   * was the shared stamp for both fields — the fallbacks below honour that. */
  updatedAt: number
  /** aboutMe's own LWW stamp; absent in pre-split blobs */
  aboutMeUpdatedAt?: number
  /** Claude sharing, on or off, as one unit with its own stamp; absent in
   * blobs from before it existed */
  share?: { url: string; token: string; from: string; updatedAt: number }
}

/** aboutMe's stamp on this device. Pre-split devices stamped both fields with
 * apiKeyUpdatedAt, so a non-empty aboutMe without its own stamp inherits that;
 * an EMPTY one must not, or a freshly pasted key would shield the emptiness. */
function localAboutMeStamp(): number {
  const own = Number(getSetting('aboutMeUpdatedAt') || 0)
  if (own) return own
  return getSetting('aboutMe') ? Number(getSetting('apiKeyUpdatedAt') || 0) : 0
}

const aboutStampOf = (s: SyncedSettings) => s.aboutMeUpdatedAt ?? s.updatedAt

type Snapshot = Record<TableName, BaseRec[]> & { _settings?: SyncedSettings }

function ghHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
}

export async function localSnapshot(includeSettings = false): Promise<Snapshot> {
  const out = {} as Snapshot
  for (const t of TABLES) {
    out[t] = (await db.table(t).toArray()) as BaseRec[]
  }
  if (includeSettings) {
    out._settings = {
      apiKey: getSetting('apiKey'),
      aboutMe: getSetting('aboutMe'),
      updatedAt: Number(getSetting('apiKeyUpdatedAt') || 0),
      aboutMeUpdatedAt: localAboutMeStamp(),
      share: {
        url: getSetting('shareUrl'),
        token: getSetting('shareToken'),
        from: getSetting('shareFrom'),
        updatedAt: Number(getSetting('shareUpdatedAt') || 0),
      },
    }
  }
  return out
}

export function mergeSnapshots(a: Snapshot, b: Snapshot): Snapshot {
  const out = {} as Snapshot
  for (const t of TABLES) {
    const byId = new Map<string, BaseRec>()
    for (const rec of a[t] ?? []) byId.set(rec.id, rec)
    for (const rec of b[t] ?? []) {
      const existing = byId.get(rec.id)
      if (!existing || rec.updatedAt > existing.updatedAt) byId.set(rec.id, rec)
    }
    out[t] = [...byId.values()]
  }
  const sa = a._settings
  const sb = b._settings
  // Field-wise, not whole-object: the key and the about-you text each follow
  // their own stamp, so neither edit can carry the other field along.
  if (!sb) out._settings = sa
  else if (!sa) out._settings = sb
  else {
    const key = sb.updatedAt > sa.updatedAt ? sb : sa
    const about = aboutStampOf(sb) > aboutStampOf(sa) ? sb : sa
    out._settings = {
      apiKey: key.apiKey,
      updatedAt: key.updatedAt,
      aboutMe: about.aboutMe,
      aboutMeUpdatedAt: aboutStampOf(about),
      share: (sb.share?.updatedAt ?? 0) > (sa.share?.updatedAt ?? 0) ? sb.share : sa.share,
    }
  }
  return out
}

function applySyncedSettings(s?: SyncedSettings) {
  if (!s) return
  // Per field: setSetting bumps the field's stamp to now, so each write is
  // followed by pinning the stamp back to the remote value it represents.
  if (s.updatedAt > Number(getSetting('apiKeyUpdatedAt') || 0)) {
    setSetting('apiKey', s.apiKey)
    setSetting('apiKeyUpdatedAt', String(s.updatedAt))
  }
  if (aboutStampOf(s) > localAboutMeStamp()) {
    setSetting('aboutMe', s.aboutMe ?? '')
    setSetting('aboutMeUpdatedAt', String(aboutStampOf(s)))
  }
  if (s.share && s.share.updatedAt > Number(getSetting('shareUpdatedAt') || 0)) {
    setSetting('shareUrl', s.share.url)
    setSetting('shareToken', s.share.token)
    setSetting('shareFrom', s.share.from)
    setSetting('shareUpdatedAt', String(s.share.updatedAt))
  }
}

async function writeSnapshot(snap: Snapshot) {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).bulkPut(snap[t] ?? [])
    }
  })
}

async function pullGist(token: string, gistId: string): Promise<string | null> {
  const res = await fetch(`${API}/gists/${gistId}`, { headers: ghHeaders(token) })
  if (res.status === 404) throw new Error('Sync gist not found — check the gist ID in Settings.')
  if (!res.ok) throw new Error(`GitHub error ${res.status} while pulling.`)
  const gist = await res.json()
  const file = gist.files?.[FILE_NAME]
  if (!file) return null
  if (file.truncated) {
    const raw = await fetch(file.raw_url)
    if (!raw.ok) throw new Error('Failed to download sync data.')
    return raw.text()
  }
  return file.content as string
}

async function pushGist(token: string, gistId: string, content: string) {
  const res = await fetch(`${API}/gists/${gistId}`, {
    method: 'PATCH',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: { [FILE_NAME]: { content } } }),
  })
  if (!res.ok) throw new Error(`GitHub error ${res.status} while pushing.`)
}

async function createGist(token: string, content: string): Promise<string> {
  const res = await fetch(`${API}/gists`, {
    method: 'POST',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      description: 'Anchor — encrypted notes sync (private)',
      public: false,
      files: { [FILE_NAME]: { content } },
    }),
  })
  if (res.status === 401) throw new Error('GitHub token was rejected — check it has the "gist" scope.')
  if (!res.ok) throw new Error(`GitHub error ${res.status} while creating the sync gist.`)
  const gist = await res.json()
  return gist.id as string
}

// ---------- auto-sync ----------
// Any local write schedules a debounced background sync, so edits reach the
// gist without the user ever pressing the sync button. `suppress` prevents
// sync's own bulkPut writes from re-triggering a sync loop.

let syncTimer: ReturnType<typeof setTimeout> | undefined
let suppress = false

/** syncNow sends Claude's share itself, after merging; without sync set up
 * this device is the whole picture and sends on its own. */
const syncOrShare = () => (syncConfigured() ? syncNow() : pushShare())

export function scheduleAutoSync(onDone?: () => void) {
  if (suppress || (!syncConfigured() && !shareOn())) return
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => {
    syncTimer = undefined
    syncOrShare()
      .then(() => onDone?.())
      .catch(() => {}) // offline or transient — next change or app-open retries
  }, 4000)
}

let autoSyncStarted = false
export function initAutoSync(onDone?: () => void) {
  if (autoSyncStarted) return
  autoSyncStarted = true
  for (const t of TABLES) {
    const table = db.table(t)
    table.hook('creating', () => {
      scheduleAutoSync(onDone)
    })
    table.hook('updating', () => {
      scheduleAutoSync(onDone)
    })
    table.hook('deleting', () => {
      scheduleAutoSync(onDone)
    })
  }
  // flush a pending sync immediately when the app is backgrounded/closed
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && syncTimer !== undefined) {
      clearTimeout(syncTimer)
      syncTimer = undefined
      syncOrShare()
        .then(() => onDone?.())
        .catch(() => {})
    }
  })
}

/** Merge an imported plain-JSON snapshot into the local database. */
export async function importData(snap: Snapshot) {
  const merged = mergeSnapshots(await localSnapshot(), snap)
  await writeSnapshot(merged)
}

/** Full sync cycle. Returns a short human-readable status. */
export async function syncNow(): Promise<string> {
  await mergeWithGist()
  // Only ever after a merge: a device that hasn't caught up would otherwise
  // replace the connector's copy with an older one. Outside the merge so edits
  // made while it sends still schedule their own sync.
  await pushShare()
  return 'synced'
}

async function mergeWithGist() {
  const token = getSetting('ghToken')
  const passphrase = getSetting('passphrase')
  if (!token || !passphrase) {
    throw new Error('set up sync in settings first (github token + passphrase).')
  }

  suppress = true
  try {
    let snap = await localSnapshot(true)
    const gistId = getSetting('gistId')

    if (gistId) {
      const remoteRaw = await pullGist(token, gistId)
      if (remoteRaw) {
        const remote = await decryptJSON<Snapshot>(remoteRaw, passphrase)
        snap = mergeSnapshots(snap, remote)
        await writeSnapshot(snap)
        applySyncedSettings(snap._settings)
      }
      await pushGist(token, gistId, await encryptJSON(snap, passphrase))
    } else {
      const id = await createGist(token, await encryptJSON(snap, passphrase))
      setSetting('gistId', id)
    }

    setSetting('lastSyncAt', String(Date.now()))
  } finally {
    suppress = false
  }
}
