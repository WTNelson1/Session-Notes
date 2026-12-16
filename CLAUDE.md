# Anchor

A private, local-first app for therapy: prep topics before a session, take notes during it, name feelings in between. Will built
it for Will, who uses it daily on a Mac and an iPhone. It's built so a friend can fork it and run their own copy (none had as of Dec 16 2026). It also has a small
**MCP connector**, so Will's Claude can see *whether* journaling happened and what's still to be written up, but never the writing.

| Part | What | Where it's live |
|---|---|---|
| the app | static site, installed as a web app | https://wtnelson1.github.io/Session-Notes/ (GitHub Pages) |
| the connector, `connector/` | Cloudflare Worker `anchor-connector` + D1 database `anchor-share` | address not written here, see "The connector" |

Why each decision was made: [docs/decisions.md](docs/decisions.md). Look: [docs/anchor-design-language.md](docs/anchor-design-language.md).

## Before you change anything

- **This repo is public**, and so are its Action logs. It has to be: the app is served by GitHub Pages, which on the free plan needs a public repo.
  Making it private takes the site down. No names of therapists or people, no health or care details, no real notes, no tokens,
  and not the connector's address: not in code, comments, test data, docs or commit messages. Use made-up names ("alex").
- **A "could we…?" question is not a go-ahead.** Answer it and wait. Ask the design questions that matter before building something new.
- **Once Will has asked for a change, ship it**: when build, lint and tests are clean, push to `main` without asking again.
- **Ask before moving Will's data anywhere new**, off the device or to another service.
- **The connector must never be able to expose a note.** See its rules below before touching `connector/` or `src/shareProjection.ts`.
- **Forks may pull from `main`.** Never delete an old Dexie version block, and keep anything specific to Will out of defaults.

## Stack

