import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { db, newRec, patch, softDelete } from '../db'
import { useAutosave } from '../autosave'
import FeelingsWheel from '../components/FeelingsWheel'
import FeelingChips from '../components/FeelingChips'
import { ScaleRow, ShareBlock, ShareLine } from '../components/ShareFields'

/** what an entry looks like on disk — autosave compares these */
const sig = (words: string[], text: string, mood?: number, energy?: number, share = '') =>
  [words.join('\u0000'), text, mood ?? '', energy ?? '', share].join('\u0001')

export default function JournalEntry() {
  const { id } = useParams()
  const isNew = id === 'new'
  const navigate = useNavigate()

  const [entryId, setEntryId] = useState<string | null>(isNew ? null : (id ?? null))
  const [words, setWords] = useState<string[]>([])
  const [text, setText] = useState('')
  const [mood, setMood] = useState<number>()
  const [energy, setEnergy] = useState<number>()
  const [share, setShare] = useState('')
  const [at, setAt] = useState(Date.now())
  const [loaded, setLoaded] = useState(isNew)
  const [savedFlash, setSavedFlash] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const empty = words.length === 0 && !text.trim() && !mood && !energy && !share.trim()

  // Written as you pick feelings and as you type — the wheel selection is work
  // too, and losing a paragraph to a backgrounded tab was the old failure.
  const { state: autoState, markSaved } = useAutosave({
    ready: loaded,
    signature: sig(words, text, mood, energy, share),
    // an untouched new entry stays out of the journal list
    skip: !entryId && empty,
    save,
  })

  useEffect(() => {
    if (isNew || !id) return
    void db.journal.get(id).then((e) => {
      if (e) {
        setWords(e.words)
        setText(e.text)
        setMood(e.mood)
        setEnergy(e.energy)
        setShare(e.shareWithClaude ?? '')
        setAt(e.at)
        markSaved(sig(e.words, e.text, e.mood, e.energy, e.shareWithClaude))
      }
      setLoaded(true)
    })
  }, [id, isNew, markSaved])

  function toggle(word: string) {
    setWords((w) => (w.includes(word) ? w.filter((x) => x !== word) : [...w, word]))
  }

  async function save() {
    const fields = { words, text, mood, energy, shareWithClaude: share.trim() || undefined }
    if (entryId) {
      await patch(db.journal, entryId, fields)
    } else {
      const rec = { ...newRec(), at, ...fields }
      await db.journal.add(rec)
      setEntryId(rec.id)
    }
  }

  async function saveAndFlash() {
    await save()
    setSavedFlash(true)
    setTimeout(() => setSavedFlash(false), 1500)
  }

  async function remove() {
    if (!entryId) return
    await softDelete(db.journal, entryId)
    navigate('/journal')
  }

  if (!loaded) return <p className="muted">loading…</p>

  return (
    <div>
      <div className="card">
        <h2>what are you feeling?</h2>
        <FeelingsWheel selected={words} onToggle={toggle} />
        <FeelingChips words={words} onRemove={toggle} />
      </div>

      <div className="card">
        <h2>write it out</h2>
        <textarea
          placeholder="what's going on? no structure needed — just what's true right now."
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
        />
        <ShareBlock>
          <ScaleRow label="mood" low="low" high="good" value={mood} onChange={setMood} />
          <ScaleRow label="energy" low="drained" high="full" value={energy} onChange={setEnergy} />
          <ShareLine
            label="For Claude (optional)"
            helper="Only this line is shared. Your entry stays private."
            value={share}
            onChange={setShare}
          />
        </ShareBlock>
        <div className="row-between" style={{ marginTop: 10 }}>
          <span className="row">
            <button
              className="btn-primary"
              onClick={saveAndFlash}
              disabled={empty}
            >
              {savedFlash ? 'saved ✓' : 'save'}
            </button>
            {!savedFlash && autoState !== 'idle' && (
              <span className="muted small">
                {autoState === 'saving' ? 'saving…' : 'saved as you type'}
              </span>
            )}
          </span>
          {entryId &&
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
    </div>
  )
}
