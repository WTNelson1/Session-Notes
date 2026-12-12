# Anchor's Claude connector

A Cloudflare Worker with a small D1 database that lets Claude see whether you journaled, how you're doing, and only the lines you write for it. Anchor's notes live on your devices and in an end-to-end encrypted sync blob; this server has no access to either. Anchor sends it a short list of fields (`../src/shareProjection.ts`) and it refuses anything else.

## Tools (read-only)

| Tool | Returns |
| --- | --- |
| `get_journal_status(start_date?, end_date?)` | per day: `date, has_entry, mood, energy, share_with_claude` |
| `get_streak()` | `current_streak_days, last_entry_date, days_since_last_entry` |
| `get_therapy_status(since_date?)` | per session: `session_date, notes_complete, share_with_claude` |

Every response also has `last_updated` (when Anchor last sent anything) and `sharing_since` (the first day it knows about). Dates are America/New_York; the default is the last 14 days and the limit is 90.

## Tokens

Two secrets, each 32+ characters and different from each other:

- `ANCHOR_MCP_TOKEN` — Claude reads with it. Accepted as a bearer header at `/mcp` or as `/mcp/<token>`, so treat that URL like a password.
- `ANCHOR_PUSH_TOKEN` — Anchor sends with it (Settings → share with claude). It cannot read. A push over 256 KB is refused, and each push replaces the last, so the store can't grow past one push.

## Run and deploy

```bash
npm install
npm test
npm run deploy
```

`npm run deploy` applies migrations, then ships the Worker. For local work put both tokens and `ALLOWED_ORIGINS` in `.dev.vars`, then `npm run dev`.

Logging is off in `wrangler.toml` and must stay off: URLs can carry the token and payloads carry shared lines.