Vite 8, React 19, TypeScript 6, Dexie (IndexedDB), vite-plugin-pwa, `@anthropic-ai/sdk` running in the browser, oxlint. No backend for
notes. Shared look and app switcher come from [`@personal-os/kit`](https://github.com/WTNelson1/personal-os-kit), a public repo pinned to a commit in
`package.json`. The connector uses `@modelcontextprotocol/sdk`, zod, wrangler and vitest, with its own `package.json`.

## Run and test locally

Node 22.13 or newer (CI uses 22, the laptop 26). The connector's tests use Node's built-in SQLite.

```bash
npm ci
npm ci --prefix connector
npm run dev            # http://localhost:5173, with its own empty data. Needs no settings
```

| Command | What it does |
|---|---|
| `npm run build` | typecheck and build. Must pass before a commit |
| `npm run lint` | two `only-export-components` warnings in `OutlineEditor.tsx` are expected |
| `npm test` | the connector's tests, including that no note text can leak. The app has no tests of its own: check changes in a browser |
| `node scripts/check-live.mjs app https://wtnelson1.github.io/Session-Notes/` | is the live app answering? |
| `CONNECTOR_URL=… node scripts/check-live.mjs connector` | is the live connector answering, and refusing strangers? |

To run the connector too:

```bash
cp .env.example connector/.dev.vars   # fill in two different made-up tokens (32+ characters) and ALLOWED_ORIGINS=http://localhost:5173
npm run db:local --prefix connector   # creates the local database. Run again after adding a migration
npm run dev --prefix connector        # http://localhost:8787
```

Then in the local app: Settings → share with claude → `http://localhost:8787` and your made-up push token.

To try things with data, open the dev app and use `await import('/src/db.ts')` in the browser console. Clear it afterwards.

## Deploy

**Pushing to `main` is going live**, docs included. `.github/workflows/deploy.yml` runs lint, build and tests; then deploys the connector; then the app; and
checks each one answers. If a step fails, nothing after it goes out. Watch it with `gh run watch`.

- **The connector step only runs if the repo variable `DEPLOY_CONNECTOR` is `true`.** Forks don't have it, so they deploy just the app.
- **New file in `connector/migrations/`? Run it first, by hand**: `npm run db:remote --prefix connector`, signed in with `npx wrangler login`. The Action's
  token can't touch the database. Keep migrations additive so the live version keeps working in between.
- **Connector before app**: a new app may need a new route, so the order in the workflow matters.
- **By hand**, if GitHub is down: `npm run deploy --prefix connector` (tests, migrations, Worker). The app can only go out through Pages.
- **To undo**: revert the commit and push. For the connector right now: `npx wrangler rollback` in `connector/`. Neither undoes a migration.
- Devices get a new version after **two refreshes**, or fully closing and reopening the app twice. The first one only downloads it.

## Environment variables

Values never go in the repo, in docs or in chat.

| Name | What it's for | Where the value lives |
|---|---|---|
| `ANCHOR_MCP_TOKEN` | Claude's token for the connector | Live: Worker secret, and inside the connector's URL in Will's personal Claude account. Local: `connector/.dev.vars`, made up |
| `ANCHOR_PUSH_TOKEN` | The app's token for the connector | Live: Worker secret, and in Anchor → Settings, which syncs it encrypted. Local: `connector/.dev.vars`, made up |
| `ALLOWED_ORIGINS` | Which site may call the connector from a browser | Live: `[vars]` in `connector/wrangler.toml` (not secret). Local: `connector/.dev.vars` |
| `BASE_PATH` | The folder the app is served from | Set by the Action from the repo's name. Unset locally |
| `CLOUDFLARE_API_TOKEN` | Lets the Action deploy the connector. Limited to that one Worker | GitHub repo secret. Made under Cloudflare → Manage account → Account API tokens. If deploys suddenly fail, check whether it expired |
| `CLOUDFLARE_ACCOUNT_ID` | Which account to deploy to | GitHub repo secret. Also shown by `npx wrangler whoami` |
| `CONNECTOR_URL` | The connector's address, for the check after a deploy | GitHub repo secret, because the logs are public |
| `DEPLOY_CONNECTOR` | `true` turns on the connector step | GitHub repo variable, not secret |

Secrets can't be read back. To replace one Worker secret: `npx wrangler secret put NAME --name anchor-connector`, then update the one place that uses it.

**Set in the app, not as variables**, and kept in that browser's localStorage under `anchor.…`:

| Setting | Follows you to other devices? |
|---|---|
| GitHub token (`gist` scope), sync passphrase, gist ID | **No.** Type all three on each device |
| Anthropic API key, about-you text, connector address and push token | Yes, inside the encrypted sync |

## Data model

Types: `src/db.ts`. Everything lives in IndexedDB on the device, database `anchor`. Every record has `id`, `createdAt`, `updatedAt` and maybe `deleted`.

| Table | Holds |
|---|---|
| `prepItems` | topics to bring up. Sub-items have a `parentId`. `track`, `bucket` (optional group), `done`, `letGoAt` ("the moment passed"), `queuePos` (order) |
| `sessions` | one note per session: `date`, `track`, `notes` (an outline), `takeaways`, AI `summary` and `review`, `notesComplete`, `shareWithClaude` |
| `journal` | feelings from the wheel (`words`), `text`, optional `mood` and `energy` (1 to 5), `shareWithClaude`. Quick check-ins are entries with no text |
| `tracks` | which therapy something belongs to. The id is the name; `defaultAt` marks the starred one |
| `practices`, `practiceLogs` | things to do between sessions, and the days they were done |
| `insights` | saved AI answers |
| `moods` | old mood check-ins. Not shown any more, kept so old synced data survives |

- **Sync** (`src/sync.ts`): all tables as one AES-256-GCM blob in a private GitHub gist, key derived from the passphrase. Runs on open and 4 seconds after any edit.
  Merge is by record: newest `updatedAt` wins, whole record. A missing record never deletes anything.
- **Never hard-delete.** Use `softDelete`, or another device brings it back.
- **A migration or anything automatic must not set `updatedAt` to now**: it would beat a real edit made on another device. See `markOldNotesDone` and `src/inbox.ts`.
- **Settings sync field by field**, each with its own time stamp. Sharing one stamp once wiped the about-you text everywhere.

## The connector

Claude connects to it as a custom connector named Anchor, on Will's **personal** account. Details: [connector/README.md](connector/README.md).

- **Address**: not in this public repo. It's `https://anchor-connector.<account>.workers.dev`; the full one is in Cloudflare → Workers → `anchor-connector`. Claude's URL is that plus
  `/mcp/<ANCHOR_MCP_TOKEN>`, so treat the whole URL like a password.
- **Auth**: two tokens, 32+ characters and different. `ANCHOR_MCP_TOKEN` (bearer header, or last part of the URL) opens `/mcp`. `ANCHOR_PUSH_TOKEN` (header only) opens
  `/share` and `/share/inbox`. Neither opens the other. Anything wrong gets a plain 404.
- **Tools**: `get_journal_status`, `get_streak`, `get_therapy_status`, and one write, `add_therapy_session` (a date and a short label).
- **How data gets there**: the server never sees notes. When sharing is on, the app sends the fields in `src/shareProjection.ts` after each change, replacing what was there. Turning it off wipes them.
- **Sessions from the calendar**: Will's Claude checks the calendar on a schedule and calls `add_therapy_session`. Next time the app opens, `src/inbox.ts` makes a blank note, or asks which track it was.
  Ids are `cal-<date>-<label>`, so repeats do nothing and deleted ones stay deleted.

| D1 table | Holds |
|---|---|
| `share_state` | one row while sharing is on: first day shared, time of last update |
| `journal_days` | a row per day journaled: mood, energy, the line written for Claude |
| `therapy_sessions` | date, notes complete or not, the line written for Claude |
| `session_inbox` | sessions waiting for the app to collect: date and label |

**Rules, from Will:**
- Never expose note or journal bodies, titles, tags, feeling words, takeaways, summaries or tracks. Build every response from named columns, never `select *`.
- Never pre-fill a "for claude" line from anything written. Mark those fields clearly as shared.
- No logging, and leave `observability` off: URLs carry the token and payloads carry shared lines.
- Claude can add a session date and nothing else. No way to read, edit or delete notes. No further write tools unless Will asks.
- Every read returns `last_updated`, so Claude doesn't nag about an entry that just hasn't synced.
- First share reaches back 14 days at most. Pushes over 256 KB are refused.

## Where things live

- `src/pages/`: Today, Journal, Prep (with ✦ brain dump), OneSheet (the printed sheet), Sessions, SessionDetail, Practices, Insights, Settings, Checkin (a direct link for phone reminders)
- `src/ai.ts`: every Claude call. `src/autosave.ts`: saving as you type. `src/order.ts`: the one prep order every screen uses. `src/tracks.ts`: the track list and default
- `src/feelings.ts`: the wheel's words. Each word has one home. `src/components/FeelingsWheel.tsx` draws it
- `src/share.ts`: talks to the connector. `src/shareProjection.ts`: the only list of what may be sent. Keep it free of runtime imports, because the connector's tests run it
- `docs/`: the design language. `scripts/check-live.mjs`: the check after a deploy

## Conventions

- **The look is Helm's** (Will's task app), in Anchor's own "harbor at night" palette, indigo and brass. Mono micro-labels, hairlines, glyphs instead of icons, lowercase text.
  No modals or toasts: things expand in place, and destructive buttons take two taps. Bottom tab bar at every width.
