# Daybook development status

**Current phase:** Phase 1 (foundation and infrastructure): complete, awaiting approval
**Last updated:** 2026-12-21
**Branch:** `feature/phase-1-foundation` (from `develop`, not merged)

## Phase 1 acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| Web development server runs | Pass | `pnpm dev`: Vite 8.4.4 ready on http://localhost:5173; `/journal` served 200 and rendered the Journal page with the title "Journal · Daybook". |
| Production web build succeeds | Pass | `pnpm build`: type-check plus Vite build; 37 precached entries (532.64 KiB); main chunk 423 kB (135 kB gzip); each page is its own chunk. |
| Android project builds successfully | **Blocked** | Android project generated and synced (`cap add android`, `cap doctor`: "Android looking great"). `gradlew` cannot run: no JDK on this machine ("JAVA_HOME is not set and no 'java' command could be found"). Needs JDK 21 and Android SDK 37. See outstanding issues. |
| Navigation works | Pass | Component tests and Playwright: every area reachable from the sidebar (desktop) and the tab bar plus "More" sheet (mobile); deep links load directly; unknown paths show "No page here". |
| Responsive layouts work | Pass | Playwright on Desktop Chrome (1280 px) and Pixel 7: sidebar only on desktop, tab bar only on mobile, no horizontal overflow. Screenshots checked by eye, light and dark. |
| PWA manifest is valid | Pass | Unit test checks required fields and that every icon file exists at its stated size; Playwright fetches the built manifest and every icon, and confirms the service worker controls scope `/`. |
| Automated smoke tests pass | Pass | Vitest 59/59 tests in 9 files; Playwright 10/10 (5 tests × 2 viewports). |
| No unnecessary backend | Pass | No server code, API or network data access. Fonts are bundled, so the app makes no third-party requests. |

## Implemented

- **Repository:** git initialized with `main`, `develop` and a feature branch; `.gitignore`,
  `.gitattributes` (LF line endings), `.editorconfig`; branch and commit conventions in
  README.md.
- **Workspace:** pnpm workspace with `apps/web` and nine packages: `core`, `application`,
  `repositories`, `database`, `security`, `storage`, `platform`, `features`, `ui`.
- **TypeScript:** shared strict base config (`strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature` and
  more); every package type-checks on its own.
- **Web app:** Vite 8, React 19, React Router 8 data router with lazy routes built from the feature
  registry, Zustand for shell state, application environment created once at start-up.
- **Styling:** Tailwind CSS 4, shadcn/ui (`components.json`, Button, Card, Sheet, Separator),
  design tokens for light and dark in `packages/ui/src/styles/tokens.css`, bundled fonts.
- **Shell:** desktop sidebar grouped into Days, Lists and Tracking plus Settings; mobile top
  bar, four-tab bottom bar and "More" sheet; ribbon marker for the current page; skip link;
  page titles and focus moved to the content on navigation; safe-area insets; reduced motion
  respected.
- **Pages:** Dashboard (today's date and links to every area) and placeholder pages for
  Journal, Calendar, To-Do, Groceries, Mood Tracker, Habits, Goals and Settings; "page not
  found" screen. No business functionality.
- **Architecture:** domain primitives (`Result`, `EntityId`, `LocalDate`, `Clock`,
  `DomainError`); repository, use-case, database-driver, migration and security contracts;
  key-value preference stores. Package boundaries enforced by `tests/architecture.test.ts` and
  ESLint.
- **Platform:** Capacitor 9 config and Android project; platform detection (web, installed
  PWA, Android); platform adapters (Capacitor Preferences on native, `localStorage` on the web);
  `data-platform` attribute on `<html>`.
- **PWA:** manifest, generated icons (64, 192, 512, maskable 512, Apple touch, favicon),
  Workbox service worker with offline navigation fallback, registration skipped in the native
  shell and in development.
- **Testing and quality:** Vitest projects per package, React Testing Library with jsdom,
  Playwright (desktop and Pixel 7), ESLint with zero-warning policy, Prettier with the Tailwind
  class sorter, `pnpm check`.
- **Documentation:** README, ARCHITECTURE, DEVELOPMENT_STATUS, DEVELOPMENT_ROADMAP, CHANGELOG.

## Verification run (2026-12-21)

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Lockfile up to date |
| `pnpm typecheck` | 11 projects, no errors |
| `pnpm lint` | 0 errors, 0 warnings |
| `pnpm format:check` | All files formatted |
| `pnpm test` | 9 files, 59 tests passed |
| `pnpm build` | Succeeded |
| `pnpm test:e2e` | 10 passed |
| `pnpm exec cap doctor` (apps/web) | Android looking great |
| `./gradlew assembleDebug` (apps/web/android) | Not run: no JDK installed |

## Outstanding issues

1. **Android build not verified.** Install JDK 21 and the Android SDK (Android Studio installs
   both; set `JAVA_HOME` and `ANDROID_HOME`), then run `pnpm android:build`. The debug APK is
   written to `apps/web/android/app/build/outputs/apk/debug/`.
2. **Placeholder `appId`.** `com.daybook.app` in `apps/web/capacitor.config.ts` must become a
   reverse-domain name you own before the first Play Store upload; it cannot change after.
3. **Android launcher icons and splash screen** are still the Capacitor defaults. Generate them
   from `public/logo.svg` (for example with `@capacitor/assets`) when the Android build is set
   up.
4. **TypeScript pinned to 6.0.x.** typescript-eslint 8.76 supports TypeScript below 6.1;
   TypeScript 7 can be adopted once typescript-eslint supports it.
5. **No CI pipeline.** The repository has no remote yet. When one exists, run `pnpm check`,
   `pnpm build` and `pnpm test:e2e` on every pull request.
6. **Single locale.** Copy is English only; dates already format with the device locale.

## Next step

Phase 2 starts only after explicit approval. Proposed scope is in
[DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).
