# Daybook development status

**Current phase:** Phase 2 (database and security foundation): complete, awaiting approval
**Last updated:** 2026-12-21
**Branch:** `feature/phase-2-database-security` (from `feature/phase-1-foundation`, not merged)

Security design, platform limitations and unresolved risks: [SECURITY.md](SECURITY.md).

## Phase 2 acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| Both platforms have functional database adapters | Pass (web); compiled (Android) | Web: SQLite WASM driver tested end to end in Vitest and in Chromium (Playwright). Android: SQLCipher plugin and Capacitor bridge compile (`assembleDebug`), the TypeScript bridge is tested against a fake plugin, and instrumented tests compile (`assembleDebugAndroidTest`). The instrumented tests have not run: no device or emulator on this machine. |
| Native database encryption is verified | **Partly** | `EncryptedDatabaseTest` checks for no SQLite header, no plaintext marker, wrong-key refusal, key zeroing, foreign keys and integrity. It is written and compiled, not yet run. Run `./gradlew connectedDebugAndroidTest` with a device attached. |
| Web database encryption is verified | Pass | Vitest: the stored image has no SQLite header or plaintext, tampering and wrong keys are refused. Playwright reads IndexedDB in Chromium: one image, no `SQLite format 3` header, no schema text. The vault holds no PIN, no recovery key and no readable structure. The device key is non-extractable. |
| Recovery is operational | Pass | Unit, component and e2e tests: reset with the correct key, refusal of a wrong key or bad format, throttling, rotation. Playwright runs recovery with the browser offline. |
| No sensitive information appears in logs | Pass | ESLint `no-console` error. Tests assert no console output from the vault, the lock service, the UI flows (jsdom) and the browser (Playwright). The lock snapshot holds no secrets. |
| All critical security tests pass | Pass (web and shared code) | See the verification run below. Android instrumented tests: compiled, not run. |

## Security test coverage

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

## Implemented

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
| `pnpm test` | 15 files, 128 tests passed |
| `pnpm build` | Succeeded; 41 precached entries, including the 909 kB SQLite WASM module |
| `pnpm test:e2e` | 22 passed (11 tests × Desktop Chrome and Pixel 7) |
| `./gradlew assembleDebug assembleDebugAndroidTest` | BUILD SUCCESSFUL (JDK 21.0.13, SDK platform 37, build-tools 37.0.0) |
| `./gradlew connectedDebugAndroidTest` | Not run: no device or emulator |

## Outstanding issues

1. **Run the Android instrumented tests** on a device or emulator (API 26+, ideally one with StrongBox
   and one without). There was not enough disk space here for an emulator image.
2. **Android end-to-end** (setup, lock and unlock in the APK) has not been exercised on a device.
3. **Unresolved security risks** are listed in [SECURITY.md](SECURITY.md#unresolved-risks); the most
   important is offline PIN guessing against a copied web browser profile.
4. **Placeholder `appId`**, default Android icons, TypeScript 6.0 pin, no CI, single locale: unchanged
   from Phase 1.
5. **Gradle downloads are flaky on this network.** Two builds failed with "No such host is known" for
   Maven Central and passed on retry.

## Next step

Phase 3 starts only after explicit approval. Proposed scope is in
[DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).
