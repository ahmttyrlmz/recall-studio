# Recall Studio

A little, remembered. A mobile-first flashcard application with real local persistence, a transparent spaced-review scheduler, and portable library backups.

**Live app:** https://ahmttyrlmz.github.io/apps/recall/  
**Portfolio:** https://ahmttyrlmz.github.io/projects.html

**Source repository:** https://github.com/ahmttyrlmz/recall-studio

## What works

- Create, rename, color, and delete decks; create, edit, move, search, and delete cards.
- Review cards due now. Reveal an answer, then choose Again, Hard, Good, or Easy. The next scheduled interval is shown before a rating is chosen.
- Track actual review history, seven-day activity, a daily goal, a local-calendar streak, and due-card counts.
- Save changes in IndexedDB transactions. Concurrent tabs read the latest stored snapshot before writing; stale card/deck edits, review ratings, deletions, and backup replacements are rejected instead of silently overwriting a newer change.
- Export and validate versioned JSON backups. Merge is idempotent by identifier; existing cards, their schedules, and their review history win on conflicts. Replace requires a separate confirmation.
- Work offline after the app shell has been cached during an online visit. Install to a supported device's home screen through its browser.
- Try an explicitly labeled six-card sample deck. The sample deck can be edited or removed like any other.

There is no account, tracking script, analytics service, external runtime dependency, or remote database. There are no paid tiers or artificial feature unlocks. Text is rendered as text, including imported content.

## Run locally

Serve this directory using any static HTTP server, for example:

```sh
python -m http.server 8000
```

Open `http://localhost:8000`. Service workers require a secure context: localhost during development or HTTPS in production. Do not open `index.html` through a `file:` URL.

## Test

Node.js 22 or newer is used by CI. No package installation is needed.

```sh
npm test
npm run check
```

The core tests cover schedule transitions and bounds, ten-minute retries, exact due-time boundaries, stale reviews, deletion after cards move between decks, Unicode backup round-trips, invalid dates and references, duplicate identifiers, import conflicts, and real-history statistics. The portfolio repository additionally runs browser interactions against the hosted copy.

## Architecture

| File | Responsibility |
| --- | --- |
| `core.mjs` | Immutable domain operations, validation, schedules, due queues, statistics, backup format |
| `storage.mjs` | IndexedDB initialization and atomic read-modify-write transactions |
| `offline.mjs` | App-scoped service-worker lifecycle and an accessible offline-readiness status, separate from library save status |
| `app.mjs` | DOM rendering, keyboard interaction, dialogs, review sessions, install handling |
| `style.css` | Mobile-first responsive UI, focus indicators, reduced-motion handling |
| `sw.js` | Consistent app-shell version scoped to this directory; removes only this app and scope's old cache names |
| `manifest.webmanifest` | Standalone display and app installation metadata |
| `icons/` | Authored app mark rendered at 180, 192, and 512 pixels, with a separate safe-area maskable icon |

All runtime assets are relative. The directory can be deployed at a repository root or copied to `/apps/recall/` without rewriting its internal paths. Outbound portfolio/source links are explicit.

## Scheduling rules

This is an **SM-2-inspired educational scheduler**, not an implementation certified by SuperMemo and not a claim about guaranteed retention. It uses an ease factor initially set to 2.5, constrained to 1.3–3.5.

| Rating | Rule |
| --- | --- |
| Again | Retry in 10 minutes; reset the successful run; reduce ease by 0.2; increment lapses. |
| Hard | At least 1 day, otherwise previous interval × 1.2 rounded to a day; reduce ease by 0.15. |
| Good | First successful review: 1 day. Second: at least 6 days. Later: previous interval × ease, rounded. |
| Easy | First successful review: 4 days. Later: at least 6 days or previous interval × ease × 1.3; increase ease by 0.15. |

Intervals are capped at 3,650 days to keep dates and imported schedules bounded. Due times advance by exact 24-hour durations, while activity and streak display use the device's local calendar. Returning to Today or starting a new session refreshes the due queue. Card edits preserve the review schedule; deleting cards removes their associated history.

The underlying scheduling idea is described in [SuperMemo's SM-2 documentation](https://www.super-memory.com/english/ol/sm2.htm). Browser implementation references: [MDN on installable PWAs](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable), [offline operation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation), and [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API).

## Backup and privacy boundaries

Your library belongs to the current browser profile and origin. Clearing website data, browser eviction, switching profiles, or uninstalling a browser can remove it. **Export backups** when changing devices or before clearing data. Backups are ordinary unencrypted JSON; store them with the same care as their contents.

Exports read a fresh committed snapshot from IndexedDB, including changes made by another tab. If the saved library cannot be loaded, export is blocked; preview/sample fallback content is never presented as a successful backup of unreadable saved data.

Import checks the full file before any write. It rejects invalid dates, broken references, duplicate identifiers, unsupported schema versions, and invalid counters. Arbitrary extra fields are dropped. A 10 MB import-file limit prevents accidental oversized input from freezing the browser; regular app usage has no record-count paywall. Storage itself is bounded by the browser's available quota. No cloud synchronization, collaborative editing, push reminders, encryption, or native Android/iOS package is claimed.

The offline cache covers app screens and assets, not outbound GitHub/portfolio links. Keep the first online visit open until the separate status reads **Offline ready on this device**. The **Saved on device** label refers to library storage, not offline app setup. A failed installation or unfinished setup is reported without claiming offline availability; a later successful activation updates the status. A waiting update asks you to close all Recall Studio tabs and reopen, preserving the current complete shell until the new one activates. Installation support and menu wording differ between browsers; version the cache whenever shell assets change.

The focused `offline.test.mjs` checks first installation, cache-install failure, unsupported contexts, delayed activation, waiting updates, and rejection of an unrelated broader service-worker scope. It uses lifecycle mocks and does not claim to replace physical-device browser testing.

## License and provenance

MIT © 2026 Ahmet Yorulmaz. Built with AI assistance. See `LICENSE` and `NOTICE.txt`; preserving attribution is compatible with the repository's reuse permissions.
