# Daybook development status

**Current phase:** Phase 4 (To-Do and Groceries): complete, waiting for approval
**Last updated:** 2026-12-21
**Branch:** `feature/phase-4-productivity` (from `feature/phase-3-journal`, not merged)

Security design, platform limitations and unresolved risks: [SECURITY.md](SECURITY.md).
Phase 3 (journal) was approved on 2026-12-21; its acceptance evidence is in the Git history of
this file.

## Phase 4 acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| Both modules support complete CRUD | Pass | Repository tests for tasks (create, idempotent create, read, update with versions, status changes, delete, restore, purge) and for lists and items (create, rename and settings, duplicate, archive and restore, delete and restore, purge), run on the web driver and through the Android bridge. Playwright: add, edit, complete, delete and Undo a task; create a list, add, price, check off and archive items. |
| Grocery calculations are accurate | Pass | Money is stored in integer minor units and quantities in thousandths. Core tests: parsing (`.` or `,` decimals, grouping, refusals), half-up line totals in `BigInt` up to the input limits, budget use in basis points. Repository test: the SQL totals equal `groceryTotals` from core for the same items, including fractional quantities and an unpriced item. Playwright checks the totals and the over-budget warning on screen. |
| Shopping history persists | Pass | Repository test archives a list, reopens the database and reads the list, its purchased total and the item's purchase time. Service test restarts the whole application. Playwright archives, reloads, unlocks and finds the list in Shopping history, then duplicates it. |
| Task recurrence works correctly | Pass | Core tests: daily, weekly, monthly (month-end clamping from the anchor, no drift), yearly (29 February), intervals, end dates, catching up past today, projected occurrences. Repository tests: completing and skipping advance the due date and log history; Undo restores the occurrence; a stale version cannot complete twice; the anchor survives edits; the schedule ends at its end date. Service test completes a daily task two days late. |
| Database relationships remain valid | Pass | Schema 3 rebuilds `todos` and `grocery_items` with CHECK constraints for status, repeat fields, money and quantities. Migration test upgrades a version 2 database with data and finds `foreign_key_check` empty. Repository tests refuse missing lists and categories (whole write rolled back), cascade purges and run `foreign_key_check` after purging. |
| Offline functionality is verified | Pass | Both Playwright flows run with the browser offline once the service worker controls the page, including a reload and unlock. The modules have no network code. |
| Tests cover critical workflows | Pass | See the verification run below: core, repository (both drivers), service and end-to-end tests. The new screens have no component tests of their own; the end-to-end flows cover them. |

### Requirements checklist

- **To-Do home** (`/todo`): open, overdue and due-today counts; quick add (today, tomorrow or no
  date); Overdue, Today, Next 7 days and No due date sections; completions per day for 14 days,
  completed this week and on-time share over 30 days; recently completed tasks.
- **Tasks** (`/todo/tasks`): search over title and notes; status (open, each status, all),
  category, priority and due filters; sort by due date, priority, date added or title, either
  direction; all kept in the address.
- **Task form** (`/todo/new`, `/todo/:id`): title, status (Pending, In progress, Completed,
  Cancelled), category with "New category…", priority (None, Low, Medium, High), due date, repeat
  (every N days, weeks, months or years, optional end date), notes, completion history, skip one
  occurrence, delete with confirmation and Undo, warning before leaving with unsaved changes.
- **Completing:** the status box on every row completes or reopens; a notice offers Undo. A
  repeating task stays one row: completing or skipping logs the occurrence and moves the due date
  to the next one after today.
- **Groceries home** (`/groceries`): new list with name, budget and currency; lists in use with
  item counts and a budget bar; shopping history of archived lists with what was spent.
- **List** (`/groceries/:id`): quick entry ("2 kg apples", "eggs x12") with the category last
  used for that item; check off; All, To buy and Bought filters with counts; search; group by
  category (the seven defaults plus custom ones); item editor (name, category, quantity, unit,
  price each, notes, purchase time); list settings (name, budget, currency, shopping day);
  duplicate (items copied as not bought); archive and restore; delete with confirmation and Undo.
- **Budget:** estimated subtotal, bought subtotal, still to buy, budget use in percent, the budget
  bar (bought solid, still-to-buy hatched, a tick at the budget) and a written over-budget warning;
  items without a price are counted and named.
- **Calendar:** tasks due on each day, later occurrences of repeating tasks worked out from the
  schedule, completions on the day they were done, and lists on their shopping day, each with its
  own mark shape. Nothing is copied into calendar tables.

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
| `pnpm test` | 24 files, 247 tests passed |
| `pnpm build` | Succeeded; 66 precached entries, no chunk-size warning |
| `pnpm test:e2e` | 32 passed (16 tests × Desktop Chrome and Pixel 7) |
| `./gradlew assembleDebug assembleDebugAndroidTest` | BUILD SUCCESSFUL |
| `./gradlew connectedDebugAndroidTest` | Not run: no device or emulator |

Screens were reviewed in a headless browser (light and dark, 1366 px and 412 px). That review found
two problems, both fixed: a price typed as "0.019" was read as 19.00 (a leading zero is now never
taken as thousands grouping), and ticking Repeats without a due date left the form unsaveable (the
due date now defaults to today).

## Outstanding issues

1. **Run the Android instrumented tests** on a device or emulator. The task and grocery
   repositories run on Android only through the bridge stand-in so far.
2. **Android end-to-end** (setup, lock, journal, tasks, groceries) has not been exercised in the APK.
3. **Reminders** for due tasks are not part of this phase; Daybook sends no notifications.
4. **Currency** is chosen per list from a short list of codes (any valid code already on a list is
   kept). Totals are never converted between currencies.
5. **Large databases on the web:** every write rewrites the encrypted image (SECURITY.md
   limitation 2). Ticking items off quickly in a large database will be slower.
6. **Unresolved security risks** in [SECURITY.md](SECURITY.md#unresolved-risks), unchanged.
7. **Placeholder `appId`**, default Android icons, TypeScript 6.0 pin, no CI, single locale.
8. **Related fixes outside the brief:**
   - The offline PIN-recovery end-to-end test failed about one run in twelve, on the Phase 3 branch
     as well. It went offline before the service worker controlled the page, so the Argon2id code
     could not load, and the screen stayed on "Securing your daybook…". The test now waits for the
     service worker, as the other offline tests do. The setup, unlock, recovery and new-key screens
     now show an error instead of waiting forever when a step fails this way.
   - React and the router are built into their own chunk, so the main chunk stays under 500 kB.

## Next step

Phase 5 starts only after explicit approval. Proposed scope is in
[DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).
