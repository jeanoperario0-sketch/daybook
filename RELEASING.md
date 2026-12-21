# Releasing Daybook

How a version is numbered, built, signed, verified and published. Installation for people
using Daybook is in [INSTALL.md](INSTALL.md).

## Versions

| What | Where | Rule |
| --- | --- | --- |
| Application version | `version` in `apps/web/package.json` (and the root `package.json`) | [Semantic Versioning](https://semver.org/): MAJOR.MINOR.PATCH, minor and patch under 100 |
| Build number | Computed: major × 10000 + minor × 100 + patch (1.2.3 is 10203) | The Android `versionCode` (`android/app/build.gradle`) and the build shown in Settings (`vite.config.ts`). Android refuses an update whose code is not higher. |
| Changelog | `CHANGELOG.md`, one `## [x.y.z] - date` section per release | Every change people would notice |
| Release notes | `RELEASE_NOTES.md`, `# Daybook x.y.z` | Written for people using Daybook; published on the GitHub release |
| Database schema version | The last entry of `packages/database/src/schema/index.ts` (`CURRENT_SCHEMA_VERSION`) | Raise it only by adding a migration. Shown in Settings as "Data format". |
| Backup format version | `packages/application/src/backup/` (format 2) | Raise it only when the file layout changes; keep reading older formats |

`tests/release.test.ts` fails when the versions, changelog, release notes or the Android id
disagree.

What to bump:

- **PATCH:** fixes only; no schema change.
- **MINOR:** new features; may add a schema migration.
- **MAJOR:** anything that drops support for older backups or older Android versions.

## Keeping data safe across updates

- **Migrations** (`packages/database/src/migration.ts`) only move forward. Each step and its
  version bump commit in one transaction, so a crash or a failed step leaves the database at the
  last complete version. A database newer than the app is refused, never changed.
- **Never edit a released migration.** Add a new one. `database.test.ts` checks every step from
  schema 1 with real rows.
- **Android** keeps the app's private storage across updates. Android refuses an update signed
  with a different key or with a lower version code, so a wrong build cannot replace the data
  owner. Uninstalling deletes the data: the install guide says so.
- **Web:** updates install automatically, but never under an unlocked page. A new version
  waits until Daybook locks (by hand, after the idle time, or at the next start), then
  activates and reloads; while unlocked the notice offers **Install now**
  (`src/pwa/register.ts`, `UpdateNotice.tsx`). Locked means every change is already saved. Web Locks keep a second tab from opening the database, so an old and a
  new version never write at the same time.
- **Backups** record the app and schema version; older schemas are upgraded in a scratch
  database during restore, newer ones are refused.

## Android identity and signing

- Application id: `io.github.jeanoperario0_sketch.daybook` (`capacitor.config.ts`,
  `android/app/build.gradle`). **It can never change**: a different id is a different app, and
  people would lose the update path to their data. The Java package stays `com.daybook.app`.
- Debug builds use `io.github.jeanoperario0_sketch.daybook.debug`, so they install next to the
  release without replacing it.
- The release keystore is **not in the repository**. It is
  `%USERPROFILE%\.daybook-release\daybook-release.jks` (PKCS12, alias `daybook`, RSA 4096,
  valid 30 years) with `keystore.properties` beside it. Back that folder up somewhere private;
  without it no installed copy can ever be updated.
- To sign on a machine, copy `keystore.properties` to `apps/web/android/keystore.properties`
  (git-ignored) and point `storeFile` at the keystore. Without it, `assembleRelease` produces an
  unsigned APK (CI does this to prove the build).
- APKs are signed with APK Signature Scheme v2 and v3; v3 allows a later key rotation.

## Build a release

On a machine with JDK 21 and the Android SDK (platform 37):

```sh
pnpm install --frozen-lockfile
pnpm check                         # types, lint, formatting, unit and integration tests
pnpm test:e2e                      # end-to-end tests on the production web build
pnpm --filter @daybook/web android:sync      # vite build --mode android + cap sync
cd apps/web/android
./gradlew clean assembleRelease    # app/build/outputs/apk/release/app-release.apk
```

Then verify the APK (build-tools 37):

```sh
apksigner verify --print-certs -v app-release.apk   # v2/v3 verified, signer CN=Daybook
aapt2 dump badging app-release.apk                   # id, versionCode, versionName, permissions
```

Copy it to `daybook.apk` and write its SHA-256 to `daybook.apk.sha256`. The name never
changes: the install page and Obtainium download
`releases/latest/download/daybook.apk`, which always points at the newest release.

## Verify before publishing

Do not publish a release that has not passed all of these on a real phone and in a browser:

1. Fresh install of the APK: setup, PIN, recovery key, lock and unlock.
2. Update over the previous release with data in every area: data, photos and voice notes kept;
   schema upgraded.
3. Offline: airplane mode, create and read records, restart the app.
4. Photo (camera and gallery) and voice note recorded and played back.
5. Backup saved to the phone's storage, restored on a fresh install with the recovery key.
6. Web: the deployed site loads over HTTPS, installs, works offline, and shows the update notice
   when a newer version is deployed.

Record the results in the release report.

## Publish

1. Branch `release/x.y.z` from `develop`; bump the version, changelog and release notes there.
2. Push the branch; CI (`.github/workflows/ci.yml`) must pass.
3. Merge into `main` (and back into `develop`). Pushing `main` runs
   `.github/workflows/pages.yml`, which checks, builds with `DAYBOOK_BASE=/daybook/` and deploys
   to GitHub Pages.
4. Tag `vx.y.z` on that commit and push the tag.
5. Create the GitHub release from the tag with `RELEASE_NOTES.md` as its text and attach
   `daybook.apk` and its `.sha256`:

   ```sh
   gh release create vx.y.z daybook.apk daybook.apk.sha256 \
     --title "Daybook x.y.z" --notes-file RELEASE_NOTES.md --verify-tag
   ```

## Hosting

- GitHub Pages serves `https://<account>.github.io/daybook/` over HTTPS (enforced by GitHub).
  Scripts, styles and the SQLite module carry a content hash in their names. The few files with
  fixed names (`index.html`, `404.html`, `sw.js`, the manifest, icons and `theme-boot.js`) are
  precached by the service worker with a revision hash, so a new version never mixes with old
  cached files.
- Pages cannot set HTTP headers. The Content-Security-Policy is a `<meta>` tag in the page.
- `404.html` is a copy of the app shell, so a deep link works on a first visit.
- Rolling back the website: revert the commit on `main` and push; Pages redeploys. People get
  the older version through the update notice. A rollback must never lower the schema version.
