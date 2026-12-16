# Decisions

Newest first. "Will" means Will decided it or said yes to it; "Claude" means it was Claude's pick and Will hasn't objected, so it's
easier to revisit. This file is public: no names, no health or care details.

## 2026-12-16: wait for the Pages artifact before deploying

- **`deploy.yml` polls the artifacts API until the build artifact is listable** (Claude). `upload-pages-artifact` finalizes the
  artifact in blob storage before the Actions index lists it, and `deploy-pages` queries that index once; on a miss the deploy
  fails while the upload step stays green and the live site quietly keeps serving the previous build.
- **Done here even though Anchor has never hit it.** Bounty hit it twice in one day after eleven clean runs, on both v3 and v5 of
  the actions, so the version is not the variable and a clean record is not protection — Anchor runs the same pinned actions
  against the same GitHub. The step is additive and exits in about a second when the index is already warm.
- Needed `actions: read` on the `app` job.

## 2026-12-16: off the laptop

- **A push to `main` deploys the connector too** (Will). Until now only the app did, and the connector went out by hand from one laptop.
- **Connector first, then the app**, and nothing goes out if tests fail. A new app may need a route the old connector doesn't have. (Claude)
- **The connector step is off unless a repo variable turns it on.** A friend's fork would get this workflow too, and break without a Cloudflare account. (Claude)
- **The repo stays public, only because GitHub Pages on the free plan requires it.** Private would take the site down, stop updates to installed copies and end forking. Paying for GitHub or hosting the app elsewhere would change that. (Claude)
- **Migrations stay manual.** The deploy token can only change the one Worker, and reverting code doesn't undo a migration. (Claude, same as Will's other apps)
- **The connector's address stays out of the repo and its logs**, because both are public. The docs say where to find it instead. (Claude)

## 2026-12-12: sessions from the calendar

- **Claude can add a session date** (Will). Until a note exists, nothing can remind you to write it. This is the connector's only write, and it can't touch notes.
- **From the calendar, not a weekly schedule** (Will). A schedule would have been simpler and kept the connector read-only, but no session has a fixed day.
- **The label is matched to a track on the device**, then deleted from the server. If it isn't obvious, Anchor asks. (Claude; Will is fine with Claude seeing labels)
- **No future sessions, and a blank note dated today doesn't count as "last session"**, or the prep sheet would come up empty on the day. (Claude)
- **Old sessions were ticked "notes complete" once** (Will). Not automatic from then on; Claude suggested that and Will hasn't picked it up.
- **Session cards show a check or an empty box** (Will). It only shows the state; you tick it inside the note.

## 2026-12-11: the connector

- **A connector that can't see notes** (Will). Claude learns whether journaling happened, mood and energy, and lines written for it on purpose.
- **A separate small server that the app sends to.** Anchor had nothing a server could read, and giving a server the sync passphrase would have opened everything. What's never sent can't leak. (Claude)
- **Readable on Cloudflare is fine** for this short list (Will). Not for notes.
- **Quick check-ins count as journaling** (Will).
- **Every answer says when Anchor last sent anything** (Will). Otherwise Claude would nag on nights an entry just hadn't synced.
- **Track names left out** (Will). Date plus "notes complete" is enough for reminders.
- **14-day limit on the first share, and oversized sends refused** (Will).
- **Two tokens, one per direction**, and a plain 404 for anything wrong, like Helm's connector. (Claude)
- **On the personal Claude account, not work** (Will).
- **Privacy tests run before every deploy and block it.** (Claude)

## 2026-11-23

- **Prep runs oldest first, new topics at the bottom** (Will). Today's preview stays newest first. Anything already arranged kept its order.

## 2026-11-16

- **"Since last session" counts from the session's date** (Will reported the bug). A note typed up days later was hiding that week's journals from the sheet.
- **Journals on the sheet stay in your own words for now.** Claude advised against AI summaries there: a paraphrase can shift the meaning and reads as if you wrote it. Will hasn't decided on the rest.

## 2026-11-11

- **Bottom tab bar at every width** (Will). Replaces the wide-screen top tabs from August.
- **Prep and sessions get different glyphs** (Will).

## 2026-11-09

- **Arrange prep once and every screen follows** (Will): prep, the sheet and the check-off list share one order.
- **The feelings wheel was revised** (Will). Added competent, relieved, connected, stuck, dread, drained and restless. Each word now has one home, and "busy" became "pressured".

## 2026-11-03

- **Local AI model reverted** (Will). It was built while Will was still only asking. The lesson: a question is not a go-ahead. Still undecided: which devices it should cover, and whether Claude stays for the harder jobs.
- **No history of printed sheets yet.** Nearly everything on an old sheet is still in the app. Attaching a copy to the session note is the version worth building, if it's ever missed. (Claude; Will was only thinking out loud)

## 2026-11-01

- **Tracks are managed in Settings, with a starred default** (Will), and Today's jot box lets you pick one.
- **A sheet can include another track's material** (Will), as read-only background, remembered per track.

## 2026-10-28: tracks

- **Tracks, for more than one therapy at a time** (Will). Notes, topics, "last session" and AI reviews stay within a track. Journals, feelings and practices are shared, because they're about the person.
- **Tracks are plain names, not a setup step**, picked with one-tap chips (Will wanted it faster than a dropdown).
- **Feelings search opens as you type and floats over the wheel** (Will). It used to hide behind a small icon and replace the wheel.
- **Nothing personal in defaults, comments or examples**, because friends may fork this.

## 2026-10-22

- **Ask the browser to keep the data.** One Mac came back blank, most likely because Safari clears sites after 7 unused days. (Claude)
- **About-you text syncs separately from the API key** (Will wants it the same everywhere). Sharing one time stamp let a key paste erase it.
- **AI text is rendered, not shown as raw markdown** (Will), with a small component that never builds HTML from strings.

## 2026-09-07: sharing with friends

- **Friends fork it and press "Sync fork" when told something good landed.** Their data is separate anyway; a fork also means no update reaches them unless they choose it. Not given push access to each other's copies, for the same reason. (Claude's advice)

## 2026-09-01: the session sheet

- **A one-page printed sheet to bring to a session** (Will), so the agenda is set before walking in. Sections and order are Will's.
- **No AI and no upkeep**: it works even when no prep was done. (Claude)
- **Topics can be moved between "new" and "didn't get to", and reordered** (Will). The automatic split is only a guess.

## 2026-08-22

- **Everything saves as you type** (Will, after losing notes). Autosave never calls the AI.
- **Topics you let go stop being offered** everywhere (Will).
- **Brain dump** (Will): AI splits a messy paragraph into topics, which you edit before anything is saved. It keeps your words and adds nothing.
- **No main device.** The newest version of each record wins, and an empty device can't erase a full one.

## 2026-08-17

- **The shared look moved to `personal-os-kit`**, used by Helm too. Each app keeps its own colors.
- **The wordmark is the app switcher** across Will's apps. Forks don't get it.

## 2026-08-09 to 08-11: the first version

- **Local-first, no server for notes.** Sync is an encrypted blob in a private gist, so GitHub can't read it.
- **Helm's design language** in Anchor's own indigo and brass.
- **A feelings wheel and journal replaced the 1 to 5 mood tracker.**
- **AI reviews only use what's in the note**, and only run on longer ones.

Dates before 2026-08-17 come from the commit history, not from a conversation.
