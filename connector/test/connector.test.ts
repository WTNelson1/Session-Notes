import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildShare } from '../../src/shareProjection.ts'
import type { JournalEntry, Session } from '../../src/db.ts'
import { handle, type Env } from '../src/index.ts'
import { MAX_BODY_BYTES } from '../src/share.ts'
import { testDb } from './d1.ts'

// Thu Dec 10 2026, 9pm in New York (already the 11th in UTC)
const NOW = Date.parse('2026-12-11T02:00:00Z')
const TODAY = '2026-12-10'
const READ = 'r'.repeat(40)
const PUSH = 'p'.repeat(40)
const LEAK = 'PRIVATE-DO-NOT-LEAK'

let env: Env & { DB: ReturnType<typeof testDb> }
let logs: ReturnType<typeof vi.spyOn>[]

beforeEach(() => {
  env = { DB: testDb(), ANCHOR_MCP_TOKEN: READ, ANCHOR_PUSH_TOKEN: PUSH, ALLOWED_ORIGINS: 'https://app.test' }
  logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
})
afterEach(() => {
  for (const l of logs) {
    expect(l).not.toHaveBeenCalled()
    l.mockRestore()
  }
})

const et = (day: string, time = '12:00') => Date.parse(`${day}T${time}:00-05:00`)
let n = 0
const entry = (at: number, extra: Partial<JournalEntry> = {}): JournalEntry => ({
  id: `id-${LEAK}-${n++}`,
  createdAt: at,
  updatedAt: at,
  at,
  words: [`word ${LEAK}`],
  text: `text ${LEAK}`,
  ...extra,
})
const session = (date: string, extra: Partial<Session> = {}): Session => ({
  id: `id-${LEAK}-${n++}`,
  createdAt: 0,
  updatedAt: 0,
  date,
  track: `track ${LEAK}`,
  notes: `notes ${LEAK}`,
  takeaways: `takeaways ${LEAK}`,
  summary: `summary ${LEAK}`,
  summaryHash: `hash ${LEAK}`,
  review: `review ${LEAK}`,
  reviewHash: `hash ${LEAK}`,
  ...extra,
})

const share = (method: string, path: string, body?: unknown, token = PUSH, now = NOW) =>
  handle(
    new Request(`https://c.test${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env,
    now,
  )

const FROM = '2026-11-27'
async function seed(journal: JournalEntry[], sessions: Session[] = [], now = NOW) {
  await share('POST', '/share/enable')
  const res = await share('PUT', '/share', buildShare(journal, sessions, FROM, now), PUSH, now)
  expect(res.status).toBe(200)
}

async function rpc(method: string, params: unknown, path = `/mcp/${READ}`, now = NOW) {
  const res = await handle(
    new Request(`https://c.test${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-06-18',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
    env,
    now,
  )
  return { status: res.status, raw: await res.text() }
}
async function tool(name: string, args: Record<string, unknown> = {}, now = NOW) {
  const { raw } = await rpc('tools/call', { name, arguments: args }, undefined, now)
  const { result } = JSON.parse(raw)
  return { raw, error: !!result.isError, text: result.content[0].text as string, data: result.isError ? null : JSON.parse(result.content[0].text) }
}

