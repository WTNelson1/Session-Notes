// The write side: what Anchor may send, and nothing else. Every object is
// strict, so a payload carrying any field not listed here is refused whole —
// even a bug in the app cannot put a note body in this database.

import { z } from 'zod'
import { addDays, etDay, isDay } from './day.ts'

/** Turning sharing on reaches back this many days, today included. */
export const BACKFILL_DAYS = 14
/** Largest push accepted. A push replaces the last one, so this also caps
 * everything the store can ever hold. */
export const MAX_BODY_BYTES = 256 * 1024

const Day = z.string().refine(isDay)
const Score = z.number().int().min(1).max(5).nullable()

export const Payload = z.strictObject({
  days: z
    .array(
      z.strictObject({
        date: Day,
        mood: Score,
        energy: Score,
        share_with_claude: z.string().max(5000).nullable(),
      }),
    )
    .max(400)
    .refine((d) => new Set(d.map((x) => x.date)).size === d.length),
  sessions: z
    .array(
      z.strictObject({
        session_date: Day,
        notes_complete: z.boolean(),
        share_with_claude: z.string().max(500).nullable(),
      }),
    )
    .max(400),
})

export async function getState(db: D1Like) {
  return db
    .prepare('SELECT shared_from, last_updated FROM share_state WHERE id = 1')
    .first<{ shared_from: string; last_updated: number | null }>()
}

/** Idempotent: a second device turning it on joins the existing window. */
export async function enable(db: D1Like, now: number): Promise<string> {
  await db
    .prepare('INSERT OR IGNORE INTO share_state (id, shared_from) VALUES (1, ?)')
    .bind(addDays(etDay(now), 1 - BACKFILL_DAYS))
    .run()
  return (await getState(db))!.shared_from
}

export async function wipe(db: D1Like) {
  await db.batch([
    db.prepare('DELETE FROM journal_days'),
    db.prepare('DELETE FROM therapy_sessions'),
    db.prepare('DELETE FROM session_inbox'),
    db.prepare('DELETE FROM share_state'),
  ])
}

export type PushResult = 'ok' | 'off' | 'invalid'

/** Replace the whole mirror. The EXISTS guards mean a push racing a wipe
 * writes nothing rather than leaving rows behind. */
export async function push(db: D1Like, body: unknown, now: number): Promise<PushResult> {
  const state = await getState(db)
  if (!state) return 'off'
  const parsed = Payload.safeParse(body)
  if (!parsed.success) return 'invalid'
  const { days, sessions } = parsed.data
  const early =
    days.some((d) => d.date < state.shared_from) ||
    sessions.some((s) => s.session_date < state.shared_from)
  if (early) return 'invalid'

  await db.batch([
    db.prepare('DELETE FROM journal_days'),
    db.prepare('DELETE FROM therapy_sessions'),
    db
      .prepare(
        `INSERT INTO journal_days (date, mood, energy, share_with_claude)
         SELECT value ->> '$.date', value ->> '$.mood', value ->> '$.energy', value ->> '$.share_with_claude'
         FROM json_each(?) WHERE EXISTS (SELECT 1 FROM share_state)`,
      )
      .bind(JSON.stringify(days)),
    db
      .prepare(
        `INSERT INTO therapy_sessions (session_date, notes_complete, share_with_claude)
         SELECT value ->> '$.session_date', value ->> '$.notes_complete', value ->> '$.share_with_claude'
         FROM json_each(?) WHERE EXISTS (SELECT 1 FROM share_state)`,
      )
      .bind(JSON.stringify(sessions)),
    db.prepare('UPDATE share_state SET last_updated = ? WHERE id = 1').bind(now),
  ])
  return 'ok'
}

/** The slice of D1 this uses, so tests can run the real SQL on node:sqlite. */
export interface StmtLike {
  bind(...values: unknown[]): StmtLike
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}
export interface D1Like {
  prepare(sql: string): StmtLike
  batch(stmts: StmtLike[]): Promise<unknown>
}
