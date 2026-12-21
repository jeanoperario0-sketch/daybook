# Daybook development status

**Current phase:** Phase 3 (journal): complete, approved 2026-12-21
**Last updated:** 2026-12-21
**Branch:** `feature/phase-3-journal` (from `feature/phase-2-database-security`, not merged)

Security design, platform limitations and unresolved risks: [SECURITY.md](SECURITY.md).

## Phase 3 acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| Full journal CRUD works | Pass | Repository tests (create, idempotent create, read, update, delete, restore, purge) run on the web driver and through the Android bridge. Component tests: write and save, open and edit, delete with confirmation and Undo. Playwright: the same flow in Chromium on desktop and Pixel 7. |
| Autosave is reliable | Pass | `EditorSession` tests with manual timers: debounced save, no duplicate entry from overlapping saves, edits made during a save, save failure and retry, conflict, deleted entry, save before lock. Component and e2e tests: autosave, save before leaving, save before locking, autosaved text present after reload. |
| Search and filters work | Pass | Repository tests: prefix, case and accent-insensitive search, snippets, typed FTS operators treated as text, date, category, tag, favorites and status filters, both sort orders. Component and e2e tests drive the search page, filters kept in the address. |
| Data persists after restart | Pass | Repository test closes and reopens the database (web image and bridge file). Service test restarts the whole application. Playwright reloads, unlocks and finds the entry. |
| Journal works without internet | Pass | Playwright runs the main journal flow with the browser offline (service worker serving the app). There is no network code in the journal. |
| Web and Android implementations pass tests | Pass (web); compiled (Android) | Web: all tests below. Android: the repository suite runs through the TypeScript native bridge against a SQLite stand-in for the plugin; `JournalSearchTest` (FTS5 and triggers inside SQLCipher, index encrypted) compiles but has not run: no device or emulator. FTS5 is compiled into the bundled SQLCipher library (`ENABLE_FTS5` found in `libsqlcipher.so`). |

### Requirements checklist

- **Dashboard** (`/journal`): today's entries, recent entries, totals (entries, favorites, drafts),
  favorites, drafts, monthly activity strip with month navigation, empty states.
- **Editor** (`/journal/new`, `/journal/:id`): title, date, category (with "New category…"), tags,
  favorite, structured text with toolbar and shortcuts, preview, Save draft, Save entry, autosave,
  delete with confirmation and Undo, protection when leaving (save first; ask only if saving fails;
  browser prompt on tab close), save before lock and when the app is hidden.
- **Search** (`/journal/entries`): full text over title and body, date range, category, tags,
  favorites, newest or oldest first, results grouped by month, "Show more".
- **Calendar** (`/calendar`): month grid with entry marks, arrow-key navigation, selected day lists
  its entries and offers "Write an entry for this day". No journal data is copied.
- **Experience:** mobile-first full-screen editor, responsive desktop layout, light, dark and
  "Match device" themes, loading, empty and error states, confirmation dialogs.
- **Data integrity:** repository interface, one transaction per write, idempotent create, optimistic
  versions for concurrent edits, `created_at` kept, `updated_at` updated, soft delete applied in
  every query, purge on next unlock.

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
| `pnpm test` | 21 files, 196 tests passed |
| `pnpm build` | Succeeded; 51 precached entries, no chunk-size warning |
| `pnpm test:e2e` | 28 passed (14 tests × Desktop Chrome and Pixel 7) |
| `./gradlew assembleDebug assembleDebugAndroidTest` | BUILD SUCCESSFUL |
| `./gradlew connectedDebugAndroidTest` | Not run: no device or emulator |

Screens were also reviewed in a browser (light and dark, 1360 px and Pixel 7). That review led to
three fixes: previews and snippets now drop markup, notices no longer cover the editor toolbar, and
calendar activity counts only saved entries, matching the totals.

## Outstanding issues

1. **Run the Android instrumented tests** on a device or emulator, now including
   `JournalSearchTest`. The Android journal path is otherwise tested only through the bridge
   stand-in, not on a device.
2. **Android end-to-end** (setup, lock, journal) has not been exercised in the APK.
3. **Attachments and rich media** are not part of the journal yet; the `attachments` table remains
   unused (see SECURITY.md risk 5).
4. **Large journals on the web:** every save rewrites the encrypted image (SECURITY.md limitation 2).
   Autosave is debounced to one second, but very large databases will make saves slower.
5. **Unresolved security risks** in [SECURITY.md](SECURITY.md#unresolved-risks), unchanged.
6. **Placeholder `appId`**, default Android icons, TypeScript 6.0 pin, no CI, single locale.
7. **Unrelated change:** `hash-wasm` (Argon2id) now loads on first use instead of with the main
   bundle, which removed the build's chunk-size warning. The service worker still precaches it, so
   unlock works offline.

## Next step

Phase 4 starts only after explicit approval. Proposed scope is in
[DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).
