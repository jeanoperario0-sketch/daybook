# Changelog

All notable changes to Daybook are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.1.0] - 2026-12-21

### Added

- Automatic backups on Android: the person chooses a folder in shared storage once (Storage
  Access Framework, persisted permission to that folder only). Daybook saves the usual encrypted
  backup there 30 seconds after changes stop, at most every five minutes and only while
  unlocked, catches up after the next unlock, and keeps the newest three
  (`daybook-auto-YYYY-MM-DD-HHMMSS.daybook`). The files survive uninstalling the app.
  Settings shows the folder, the newest backup and any problem, with Back up now, Change folder
  and Turn off.
- Celebrations: ink ticks that draw themselves and a pen stroke through finished tasks, grocery
  items and habits; a short vibration on Android (`VIBRATE` permission); a stamped notice when
  a habit run reaches 7, 30, 100 or 365 (4, 12, 26 or 52 weeks); line drawings on empty pages;
  "On this day" on the dashboard with entries from the same date in earlier years. One
  Celebrations switch in Settings turns the movement and vibration off; reduced motion is
  always respected.

## [1.0.0] - 2026-12-21

First public release: the web app on GitHub Pages and a signed Android APK. Everything below
went into it. Release notes for people using Daybook: [RELEASE_NOTES.md](RELEASE_NOTES.md).

### Added

- Phase 9 release: version 1.0.0 (build 10000) shared by the web app and Android; an About
  section in Settings with version, build, data format and how Daybook is running; a notice
  when a new web version is waiting, with **Install now**; web updates install automatically
  as soon as Daybook locks; GitHub Pages hosting under
  `/daybook/` with a fallback page for deep links; an install page (`/daybook/install/`) with a
  one-tap Android download, an "Add to Obtainium" link for automatic updates and a QR code for
  computers; GitHub Actions for checks and deployment.
- Android: permanent application id `io.github.jeanoperario0_sketch.daybook`, release
  signing (APK Signature Scheme v2 and v3) from a keystore kept outside the repository, the
  Daybook icon as an adaptive and themed icon, a bookcloth launch screen, and a separate
  `.debug` id for debug builds.

- Phase 8 quality assurance: [QA_REPORT.md](QA_REPORT.md); edge-case unit tests for core rules
  and authentication; integration and screen tests for To-Do and Groceries; end-to-end
  accessibility (axe, WCAG 2.1 AA, light and dark), privacy (storage, network, console) and
  auto-lock tests; a large-diary performance fixture and browser timing test.
- A Content-Security-Policy on built pages; the Android build also allows Capacitor's inline
  bridge script. The pre-paint theme script moved to `public/theme-boot.js`.
- Phase 7 backup format 2: a random key per backup, sealed to the recovery key and independent of
  the database key; a readable header with format, app and schema versions; a manifest with rows
  per table and each file's size and SHA-256; one record per table. Saved through a "Save as"
  dialog where the browser has one.
- Phase 7 restore: the whole file is opened and checked, rebuilt in a scratch database (older
  schemas upgraded, SQLite integrity and foreign key checks), compared with this Daybook (counts
  and records changed since the backup), and applied in one transaction only after every check.
  Free space is checked first; a full device, a failed write or an interrupted restore leave the
  existing data unchanged. "Back up this Daybook first" before replacing.
- Restore from a backup on a fresh installation, from the first screen, keeping the same recovery
  key.
- Settings asks installations from before this version for the recovery key once to turn on
  backups.

- Phase 6 photos: add several photos from a file picker, take a photo (Android camera, a live
  camera in the browser), prints on the journal entry, a full-screen viewer with previous and
  next, remove with Undo. Files are checked by content (SVG, HTML and other types refused),
  limited to 40 MB and 80 megapixels, re-encoded to at most 2560 px without metadata, with a
  thumbnail.
- Phase 6 voice notes: record, pause and resume, stop and save or discard, stopping at 60 minutes
  and saving when Daybook locks; play, position, rename and delete with Undo.
