# Daybook development status

**Current phase:** Phase 9 (Production deployment and release): complete, Daybook 1.0.0 released
**Last updated:** 2026-12-21
**Branch:** `release/1.0.0`, merged to `main`; tag `v1.0.0`

Security design, platform limitations and unresolved risks: [SECURITY.md](SECURITY.md).
Phases 3 to 8 were approved on 2026-12-21; their acceptance evidence is in the Git history of
this file.

## Phase 9: release

Daybook 1.0.0 is published: website, PWA, signed APK and GitHub release. Deliverables and
verification are in [RELEASE_REPORT.md](RELEASE_REPORT.md).

## Phase 8: quality assurance

The full results, defects and acceptance criteria are in [QA_REPORT.md](QA_REPORT.md). In short:
eleven defects were found (four medium, seven low; none critical or high) and all are fixed with
regression tests. The medium ones: reopening a cancelled repeating task deleted its last
completion (data loss); no Content-Security-Policy; journal search slowed with the number of
matches; cover-screen button contrast below WCAG AA. The Android app still has not run on a
device or emulator.

The Phase 7 acceptance evidence below is kept for reference.

## Phase 7 acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| A backup is restorable without the original installation or an online server | Pass (web); built, not run (Android) | `e2e/media.spec.ts` downloads a backup, opens a new browser profile with nothing in it, chooses "Restore from a backup" on the first screen, refuses a wrong key, restores with the right one, sets a new PIN and finds the entry and its photo. Service tests do the same between two separate in-memory devices, on both the web driver and the Android bridge driver (SQLCipher plugin protocol over SQLite). The file carries everything needed except the recovery key; no network is used. |

### Requirements checklist

| Requirement | Where | Tests |
| --- | --- | --- |
| Full database backup | Every table except security settings and backup history, one record per table | `backup.test.ts` full cycles |
| Attachment backup | Every file, plaintext inside the encrypted record, with size and SHA-256 in the manifest | full cycles; "keeps attachments whose files were already missing" |
| Backup manifest | Times, app and schema versions, rows per table, files, files already missing | reader checks counts, sizes, hashes; manifest must match header |
| Format, app and schema version metadata | Readable header: format 2, `app.version` from `package.json`, schema version | `describe()` test; newer format and newer schema refused |
| Integrity checks | AES-GCM per record bound to header digest, position and type; end record; SQLite `integrity_check` and `foreign_key_check` in the scratch database | corrupt, cut-off, cut at a record boundary, edited header |
| Encrypted archive | Random content key per backup, sealed to the recovery key's ECDH recipient; independent of the database key | "uses a new key for every backup, unrelated to the database key" |
| Export to a chosen location | "Save as" dialog where the browser has one, otherwise a download; Android "Save to" screen | e2e (both paths) |
| Recovery-key restore; no plaintext export | The only way to open a backup; nothing readable in the file but times, versions and key material | plaintext search over the file in service, UI and e2e tests |
| Import, validate structure, compatibility, credentials | `readBackup`: structure, versions, key, every record | wrong key, mistyped key, not a backup, newer format and schema |
| Restore into temporary storage, then integrity checks | Scratch in-memory SQLite at the backup's schema, migrated up, checked | `scratch-database.test.ts`; schema 4 backup upgraded |
| Restore attachments | Written under new ids, re-encrypted with this device's key, before the data is replaced | full cycles check file content and that old files are gone |
| Replace active data only after validation | One transaction after all checks; old files removed after commit | every failure test checks the old data and files are unchanged |
| Corrupt backup, wrong key, incompatible version | Specific messages for each | as above |
| Insufficient storage | Free space checked first (`navigator.storage.estimate`, Android `freeSpace`); a full device while writing (`QuotaExceededError`, Android `NO_SPACE`) removes the new files | "stops before writing", "removes the files it wrote when storage fills up half-way", Android store mapping test |
| Missing attachments | Listed in the manifest and restored as missing; a file missing from the backup without being listed fails the restore | missing-files test |
| Interrupted restore | New files are unreferenced until the transaction commits; the next unlock sweeps them | "recovers from a restore interrupted after its files were written"; "rolls back when replacing the data fails part-way" |
| Existing database conflicts | Preview of backup vs current counts and records changed since the backup; "Back up this Daybook first" before "Replace" | UI test and e2e |
| Never destroy a working database | All of the above; the PIN, vault and security settings are never part of a restore | every failure test |

