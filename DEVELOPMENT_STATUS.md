# Daybook development status

**Current phase:** Phase 6 (Media and attachment management): complete, awaiting approval
**Last updated:** 2026-12-21
**Branch:** `feature/phase-6-media` (from `feature/phase-5-tracking`, not merged)

Security design, platform limitations and unresolved risks: [SECURITY.md](SECURITY.md).
Phases 3, 4 and 5 were approved on 2026-12-21; their acceptance evidence is in the Git history of
this file.

## Phase 6 acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| Photos can be attached and viewed offline | Pass | `e2e/media.spec.ts` goes offline once the service worker controls the page, attaches a real PNG drawn by the browser (and has a fake one refused), checks that the thumbnail decoded, opens the photo full screen at its real size, removes it and undoes. UI tests cover adding several photos at once, refusals per file, the viewer, and a new entry that is discarded. |
| Voice recording works on supported platforms | Pass (web); built, not run (Android) | The e2e test records from Chromium's fake microphone with pause and resume, saves, renames and plays the note. UI tests cover recording, a refused microphone, a browser that cannot record, and a recording that is saved when Daybook locks. Android uses the same `MediaRecorder` code in the WebView; the manifest asks for the microphone, and the APK builds, but it has not been run on a device. |
| Files survive application restarts | Pass | The e2e test reloads the page, unlocks and finds the photo and voice note (still offline). Service tests build a fresh set of services over the same file store, unlock, and read each file back. |
| Deleted files are cleaned up safely | Pass | Removing an attachment is soft, with Undo. After the next unlock its row and files are deleted; the e2e test counts the encrypted files in IndexedDB before and after. Service tests cover restored attachments that are kept, attachments of deleted entries, of entries never saved and of discarded entries, and an orphan file swept by "Check files". Files written while a row is not yet saved are never swept. |
| Database metadata stays consistent | Pass | Files are written before the row and deleted again if the row cannot be saved (service test). The schema keeps `file_id` and `thumbnail_id` unique UUIDs, the type on a short list, sizes positive and the hash 64 hex characters; the migration test upgrades a version 4 database, keeping a well-formed attachment and dropping a PDF, an HTML type and a path-like file id. Missing or damaged files are reported, not hidden; the row stays until the person removes it. Restore checks `foreign_key_check` before it commits. |

### Requirements checklist

- **Photos:** Add photos (several at once) from a file picker; Take photo with the Android camera,
  a live camera inside the page in browsers, or the browser's capture input where there is no
  camera access; prints in a grid; full-screen viewer with previous, next, arrow keys and Remove;
  remove with Undo. Types are checked from the file's first bytes (JPEG, PNG, WebP, GIF, AVIF,
  HEIC); SVG, HTML and anything else is refused whatever its name or stated type. Input up to
  40 MB and 80 megapixels (read from the header before decoding). Photos are re-encoded through a
  canvas to at most 2560 px on the long edge (JPEG at 0.85; PNG and GIF stay PNG), which also
  removes EXIF and location data, and a 480 px JPEG thumbnail is made.
- **Voice notes:** record, pause and resume (where `MediaRecorder.pause` exists), stop and save,
  discard; running time; stops by itself at 60 minutes; saved when Daybook locks mid-recording;
  play and pause, position slider, duration, rename inline, delete with Undo. WebM, Ogg and MP4
  audio are kept; anything else is refused. Up to 80 MB.
- **Storage:** each file is encrypted with AES-256-GCM under a key derived from the data key and
  stored under a random UUID: IndexedDB on the web, Daybook's private `files/attachments` folder
  on Android (written to a temporary name, then renamed). SQLite (schema 5) holds name, type,
  size, dimensions, duration, hash, owner and the file ids. Screens never see file ids or paths;
  they get decrypted bytes and make a `blob:` URL that is revoked when they close. Up to 40
  attachments per entry.
- **Clean-up:** removed attachments, attachments of deleted or never-saved entries, and files no
  row refers to are deleted after the next unlock; "Check files" in Settings opens every file,
  lists missing or damaged ones with a link to their entry, and clears unused files.
- **Backup and restore:** Settings, Backup: one encrypted `.daybook` file with every module's data
  and all attachments, saved through a download (web) or the system "save as" screen (Android).
  It opens only with the recovery key. Restore replaces everything after a confirmation, keeps
  this device's PIN and security settings, and changes nothing unless the whole file checks out.
- **Settings, Storage:** totals, where files are kept, space used and available, and a button to
  ask the browser to keep Daybook's storage (asked automatically on the first attachment).

