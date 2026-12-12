// What Claude's connector is allowed to know, as a pure function. Output is
// built field by field: an entry's text and feeling words, a note's body,
// takeaways, summary, review and track are never read into it. The connector's
// tests run this exact file — keep it free of runtime imports.

import type { JournalEntry, Session } from './db'

export const MAX_SHARE = 500
/** the connector can look back this far; older days go as a bare date, which
 * is all a streak needs */
const DETAIL_DAYS = 90
const MAX_DAYS = 400
const MAX_DAY_SHARE = 5000

export interface SharePayload {
  days: { date: string; mood: number | null; energy: number | null; share_with_claude: string | null }[]
  sessions: { session_date: string; notes_complete: boolean; share_with_claude: string | null }[]
}

const ET = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** the America/New_York calendar day, wherever this device happens to be */
export function etDay(ms: number): string {
  const p = Object.fromEntries(ET.formatToParts(ms).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

function daysBefore(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
}

const line = (s: string | undefined) => s?.trim().slice(0, MAX_SHARE) || null

/** quick check-ins count; a record emptied back out does not */
const isEntry = (e: JournalEntry) =>
  !e.deleted &&
  (e.words.length > 0 || !!e.text.trim() || !!e.mood || !!e.energy || !!e.shareWithClaude?.trim())

export function buildShare(
  journal: JournalEntry[],
  sessions: Session[],
  /** first day that may be sent — fixed when sharing was turned on */
  from: string,
  now: number,
): SharePayload {
  const today = etDay(now)
  const detailFrom = daysBefore(today, DETAIL_DAYS - 1)
  const oldest = daysBefore(today, MAX_DAYS - 1)

  const days = new Map<string, SharePayload['days'][number]>()
  // oldest first, so a later entry's scores win and lines join in order
  for (const e of journal.filter(isEntry).sort((a, b) => a.at - b.at)) {
    const date = etDay(e.at)
    if (date < from || date < oldest || date > today) continue
    const day = days.get(date) ?? { date, mood: null, energy: null, share_with_claude: null }
    days.set(date, day)
    if (date < detailFrom) continue
    day.mood = e.mood ?? day.mood
    day.energy = e.energy ?? day.energy
    const shared = line(e.shareWithClaude)
    if (shared) {
      day.share_with_claude = [day.share_with_claude, shared]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_DAY_SHARE)
    }
  }

  return {
    days: [...days.values()],
    sessions: sessions
      .filter((s) => !s.deleted && s.date >= from && s.date >= detailFrom)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((s) => ({
        session_date: s.date,
        notes_complete: !!s.notesComplete,
        share_with_claude: line(s.shareWithClaude),
      })),
  }
}
