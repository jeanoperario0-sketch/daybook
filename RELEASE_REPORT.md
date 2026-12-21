# Daybook 1.0.0 release report (Phase 9)

**Date:** 2026-12-21
**Release:** [v1.0.0](https://github.com/jeanoperario0-sketch/daybook/releases/tag/v1.0.0), tag on
commit `84f513a` (the commit the released APK was built from and that CI checked)
**Release branch:** `release/1.0.0`, merged to `main`

## Deliverables

| Deliverable | Where |
| --- | --- |
| Production website | <https://jeanoperario0-sketch.github.io/daybook/> (GitHub Pages, HTTPS) |
| Installable PWA | the same address; installs from Chrome or Edge, works offline |
| Signed Android APK | `daybook.apk` on the [latest release](https://github.com/jeanoperario0-sketch/daybook/releases/latest), with `daybook.apk.sha256` |
| One-tap install page | <https://jeanoperario0-sketch.github.io/daybook/install/> |
| GitHub release | [v1.0.0](https://github.com/jeanoperario0-sketch/daybook/releases/tag/v1.0.0), notes from [RELEASE_NOTES.md](RELEASE_NOTES.md) |
| Installation documentation | [INSTALL.md](INSTALL.md) |
| User guide | [USER_GUIDE.md](USER_GUIDE.md) |
| Technical documentation | [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), [RELEASING.md](RELEASING.md) |
| QA report | [QA_REPORT.md](QA_REPORT.md) (Phase 8) and this report |

## What Phase 9 added

- **Hosting:** GitHub Pages at `/daybook/`, deployed by `.github/workflows/pages.yml`; a `404.html`
  copy of the app shell answers deep links; plain HTTP redirects to HTTPS.
- **PWA updates:** a new version downloads in the background and installs by itself the next time
  Daybook locks; while unlocked, a notice offers **Install now**. Checks run on start, hourly and
  when Daybook returns to the foreground. Assets carry content hashes; the service worker
  precaches them by revision.
- **Android:** application id `io.github.jeanoperario0_sketch.daybook`, the Daybook icon (adaptive
  and monochrome) and splash screen, release signing with a key kept outside the repository,
  versionCode derived from the semantic version (1.0.0 is 10000).
- **Automatic Android updates** through Obtainium, which installs from the GitHub releases. The
  release asset keeps the fixed name `daybook.apk`, so
  `releases/latest/download/daybook.apk` always points to the newest one.
- **Versions:** one semantic version in `package.json` drives the web build, the APK and the
  About section in Settings (version, build, data format). `tests/release.test.ts` fails the
  build if they drift apart or the changelog and release notes are missing.
- **CI:** `.github/workflows/ci.yml` runs all checks, the end-to-end tests and the Android build.

## Verification

| Check | How | Result |
| --- | --- | --- |
| Unit and integration tests | `pnpm check` (lint, types, format, 519 tests) | Pass |
| End-to-end tests | Playwright, desktop Chrome and Pixel 7 profiles, including offline, accessibility and the new update test | Pass, locally and in CI |
| Android build | `assembleDebug assembleDebugAndroidTest assembleRelease` in CI and locally | Pass |
| Website access | HTTPS 200, Content-Security-Policy present, HTTP redirects with 301 | Pass |
| PWA installability and offline | manifest, service worker and offline tests in the e2e suite | Pass |
| Web update without data loss | e2e: version 2 is offered while unlocked, installs on lock, entry kept | Pass |
| Install page | e2e: links correct, service worker passes it through; WCAG 2.1 AA (axe) | Pass |
| APK signature | `apksigner verify`: v2 and v3 schemes, certificate SHA-256 `a173d8a4…42cef97c` | Pass |
| Android install, upgrade and data | On the owner's phone, from the `v1.0.0-rc.1` test pre-release: installed 0.5.0 (data format 4), added entries with a photo and voice note, a task, a habit and an event, then installed 1.0.0 over it | Pass, reported by the owner |
| After the upgrade | Data kept, photo and voice note play, About shows 1.0.0 and schema 5, PIN unlock, offline entry in airplane mode, backup, icon and splash | Pass, reported by the owner |

The released `daybook.apk` is the same file that was tested on the phone (SHA-256
`a7c03257f75ddad4ea84e906a3868777890145a21a9e6cab8568e6e59167ecc3`).

## Known limits

- **Android instrumented tests** (`DaybookFiles` plugin) have still not run: the phone test was
  done by hand, not over USB.
- **Obtainium automatic install** can only be seen working once a second release exists.
- **Shared web origin:** the site shares `jeanoperario0-sketch.github.io` with other sites of the
  same account (SECURITY.md risk 10, accepted).
- **Signing key:** if `%USERPROFILE%\.daybook-release` is lost, no installed copy can be updated
  again (SECURITY.md risk 11). It must be backed up.
- **Push events do not start the GitHub workflows** on this repository; CI and Pages were started
  by hand (`gh workflow run`). The cause is not known.
- The rest of the open items are in [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md#outstanding-issues)
  and [SECURITY.md](SECURITY.md#unresolved-risks).
