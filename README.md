# Anchor — private therapy notes

A local-first PWA for therapy: session prep you check off, session notes, between-session practices, one-tap mood check-ins, and Claude-powered insights over your own journal.

**Privacy model:** everything lives in your browser's IndexedDB. Data leaves the device only three ways:

- **Sync** — an AES-256-GCM-encrypted snapshot (key derived from your passphrase, never uploaded) is stored in a private GitHub gist so your devices stay in sync.
- **AI insights** — when *you* run an analysis, the selected notes are sent to Anthropic's Claude API using your own API key.
- **Share with Claude** (off by default) — a small [connector](connector/README.md) lets Claude see which days you journaled, mood/energy scores, session dates, whether notes are complete, and lines you write for it. While on, those fields are sent automatically after each change and are stored readable, not end-to-end encrypted. Entry text, feeling words, notes, takeaways and tracks are never sent. Claude can also add a therapy session's date from your calendar, which Anchor turns into a blank note.

## Run locally

```bash
npm ci
npm run dev
```

## Deploy (GitHub Pages)

1. Create a GitHub repository (private is fine — GitHub Pages works on private repos with a paid plan; on the free plan the *repo serving Pages* must be public, but your notes are never in the repo, only app code).
2. Push this project to it (branch `main`).
3. In the repo: **Settings → Pages → Source: GitHub Actions.**
4. The included workflow builds and deploys on every push. Your app will be at `https://<user>.github.io/<repo>/`.
   Forks deploy only the app. The connector is optional and needs a Cloudflare account: see [CLAUDE.md](CLAUDE.md), "Deploy".
5. Open that URL on each device → browser menu → **Add to Home Screen / Install**.

## First-run setup (in the app's Settings screen)

- **AI:** paste an Anthropic API key from console.anthropic.com.
- **Sync:** paste a GitHub token (classic, `gist` scope only) + choose a passphrase → Sync now. On other devices, enter the same token + passphrase + the gist ID.
- **Mood check-in:** copy the `/checkin` link into an iOS Shortcuts time-of-day automation for a friction-free daily prompt.

How it all works, and why: [CLAUDE.md](CLAUDE.md) and [docs/decisions.md](docs/decisions.md).

## Stack

Vite + React + TypeScript · Dexie (IndexedDB) · vite-plugin-pwa · @anthropic-ai/sdk (browser, streaming) · GitHub Gist API for encrypted sync.
