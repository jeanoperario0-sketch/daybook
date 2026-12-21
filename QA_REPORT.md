# Daybook QA report (Phase 8)

**Date:** 2026-12-21
**Build under test:** branch `feature/phase-8-qa` (from `feature/phase-7-backup`), app version 0.1.0
**Scope:** unit, integration, end-to-end, offline, security, UI/UX and performance testing of the
web/PWA app and the Android build, as set out in the Phase 8 brief.

## Summary

| Acceptance criterion | Result |
| --- | --- |
| No unresolved critical or high-severity defects | **Met.** No critical or high defect was found. Eleven defects (four medium, seven low) were found and all are fixed. |
| All critical workflows pass | **Met on web/PWA** (desktop Chrome and Pixel 7 profile). **Not run on an Android device**: no device or emulator is available (see Limits of this test run). |
| No known data-loss defects | **Met.** The one data-loss defect found (reopening a cancelled repeating task deleted its last completion) is fixed with regression tests. |
| Security findings resolved or explicitly documented | **Met.** Findings and their status are in [Security testing](#5-security-testing); remaining risks are listed in [SECURITY.md](SECURITY.md#unresolved-risks). |
| Production web and Android release builds succeed | **Met.** `pnpm build` (production web/PWA) and Android `assembleRelease` and `bundleRelease` succeed. The Android release is **unsigned**: no signing key is configured, which is planned for Phase 9. |

**Totals at the end of the run:** 510 unit, integration and screen tests pass (1 skipped: the
performance fixture, which runs only on request); 52 end-to-end tests pass across the desktop and
mobile projects (26 each; the performance test runs only with its fixture and passed separately in
both); typecheck, lint and formatting are clean. Line coverage rose from 80.8 % to 86.7 %
(statements 77.6 % → 83.7 %, branches 65.9 % → 75.2 %, functions 73.9 % → 81.1 %).

## Defects

Severity: **critical** (data loss or exposure for many people, no workaround), **high** (a main
workflow broken or data at risk), **medium** (wrong result or data change in a real workflow, or a
security gap with no current exploit), **low** (cosmetic, edge input, or unreachable from the UI).

| # | Severity | Area | Defect | Status |
| --- | --- | --- | --- | --- |
| D1 | Medium | To-Do (data loss) | Reopening a **cancelled** repeating task deleted its most recent completion record (no undo) and moved the due date back. | Fixed: `database/src/todo-repository.ts` `reopenRow` only undoes a completion for a completed task, or a repeating task that is not cancelled. Regression tests in `application/src/qa-productivity.test.ts` and `apps/web/src/app/productivity.test.tsx`. |
| D2 | Medium | Security | No Content-Security-Policy. React escapes text, so no injection was found, but nothing limited what an injected script could load or where it could send data. | Fixed: a CSP is added at build time (`apps/web/vite.config.ts`): own origin only for scripts, connections, images, media, fonts and workers; `object-src`, `base-uri` and `form-action` closed. The inline theme script moved to `public/theme-boot.js`. The Android build (`vite build --mode android`) also allows inline scripts, because Capacitor injects its bridge inline. |
| D3 | Medium | Performance | Journal search ran the full-text match once per result row to build snippets (`entry_id` is not indexed), so its cost grew with the number of matches: about 0.3 s for 3,000 matches on SQLite WebAssembly, and 1 s through the encrypted service layer. | Fixed: snippets for a page come from one full-text pass (`database/src/journal-repository.ts`). 3,000 matches: 329 ms → 31 ms. |
| D4 | Medium | Accessibility | Ribbon pink on the bookcloth cover (setup, lock and recovery screens: primary buttons and messages) had a contrast of 4.26:1, below WCAG AA 4.5:1. | Fixed: `--ribbon-bright` #e07aa0 → #e486a9 (4.73:1) in `ui/src/styles/tokens.css`. |
| D5 | Low | Calendar | A timed event ending exactly at midnight also appeared on the next day ("Until 12:00 AM", a 15-minute block at 00:00), in the calendar and on the dashboard. | Fixed: `core/src/events.ts` `eventOnDay`; the dashboard now uses it too. |
| D6 | Low | Groceries | Money and quantity input with a repeated decimal mark (`1.234.5`, `12,345,67`) was accepted and misread. | Fixed: `core/src/money.ts`; such input is refused. `1.234,56` and `1,234.56` still parse. |
| D7 | Low | Groceries | A zero budget with priced items showed "(Infinity%)". | Fixed: `features/src/groceries/BudgetMeter.tsx` leaves the percentage out. |
| D8 | Low | Journal | Excerpts could end on half an emoji, showing `�`. | Fixed: `core/src/journal.ts` `excerpt`. |
| D9 | Low | Recovery | A recovery key pasted from a notes app or word processor with typographic dashes or zero-width spaces was refused as malformed. | Fixed: `security/src/recovery-key.ts` treats any dash and zero-width space as a separator. |
| D10 | Low | Security | An empty PIN made the vault throw instead of answering "wrong PIN" (unreachable from the UI, which needs six digits). | Fixed: `security/src/key-vault.ts`. |
| D11 | Low | Groceries | `GroceryService.duplicateList` accepted a custom name of any length (no screen passes one). | Fixed: `application/src/groceries/grocery-service.ts`. |

Behaviours reviewed and kept as designed (not defects) are listed under each section.

## 1. Unit testing

New files: `packages/core/src/qa-edge-cases.test.ts` (68 tests) and
`packages/security/src/qa-auth.test.ts` (21 tests), on top of the existing unit suites.

| Area | Covered | Result |
| --- | --- | --- |
| Business rules and validation | Every module's `*Problem` validators at and past their limits; task, list, item, habit, goal, event and mood input | Pass |
| Calculations | Line totals (half-up rounding, exact at the maximums), list totals with bought/unbought/unpriced items, budget use, goal progress (rising and falling targets, overshoot), time elapsed, mood summaries, word counts | Pass after D6, D7 |
| Date handling | Leap years, Feb 29 yearly repeats, month-end clamping both ways, monthly on the 31st, ISO weeks across New Year, `until` limits, catching up overdue repeats, events across midnight and several days | Pass after D5 |
| Habit streaks | Interval, weekday and per-week schedules across New Year, Sunday starts, an open today, future logs, a 10-year history | Pass |
| Grocery totals | As calculations; JPY (0 decimals), KWD (3), EUR in German format | Pass after D6 |
| Goal progress | As calculations; zero-length periods | Pass |
| Authentication logic | PIN policy, throttle schedule 30 s → 1 min → 5 min → 15 min → 1 h (capped, no wipe), attempts while throttled not counted, concurrent attempts counted one at a time, recovery key lifting the lockout, checksum and padding bits, separate PIN and recovery counters | Pass after D9, D10 |

Kept as designed: years before 0100 are refused; `occurrencesBetween` stops at 1,000; with
3-decimal currencies `1,500` means 1.5; the PIN policy refuses only repeated digits and straight
runs (`121212` is allowed); turning the device clock back lengthens a lockout (SECURITY.md risk 2).

## 2. Integration testing

| Area | Tests | Result |
| --- | --- | --- |
| Repository operations | `database/src/*repository*.test.ts` on both drivers (web SQLite WASM and the SQLCipher plugin protocol); new `application/src/qa-productivity.test.ts` (26 tests: lists, items, categories, budgets, history, duplicate, delete with undo; tasks with repeats, skips, reopen, undo, filters, stale versions) | Pass after D1, D11 |
| Database transactions | Rollback on failure in every repository; restore replacing data in one transaction with an injected failure on the fifth insert | Pass |
| Migrations | Each schema step from 1 to 5 with real data; a schema 4 backup upgraded in a scratch database | Pass |
| Encryption | Database image (AES-256-GCM) and SQLCipher; files (`sealFile`); vault sealing; backups (per-backup key) | Pass |
| Key management | Key vault create, unlock, change PIN, recovery reset and rotation, backup recipient, content keys non-extractable and dropped on lock | Pass |
| Attachment management | Write-then-row ordering, failed rows leave no files, orphan sweep, missing and damaged files, limits, restart | Pass |
| Backup and restore | 16 service tests on both drivers (fresh and existing installs, every failure path), format 1, schema 4 | Pass |

The new UI tests `apps/web/src/app/productivity.test.tsx` (20 tests) cover the To-Do and
Groceries screens, which had only end-to-end coverage before (0–50 % of lines).

## 3. End-to-end testing

Playwright against the production build served by `vite preview` (service worker included), in
two projects: Desktop Chrome (1280 × 720) and Pixel 7 (412 × 915, touch).

| Workflow | Test |
| --- | --- |
| First launch | `smoke.spec.ts` dashboard and every area; `security.spec.ts` setup |
| PIN setup | `e2e/helpers.ts` `setUpDaybook` (every test), `security.spec.ts` |
| Recovery key setup | `setUpDaybook` (shown, typed back); `security.spec.ts` recovery reset offline |
| Journal creation | `journal.spec.ts` write, autosave, search, filters, delete, all offline |
| Task management | `productivity.spec.ts` quick add, full form, weekly repeat, complete, offline |
| Grocery shopping | `productivity.spec.ts` list, budget, prices, check off, history, offline |
| Mood logging | `tracking.spec.ts` |
| Habit completion | `tracking.spec.ts` |
| Goal management | `tracking.spec.ts` |
| Photo attachment | `media.spec.ts` real PNG, refused fake, viewer, remove and undo, offline |
| Voice recording | `media.spec.ts` fake microphone, pause, resume, rename, play |
| Backup and restore | `media.spec.ts` "Save as" and download, existing and fresh installation |
| Application locking | `security.spec.ts` manual lock, reload locks, wrong PIN; new `qa/auto-lock.spec.ts` (locks after 5 idle minutes, not at 4, unlocks to the same data) |

## 4. Offline testing

| Check | Evidence | Result |
| --- | --- | --- |
| Starts without internet after installation | `journal`, `productivity`, `tracking`, `media` and `security` specs go offline once the service worker controls the page, then reload and open URLs offline | Pass |
| Existing records accessible offline | Same specs read records back after offline reloads | Pass |
| New records created offline | Every module's spec creates its records offline | Pass |
| Database persists after restart | Reload and unlock in `tracking`, `media`, `journal` specs; service tests rebuild all services over the same storage | Pass |
| Media accessible offline | `media.spec.ts` reloads offline and plays the note and shows the photo | Pass |
| No unexpected network requests expose personal data | New `qa/privacy.spec.ts`: across a session that writes in every module, every request is a GET to the app's own origin with no body, and no URL holds personal text | Pass |

## 5. Security testing

| Check | Method | Result |
| --- | --- | --- |
| Database encryption | `security.spec.ts`: the stored image has no SQLite header or schema text; Android `EncryptedDatabaseTest` (compiled) | Pass |
| PIN handling | No PIN or PIN hash stored (vault inspected); Argon2id; throttling (unit and e2e) | Pass after D10 |
| Recovery mechanism | Reset offline (e2e); rotation; wrong and mistyped keys; throttled | Pass after D9 |
| Key storage | Device key non-extractable (e2e reads it back as `extractable: false`); content keys non-extractable and dropped on lock; Android Keystore (`KeystoreSealerTest`, compiled) | Pass |
| Backup encryption | Per-backup key sealed to the recovery key; plaintext search over backup files in service, UI and e2e tests | Pass |
| Data exposure in logs | No `console.*` in application source; Java code has no `Log` calls; `security.spec.ts` and `qa/privacy.spec.ts` assert the console stays empty | Pass |
| Unauthorized database access | New `qa/privacy.spec.ts` dumps every IndexedDB store, localStorage, sessionStorage, Cache Storage and cookies after writing in every module, and finds no record text, PIN or recovery key; the locked page holds no record text. A second tab is refused (`security.spec.ts`) | Pass |
| File access restrictions | Attachment files are named by UUID only (checked in TS and Java); the Android plugin accepts no paths; `FileProvider` is not exported; Android backup and device transfer excluded | Pass, with notes below |
| Content-Security-Policy | Added (D2); the whole e2e suite runs under it | Fixed |

Notes, documented rather than changed:

- **`INTERNET` permission (Android)** stays: the WebView needs it even to load the app's local
  files. With the CSP and no network code, nothing uses it.
- **`file_paths.xml`** grants the camera plugin's `FileProvider` the whole external and cache
  folders. The provider is not exported and grants are per-file, so other apps get nothing unless
  the camera hands them a URI. Narrowing it needs testing on a device.
- **`config.xml` `<access origin="*">`** is a Cordova leftover with no effect in Capacitor.
- **Release signing** is not configured: see [Release builds](#release-builds).
- Remaining design risks (offline PIN guessing on the web, throttle rollback, plaintext in memory
  while unlocked) are unchanged and listed in [SECURITY.md](SECURITY.md#unresolved-risks).

## 6. UI/UX testing

| Check | Method | Result |
| --- | --- | --- |
| Desktop and Android mobile | Every e2e test runs in both projects; `smoke.spec.ts` checks the sidebar vs tab bar and no horizontal overflow | Pass |
| Viewport sizes | 1280 × 720 and 412 × 915 in e2e; screens reviewed at 1280 and 412 px in Phases 6 and 7 | Pass |
| Dark and light mode | New `qa/accessibility.spec.ts` audits every screen in both themes; `journal.spec.ts` keeps the theme across restart | Pass |
| Empty states | Audited empty in both themes; UI tests assert the empty-state text of each module | Pass |
| Error states | UI tests for refused input, failed loads with "Try again", wrong PIN, wrong recovery key, damaged backups | Pass |
| Accessibility | axe-core WCAG 2.1 A/AA on setup, PIN confirm, recovery key display and check, lock, wrong PIN, and the dashboard, journal list, editor, calendar, to-do, groceries, mood, habits, goals and settings, light and dark, empty and with records: **0 violations** after D4. UI tests assert every control on the To-Do and Groceries screens has an accessible name | Pass after D4 |
| Navigation consistency | `smoke.spec.ts` reaches every area by sidebar and by tab bar and "More" | Pass |

Automated checks find only part of what matters. Not done: a screen-reader pass (TalkBack,
NVDA), and zoom to 200 %. One note from the UI tests: each grocery item has two controls that open
its editor (the item name and an "Edit" icon), which a screen reader announces twice.

## 7. Performance

A large Daybook was generated by `packages/application/src/perf-fixture.test.ts`: 3,000 journal
entries (one a day for about eight years, about 120 words each, two tags each), one entry with 20
photos of 350 KB, 400 tasks, 120 events in the current month, and six habits with a year of
history. It was saved as a 10.8 MB backup and restored into the browser by
`apps/web/e2e/qa/performance.spec.ts`, which then timed each step.

**Service layer (Node, SQLite WebAssembly, encrypted image), 3,000 entries**

| Measure | Before D3 fix | After |
| --- | --- | --- |
| Journal first page (newest 50) | 15 ms | 12–15 ms |
| Search matching all 3,000 entries | 1,067 ms (repository: 329 ms) | repository: 31 ms |
| Search matching one entry / none | 2 ms / 1 ms | 4 ms / 1 ms |
| Journal stats | 5 ms | 5 ms |
| Habit summaries (6 habits, a year each) | 48 ms | 48 ms |
| Restart: open, decrypt and unlock | 485 ms | 485 ms |
| Write one entry, at 500 entries | 29 ms | 29 ms |

Every write re-encrypts the whole database image on the web (SECURITY.md limitation 2): at
3,000 entries, 29 ms a save is well inside the editor's autosave interval.

**Browser (production build, Chromium), after restoring the 10.8 MB backup.** The mobile column
uses the Pixel 7 profile with the CPU slowed four times through DevTools, to stand in for a
mid-range phone.

| Measure | Desktop | Mobile, CPU ×4 | Ceiling |
| --- | --- | --- | --- |
| Check the backup (open and verify every record) | 1.3 s | 10.8 s | none |
| Set PIN and restore (fresh install) | 1.8 s | 10.4 s | none |
| Cold start to lock screen | 0.13 s | 0.66 s | 5 s / 20 s |
| Unlock to dashboard | 0.61 s | 3.3 s | none |
| Journal home (3,000 entries) | 0.47 s | 2.2 s | 3 s / 12 s |
| Search, many matches | 0.08 s | 0.47 s | 3 s / 12 s |
| Search, no match | 0.30 s | 0.82 s | 3 s / 12 s |
| Open the entry with 20 photos, all decoded | 0.48 s | 1.1 s | none |
| Open the photo viewer | 0.06 s | 0.37 s | none |
| Calendar month (120 events) | 0.12 s | 0.68 s | 3 s / 12 s |
| To-Do home (400 tasks) | 0.13 s | 1.4 s | none |
| Habits home | 0.26 s | 1.8 s | none |
| JavaScript heap after unlock / after the tour | 6 MB / 9 MB | 6 MB / 9 MB | 400 MB |

Unlock includes Argon2id (64 MiB, deliberately slow; SECURITY.md risk 6). Checking and
restoring a large backup on a slow phone takes about ten seconds each, with a progress state on
screen; it is a rare, deliberate action, so this is recorded rather than treated as a defect.
Restoring and checking are done in memory (DEVELOPMENT_STATUS.md outstanding issue 2).

## Release builds

| Build | Command | Result |
| --- | --- | --- |
| Production web/PWA | `pnpm build` (typecheck, Vite, service worker with 81 precached files) | Pass |
| Android release APK | `vite build --mode android`, `cap sync android`, `gradlew assembleRelease` | Pass, unsigned (`app-release-unsigned.apk`, 13.8 MB) |
| Android App Bundle | `gradlew bundleRelease` | Pass, unsigned (`app-release.aab`, 10.3 MB) |
| Android debug and test APKs | `gradlew assembleDebug assembleDebugAndroidTest` | Pass |

R8 shrinking is on for release. The release `classes.dex` was inspected: every Capacitor plugin
method of the three Daybook plugins is kept under its own name, so the JavaScript bridge can
reach them. The release build has no signing configuration; a store upload needs a signing key
(Phase 9). The bundled web files include source maps (about 1.3 MB), which could be left out of
store builds.

## Limits of this test run

- **No Android device or emulator.** The Android instrumented tests (12 tests in 3 classes) and the
  APK compile but have not run. Android behaviour is covered only by the shared web code in the
  WebView and by service tests over the SQLCipher plugin protocol. Before a store release, run
  `./gradlew connectedDebugAndroidTest` and the critical workflows on a real phone.
- **Browsers:** only Chromium was automated. Firefox and Safari differences are documented in
  DEVELOPMENT_STATUS.md but not tested here.
- **CPU throttling** stands in for a slower phone; real devices differ.
- **Memory:** the JavaScript heap is measured; SQLite's WebAssembly memory (roughly the size of
  the database) is not included in that figure.

## How to rerun

```
pnpm check                                   # typecheck, lint, format, all unit and integration tests
pnpm test:e2e                                # every e2e test, including e2e/qa/*
DAYBOOK_PERF_OUT=<dir> pnpm exec vitest run packages/application/src/perf-fixture.test.ts
DAYBOOK_PERF_DIR=<dir> pnpm --filter @daybook/web exec playwright test e2e/qa/performance.spec.ts
```
