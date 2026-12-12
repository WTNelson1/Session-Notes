import { useState, type ReactNode } from 'react'
import { MAX_SHARE } from '../shareProjection'
import { shareOn } from '../share'

// Everything Claude's connector can see is entered through these, and wears
// the same tag, so what is shared never has to be remembered.

function SharedTag() {
  return <span className="share-tag">⇡ {shareOn() ? 'shared with claude' : 'shareable · sharing is off'}</span>
}

/** one tap, 1-5; tapping the lit one clears it */
export function ScaleRow({
  label,
  low,
  high,
  value,
  onChange,
}: {
  label: string
  low: string
  high: string
  value: number | undefined
  onChange: (v: number | undefined) => void
}) {
  return (
    <div className="scale-row" role="group" aria-label={label}>
      <span className="scale-label">{label}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={`btn-small ${value === n ? 'btn-primary' : 'btn-ghost'}`}
          aria-pressed={value === n}
          aria-label={`${label} ${n} of 5`}
          onClick={() => onChange(value === n ? undefined : n)}
        >
          {n}
        </button>
      ))}
      <span className="muted small">
        {low} → {high}
      </span>
    </div>
  )
}

/** Folded away until asked for, and never filled in from what you wrote. */
export function ShareLine({
  label,
  helper,
  value,
  onChange,
}: {
  label: string
  helper: string
  value: string
  onChange: (v: string) => void
}) {
  const [open, setOpen] = useState(!!value)
  return (
    <details className="help" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{label}</summary>
      <textarea
        aria-label={label}
        value={value}
        maxLength={MAX_SHARE}
        rows={2}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="muted small">
        {helper}
        {value.length > MAX_SHARE - 100 && ` · ${MAX_SHARE - value.length} left`}
      </p>
    </details>
  )
}

export function ShareBlock({ children }: { children: ReactNode }) {
  return (
    <div className="share-block">
      <SharedTag />
      {children}
    </div>
  )
}
