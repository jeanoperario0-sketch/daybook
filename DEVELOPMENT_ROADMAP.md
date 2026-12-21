# Daybook development roadmap

Each phase ends with a status report and waits for explicit approval before the next one
starts. Phases after Phase 1 are a proposal: their scope is confirmed when each phase begins.

## Phase 1: Foundation and infrastructure (complete)

Monorepo, strict TypeScript, Vite, Tailwind CSS and shadcn/ui, design tokens, responsive
application shell with placeholder pages for all nine areas, layered packages, Capacitor
Android project, PWA manifest and service worker, platform detection and adapters, Vitest,
Testing Library and Playwright smoke tests, documentation.

## Phase 2: Database and security foundation (complete)

Encrypted SQLite on web (WASM, encrypted image) and Android (SQLCipher), versioned schema for all
areas, PIN with throttling, envelope encryption, recovery key, lock screen and auto-lock. Carried
over: running the Android instrumented tests on a device.

## Phase 3: Journal (complete)

Journal home, editor with autosave and drafts, categories, tags and favorites, full-text search with
filters, journal activity in the calendar, light and dark themes. Carried over: running the Android
instrumented tests on a device.

## Phase 4: To-Do and Groceries (complete, waiting for approval)

Tasks with statuses, priorities, categories, due dates, repeating schedules, search and completion
history; shopping lists with categories, quantities, prices, budgets, duplication and shopping
history; tasks and lists in the calendar. Carried over: Android instrumented tests on a device.

## Phase 5: Calendar (proposed)

Week view, events, and tasks by date, added to the month view that already shows journal entries.

## Phase 6: Mood, Habits and Goals (proposed)

Daily mood log, habit check-ins and streaks, goals with steps and progress.

## Phase 7: Dashboard and release (proposed)

Live dashboard summaries, backup and export, Android release signing, store listing, PWA
install prompts.
