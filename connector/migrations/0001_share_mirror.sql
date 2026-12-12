-- The only Anchor data that exists outside the user's devices in readable form.
-- There is no column here for a note body, title, feeling word or track, and
-- there must never be one: what cannot be stored cannot leak.

-- One row while sharing is on; no row means sharing is off.
CREATE TABLE share_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  shared_from TEXT NOT NULL,   -- YYYY-MM-DD, nothing earlier is accepted
  last_updated INTEGER         -- ms epoch of the last accepted push
);

-- A row means "journaled that day" (America/New_York).
CREATE TABLE journal_days (
  date TEXT PRIMARY KEY,
  mood INTEGER CHECK (mood BETWEEN 1 AND 5),
  energy INTEGER CHECK (energy BETWEEN 1 AND 5),
  share_with_claude TEXT CHECK (length(share_with_claude) <= 5000)
);

CREATE TABLE therapy_sessions (
  id INTEGER PRIMARY KEY,
  session_date TEXT NOT NULL,
  notes_complete INTEGER NOT NULL DEFAULT 0 CHECK (notes_complete IN (0, 1)),
  share_with_claude TEXT CHECK (length(share_with_claude) <= 500)
);
CREATE INDEX therapy_sessions_date ON therapy_sessions (session_date);