- Encrypted attachment storage: AES-256-GCM files under random ids, in IndexedDB on the web and in
  private app storage on Android (new `DaybookFiles` plugin); metadata and hashes in SQLite schema
  5; missing and damaged files reported; removed and unused files deleted after the next unlock.
- Settings, Storage: attachment totals, storage persistence and space, Check files.
- Settings, Backup: one encrypted `.daybook` file with all data and attachments, opened only with
  the recovery key; restore with confirmation, replacing everything except this device's PIN and
  security settings.
- Phase 5 Calendar: month, week and day views kept in the address, with previous, next and Today;
  events (all day or timed, one or several days, location and notes) created from a button or an
  hour, edited and deleted with Undo; overlapping events side by side; a current-time line; each
  day's events, mood, habits, journal entries, tasks, milestones and shopping lists, read from
  their modules without copies.
- Phase 5 Mood Tracker: one primary mood a day on a five-step scale with a note, observations later
  in the day, week and month summaries, a monthly trend with a table view, history, and logging,
  changing or removing a past day's mood.
- Phase 5 Habits: every day, chosen weekdays, times a week or every N days from a start date; tick
  today or any past day; current and longest runs, completion share, week and month progress, a
  14-day tally; archive, bring back and delete with Undo.
- Phase 5 Goals: measurable goals (start, target, unit, values logged by date) and goals made of
  milestones; due dates, progress against time elapsed, completion when asked, reopen, archive and
  delete with Undo; milestones due soon.
- Dashboard panels for today's mood, habits due today, today on the calendar, active goals and
  upcoming milestones.
- Schema version 4: one-mood-a-day index, `mood_observations`, habit schedules and versions, goal
  kinds and values in thousandths, `goal_updates`, milestone due dates, event dates and
  wall-clock times. Existing rows are carried over.
- Phase 4 To-Do: home with overdue, today, next 7 days and undated tasks, quick add, completion
  statistics and recent completions; task form with status, priority, category, due date, repeating
  schedule, notes and completion history; task search with status, category, priority and due
  filters and four sort orders; complete, skip, reopen and delete with Undo.
- Phase 4 Groceries: multiple lists with rename, duplicate, archive (shopping history) and delete;
  items with category, quantity, unit, price, notes and purchase time; quick entry; custom
  categories; filters, search and grouping; budget totals in integer minor units with an
  over-budget warning.
- Tasks, repeating occurrences, completions and planned shopping lists in the calendar, read from
  their modules without copies.
- Schema version 3: task statuses, repeats, versions and soft delete, `todo_completions`, list
  budgets, currencies and shopping days, item money and quantity columns, seeded grocery
  categories.

### Fixed

- Reopening a cancelled repeating task no longer deletes its latest completion or moves its due
  date back.
- Journal search builds snippets in one pass per page: a search matching 3,000 entries went from
  about 330 ms to 30 ms.
- Ribbon pink on the cover screens meets WCAG AA contrast (4.73:1, was 4.26:1).
- A timed event ending exactly at midnight no longer shows on the next day, in the calendar or on
  the dashboard.
- Amounts with a repeated decimal mark (`1.234.5`) are refused instead of misread.
- A zero grocery budget no longer shows "(Infinity%)".
- Journal excerpts no longer cut an emoji in half.
- Recovery keys pasted with typographic dashes or zero-width spaces are accepted.
- An empty PIN counts as a wrong PIN instead of raising an error.
- Duplicating a grocery list refuses a name over 80 characters.
- A price typed with a leading zero and three decimals ("0.019") is refused instead of being read
  as nineteen.
- Setup, unlock, recovery and new-recovery-key screens show an error if a step fails unexpectedly,
  instead of waiting forever.

- Phase 3 journal: home with today, recent entries, totals, favorites, drafts and monthly activity;
  editor with title, date, category, tags, favorite, structured text, preview, autosave, drafts,
  delete with Undo and protection against leaving with unsaved changes.
