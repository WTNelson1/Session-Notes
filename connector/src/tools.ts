// What Claude can do: three reads, and one narrow add (see inbox.ts). Every query names its columns and every response is built
// field by field from them — never spread a row, never widen a SELECT.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { addDays, daysBetween, etDay, etStamp, isDay } from './day.ts'
import { addSession, listInbox, INBOX_DAYS, MAX_LABEL, type AddResult } from './inbox.ts'
import { getState, type D1Like } from './share.ts'

const DEFAULT_DAYS = 14
export const MAX_DAYS = 90

const INSTRUCTIONS = `Anchor is the user's private journal and therapy-notes app. This connector shows only whether they journaled, 1-5 mood and energy scores, whether session notes are finished, and lines they chose to share. Entries and notes themselves are private and cannot be read here; do not ask for them to be pasted.

- All dates are America/New_York.
- Always check last_updated before saying a day was missed. It is when Anchor last sent anything. An entry written after that, or on a device that has not synced, will not show: say the data may be behind instead of reminding.
- sharing_since is the first day this connector knows about. Earlier days are unknown, not missed, and a streak reaching back to it may really be longer.
- null means not recorded or not shared.
- add_therapy_session records that a session happened, from the user's calendar, so Anchor can make a blank note for it. It cannot write, change or delete notes. Add a session only after it has ended, never one that was cancelled.
- Sessions under waiting_for_anchor were added this way and Anchor has not opened since: their notes are not written yet.`

/** Safe to show: these messages never carry stored data. */
class ToolError extends Error {}

async function requireState(db: D1Like) {
  const s = await getState(db)
  if (!s) throw new ToolError('Sharing is turned off in Anchor, so there is nothing to read.')
  return {
    sharedFrom: s.shared_from,
    head: {
      last_updated: s.last_updated ? etStamp(s.last_updated) : null,
      sharing_since: s.shared_from,
    },
  }
}

function checkDay(s: string, name: string): string {
  if (!isDay(s)) throw new ToolError(`${name} must be a real date as YYYY-MM-DD.`)
  return s
}

const later = (a: string, b: string) => (a > b ? a : b)

export async function journalStatus(
  db: D1Like,
  args: { start_date?: string; end_date?: string },
  now: number,
) {
  const { sharedFrom, head } = await requireState(db)
  const today = etDay(now)
  const end = args.end_date ? checkDay(args.end_date, 'end_date') : today
  const start = args.start_date ? checkDay(args.start_date, 'start_date') : addDays(end, 1 - DEFAULT_DAYS)
  if (start > end) throw new ToolError('start_date must not be after end_date.')
  if (daysBetween(start, end) + 1 > MAX_DAYS) throw new ToolError(`The range can be at most ${MAX_DAYS} days.`)

  const from = later(later(start, sharedFrom), addDays(today, 1 - MAX_DAYS))
  const to = end < today ? end : today
  const { results } = await db
    .prepare('SELECT date, mood, energy, share_with_claude FROM journal_days WHERE date BETWEEN ? AND ?')
    .bind(from, to)
    .all<{ date: string; mood: number | null; energy: number | null; share_with_claude: string | null }>()
  const byDate = new Map(results.map((r) => [r.date, r]))

  const days = []
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const r = byDate.get(date)
    days.push({
      date,
      has_entry: !!r,
      mood: r?.mood ?? null,
      energy: r?.energy ?? null,
      share_with_claude: r?.share_with_claude ?? null,
    })
  }
  return { ...head, days }
}

export async function streak(db: D1Like, now: number) {
  const { head } = await requireState(db)
  const today = etDay(now)
  const { results } = await db
    .prepare('SELECT date FROM journal_days WHERE date <= ? ORDER BY date DESC')
    .bind(today)
    .all<{ date: string }>()
  const dates = new Set(results.map((r) => r.date))
  const last = results[0]?.date ?? null
  // no entry yet today doesn't break a streak — the day isn't over
  let day = dates.has(today) ? today : addDays(today, -1)
  let count = 0
  for (; dates.has(day); day = addDays(day, -1)) count++
  return {
    ...head,
    current_streak_days: count,
    last_entry_date: last,
    days_since_last_entry: last ? daysBetween(last, today) : null,
  }
}

