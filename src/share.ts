// Sends the shareable fields (see shareProjection.ts) to Anchor's Claude
// connector. Off until its address and send token are pasted in Settings. The connector keeps
// only the latest push, so clearing a line or deleting an entry clears it there.

import { db } from './db'
import { fileSessions, setUnsure, type CalendarSession } from './inbox'
import { getSetting, setSetting } from './settings'
import { buildShare } from './shareProjection'

export function shareOn(): boolean {
  return !!getSetting('shareUrl') && !!getSetting('shareToken') && !!getSetting('shareFrom')
}

/** Just the origin, so pasting a longer link still works. The address is a
 * setting because this repo is public and the address needn't be. */
function cleanUrl(input: string): string {
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    throw new Error('that address should look like https://….workers.dev')
  }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost') {
    throw new Error('the connector address must start with https://')
  }
  return u.origin
}

async function call(
  method: string,
  url: string,
  token: string,
  body?: unknown,
): Promise<Response> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error("couldn't reach the connector — are you online?")
  }
  if (res.status === 404) throw new Error("the connector didn't accept that token.")
  if (res.status === 409) throw new Error('sharing was turned off and wiped from another device.')
  if (res.status === 413) throw new Error('too much shared text to send.')
  if (!res.ok) throw new Error(`the connector refused the update (${res.status}).`)
  return res
}

/** Turning it on fixes the first shared day; the connector picks it (14 days
 * back) so a device can't widen the window. */
export async function enableShare(address: string, token: string) {
  const url = cleanUrl(address)
  const res = await call('POST', `${url}/share/enable`, token.trim())
  const { shared_from } = (await res.json()) as { shared_from: string }
  setSetting('shareUrl', url)
  setSetting('shareToken', token.trim())
  setSetting('shareFrom', shared_from)
  setSetting('shareUpdatedAt', String(Date.now()))
  await pushShare()
}

/** Wipes the connector first: if that fails, sharing stays on and says so,
 * rather than looking off while the data is still out there. */
export async function disableShare() {
  await call('DELETE', `${getSetting('shareUrl')}/share`, getSetting('shareToken'))
  setSetting('shareUrl', '')
  setSetting('shareToken', '')
  setSetting('shareFrom', '')
  setSetting('shareError', '')
  setSetting('shareLastAt', '')
  setSetting('shareUpdatedAt', String(Date.now()))
}

/** A full exchange: collect sessions Claude found on the calendar, send the
 * shareable fields, then clear what was collected. Clearing comes last so a
 * session is never in neither place. Never throws. */
export async function shareNow() {
  if (!shareOn()) return
  let filed: CalendarSession[] = []
  try {
    const res = await call('GET', `${getSetting('shareUrl')}/share/inbox`, getSetting('shareToken'))
    const { sessions } = (await res.json()) as { sessions: CalendarSession[] }
    const result = await fileSessions(sessions)
    filed = result.filed
    setUnsure(result.unsure)
  } catch {
    // offline, or sharing was turned off elsewhere — the send below says so
  }
  if ((await pushShare()) && filed.length) await clearSessions(filed)
}

/** If this fails they simply arrive again, and are recognised. */
export async function clearSessions(list: CalendarSession[]) {
  try {
    await call('DELETE', `${getSetting('shareUrl')}/share/inbox`, getSetting('shareToken'), {
      sessions: list.map((c) => ({ session_date: c.session_date, label: c.label })),
    })
  } catch {
    // next time
  }
}

/** Never throws: the outcome lands in settings for the Settings page to show. */
export async function pushShare(): Promise<boolean> {
  if (!shareOn()) return false
  try {
    const [journal, sessions] = await Promise.all([db.journal.toArray(), db.sessions.toArray()])
    await call(
      'PUT',
      `${getSetting('shareUrl')}/share`,
      getSetting('shareToken'),
      buildShare(journal, sessions, getSetting('shareFrom'), Date.now()),
    )
    setSetting('shareLastAt', String(Date.now()))
    setSetting('shareError', '')
    return true
  } catch (e) {
    setSetting('shareError', e instanceof Error ? e.message : 'sending failed')
    return false
  }
}
