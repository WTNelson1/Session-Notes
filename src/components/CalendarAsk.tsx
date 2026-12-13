import { useState } from 'react'
import { answer, setUnsure, useUnsure, type CalendarSession } from '../inbox'
import { clearSessions } from '../share'
import { useTracks } from '../tracks'

// Only appears when a calendar session's label didn't match a track.
export default function CalendarAsk() {
  const unsure = useUnsure()
  const { known } = useTracks()
  const [busy, setBusy] = useState(false)

  async function pick(c: CalendarSession, track: string | null) {
    setBusy(true)
    await answer(c, track)
    setUnsure(unsure.filter((x) => x !== c))
    await clearSessions([c])
    setBusy(false)
  }

  return unsure.map((c) => (
    <div key={`${c.session_date} ${c.label}`} className="card">
      <p style={{ margin: '0 0 10px' }}>
        “{c.label}” on{' '}
        {new Date(c.session_date + 'T12:00:00').toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        })}{' '}
        — which track?
      </p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {known.map((t) => (
          <button key={t} className="btn-small" disabled={busy} onClick={() => pick(c, t)}>
            {t}
          </button>
        ))}
        <button className="btn-small btn-ghost" disabled={busy} onClick={() => pick(c, null)}>
          not a session
        </button>
      </div>
    </div>
  ))
}
