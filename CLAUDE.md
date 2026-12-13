# Anchor — private therapy-notes PWA

Local-first PWA: session prep (bucketed topics with sub-items, "let go" state), outline-style session notes with AI ✦ summaries and five-section reviews, feelings-wheel journal (Roberts wheel, mind-map drill-in, instant search), practices tracker, and Claude-powered insights.

## Stack
Vite + React + TypeScript · Dexie (IndexedDB) · vite-plugin-pwa · `@anthropic-ai/sdk` in-browser (Opus 5 with Opus 4.8 server-side fallback) · encrypted sync to a private GitHub gist (AES-256-GCM, passphrase-derived key).

## Where things live
- `src/db.ts` — schema (soft deletes via `deleted` tombstones; every record has `updatedAt` for LWW merge)
- `src/sync.ts` — gist sync + auto-sync hooks; API key & about-me ride inside the encrypted blob
- `src/ai.ts` — all Claude calls: insights (streamed), session summary, session review; `aboutBlock()` appends the user's context to every system prompt
- `src/feelings.ts` — the wheel taxonomy + flat search index
- `src/components/FeelingsWheel.tsx` — family wheel → mind-map nodes → ⌕ search
- `src/pages/*` — Today (quick-action hub), Journal, Prep (incl. ✦ brain dump), OneSheet (printable session sheet for the therapist; print CSS in index.css), Sessions, Practices, Insights, Settings, Checkin
- `src/shareProjection.ts` — the allowlist of what Claude's connector may see (pure, no runtime imports); `src/share.ts` sends it
- `connector/` — the connector itself: Cloudflare Worker + D1, three read tools and one add-only tool (see its README)
- `src/inbox.ts` — turns calendar sessions Claude added into blank notes; ids are `cal-<date>-<label>` so repeats and deletions stick
- `docs/` — Helm design language + floating-matrix background briefs (the visual system this app follows)

## Conventions
- **Design language is Helm** (see `docs/helm-design-language.md`); Anchor's palette is "harbor at night" (indigo + brass) — deliberately distinct from Helm's green/mint. Mono micro-labels, hairlines, glyphs not icons, lowercase microcopy, inline 2-step confirms, no modals/toasts.
- Notes go to the Claude API only on explicit user actions (run insight, save/open a session note, tap a summarize button) — never silently in the background. Keep it that way and keep the Settings copy honest about it.
- The one exception is **share with Claude**: once the user turns it on, the fields in `shareProjection.ts` (journal days, mood, energy, session dates, notes-complete, and lines typed under "for claude") are sent automatically after each change. Never add a body, title, feeling word, takeaway, summary or track to it, never pre-fill a "for claude" line from anything written, and never add logging to `connector/`. Claude's only write is `add_therapy_session` (a date and a label); never give it a way to read, edit or delete notes.
- AI features layer *derived* views (summary, review) on top of human-authored source; never let AI rewrite the source note.
- User's about-me context (Settings) is appended to every AI system prompt; prompts must address the user as "you" and never guess pronouns.

## Dev / deploy
- `npm run dev` (port 5173) · `npm run build` must pass before commit
- `npm test --prefix connector` runs the privacy tests (the Pages workflow runs them too, so a leak blocks the deploy) · `npm run deploy --prefix connector` ships the connector; it does not deploy on push
- Push to `main` deploys via GitHub Actions to https://wtnelson1.github.io/Session-Notes/ (Pages source = GitHub Actions; workflow sets `BASE_PATH`)
- Verify deploys: `gh run list --limit 1`