### Browser and platform restrictions

These are real differences, not bugs to be fixed later.

| Feature | Chromium (desktop, Android) | Firefox | Safari / iOS | Android app |
| --- | --- | --- | --- | --- |
| Add photos | Yes | Yes | Yes (web only) | Yes, system photo picker |
| Take photo | Live camera in the page | Live camera in the page | Live camera in the page | System camera |
| HEIC and AVIF photos | Decoded only if the browser can (Chromium: AVIF yes, HEIC no) | AVIF yes, HEIC no | Both | As the WebView (AVIF yes; HEIC on newer Android) |
| Record voice notes | WebM/Opus | Ogg/Opus | MP4/AAC | WebM/Opus in the WebView |
| Pause while recording | Yes | Yes | Yes | Yes |
| Play a note recorded elsewhere | WebM, Ogg, MP4 | WebM, Ogg, MP4 | MP4; WebM on recent versions | WebM, Ogg, MP4 |
| Storage kept on low space | Only after `persist()` is granted | Asks the person | Can be evicted after 7 days without use unless installed | App storage, kept until uninstall |

- **iOS:** there is no iOS app, and the web app is not tested on iOS. Attachments need IndexedDB
  and the encrypted database, so they appear only where the database works.
- **Seeking in WebM recordings:** Chromium writes WebM without a duration. Daybook shows the
  duration it measured while recording, but the position slider may not jump precisely in
  some browsers until the note has played once.
- **Photos a browser cannot decode** are refused with "could not be opened", not stored unreadable.
- **Desktop "Take photo"** uses the webcam. Where no camera access is offered, the browser's file
  input with `capture` is used, which on desktop opens a file picker.
- **Android camera copies:** the camera plugin writes a temporary copy, which Daybook deletes
  straight after reading it (`DaybookFiles.discardCaptures`). Photos chosen from the gallery stay
  in the gallery: they are the person's own files.
- **Backups** are built and restored in memory, so a very large collection of attachments needs
  that much free memory. A backup can be restored only by the same version of Daybook's schema,
  and only with the recovery key that was current when it was made.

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
| `pnpm test` | 34 files, 356 tests passed |
| `pnpm build` | Succeeded; 82 precached entries |
| `pnpm test:e2e` | 38 passed (19 tests × Desktop Chrome and Pixel 7) |
| `cap sync android`, `./gradlew assembleDebug assembleDebugAndroidTest` | BUILD SUCCESSFUL |
| `./gradlew connectedDebugAndroidTest` | Not run: no device or emulator |

One full `pnpm test` run on a busy machine timed out in four whole-app UI tests; the rerun passed
all 356. The web app's test timeout is now 15 seconds and Testing Library waits up to 3 seconds.

Screens were reviewed in a browser (light and dark, 1280 px and 412 px), with real photos and a
recording from the browser's microphone. The review found two problems, both fixed: a tall photo
ran past the bottom of the full-screen viewer, and storage sizes over 1 GB were shown in MB.

## Outstanding issues

1. **Run the Android instrumented tests** on a device or emulator. Nothing on Android has been run
   yet, including the new `DaybookFiles` plugin (file writes, the "save as" screen for backups,
   discarding camera copies) and recording in the WebView. The plugin has no instrumented test of
   its own.
2. **Android end-to-end** (setup, lock, every module, attachments) has not been exercised in the
   APK.
3. **Backups are not scheduled.** A backup is made only when the person asks; Settings shows the
   date of the last one.
4. **Restore across schema versions** is refused. When the schema changes, restore will need to
   migrate an older backup's tables.
5. **Attachments on other records** (tasks, goals) are not offered; the schema allows only journal
   entries as owners.
6. **Reminders** for tasks, habits, events and milestones are not implemented.
7. **Repeating events** are not supported.
8. **Large databases on the web:** every write rewrites the encrypted database image (SECURITY.md
   limitation 2). Attachments live outside it, so they do not add to that cost.
9. **Unresolved security risks** in [SECURITY.md](SECURITY.md#unresolved-risks).
10. **Placeholder `appId`**, default Android icons, TypeScript 6.0 pin, no CI, single locale.
11. **Related changes outside the brief:** the "Coming later" note in Settings was replaced by the
    Storage and Backup sections; `formatBytes` gained GB; UI tests replace jsdom's object URLs with
    placeholders.

## Next step

Phase 7 starts only after explicit approval. Proposed scope is in
[DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).
