// The one thing Claude can write: "there was a session on this day, called
// this". It can only add. Anchor collects the rows, makes blank sessions from
// them on the device, and clears them here.

import { z } from 'zod'
import { addDays, etDay, isDay } from './day.ts'
import type { D1Like } from './share.ts'

/** today and the 13 days before it */
export const INBOX_DAYS = 14
export const MAX_LABEL = 60
const MAX_WAITING = 50

export interface InboxRow {
  session_date: string
  label: string
  added_at: number
}

/** One spelling per label, so repeats land on the same row. */
export function cleanLabel(s: string): string {
  return s.replace(/[\p{C}\s]+/gu, ' ').trim().toLowerCase()
}

export type AddResult = 'added' | 'already_waiting' | 'bad_label' | 'future' | 'too_old' | 'full' | 'off'

export async function addSession(
  db: D1Like,
  date: string,
  rawLabel: string,
  sharedFrom: string,
  now: number,
): Promise<AddResult> {
  const label = cleanLabel(rawLabel)
  if (!label || label.length > MAX_LABEL) return 'bad_label'
  const today = etDay(now)
  if (date > today) return 'future'
  if (date < addDays(today, 1 - INBOX_DAYS) || date < sharedFrom) return 'too_old'

  const waiting = await listInbox(db)
  if (waiting.some((r) => r.session_date === date && r.label === label)) return 'already_waiting'
  if (waiting.length >= MAX_WAITING) return 'full'
  // the EXISTS guard: an add racing a wipe leaves nothing behind
  await db
    .prepare(
      `INSERT OR IGNORE INTO session_inbox (session_date, label, added_at)
       SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM share_state)`,
    )
    .bind(date, label, now)
    .run()
  return (await listInbox(db)).some((r) => r.session_date === date && r.label === label) ? 'added' : 'off'
}

export async function listInbox(db: D1Like): Promise<InboxRow[]> {
  const { results } = await db
    .prepare('SELECT session_date, label, added_at FROM session_inbox ORDER BY session_date, label')
    .all<InboxRow>()
  return results.map((r) => ({ session_date: r.session_date, label: r.label, added_at: r.added_at }))
}

const Cleared = z.strictObject({
  sessions: z
    .array(z.strictObject({ session_date: z.string().refine(isDay), label: z.string().max(MAX_LABEL) }))
    .max(MAX_WAITING),
})

export async function clearInbox(db: D1Like, body: unknown): Promise<boolean> {
  const parsed = Cleared.safeParse(body)
  if (!parsed.success) return false
  await db
    .prepare(
      `DELETE FROM session_inbox WHERE (session_date, label) IN
       (SELECT value ->> '$.session_date', value ->> '$.label' FROM json_each(?))`,
    )
    .bind(JSON.stringify(parsed.data.sessions))
    .run()
  return true
}
