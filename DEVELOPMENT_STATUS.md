# Daybook development status

**Current phase:** Phase 5 (Calendar, Mood Tracker, Habits and Goals): complete, awaiting approval
**Last updated:** 2026-12-21
**Branch:** `feature/phase-5-tracking` (from `feature/phase-4-productivity`, not merged)

Security design, platform limitations and unresolved risks: [SECURITY.md](SECURITY.md).
Phases 3 (journal) and 4 (To-Do and Groceries) were approved on 2026-12-21; their acceptance
evidence is in the Git history of this file.

## Phase 5 acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| Historical records are preserved | Pass | Schema 4 rebuilds the mood, habit, goal and event tables and the migration test upgrades a version 3 database with data in each, keeping every row and passing `foreign_key_check`. Logging a mood again edits that day's one row; observations are kept beside it. Archiving a habit or goal keeps its logs, values and milestones; deleting is soft, with Undo, and purged only after the next unlock. Goal values are a log: the current value is the latest by date, so an earlier value can be added or removed without losing the others. |
| Streak calculations are accurate | Pass | Core tests for every-day, chosen weekdays, times a week (ISO weeks) and every N days: current and longest runs, days off never breaking a run, today counting once ticked and never breaking a run before it ends, no days before the start date, a short first week, and a week that ended short breaking a times-a-week run. Service test checks week and month progress with missed days counted. |
| Date handling is consistent | Pass | Every record is keyed by a local calendar day (`LocalDate`); events keep wall-clock times with no zone, so they stay at the same time after travel or a clock change. A service test ticks a habit at 23:30 and again at 00:30 on the device clock and finds two days; service tests refuse moods, ticks and goal values for days that have not come yet and ticks before a habit's start. Weeks are ISO weeks, starting on Monday. |
| Progress calculations are tested | Pass | Core tests: goal progress in basis points for rising and falling targets (from the start value to the target), clamping, decimal values in thousandths, milestone share, completed goals at 100%, time elapsed toward the target date; habit completion share and week and month progress; mood week and month summaries (averages and counts per level). Repository tests check the stored current value after adding and removing updates. |
| All modules work offline | Pass | `e2e/tracking.spec.ts` goes offline once the service worker controls the page, then logs a mood, creates and ticks a habit, creates a goal with a value and a milestone, adds an event, reloads, unlocks and finds them all on the dashboard and in the calendar month. The modules have no network code. |
| Mobile and desktop layouts are responsive | Pass | The Playwright flow runs on Desktop Chrome and Pixel 7. Screens were reviewed in a headless browser at 1366 px (light and dark) and 412 px; the week view becomes a day-by-day agenda below 640 px. |

### Mood policy

A day has one primary mood. Logging again on the same day changes it; the screen sends the version
it showed, so a change made elsewhere in the meantime is reported as a conflict instead of being
overwritten. A partial unique index (`mood_entries_one_per_day`, on the date where the row is not
deleted) enforces one mood per day in the database. Anything else worth noting during the day is
an observation: a time, a note and an optional mood of its own, kept under the day's mood. Summaries
and the trend use primary moods only, so each day counts once. A mood can be logged or changed for
any past day, never for a day that has not come yet.

### Requirements checklist

- **Calendar** (`/calendar`): month grid, week and day views, chosen in the address
  (`?view=month|week|day&date=`); previous, next and Today; arrow keys move between days in the
  month. The week view is an hour grid on wider screens and a list of days on phones; the day view
  is an hour grid with a line at the current time. Each day lists events, mood, habits done and due,
  journal entries, tasks due and done, goal milestones and shopping lists. Marks in the month grid:
  event, journal entry, task due, shopping list, and the mood level in the corner.
- **Events:** title, all day or start and end times, end date for longer events, location and notes;
  create from the button or by clicking an hour; edit; delete with Undo. Overlapping events share
  the hour grid side by side.
- **Linked records:** journal entries, tasks, shopping lists, moods, habit ticks and milestones are
  read from their own tables for the dates shown. The calendar has no copies of them.
- **Mood Tracker** (`/mood`): today's mood on a five-step scale with an optional note; changes
  later in the day; observations; this week and this month (average and count per level); a monthly
  trend line with gaps for days not logged, hover details and a table view; history; logging or
  changing a past day, and removing a day's mood with Undo.
- **Habits** (`/habits`): create, edit, archive and bring back, delete with Undo; schedules: every
  day, chosen weekdays, a number of times a week, or every N days, from a start date; tick today
  from the list; a 14-day tally per habit; detail page with current and longest run, this week, this
  month's share, a month card where past days can be ticked or unticked, and recent ticks.
- **Goals** (`/goals`): create and edit with title, description, start date and target date;
  measurable goals (start value, target, unit, values logged by date with a note) or goals made of
  milestones; milestones with due dates, inline edit, tick and remove; a progress rule with a tick
  for the time elapsed; mark complete (offered when the target or every milestone is reached) and
  reopen; archive and bring back; delete with Undo; milestones due in the next 30 days, overdue
  included.
- **Dashboard:** today's mood (one tap to log), habits due today with ticks and the done count,
  today's events with the next one coming, tasks due and entries, active goals with progress, and
  upcoming milestones.

