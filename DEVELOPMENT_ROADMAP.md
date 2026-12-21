# Daybook development roadmap

Each phase ends with a status report and waits for explicit approval before the next one
starts. Phases after Phase 1 are a proposal: their scope is confirmed when each phase begins.

## Phase 1: Foundation and infrastructure (complete)

Monorepo, strict TypeScript, Vite, Tailwind CSS and shadcn/ui, design tokens, responsive
application shell with placeholder pages for all nine areas, layered packages, Capacitor
Android project, PWA manifest and service worker, platform detection and adapters, Vitest,
Testing Library and Playwright smoke tests, documentation.

## Phase 2: Database and security foundation (complete, awaiting approval)

Encrypted SQLite on web (WASM, encrypted image) and Android (SQLCipher), versioned schema for all
areas, PIN with throttling, envelope encryption, recovery key, lock screen and auto-lock. Carried
over: running the Android instrumented tests on a device; appearance settings.

## Phase 3: Journal (proposed)

Dated entries, editor, browsing past entries, search.

## Phase 4: To-Do and Groceries (proposed)

Tasks with due dates, completion and overdue view; shopping list with reusable items.

## Phase 5: Calendar (proposed)

Week and month views that collect journal entries, tasks and events by date.

## Phase 6: Mood, Habits and Goals (proposed)

Daily mood log, habit check-ins and streaks, goals with steps and progress.

## Phase 7: Dashboard and release (proposed)

Live dashboard summaries, backup and export, Android release signing, store listing, PWA
install prompts.
