import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, alive, newRec, patch, softDelete, stillOpen, todayStr, trackOf, type PrepItem } from '../db'
import OutlineEditor, {
  parseOutline,
  serializeOutline,
  type OutlineLine,
} from '../components/OutlineEditor'
import { summarizeSession, reviewSession, textHash, REVIEW_MIN_CHARS } from '../ai'
import { getSetting } from '../settings'
import { useAutosave } from '../autosave'
import Markdown from '../components/Markdown'
import TrackSelect from '../components/TrackSelect'
import { ShareBlock, ShareLine } from '../components/ShareFields'
import { useTracks } from '../tracks'
import { blankFor } from '../inbox'
import { byRank } from '../order'

/** what a note looks like on disk — autosave compares these, not object identity */
const sig = (
  date: string,
  notes: string,
  takeaways: string,
  track: string,
  share = '',
  complete = false,
) => [date, notes, takeaways, track, share, complete].join('\u0000')

export default function SessionDetail() {
  const { id } = useParams()
  const isNew = id === 'new'
  const navigate = useNavigate()

  const [sessionId, setSessionId] = useState<string | null>(isNew ? null : (id ?? null))
  const [date, setDate] = useState(todayStr())
  // A new note starts in the default room (Settings → tracks); an existing
  // one loads its own, which pins it.
  const tracks = useTracks()
  const [pickedTrack, setTrack] = useState<string | null>(null)
  const track = pickedTrack ?? tracks.defaultTrack
  const [outline, setOutline] = useState<OutlineLine[]>(() => parseOutline(''))
  const [takeaways, setTakeaways] = useState('')
  const [share, setShare] = useState('')
  const [complete, setComplete] = useState(false)
  const [practiceText, setPracticeText] = useState('')
  const [loaded, setLoaded] = useState(isNew)
  const [savedFlash, setSavedFlash] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [summary, setSummary] = useState('')
  const [review, setReview] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const reviewInFlight = useRef(false)

  useEffect(() => {
    if (isNew || !id) return
    void db.sessions.get(id).then((s) => {
      if (s) {
        setDate(s.date)
        setTrack(trackOf(s))
        setOutline(parseOutline(s.notes))
        setTakeaways(s.takeaways)
        setShare(s.shareWithClaude ?? '')
        setComplete(!!s.notesComplete)
        setSummary(s.summary ?? '')
        setReview(s.review ?? '')
        // what is already on disk, round-tripped the way autosave will write it,
        // so merely opening a note never schedules a pointless rewrite
        markSaved(
          sig(
            s.date,
            serializeOutline(parseOutline(s.notes)),
            s.takeaways,
            trackOf(s),
            s.shareWithClaude,
            s.notesComplete,
          ),
        )
        // reviews auto-run for substantial notes and cache by content hash
        void maybeReview(s.id)
      }
      setLoaded(true)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew])

  const prepItems = useLiveQuery(async () => (await db.prepItems.toArray()).filter(alive))
  const knownTracks = tracks.known
  const openTops = (prepItems ?? [])
    .filter((p) => !p.parentId && stillOpen(p) && trackOf(p) === track)
    .sort(byRank)
  const childrenOf = (pid: string) =>
    (prepItems ?? []).filter((p) => p.parentId === pid).sort((a, b) => a.createdAt - b.createdAt)

  const sessionPractices = useLiveQuery(
    async () =>
      sessionId
        ? (await db.practices.toArray()).filter(alive).filter((p) => p.sourceSessionId === sessionId)
        : [],
    [sessionId],
  )

  async function save(): Promise<string> {
    const notes = serializeOutline(outline)
    const fields = {
      date,
      track,
      notes,
      takeaways,
      shareWithClaude: share.trim() || undefined,
      notesComplete: complete,
    }
    if (sessionId) {
      await patch(db.sessions, sessionId, fields)
      return sessionId
    }
    const waiting = await blankFor(date, track)
    if (waiting) {
      await patch(db.sessions, waiting.id, fields)
      setSessionId(waiting.id)
      return waiting.id
    }
    const rec = { ...newRec(), ...fields }
    await db.sessions.add(rec)
    setSessionId(rec.id)
    return rec.id
  }

  async function saveAndFlash() {
    const sid = await save()
    setSavedFlash(true)
    setTimeout(() => setSavedFlash(false), 1500)
    void maybeSummarize(sid)
    void maybeReview(sid)
  }

  // The note is written to the local db as you type. This deliberately does not
  // call Claude — the ✦ summary and review stay behind the save button, so notes
  // still only leave the device on an explicit action.
  const notes = serializeOutline(outline)
  const { state: autoState, markSaved } = useAutosave({
    ready: loaded,
    signature: sig(date, notes, takeaways, track, share, complete),
    // opening the page must not conjure an empty session into the list
    skip: !sessionId && !notes.trim() && !takeaways.trim() && !share.trim() && !complete,
    save,
  })

  /** background: five-section review, only for substantial notes, cached by hash */
  async function maybeReview(sid: string) {
    const apiKey = getSetting('apiKey')
    if (!apiKey || reviewInFlight.current) return
    const s = await db.sessions.get(sid)
    if (!s || s.notes.trim().length < REVIEW_MIN_CHARS) return
    const hash = textHash('r|' + s.notes + '|' + s.takeaways)
    if (s.reviewHash === hash && s.review) return
    reviewInFlight.current = true
    setReviewing(true)
    try {
      const history = (await db.sessions.toArray())
        .filter(alive)
        // continuity only means something inside the same room — grounding a
        // review in another track's notes would mislead it
        .filter((h) => trackOf(h) === trackOf(s))
        .filter((h) => h.id !== sid && h.notes.trim() && h.date <= s.date)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 3)
      const result = await reviewSession(apiKey, s, history)
      if (result) {
        await patch(db.sessions, sid, { review: result, reviewHash: hash })
        setReview(result)
      }
    } catch {
      // offline / declined — the page simply shows no review yet
    } finally {
      reviewInFlight.current = false
      setReviewing(false)
    }
  }

  /** background: distill the note into the ✦ list preview (skips if unchanged) */
  async function maybeSummarize(sid: string) {
    const apiKey = getSetting('apiKey')
    const notes = serializeOutline(outline)
    if (!apiKey || !notes.trim()) return
    const hash = textHash(notes + '|' + takeaways)
    const existing = await db.sessions.get(sid)
    if (existing?.summaryHash === hash && existing.summary) return
    setSummarizing(true)
    try {
      const fresh = await summarizeSession(apiKey, notes, takeaways)
      if (fresh) {
        await patch(db.sessions, sid, { summary: fresh, summaryHash: hash })
        setSummary(fresh)
      }
    } catch {
      // offline / declined — the list falls back to the raw note preview
    } finally {
      setSummarizing(false)
    }
  }

  async function markCovered(item: PrepItem, cascade: boolean) {
    await patch(db.prepItems, item.id, { done: 1, doneAt: Date.now() })
    if (cascade) {
      for (const child of childrenOf(item.id).filter((c) => !c.done)) {
        await patch(db.prepItems, child.id, { done: 1, doneAt: Date.now() })
      }
    }
  }

  async function addPractice() {
    const t = practiceText.trim()
    if (!t) return
    const sid = await save()
    await db.practices.add({ ...newRec(), title: t, note: '', active: 1, sourceSessionId: sid })
    setPracticeText('')
  }

  async function remove() {
    if (!sessionId) return
    await softDelete(db.sessions, sessionId)
    navigate('/sessions')
  }

  if (!loaded) return <p className="muted">Loading…</p>

  return (
    <div>
      <div className="card">
        {summary && <p className="session-summary">✦ {summary}</p>}
        <div className="row session-meta">
          <label className="field" style={{ flex: 1 }}>
            <span className="label-text">Session date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span className="label-text">Track</span>
            <TrackSelect value={track} tracks={knownTracks} onChange={setTrack} />
          </label>
        </div>
        <div className="field">
          <span className="label-text">
            What came up <span className="hint">(Tab / ⇥ to nest bullets)</span>
          </span>
          <OutlineEditor
            lines={outline}
            onChange={setOutline}
            placeholder="What you talked about, what your therapist said, how it felt…"
          />
        </div>
        <label className="field">
          <span className="label-text">Key takeaways</span>
          <textarea
            placeholder="The one or two things you want to remember"
            value={takeaways}
            onChange={(e) => setTakeaways(e.target.value)}
            rows={3}
          />
        </label>
        <ShareBlock>
          <label className="check-item">
            <input
              type="checkbox"
              checked={complete}
              onChange={(e) => setComplete(e.target.checked)}
            />
            <span className="text">notes complete</span>
          </label>
          <ShareLine
            label="Takeaways to work on (for Claude, optional)"
            helper="Only this line is shared. Your notes and key takeaways stay private."
            value={share}
            onChange={setShare}
          />
        </ShareBlock>
        <div className="row-between">
          <span className="row">
            <button className="btn-primary" onClick={saveAndFlash}>
              {savedFlash ? 'saved ✓' : 'save'}
            </button>
            {!savedFlash && autoState !== 'idle' && (
              <span className="muted small">
                {autoState === 'saving' ? 'saving…' : 'saved as you type'}
              </span>
            )}
            {summarizing && (
              <span className="muted small" style={{ color: 'var(--accent)' }}>
                ✦ summarizing…
              </span>
            )}
          </span>
          {sessionId &&
            (confirmingDelete ? (
              <span className="row">
                <button className="btn-danger btn-small" onClick={remove}>
                  sure?
                </button>
                <button className="btn-small btn-ghost" onClick={() => setConfirmingDelete(false)}>
                  ×
                </button>
              </span>
            ) : (
              <button
                className="btn-small btn-ghost danger-hover"
                onClick={() => setConfirmingDelete(true)}
              >
                delete
              </button>
            ))}
        </div>
      </div>

      {(review || reviewing) && (
        <div className="card">
          <div className="row-between">
            <h2 style={{ marginBottom: 0 }}>✦ session review</h2>
            {reviewing && (
              <span className="muted small" style={{ color: 'var(--accent)' }}>
                ✦ updating…
              </span>
            )}
          </div>
          {review && (
            <div className="insight-output" style={{ marginTop: 10 }}>
              <Markdown text={review} />
            </div>
          )}
        </div>
      )}

      {openTops.length > 0 && (
        <div className="card">
          <h2>Prep topics — check off what you covered</h2>
          {[undefined, ...[...new Set(openTops.map((p) => p.bucket).filter(Boolean))].sort()].map(
            (bucket) => {
              const group = openTops.filter((p) => p.bucket === bucket)
              if (group.length === 0) return null
              return (
                <div key={bucket ?? '·inbox'}>
                  {bucket && <p className="bucket-header">⌗ {bucket}</p>}
                  {group.map((p) => (
                    <div key={p.id} className="topic-group">
                      <label className="check-item">
                        <input
                          type="checkbox"
                          checked={false}
                          onChange={() => markCovered(p, true)}
                        />
                        <span className="text">{p.text}</span>
                      </label>
                      {childrenOf(p.id).map((c) => (
                        <label
                          key={c.id}
                          className={`check-item sub-item ${c.done ? 'done' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={!!c.done}
                            onChange={() =>
                              c.done
                                ? patch(db.prepItems, c.id, { done: 0, doneAt: undefined })
                                : markCovered(c, false)
                            }
                          />
                          <span className="text">{c.text}</span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              )
            },
          )}
        </div>
      )}

      <div className="card">
        <h2>Homework / practices from this session</h2>
        {sessionPractices?.map((p) => (
          <div key={p.id} className="check-item">
            <span className="text">🌱 {p.title}</span>
          </div>
        ))}
        <form
          className="row"
          style={{ marginTop: 8 }}
          onSubmit={(e) => {
            e.preventDefault()
            void addPractice()
          }}
        >
          <input
            type="text"
            placeholder="e.g. 5-minute breathing before bed"
            value={practiceText}
            onChange={(e) => setPracticeText(e.target.value)}
          />
          <button type="submit">Add</button>
        </form>
        <p className="muted small" style={{ marginBottom: 0 }}>
          added practices appear on today for daily tracking.
        </p>
      </div>
    </div>
  )
}
