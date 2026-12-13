// Sessions Claude saw on the calendar (connector/src/inbox.ts) → blank notes
// here. The connector only ever holds a date and a label; which track that
// means is decided on this device, and asked when it isn't obvious.

import { useSyncExternalStore } from 'react'
import { db, alive, trackOf, type Session } from './db'

export interface CalendarSession {
  session_date: string
  label: string
  added_at: number
}

/** By label, not track: however you file, move or delete it, the same calendar
 * session arriving again finds this record (or its tombstone) and stops. */
const calId = (c: CalendarSession) => `cal-${c.session_date}-${c.label}`
const isCal = (s: Session) => s.id.startsWith('cal-')

export const isBlank = (s: Session) =>
  !s.notes.trim() && !s.takeaways.trim() && !s.shareWithClaude?.trim()

/** Exact name, or the only track named as a whole word: 'alex (video)' → alex. */
export function matchTrack(label: string, tracks: string[]): string | null {
  const words = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  const l = words(label)
  const exact = tracks.find((t) => words(t) === l)
  if (exact) return exact
  const inside = tracks.filter((t) => words(t).trim() && l.includes(words(t)))
  return inside.length === 1 ? inside[0] : null
}

async function makeBlank(c: CalendarSession, track: string) {
  await db.transaction('rw', db.sessions, async () => {
    if (await db.sessions.get(calId(c))) return
    const sameDay = await db.sessions.where('date').equals(c.session_date).toArray()
    if (sameDay.some((s) => alive(s) && trackOf(s) === track)) return
    await db.sessions.add({
      id: calId(c),
      createdAt: c.added_at,
      // The day itself, not now: if two devices each make this note, the blank
      // one must never be newer than the one you have started writing in.
      updatedAt: Date.parse(`${c.session_date}T00:00:00Z`),
      date: c.session_date,
      track,
      notes: '',
      takeaways: '',
    })
  })
}

/** Makes what it can. `filed` can be cleared from the connector; `unsure`
 * stays there until you say which track it is. */
export async function fileSessions(list: CalendarSession[]) {
  const roster = (await db.tracks.toArray()).filter(alive).map((t) => t.id)
  const used = (await db.sessions.toArray()).filter(alive).map(trackOf)
  const tracks = [...new Set([...roster, ...used])]
  const filed: CalendarSession[] = []
  const unsure: CalendarSession[] = []
  for (const c of list) {
    const seen = await db.sessions.get(calId(c))
    const track = matchTrack(c.label, tracks)
    if (!seen && !track) {
      unsure.push(c)
      continue
    }
    if (!seen && track) await makeBlank(c, track)
    filed.push(c)
  }
  return { filed, unsure }
}

/** Your answer for one it couldn't place; null = not a session, don't ask again. */
export async function answer(c: CalendarSession, track: string | null) {
  if (track) return makeBlank(c, track)
  const now = Date.now()
  await db.sessions.put({
    id: calId(c),
    createdAt: c.added_at,
    updatedAt: now,
    deleted: now,
    date: c.session_date,
    notes: '',
    takeaways: '',
  })
}

/** The untouched calendar note a new note for this day and track belongs in,
 * so starting one by hand doesn't leave an empty twin behind. */
export async function blankFor(date: string, track: string): Promise<Session | undefined> {
  const sameDay = await db.sessions.where('date').equals(date).toArray()
  return sameDay.find((s) => alive(s) && isCal(s) && isBlank(s) && trackOf(s) === track)
}

// ---------- the ones waiting for an answer ----------

let unsure: CalendarSession[] = []
const listeners = new Set<() => void>()
export function setUnsure(next: CalendarSession[]) {
  unsure = next
  for (const l of listeners) l()
}
export const useUnsure = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => unsure,
  )