### Test matrix

| Cycle | Web / PWA | Android |
| --- | --- | --- |
| Fresh installation | e2e (Chromium desktop and Pixel 7 profile), UI test, service test | Service test on the Android bridge driver; APK built, not run |
| Existing installation | e2e (both profiles), UI test, service test | Service test on the Android bridge driver; APK built, not run |
| Format 1 backup (Phase 6) | Service test | Same code |
| Older schema (4) | Service test | Same code |

No device or emulator is available, so nothing has run inside the Android app. The Java changes
(`freeSpace`, the `NO_SPACE` error, removing partial files after a failed write) compile; their
JavaScript side is unit tested with a fake plugin.

### Interface

- **First screen:** "Restore from a backup" under the PIN pad. Choose the file and type the
  recovery key; the backup is checked in full and shown as a ledger (what it holds per part of the
  diary); then choose a PIN and Daybook restores it. The recovery key stays the same and counts as
  confirmed. If restoring fails after the PIN is set, the person can try again or open the empty
  Daybook and restore later from Settings.
- **Settings, Backup:** Create backup saves to a chosen place. Installations from before this
  version are asked for the recovery key once to turn backups on.
- **Settings, Restore:** choose file and key, see the ledger with "In backup" and "Here now"
  columns and notes (records changed since the backup, files that were already missing, an older
  version being updated), "Back up this Daybook first", then "Replace with the backup" with a
  confirmation.
- The file field accepts any file: Android's chooser can hide files of unknown type, and the
  content is checked anyway.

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
| `pnpm test` | 38 files, 378 tests passed |
| `pnpm build` | Succeeded; 80 precached entries |
| `pnpm test:e2e` | 40 passed (20 tests × Desktop Chrome and Pixel 7) on two of three runs; one run had one failure that did not repeat (its name was not captured) |
| `cap sync android`, `./gradlew assembleDebug assembleDebugAndroidTest` | BUILD SUCCESSFUL |
| `./gradlew connectedDebugAndroidTest` | Not run: no device or emulator |

Screens were reviewed in a browser at 1280 px and 412 px: the restore preview in Settings and the
first-screen restore (choose, wrong key, review). The review found two problems, both fixed: a
recovery key overflowed its field on a phone, and after choosing a file the field said "No file
chosen" with nothing else naming the file.

## Outstanding issues

1. **Run the Android instrumented tests** on a device or emulator. The APK has been installed,
   upgraded and used by hand on a phone (RELEASE_REPORT.md), but the instrumented tests have not
   run and the `DaybookFiles` plugin has no instrumented test of its own.
2. **Backups are built and restored in memory.** A very large collection of attachments needs that
   much free memory, on top of the storage check.
3. **Backups are not scheduled.** A backup is made only when the person asks; Settings shows the
   date of the last one.
4. **A fresh-install restore is not resumable** if Daybook is closed after the PIN is set (see
   SECURITY.md risk 9); the person restores again from Settings.
5. **Deletions are not counted** in "records changed since the backup": deleted rows leave no time
   stamp. The ledger's "Here now" column shows the difference.
6. **Attachments on other records** (tasks, goals), **reminders** and **repeating events** are not
   implemented.
7. **Large databases on the web:** every write rewrites the encrypted database image (SECURITY.md
   limitation 2).
8. **Unresolved security risks** in [SECURITY.md](SECURITY.md#unresolved-risks).
9. TypeScript 6.0 pin, single locale; push events do not start the GitHub workflows (they are
   started by hand).
10. **Related changes outside the brief:** `ModuleService` and `JournalService` gained `refresh()`;
    shared service-test helpers moved to `application/src/testing.ts`; `setupPin` accepts an
    existing recovery key; the unused `countRows` helper was not kept.

## Next step

Phase 9 is complete. Later releases follow [RELEASING.md](RELEASING.md); ideas are in
[DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).