- **Notes go to the Claude API only when Will taps something** (save or open a session note, run an insight, ✦ buttons). Never silently. Autosave never calls it.
  The one exception is the connector's short list above. Keep the Settings text honest about both.
- **AI never rewrites what was written.** Summaries and reviews sit beside the note.
- **About-you text goes into every prompt.** Prompts say "you" and never guess pronouns.
- **Never lose typing.** Any field worth more than a line autosaves or keeps a draft.
- **Order**: prep and the printed sheet run oldest first, new topics at the bottom. Today's preview is newest first.
- **The printed sheet needs no upkeep**: built from what's there, no AI, nothing stored.

## Gotchas and dead ends

- **Every browser has its own Anchor.** The installed app, Safari and Chrome on one Mac share nothing. An empty Anchor usually means the wrong window.
- **Safari can wipe a site unused for 7 days**, settings included. The gist is the durable copy. The app asks for persistent storage, but Safari may say no.
- **On a new device, paste the gist ID before the first sync.** Without it, the device quietly starts a second gist and the two never meet.
- **The passphrase must match exactly.** It is the encryption key and can't be recovered.
- **"Last session" on the sheet** comes from the session's date, not when the note was typed, and ignores a blank note dated today. Future-dated notes still count as "last".
- **Password fields let go of focus when the window hides.** Otherwise macOS Secure Input stays on and breaks other apps' keyboard shortcuts.
- **Coming back online doesn't trigger a sync.** The next edit, ↻ or reopening does. The fonts aren't cached for offline use either.
- **In some browsers the app switcher opens a tab** instead of the installed app. That's the browser keeping its own links, not a bug here.
- **Wrangler's `compatibility_date` can't be newer than the local runtime**, or `npm run dev` in `connector/` won't start.
- **A Pages deploy once failed for no reason of ours** (GitHub lost the build). Re-running it worked.
- **Local AI model**: built and reverted on Nov 3 2026, because it was built before Will said yes. Kept in history at `5603b42`.

- **The Pages deploy can fail at random with `No artifacts named "github-pages" were found`.** `upload-pages-artifact` finalizes the artifact before the Actions index lists it, and `deploy-pages` asks the index once. The upload step is green when this happens and the live site just stays on the old version, so it reads as a broken build and isn't. The "Wait for the artifact to be listable" step in `deploy.yml` polls until it appears — don't remove it. Bumping the action versions does not help; Bounty saw it on both v3 and v5.

## Open ideas, none agreed

Sync on reconnect and offline fonts. Journals on the sheet: cut at a sentence, leave an entry off, choose which tracks show them. Counting a session as done once it has notes.
Keeping a copy of each printed sheet. The local AI model.
