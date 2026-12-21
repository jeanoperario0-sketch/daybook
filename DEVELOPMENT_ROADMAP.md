# Daybook development roadmap

Each phase ends with a status report and waits for explicit approval before the next one
starts. Phases after Phase 1 are a proposal: their scope is confirmed when each phase begins.

## Phase 1: Foundation and infrastructure (complete)

Monorepo, strict TypeScript, Vite, Tailwind CSS and shadcn/ui, design tokens, responsive
application shell with placeholder pages for all nine areas, layered packages, Capacitor
Android project, PWA manifest and service worker, platform detection and adapters, Vitest,
Testing Library and Playwright smoke tests, documentation.

## Phase 2: Database and security foundation (complete)

Encrypted SQLite on web (WASM, encrypted image) and Android (SQLCipher), versioned schema for all
areas, PIN with throttling, envelope encryption, recovery key, lock screen and auto-lock. Carried
over: running the Android instrumented tests on a device.

## Phase 3: Journal (complete)

Journal home, editor with autosave and drafts, categories, tags and favorites, full-text search with
filters, journal activity in the calendar, light and dark themes. Carried over: running the Android
instrumented tests on a device.

## Phase 4: To-Do and Groceries (complete)

Tasks with statuses, priorities, categories, due dates, repeating schedules, search and completion
history; shopping lists with categories, quantities, prices, budgets, duplication and shopping
history; tasks and lists in the calendar. Carried over: Android instrumented tests on a device.

## Phase 5: Calendar, Mood, Habits and Goals (complete)

Month, week and day views with events and every dated record from the other modules; daily mood
with observations, summaries and a trend; habits with four kinds of schedule, runs and progress;
measurable and milestone goals; dashboard panels for all four. Carried over: Android instrumented
tests on a device, reminders.

## Phase 6: Media and attachments (complete)

Photos (pick, take, validate, re-encode, thumbnails, view, remove) and voice notes (record, pause,
resume, play, rename, delete) on journal entries; encrypted files outside SQLite with metadata in
schema 5; clean-up of removed and orphaned files; an encrypted backup file with every module's data
and all attachments, restored with the recovery key. Carried over: Android instrumented tests and
a device run, reminders.

## Phase 7: Encrypted backup and restore (complete)

Backups encrypted independently of the database key (a random key per backup, sealed to the
recovery key), format 2 with a readable header (format, app and schema versions) and a manifest
with per-table counts and per-file hashes; export to a chosen location. Restore opens and checks
the whole file, rebuilds it in a scratch database (upgrading older schemas, SQLite integrity and
foreign key checks), shows what it would replace, and replaces the data in one transaction only
after every check, with storage, interruption and failure handling. Restore on a fresh
installation from the first screen. Carried over: Android instrumented tests and a device run.

## Phase 8: Full system quality assurance (complete, awaiting approval)

Unit, integration, end-to-end, offline, security, accessibility and performance testing across
every module, with the defects found fixed and a report in [QA_REPORT.md](QA_REPORT.md): axe
WCAG 2.1 AA audits in light and dark, a storage and network privacy check, auto-lock, a
3,000-entry performance run, a Content-Security-Policy, and release builds. Carried over: Android
instrumented tests and a device run.

## Phase 9: Production deployment and release (done)

Daybook 1.0.0: GitHub Pages hosting, automatic PWA updates, signed Android APK with its own icon
and splash screen, one-tap install page, Obtainium updates, CI. See
[RELEASE_REPORT.md](RELEASE_REPORT.md).

## Later (proposed)

Live dashboard summaries, export to open formats, scheduled backup reminders, store listing.
