-- Sessions Claude saw on the calendar, waiting for Anchor to pick them up. The
-- only table Claude can write to. Rows are deleted once Anchor has them, so a
-- label lives here for hours, not forever. Still no note text, ever.
CREATE TABLE session_inbox (
  session_date TEXT NOT NULL,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  added_at INTEGER NOT NULL,   -- ms epoch
  PRIMARY KEY (session_date, label)
);
