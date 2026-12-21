# Daybook

Daybook is a private, offline-first personal organizer: journal, to-do list, groceries,
calendar, mood tracker, habits and goals in one app. It runs in the browser, installs as a
Progressive Web App (PWA), and ships to Android through Capacitor. There is no backend: data
stays on the device.

> **Version 1.0.0.** Use it at <https://jeanoperario0-sketch.github.io/daybook/>, or get the
> Android app from <https://jeanoperario0-sketch.github.io/daybook/install/> (one tap on the phone);
> see [INSTALL.md](INSTALL.md) and the [user guide](USER_GUIDE.md). Data is stored encrypted
> behind a PIN, with a recovery key. Every area works offline: journal (with photos and voice
> notes), tasks, grocery lists, calendar events, moods, habits and goals, with a dashboard that
> summarises today. Encrypted backups restore with the recovery key alone, on this device or a
> fresh installation. Development history: [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 22 or later (developed on 24) | everything |
| pnpm | 9 or later | everything |
| JDK | 21 | Android build only |
| Android SDK | platform 37, build tools | Android build only |

## Getting started

```sh
pnpm install
pnpm dev            # http://localhost:5173
```

## Commands

Run from the repository root.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the web dev server on port 5173. |
| `pnpm build` | Type-check and build the production web app into `apps/web/dist`, with service worker and manifest. |
| `pnpm preview` | Serve the production build on port 4173. |
| `pnpm typecheck` | Strict TypeScript check of every package. |
| `pnpm lint` | ESLint, zero warnings allowed. |
| `pnpm format` / `pnpm format:check` | Prettier write / check. |
| `pnpm test` | Vitest unit, component and architecture tests for all packages. |
| `pnpm test:e2e` | Playwright smoke tests (desktop and mobile) against the production build. |
| `pnpm check` | typecheck + lint + format check + unit tests. Run before every commit. |
| `pnpm android:sync` | Build the web app and copy it into the Android project. |
| `pnpm android:build` | Sync, then build a debug APK with Gradle (needs JDK 21 and the Android SDK). Signed release builds: [RELEASING.md](RELEASING.md). |
| `pnpm android:open` | Open the Android project in Android Studio. |

First Playwright run on a new machine: `pnpm --filter @daybook/web exec playwright install chromium`.

## Repository layout

```
apps/
  web/                 Application shell: routing, layout, PWA, Capacitor host
    android/           Capacitor Android project (generated, committed)
    e2e/               Playwright smoke tests
packages/
  core/                Domain primitives (Result, ids, dates, clock)
  application/         Application services, including the app lock service
  repositories/        Persistence contracts
  database/            Encrypted SQLite drivers (web, Android), schema and migrations
  security/            Key vault, PIN and recovery-key handling, encryption helpers
  storage/             Key-value preference stores and an IndexedDB record store
  platform/            Platform detection and platform adapters
  features/            Feature modules, their pages, and the lock and setup screens
  ui/                  Design tokens and shadcn/ui components
tests/                 Cross-package architecture tests
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the dependency rules between packages.

## Branches and commits

- `main`: released, always buildable. Changes arrive only by merging `develop` (or a hotfix).
- `develop`: integration branch for the next release.
- `feature/<short-name>`: one feature or phase, branched from `develop` and merged back into it.
- `fix/<short-name>`: a bug fix, branched from `develop`.
- `hotfix/<short-name>`: an urgent fix branched from `main`, merged into `main` and `develop`.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/)
(`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`). Run `pnpm check` before committing.

## Documentation

- [INSTALL.md](INSTALL.md): install and update the web app and the Android app
- [USER_GUIDE.md](USER_GUIDE.md): how to use Daybook
- [RELEASE_NOTES.md](RELEASE_NOTES.md): what is in this release
- [RELEASING.md](RELEASING.md): versioning, signing, building and publishing a release
- [RELEASE_REPORT.md](RELEASE_REPORT.md): what 1.0.0 delivers and how it was verified

- [ARCHITECTURE.md](ARCHITECTURE.md): packages, boundaries, platform and UI conventions
- [SECURITY.md](SECURITY.md): encryption, PIN and recovery design, limitations and known risks
- [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md): what is built, verified and outstanding
- [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md): planned phases
- [CHANGELOG.md](CHANGELOG.md): release notes
