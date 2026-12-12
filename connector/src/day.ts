// Calendar days are America/New_York everywhere, whatever the server's clock
// says. Day arithmetic happens on the date string in UTC so DST can't bend it.

const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function parts(ms: number) {
  return Object.fromEntries(PARTS.formatToParts(ms).map((p) => [p.type, p.value]))
}

export function etDay(ms: number): string {
  const p = parts(ms)
  return `${p.year}-${p.month}-${p.day}`
}

/** '2026-12-10 21:04 ET' */
export function etStamp(ms: number): string {
  const p = parts(ms)
  return `${etDay(ms)} ${p.hour}:${p.minute} ET`
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** a real calendar date — '2026-02-30' is not */
export function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const t = Date.parse(`${s}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s
}
