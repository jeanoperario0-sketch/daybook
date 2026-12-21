# Changelog

All notable changes to Daybook are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Phase 1 foundation: pnpm workspace with `apps/web` and nine packages (`core`,
  `application`, `repositories`, `database`, `security`, `storage`, `platform`, `features`,
  `ui`).
- Strict TypeScript configuration shared by every package.
- Vite 8 web app with React 19, React Router 8 lazy routes and Zustand.
- Tailwind CSS 4 and shadcn/ui setup with Daybook design tokens (light and dark), bundled
  fonts and Button, Card, Sheet and Separator components.
- Responsive application shell: sidebar from 768 px, top bar and bottom tab bar with a "More"
  sheet below 768 px, skip link, page titles and focus management on navigation.
- Placeholder pages for Dashboard, Journal, Calendar, To-Do, Groceries, Mood Tracker, Habits,
  Goals and Settings, plus a "page not found" screen.
- PWA manifest, generated icon set and Workbox service worker for offline use and installation.
- Capacitor 9 configuration and Android project.
- Platform detection (web, installed PWA, Android) and platform adapters for preferences.
- Domain primitives (`Result`, `EntityId`, `LocalDate`, `Clock`), repository, database and
  security contracts.
- Vitest projects for every package, Testing Library component tests, architecture boundary
  tests, Playwright smoke tests on desktop and mobile viewports.
- ESLint, Prettier, and the `pnpm check` command.
- README, ARCHITECTURE, DEVELOPMENT_STATUS, DEVELOPMENT_ROADMAP and CHANGELOG documents.