describe('privacy', () => {
  const journal = [
    entry(et('2026-12-08'), { mood: 4, energy: 2, shareWithClaude: 'shared journal line' }),
    entry(et('2026-12-09')),
    entry(et('2026-12-10')),
  ]
  const sessions = [
    session('2026-12-03', { notesComplete: true, shareWithClaude: 'shared takeaway' }),
    session('2026-12-10'),
  ]

  it('sends no private text off the device', () => {
    const sent = JSON.stringify(buildShare(journal, sessions, FROM, NOW))
    expect(sent).toContain('shared journal line')
    expect(sent).not.toContain(LEAK)
  })

  it('returns no private text from any tool, and only allowlisted fields', async () => {
    await seed(journal, sessions)
    const { raw: list } = await rpc('tools/list', {})
    const names = JSON.parse(list).result.tools.map((t: { name: string }) => t.name)
    expect(names.sort()).toEqual(['add_therapy_session', 'get_journal_status', 'get_streak', 'get_therapy_status'])
    const all = await Promise.all(names.map((t: string) => tool(t, t === 'add_therapy_session' ? { session_date: TODAY, label: 'alex' } : {})))
    for (const r of all) {
      expect(r.error).toBe(false)
      expect(r.raw).not.toContain(LEAK)
    }

    const j = (await tool('get_journal_status')).data
    expect(Object.keys(j)).toEqual(['last_updated', 'sharing_since', 'days'])
    for (const d of j.days) expect(Object.keys(d)).toEqual(['date', 'has_entry', 'mood', 'energy', 'share_with_claude'])
    const t = (await tool('get_therapy_status')).data
    expect(Object.keys(t)).toEqual(['last_updated', 'sharing_since', 'sessions', 'waiting_for_anchor'])
    expect(t.waiting_for_anchor).toEqual([{ session_date: TODAY, label: 'alex' }])
    for (const s of t.sessions) expect(Object.keys(s)).toEqual(['session_date', 'notes_complete', 'share_with_claude'])
    expect(Object.keys((await tool('get_streak')).data)).toEqual([
      'last_updated', 'sharing_since', 'current_streak_days', 'last_entry_date', 'days_since_last_entry',
    ])
  })

  it('refuses a push carrying any extra field, and stores none of it', async () => {
    await share('POST', '/share/enable')
    const day = { date: TODAY, mood: null, energy: null, share_with_claude: null }
    const sess = { session_date: TODAY, notes_complete: false, share_with_claude: null }
    for (const body of [
      { days: [{ ...day, text: LEAK }], sessions: [] },
      { days: [], sessions: [{ ...sess, notes: LEAK }] },
      { days: [], sessions: [], notes: LEAK },
    ]) {
      const res = await share('PUT', '/share', body)
      expect(res.status).toBe(400)
      expect(await res.text()).not.toContain(LEAK)
    }
    expect(env.DB.raw.prepare('SELECT count(*) AS n FROM journal_days').get()).toEqual({ n: 0 })
  })

  it('has no select-star, no logging, and no column for private text', () => {
    const src = new URL('../src/', import.meta.url)
    for (const f of readdirSync(src)) {
      const code = readFileSync(new URL(f, src), 'utf8')
      expect(code).not.toMatch(/select\s+\*/i)
      expect(code).not.toMatch(/console\./)
    }
    const cols = env.DB.raw
      .prepare("SELECT m.name || '.' || c.name AS c FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' ORDER BY 1")
      .all()
      .map((r) => r.c)
    expect(cols).toEqual([
      'journal_days.date', 'journal_days.energy', 'journal_days.mood', 'journal_days.share_with_claude',
      'session_inbox.added_at', 'session_inbox.label', 'session_inbox.session_date',
      'share_state.id', 'share_state.last_updated', 'share_state.shared_from',
      'therapy_sessions.id', 'therapy_sessions.notes_complete', 'therapy_sessions.session_date', 'therapy_sessions.share_with_claude',
    ])
    expect(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')).toMatch(/\[observability\]\nenabled = false/)
  })
})

describe('journal status', () => {
  it('uses New York days, latest scores, and joined lines', async () => {
    await seed([
      entry(et('2026-12-09', '23:30'), { mood: 2, energy: 5, shareWithClaude: 'late' }),
      entry(et('2026-12-09', '08:00'), { mood: 5, shareWithClaude: 'early' }),
      entry(et(TODAY, '08:00'), { words: ['calm'], text: '' }), // a quick check-in
    ])
    const { days, last_updated, sharing_since } = (await tool('get_journal_status')).data
    expect(days).toHaveLength(14)
    expect(days.at(-2)).toEqual({ date: '2026-12-09', has_entry: true, mood: 2, energy: 5, share_with_claude: 'early\nlate' })
    expect(days.at(-1)).toEqual({ date: TODAY, has_entry: true, mood: null, energy: null, share_with_claude: null })
    expect(days[0]).toEqual({ date: FROM, has_entry: false, mood: null, energy: null, share_with_claude: null })
    expect(last_updated).toBe('2026-12-10 21:00 ET')
    expect(sharing_since).toBe(FROM)
  })

  it('leaves out unknown days, and rejects bad or oversized ranges', async () => {
    await seed([entry(et(TODAY))])
    const r = await tool('get_journal_status', { start_date: '2026-11-01', end_date: '2026-12-31' })
    expect(r.data.days[0].date).toBe(FROM)
    expect(r.data.days.at(-1).date).toBe(TODAY)
    for (const a of [
      { start_date: '2026-02-30' },
      { start_date: '2026-12-09', end_date: '2026-12-01' },
      { start_date: '2026-09-01', end_date: '2026-12-10' },
    ]) expect((await tool('get_journal_status', a)).error).toBe(true)
  })

  it('drops deleted and emptied entries', async () => {
    await seed([entry(et('2026-12-08'), { deleted: 1 }), entry(et('2026-12-09'), { words: [], text: ' ' })])
    expect((await tool('get_streak')).data.last_entry_date).toBe(null)
  })
})

describe('streak', () => {
  it("isn't broken by not having journaled yet today, but is by a missed day", async () => {
    await seed([entry(et('2026-12-06')), entry(et('2026-12-08')), entry(et('2026-12-09'))])
    expect((await tool('get_streak')).data).toMatchObject({ current_streak_days: 2, last_entry_date: '2026-12-09', days_since_last_entry: 1 })
    await seed([entry(et('2026-12-08'))])
    expect((await tool('get_streak')).data).toMatchObject({ current_streak_days: 0, days_since_last_entry: 2 })
  })

  it('counts past 90 days while sending only dates for the older ones', async () => {
    const day = 86_400_000
    const later = NOW + 120 * day
    const journal = Array.from({ length: 121 }, (_, i) => entry(NOW + i * day, { mood: 3, shareWithClaude: 'x' }))
    const sent = buildShare(journal, [], FROM, later)
    expect(sent.days).toHaveLength(121)
    expect(sent.days.filter((d) => d.mood).length).toBe(90)
    await seed(journal, [], later)
    expect((await tool('get_streak', {}, later)).data.current_streak_days).toBe(121)
  })
})

it('reports therapy sessions since a date', async () => {
  await seed([], [session('2026-12-03', { notesComplete: true, shareWithClaude: 'try the thing' }), session('2026-12-10'), session('2026-11-01')])
  const all = (await tool('get_therapy_status')).data.sessions
  expect(all).toEqual([
    { session_date: '2026-12-03', notes_complete: true, share_with_claude: 'try the thing' },
    { session_date: '2026-12-10', notes_complete: false, share_with_claude: null },
  ])
  expect((await tool('get_therapy_status', { since_date: '2026-12-05' })).data.sessions).toHaveLength(1)
})

describe('sessions from the calendar', () => {
  const add = (session_date: string, label: string) => tool('add_therapy_session', { session_date, label })
  const inbox = async () => (await (await share('GET', '/share/inbox')).json()).sessions

  it('adds one, shows it waiting, and Anchor collects then clears it', async () => {
    await seed([])
    expect((await add(TODAY, '  Alex\n ')).data).toEqual({ status: 'added', session_date: TODAY })
    expect((await add(TODAY, 'ALEX')).data.status).toBe('already_waiting')
    await add('2026-12-07', 'group')
    expect(await inbox()).toEqual([
      { session_date: '2026-12-07', label: 'group', added_at: NOW },
      { session_date: TODAY, label: 'alex', added_at: NOW },
    ])
    // an ordinary send leaves them alone; only clearing removes them
    await share('PUT', '/share', { days: [], sessions: [] })
    expect((await share('DELETE', '/share/inbox', { sessions: [{ session_date: TODAY, label: 'alex' }] })).status).toBe(200)
    expect((await tool('get_therapy_status')).data.waiting_for_anchor).toEqual([{ session_date: '2026-12-07', label: 'group' }])
  })

  it('refuses future, old, impossible and unlabelled ones, and stops at 50', async () => {
    await seed([])
    for (const [d, l] of [['2026-12-11', 'alex'], ['2026-11-26', 'alex'], ['2026-02-30', 'alex'], [TODAY, ' '], [TODAY, 'x'.repeat(61)]])
      expect((await add(d, l)).error).toBe(true)
    expect(await inbox()).toEqual([])
    for (let i = 0; i < 50; i++) expect((await add(TODAY, `n${i}`)).error).toBe(false)
    expect((await add(TODAY, 'one more')).error).toBe(true)
  })

  it('cannot touch existing sessions, and needs sharing on', async () => {
    expect((await add(TODAY, 'alex')).error).toBe(true)
    await seed([], [session(TODAY, { notesComplete: true })])
    await add(TODAY, 'alex')
    expect((await tool('get_therapy_status')).data.sessions).toEqual([
      { session_date: TODAY, notes_complete: true, share_with_claude: null },
    ])
  })

  it("keeps Claude's token out of the collecting side, and refuses junk", async () => {
    await seed([])
    await add(TODAY, 'alex')
    expect((await share('GET', '/share/inbox', undefined, READ)).status).toBe(404)
    expect((await share('DELETE', '/share/inbox', { sessions: [] }, READ)).status).toBe(404)
    expect((await share('DELETE', '/share/inbox', { sessions: 'all' })).status).toBe(400)
    expect((await share('DELETE', '/share/inbox', 'x'.repeat(17000))).status).toBe(413)
    expect(await inbox()).toHaveLength(1)
  })
})

describe('auth and limits', () => {
  it('404s without the right token, and neither token opens the other door', async () => {
    await seed([entry(et(TODAY))])
    for (const p of ['/mcp', '/mcp/nope', `/mcp/${PUSH}`, '/', '/share/'])
      expect((await rpc('tools/list', {}, p)).status).toBe(404)
    for (const t of ['nope', READ]) {
      expect((await share('PUT', '/share', { days: [], sessions: [] }, t)).status).toBe(404)
      expect((await share('DELETE', '/share', undefined, t)).status).toBe(404)
    }
    expect((await tool('get_streak')).data.current_streak_days).toBe(1)
    env.ANCHOR_PUSH_TOKEN = READ
    expect((await rpc('tools/list', {})).status).toBe(404)
    env.ANCHOR_MCP_TOKEN = env.ANCHOR_PUSH_TOKEN = undefined
    expect((await rpc('tools/list', {}, '/mcp/undefined')).status).toBe(404)
  })

  it('refuses oversized pushes, with or without an honest content-length', async () => {
    await seed([entry(et(TODAY))])
    const big = 'x'.repeat(MAX_BODY_BYTES + 1)
    expect((await share('PUT', '/share', big)).status).toBe(413)
    const stream = new Blob([big]).stream()
    const req = new Request('https://c.test/share', {
      method: 'PUT', headers: { Authorization: `Bearer ${PUSH}` }, body: stream, duplex: 'half',
    } as RequestInit)
    expect((await handle(req, env, NOW)).status).toBe(413)
    const long = { days: [], sessions: [{ session_date: TODAY, notes_complete: false, share_with_claude: 'x'.repeat(501) }] }
    expect((await share('PUT', '/share', long)).status).toBe(400)
    expect((await tool('get_streak')).data.current_streak_days).toBe(1)
  })

  it('backfills at most 14 days and refuses anything earlier', async () => {
    const res = await share('POST', '/share/enable')
    expect(await res.json()).toEqual({ shared_from: FROM })
    const old = { days: [{ date: '2026-11-26', mood: null, energy: null, share_with_claude: null }], sessions: [] }
    expect((await share('PUT', '/share', old)).status).toBe(400)
  })

  it('wipes everything when sharing stops, and stays off', async () => {
    await seed([entry(et(TODAY), { shareWithClaude: 'gone' })], [session(TODAY)])
    await tool('add_therapy_session', { session_date: TODAY, label: 'alex' })
    expect((await share('DELETE', '/share')).status).toBe(200)
    for (const t of ['journal_days', 'therapy_sessions', 'session_inbox', 'share_state'])
      expect(env.DB.raw.prepare(`SELECT count(*) AS n FROM ${t}`).get()).toEqual({ n: 0 })
    expect((await share('PUT', '/share', { days: [], sessions: [] })).status).toBe(409)
    expect((await tool('get_streak')).error).toBe(true)
  })

  it('lets only the app origin call it from a browser', async () => {
    const pre = (origin: string) =>
      handle(new Request('https://c.test/share', { method: 'OPTIONS', headers: { Origin: origin } }), env, NOW)
    expect((await pre('https://app.test')).headers.get('access-control-allow-origin')).toBe('https://app.test')
    expect((await pre('https://evil.test')).headers.get('access-control-allow-origin')).toBe(null)
  })
})