## Security test coverage (Phase 2, unchanged)

| Required test | Web | Android |
| --- | --- | --- |
| Incorrect PIN | vault, lock service, UI, e2e | shared TypeScript code (same vault) |
| Correct PIN | vault, lock service, UI, e2e | shared TypeScript code |
| Database encryption | driver tests, e2e IndexedDB inspection | `EncryptedDatabaseTest` (compiled, not run) |
| Invalid recovery key | vault (format, checksum, wrong key), lock service, UI | shared TypeScript code |
| Correct recovery key | vault, lock service, UI, e2e (offline) | shared TypeScript code |
| Repeated failed attempts | vault (escalation, persists across restart), lock service, UI countdown | shared TypeScript code |
| Database migration | upgrade, rollback of a failed migration, refusal of a newer database | same `migrate()` over the native bridge |
| Lock and unlock | lock service, auto-lock timer, UI, e2e (reload, manual lock) | shared TypeScript code |
| Database integrity | `quick_check` on open, `integrity_check` and `foreign_key_check` | `EncryptedDatabaseTest` (`integrity_check`, `cipher_integrity_check`) |
| Device key sealing | web device key tests | `KeystoreSealerTest` (compiled, not run) |

## Implemented in Phase 2

- **Envelope encryption** (`packages/security`): random 256-bit data key, wrapped separately by an
  Argon2id PIN key and an HKDF recovery key; vault sealed by a device key. No raw PIN or PIN hash
  is stored.
- **PIN:** six digits, weak-PIN rules, setup, verification, change, throttling with persistent,
  escalating waits.
- **Recovery key:** 128-bit Crockford base32 with checksum, one-time display, typed verification,
  PIN reset, rotation. Works offline.
- **Database** (`packages/database`): `DatabaseManager` lifecycle, foreign keys enforced and verified,
  transactions, versioned migrations, initial schema (19 tables, UUID keys, 14 indexes), settings
  repository.
- **Web driver:** in-memory SQLite WASM, AES-256-GCM image in IndexedDB rewritten after each commit,
  single-tab Web Lock.
- **Android:** `DaybookDatabase` (SQLCipher 4.22) and `DaybookSecurity` (Keystore AES-GCM, StrongBox
  when present, `FLAG_SECURE`) Capacitor plugins; backups disabled.
- **Platform:** security adapters per platform with an explicit "unavailable" state instead of
  plaintext.
- **Application:** `AppLockService` (start locked, setup, unlock, lock, change PIN, recovery,
  auto-lock setting) and `AutoLockTimer` (idle and background).
- **UI:** closed-book cover screens for setup, recovery-key display and check, lock screen with
  keypad and countdown, recovery reset; lock buttons in the sidebar and mobile top bar; Settings
  security section (lock now, auto-lock time, change PIN, new recovery key).

## Verification run (2026-12-21)

| Command | Result |
| --- | --- |
| `pnpm typecheck` | No errors |
| `pnpm lint` | 0 errors, 0 warnings |
| `pnpm format:check` | All files formatted |
| `pnpm test` | 29 files, 305 tests passed |
| `pnpm build` | Succeeded; 80 precached entries, no chunk-size warning |
| `pnpm test:e2e` | 34 passed (17 tests × Desktop Chrome and Pixel 7) |
| `cap sync android`, `./gradlew assembleDebug assembleDebugAndroidTest` | BUILD SUCCESSFUL |
| `./gradlew connectedDebugAndroidTest` | Not run: no device or emulator |

Screens were reviewed in a headless browser (light and dark, 1366 px and 412 px). That review found
four problems, all fixed: on phones the mood mark covered the day number in the month grid (it now
sits above the number), the calendar's previous and next buttons wrapped apart from the Today
button, unticked past days of a times-a-week habit were drawn like a due day (they are now drawn
faintly, since no single day is due), and the calendar listed habits on days that have not come yet.

## Outstanding issues

1. **Run the Android instrumented tests** on a device or emulator. The task, grocery and tracking
   repositories run on Android only through the bridge stand-in so far.
2. **Android end-to-end** (setup, lock, journal, tasks, groceries, tracking) has not been exercised
   in the APK.
3. **Reminders** for tasks, habits, events and milestones are not part of this phase; Daybook sends
   no notifications.
4. **Repeating events** are not supported; an event happens once (it may span several days).
5. **Time zones:** event times are wall-clock times without a zone, and days follow the device
   clock. Someone who travels sees each event at the same local time, not converted. This is by
   design for a personal diary, but it is not what a shared calendar would do.
6. **Currency** is chosen per list from a short list of codes. Totals are never converted between
   currencies.
7. **Large databases on the web:** every write rewrites the encrypted image (SECURITY.md
   limitation 2). Ticking many habits quickly in a large database will be slower.
8. **Unresolved security risks** in [SECURITY.md](SECURITY.md#unresolved-risks), unchanged.
9. **Placeholder `appId`**, default Android icons, TypeScript 6.0 pin, no CI, single locale.
10. **Related changes outside the brief:** `useLiveQuery` takes up to eight sources, and a shared
    unsaved-changes guard (`shared/unsaved-guard.tsx`) is used by the new editors.

## Next step

Phase 6 starts only after explicit approval. Proposed scope is in
[DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).