export async function therapyStatus(db: D1Like, args: { since_date?: string }, now: number) {
  const { sharedFrom, head } = await requireState(db)
  const today = etDay(now)
  const since = args.since_date ? checkDay(args.since_date, 'since_date') : addDays(today, 1 - DEFAULT_DAYS)
  const from = later(later(since, sharedFrom), addDays(today, 1 - MAX_DAYS))
  const { results } = await db
    .prepare(
      'SELECT session_date, notes_complete, share_with_claude FROM therapy_sessions WHERE session_date >= ? ORDER BY session_date, id',
    )
    .bind(from)
    .all<{ session_date: string; notes_complete: number; share_with_claude: string | null }>()
  return {
    ...head,
    sessions: results.map((r) => ({
      session_date: r.session_date,
      notes_complete: r.notes_complete === 1,
      share_with_claude: r.share_with_claude,
    })),
    waiting_for_anchor: (await listInbox(db))
      .filter((r) => r.session_date >= from)
      .map((r) => ({ session_date: r.session_date, label: r.label })),
  }
}

const REFUSED: Record<Exclude<AddResult, 'added' | 'already_waiting'>, string> = {
  bad_label: `label must be 1 to ${MAX_LABEL} characters.`,
  future: 'That day has not happened yet. Add a session only after it has ended.',
  too_old: `Only sessions from the last ${INBOX_DAYS} days, and not before sharing_since, can be added.`,
  full: 'Too many sessions are already waiting. Ask the user to open Anchor, which picks them up.',
  off: 'Sharing was just turned off in Anchor, so nothing was added.',
}

export async function addTherapySession(
  db: D1Like,
  args: { session_date: string; label: string },
  now: number,
) {
  const { sharedFrom } = await requireState(db)
  const date = checkDay(args.session_date, 'session_date')
  const status = await addSession(db, date, args.label, sharedFrom, now)
  if (status !== 'added' && status !== 'already_waiting') throw new ToolError(REFUSED[status])
  return { status, session_date: date }
}

/** Run a tool; anything unexpected becomes a fixed message, never a raw error. */
async function respond(run: () => Promise<unknown>) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await run(), null, 2) }] }
  } catch (e) {
    const text = e instanceof ToolError ? e.message : 'Anchor could not answer that just now.'
    return { isError: true, content: [{ type: 'text' as const, text }] }
  }
}

const READ = { readOnlyHint: true, openWorldHint: false } as const
const DATE = z.string().max(10).optional()

export function buildServer(db: D1Like, now: number): McpServer {
  const server = new McpServer({ name: 'anchor', version: '1.0.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'get_journal_status',
    {
      title: 'Journal status by day',
      description:
        'For each day: whether the user journaled, their 1-5 mood and energy, and any line they chose to share. Defaults to the last 14 days; at most 90 days, and never further back than 90 days ago. Check last_updated before calling a day missed.',
      inputSchema: {
        start_date: DATE.describe('YYYY-MM-DD, America/New_York. Default: 14 days ending on end_date.'),
        end_date: DATE.describe('YYYY-MM-DD, America/New_York. Default: today.'),
      },
      annotations: READ,
    },
    (args) => respond(() => journalStatus(db, args, now)),
  )

  server.registerTool(
    'get_streak',
    {
      title: 'Journaling streak',
      description:
        'Current streak in days, the last day with an entry, and days since then. Not having journaled yet today does not break the streak. Check last_updated before saying the user has not journaled.',
      inputSchema: {},
      annotations: READ,
    },
    () => respond(() => streak(db, now)),
  )

  server.registerTool(
    'get_therapy_status',
    {
      title: 'Therapy session status',
      description:
        'Each therapy session since a date: its date, whether the user marked their notes complete, and takeaways they chose to share. waiting_for_anchor lists sessions added with add_therapy_session that Anchor has not picked up yet. Defaults to the last 14 days; at most 90 days back.',
      inputSchema: { since_date: DATE.describe('YYYY-MM-DD, America/New_York. Default: 14 days ago.') },
      annotations: READ,
    },
    (args) => respond(() => therapyStatus(db, args, now)),
  )

  server.registerTool(
    'add_therapy_session',
    {
      title: 'Add a therapy session date',
      description:
        "Record that a therapy session happened, from the user's calendar. The next time Anchor opens it makes a blank session note with this date for the user to fill in. Call once per session, after it has ended; skip cancelled ones. Today or the last 14 days only. Safe to repeat: the same date and label never makes a second note, and one the user deleted stays deleted.",
      inputSchema: {
        session_date: z.string().max(10).describe('YYYY-MM-DD, America/New_York.'),
        label: z
          .string()
          .max(200)
          .describe(
            'Which therapy this was, as short as possible: the name the user uses for it, such as a first name or "group". Not the full event title, and never details, locations or links.',
          ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (args) => respond(() => addTherapySession(db, args, now)),
  )

  return server
}