- Journal search with full-text matching (FTS5), date, category, tag and favorites filters and
  sorting; calendar month view showing journal activity and the entries for a selected day.
- Schema version 2: journal categories, favorites, drafts, versions, soft delete and the search
  index.
- Appearance setting (match device, light, dark), notices with Undo, confirmation dialogs, shared
  loading, empty and error states.
- Lock hooks that let open editors save before the database closes.
- Android `JournalSearchTest` and a SQLite stand-in for the Android plugin, so the repository tests
  also run through the native bridge.
- Phase 2 security: envelope encryption with a random data key wrapped by an Argon2id PIN key
  and a recovery key, sealed by a device key (Android Keystore or a non-extractable Web Crypto key).
- Six-digit PIN setup, verification, change and escalating throttling; the app always starts locked,
  with manual and automatic lock.
- Recovery key: one-time display, typed verification, offline PIN reset and rotation.
- Encrypted databases: SQLite WASM with an AES-256-GCM image in IndexedDB on the web, SQLCipher 4 on
  Android, with no plaintext fallback.
- Database manager with foreign-key enforcement, integrity checks, transactions and versioned
  migrations; initial schema with 19 tables and 14 indexes.
- Android `DaybookDatabase` and `DaybookSecurity` Capacitor plugins and instrumented tests;
  Android backups disabled.
- Lock, setup and recovery screens; lock buttons; Settings security section.
- SECURITY.md describing the design, limitations and unresolved risks.
- ESLint `no-console` rule.

### Changed

- Web updates install automatically, but never under an unlocked page: a new version waits
  and starts when Daybook locks, or earlier from the notice.
- Built pages carry no source maps.

- Backup and restore messages say what went wrong: not a backup, damaged, cut short, made by a
  newer version, mistyped key, wrong key, not enough space.
- The backup file field no longer filters by type (Android's chooser could hide the file).
- Phase 6 backups (format 1) are still read; restores into an older schema are migrated instead of
  refused.

- Dark mode follows the appearance setting through `<html data-theme>` instead of the media query
  alone.
- Argon2id (`hash-wasm`) loads on first use instead of with the main bundle.
- `@daybook/features` may import types from `@daybook/repositories`.
- Journal and Calendar are no longer placeholders.
- The security, database, platform and application packages now hold implementations, not only
  contracts; package boundaries updated in ARCHITECTURE.md.
- Settings is no longer a placeholder.

### Removed

- The journal placeholder page.
- Phase 1 placeholder contracts `CipherService`, `KeyDerivation` and `SecretStore`.

- Phase 1 foundation: pnpm workspace with `apps/web` and nine packages (`core`,
  `application`, `repositories`, `database`, `security`, `storage`, `platform`, `features`,
  `ui`).
- Strict TypeScript configuration shared by every package.
- Vite 8 web app with React 19, React Router 8 lazy routes and Zustand.
- Tailwind CSS 4 and shadcn/ui setup with Daybook design tokens (light and dark), bundled
  fonts and Button, Card, Sheet and Separator components.
- Responsive application shell: sidebar from 768 px, top bar and bottom tab bar with a "More"
  sheet below 768 px, skip link, page titles and focus management on navigation.
- Placeholder pages for Dashboard, Journal, Calendar, To-Do, Groceries, Mood Tracker, Habits,
  Goals and Settings, plus a "page not found" screen.
- PWA manifest, generated icon set and Workbox service worker for offline use and installation.
- Capacitor 9 configuration and Android project.
- Platform detection (web, installed PWA, Android) and platform adapters for preferences.
- Domain primitives (`Result`, `EntityId`, `LocalDate`, `Clock`), repository, database and
  security contracts.
- Vitest projects for every package, Testing Library component tests, architecture boundary
  tests, Playwright smoke tests on desktop and mobile viewports.
- ESLint, Prettier, and the `pnpm check` command.
- README, ARCHITECTURE, DEVELOPMENT_STATUS, DEVELOPMENT_ROADMAP and CHANGELOG documents.
