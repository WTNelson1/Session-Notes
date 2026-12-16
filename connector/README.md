# Anchor's Claude connector

A Cloudflare Worker with a small D1 database that lets Claude see whether you journaled, how you're doing, and only the lines you write for it. Anchor's notes live on your devices and in an end-to-end encrypted sync blob; this server has no access to either. Anchor sends it a short list of fields (`../src/shareProjection.ts`) and it refuses anything else.

## Tools

| Tool | Returns |
| --- | --- |
| `get_journal_status(start_date?, end_date?)` | per day: `date, has_entry, mood, energy, share_with_claude` |
| `get_streak()` | `current_streak_days, last_entry_date, days_since_last_entry` |
| `get_therapy_status(since_date?)` | per session: `session_date, notes_complete, share_with_claude`; plus `waiting_for_anchor`: `session_date, label` |
| `add_therapy_session(session_date, label)` | the only write: records that a session happened |

`add_therapy_session` can add a date and a short label and nothing else: today or the last 14 days, at most 50 waiting. Anchor collects them when it opens, makes a blank note for each (or asks which track it was), and then clears them from here. It can't read, change or delete a note.

Every read also has `last_updated` (when Anchor last sent anything) and `sharing_since` (the first day it knows about). Dates are America/New_York; the default is the last 14 days and the limit is 90.

## Tokens

Two secrets, each 32+ characters and different from each other:

- `ANCHOR_MCP_TOKEN` — Claude reads, and adds session dates, with it. Accepted as a bearer header at `/mcp` or as `/mcp/<token>`, so treat that URL like a password.
- `ANCHOR_PUSH_TOKEN` — Anchor sends with it (Settings → share with claude). With it Anchor can also collect and clear waiting session dates, but not read anything else back. A push over 256 KB is refused, and each push replaces the last, so the store can't grow past one push.

## Run and deploy

Where the repo variable `DEPLOY_CONNECTOR` is `true`, a push to `main` deploys this after the tests pass. Migrations are by hand, before that push: `npm run db:remote`.

```bash
npm ci
npm test
npm run db:local && npm run dev   # needs .dev.vars, see ../.env.example
npm run deploy                    # by hand: tests, migrations, then the Worker
```

Logging is off in `wrangler.toml` and must stay off: URLs can carry the token and payloads carry shared lines.
