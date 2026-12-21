# Daybook architecture

## Goals

- **Private by default.** All data lives on the device. There is no backend and no account.
- **Offline first.** The app works with no network: the PWA precaches every asset, and the
  Android build ships its files inside the APK.
- **One codebase, three targets.** Browser tab, installed PWA and Android app share the same
  React code; platform differences sit behind adapters.
- **Replaceable infrastructure.** Domain and application code depend on contracts, not on a
  database engine, crypto library or platform API.

## Technology

| Concern | Choice |
| --- | --- |
| UI | React 19, TypeScript 6 (strict), Vite 8 |
| Styling | Tailwind CSS 4, shadcn/ui components on Radix primitives, lucide icons |
| Routing | React Router 8 (data router, lazy routes) |
| State | Zustand 5 for UI state; feature stores per feature |
| Native | Capacitor 9 (Android) |
| PWA | vite-plugin-pwa (Workbox `generateSW`) |
| Database | SQLite: `@sqlite.org/sqlite-wasm` 3.55 on the web, SQLCipher 4 (`sqlcipher-android` 4.22) on Android |
| Cryptography | Web Crypto (AES-256-GCM, HKDF-SHA256), Argon2id via `hash-wasm`, Android Keystore |
| Tests | Vitest 5, React Testing Library, Playwright |
| Quality | ESLint 10 + typescript-eslint, Prettier |
| Workspace | pnpm workspaces |

TypeScript is pinned to 6.0.x because typescript-eslint 8 does not yet support TypeScript 7.

## Packages and dependency rules

Workspace packages are consumed as TypeScript source (`exports` points at `src/index.ts`); Vite
and Vitest compile them. Nothing is pre-built.

```
 apps/web  (shell: routes, layout, security gate, PWA, Capacitor host)
   │
   ├──▶ features ──▶ application ──▶ database ──▶ security ──▶ storage ──▶ core
   │       │   └──▶ ui      └──▶ repositories ──▶ core
   │       ├──▶ repositories (query and result types)
   │       └──▶ security (PIN rules, recovery-key format)
   └──▶ platform ──▶ database, security, storage, core
```

| Package | Role | May depend on (workspace) |
| --- | --- | --- |
| `@daybook/core` | Domain primitives: `Result`, branded `EntityId`, `LocalDate`, `Clock`, `DomainError`; journal entry types, limits and text helpers; attachment types, file-type sniffing and media limits (`media.ts`). No framework, platform or browser APIs. | none |
| `@daybook/repositories` | Persistence contracts: `Repository<T>`, `UnitOfWork`, `RepositoryError`, `JournalRepository` and its query types. | core |
| `@daybook/application` | `UseCase` contract, `createApplicationServices`, `AppLockService` (lock state, PIN, recovery, database access, lock hooks), `AutoLockTimer`, `JournalService` and `EditorSession`, the module services, `MediaService` and `BackupService`. The only code that receives a data key or a content key. | core, repositories, security, database (storage in test helpers) |
| `@daybook/database` | Driver contract, `DatabaseManager` (open, foreign keys, integrity checks, migrations, close), schema migrations, the SQL journal repository, the web SQLite WASM driver (`./web`), the Android SQLCipher bridge (`./native`) and test drivers (`./testing`). | core, repositories, security, storage |
| `@daybook/security` | `KeyVault` (envelope encryption, PIN and recovery wraps, throttling), `DataKey`, Argon2id PIN KDF, recovery-key format, PIN policy, AES-GCM helpers, web device key. See [SECURITY.md](SECURITY.md). | core, storage |
| `@daybook/storage` | `KeyValueStore` for small preferences, `IdbStore`, a minimal IndexedDB record store used for ciphertext, and `BlobStore`, the contract for encrypted attachment files (IndexedDB and memory implementations). Not for plaintext personal records. | core |
| `@daybook/platform` | Platform detection and `createPlatformAdapters`, which picks the preference store, the security stack (vault, device key, database driver) and the media stack (file store, image processor, camera, storage persistence, file saving) per platform, or reports why encrypted storage is unavailable. | core, storage, security, database |
| `@daybook/ui` | Design tokens (`tokens.css`), `cn`, shadcn/ui components. No domain knowledge. | none |
| `@daybook/features` | Feature modules, the services context, shared states and toasts, the security UI (`SecurityGate`, lock screen, setup, recovery). Uses repositories for types only. | core, application, repositories, security, ui |
| `@daybook/web` | Application shell. Builds routes and navigation from the feature registry. | any |

`tests/architecture.test.ts` enforces this table against both `package.json` dependencies and
actual `import` statements, and checks that `core` stays free of React, Capacitor and browser
storage. ESLint blocks deep imports into another package's `src/`. Changing the table is an
architecture decision: update this document in the same change.

## Feature modules

Each product area is a folder in `packages/features/src/<area>/` with a `module.ts` descriptor:

```ts
export const journalModule: FeatureModule = {
  id: 'journal',
  path: '/journal',
  title: 'Journal',
  summary: 'Write about your day, one entry per page.',
  icon: NotebookPen,
  group: 'days',        // sidebar section: days | lists | tracking | system
  mobileTab: true,      // bottom tab bar, or under "More"
  loadPage: () => import('./JournalHomePage'),
  pages: [              // more routes under the area's path
    { path: 'entries', loadPage: () => import('./JournalEntriesPage') },
    { path: 'new', loadPage: () => import('./JournalNewEntryPage'), immersive: true },
    { path: ':entryId', loadPage: () => import('./JournalEditorPage'), immersive: true },
  ],
};
```

`registry.ts` lists the modules in navigation order. The shell maps them to lazy routes, the
desktop sidebar (grouped by `group`) and the mobile tab bar (four `mobileTab` areas plus a
"More" sheet). Adding an area means adding a module and registering it; the shell does not
change. Each page is its own bundle chunk. `pages` adds routes below the area's path; an
`immersive` page hides the mobile top bar and tab bar (the shell reads the route's `handle`), so a
page such as the editor can use the whole screen.

When a feature gains behavior, it grows inside its folder: `use-cases/`, `store.ts` (Zustand),
components. Features talk to persistence only through repository contracts injected via
application services.

## Application shell (`apps/web`)

- `src/main.tsx` builds the `AppEnvironment` (application services + platform adapters) once,
  wraps the router in `SecurityGate`, starts the lock service, marks the platform on `<html data-platform="web|android|ios">`, creates the browser router and
  registers the service worker.
- `src/app/routes.tsx` derives the route table from the feature registry; unknown paths render
  `NotFoundPage`.
- `src/app/shell/` holds `AppShell`, `Sidebar` (768 px and wider), `MobileTopBar` and
  `MobileTabBar` (narrower than 768 px), and the `Ribbon` marker.
- On every navigation the shell sets `document.title` and moves focus to `<main>`, so screen
  readers announce the new page. A skip link jumps to the content.
- Shell UI state (the "More" sheet) lives in `src/app/state/shell-store.ts` (Zustand).
- `Toaster` (from features) wraps the router and shows one short notice at a time, with an optional
  action such as Undo. On immersive pages it moves to the top, clear of the page's own toolbar.
- `src/app/appearance.ts` keeps the theme choice (system, light, dark) in `localStorage`
  (`daybook:appearance`) and sets `<html data-theme>`. An inline script in `index.html` applies it
  before first paint, so the lock screen also uses it. It holds no personal data, which is why it is
  outside the encrypted database.

## Platform layer

`detectPlatform` reports `kind` (`web`, `android`, `ios`), `isNative` (inside Capacitor) and
`isInstalledPwa` (standalone display mode, never true in the native shell). Detection takes its
inputs as arguments so tests can simulate every platform.

`createPlatformAdapters` returns implementations for the current platform:

- `preferences`: Capacitor Preferences on native, `localStorage` on the web (memory fallback when
  storage is blocked). Non-sensitive UI settings only.
- `security`: either `{ supported: true, adapters: { vault, database, setSecureScreen } }` or
  `{ supported: false, reason }`. Android uses the `DaybookSecurity` (Keystore) and
  `DaybookDatabase` (SQLCipher) Capacitor plugins; the web uses Web Crypto, IndexedDB and SQLite
  WASM. There is no plaintext fallback.
- `media`: `support` (`{ files: BlobStore, images: ImageProcessor }`, or null where attachments
  cannot be stored), `persistence` (browser storage that can be evicted, or app-private storage),
  `nativePhotos` (Android camera and photo picker, null in browsers) and `saveFile` (a download in
  browsers, the system "save as" screen on Android). Attachments are offered only where the
  encrypted database is.

## Data and security

See [SECURITY.md](SECURITY.md) for the key hierarchy, PIN and recovery design, and known risks.

- **Lock flow.** `AppLockService` exposes `subscribe`/`getSnapshot` for `useSyncExternalStore`.
  Statuses: `starting`, `unavailable`, `needs-setup`, `locked`, `unlocked`. `SecurityGate` renders
  the router only when unlocked and the recovery key is verified; every other state shows a
  full-screen cover, so no page content exists while locked.
- **Database access.** `lock.database()` returns the open connection and throws while locked.
  Repositories must take a connection getter, not a cached connection.
- **Schema.** `packages/database/src/schema/001-initial.ts`: 19 application tables plus
  `schema_migrations`, `STRICT` tables, UUID v4 primary keys checked by `CHECK`, ISO dates checked
  with `date()`, foreign keys with `ON DELETE CASCADE` or `SET NULL`, 14 indexes. Settings live
  in `app_settings` and `security_settings` (JSON values) inside the encrypted database.
- **Migrations.** Numbered from 1, each runs in its own transaction with its row in
  `schema_migrations` and `PRAGMA user_version`. A database newer than the app is refused.
  Never edit a released migration; add the next number.
- **Transactions.** `connection.transaction(work)` runs `BEGIN IMMEDIATE` … `COMMIT`, rolls back on
  error, and on the web persists the encrypted image after commit. Calls are serialized.
- **Integrity.** Open runs `PRAGMA quick_check` and requires `foreign_keys = 1`;
  `checkIntegrity()` runs `integrity_check` and `foreign_key_check`.
- **Lock hooks.** `lock.addBeforeLock(hook)` runs before the database closes (each hook gets 3 s),
  so open editors save first. `lock.addAfterUnlock(hook)` runs housekeeping after unlock.

## Journal

- **Schema 2** (`schema/002-journal.ts`) adds `journal_categories`, and on `journal_entries` a
  category, `is_favorite`, `status` (`draft` or `saved`), `version` and `deleted_at`. 17 indexes
  in total.
- **Search** uses an FTS5 table, `journal_search` (`unicode61`, accents removed), with its own copy
  of title and body kept in step by three triggers. It does not use external content, because that
  depends on rowids, which `VACUUM` may change. `toFtsQuery` turns each typed word into a quoted
  prefix term, so FTS operators typed by a person are never interpreted. Matches come back as
  snippets marked with U+0002 and U+0003; the UI renders them as `<mark>` without HTML.
- **Repository** (`database/src/journal-repository.ts`, contract in `repositories`): every write runs
  in one transaction. Create is idempotent on the client-made UUID, so a repeated save cannot add a
  second entry. Update and favorite changes require the expected `version` and return `conflict`
  when another save came first. `created_at` never changes; `updated_at` is set on every write.
- **Deletion** is soft: `deleted_at` hides the entry everywhere (lists, search, calendar, tags) and
  Undo restores it. Entries deleted before the current unlock are purged on the next unlock, with
  their orphaned tags.
- **Drafts:** a new entry autosaves as a draft. "Save entry" marks it saved. Totals and calendar
  activity count saved entries; drafts are listed separately.
- **`JournalService`** validates input, maps repository errors to messages and notifies subscribers
  (`useJournalQuery` reloads on every change). **`EditorSession`** holds one entry being edited:
  debounced autosave (1 s), saves that never overlap, conflict and deleted states, and `flush()`,
  which the editor calls before navigation, when the page is hidden and before locking.
- **Calendar** reads counts and entries from the journal tables; it stores no copy.
- **Structured text:** the body is plain text with a small markup set (`#` headings, `-` and `1.`
  lists, `>` quotes, `**bold**`, `*italic*`), edited in a textarea and rendered by React elements,
  never as HTML.

## To-Do and Groceries

- **Schema 3** (`schema/003-productivity.ts`) rebuilds `todos` with a four-value `status`
  (`pending`, `in_progress`, `completed`, `cancelled`), notes, repeat columns
  (`repeat_unit`, `repeat_interval`, `repeat_anchor`, `repeat_until`), `version` and
  `deleted_at`, and adds `todo_completions` (one row per completed or skipped occurrence). It adds
  budget, currency, shopping day, `version` and `deleted_at` to `grocery_lists`, and rebuilds
  `grocery_items` with `quantity_milli`, `unit`, `unit_price_minor`, notes and `purchased_at`.
  The seven default grocery categories are seeded with fixed ids. Existing rows are carried over.
  25 indexes in total.
- **Recurrence** (`core/recurrence.ts`). A repeating task is one row. Occurrences are counted from
  the anchor (`anchor + n × interval`), so a schedule on the 31st returns to the 31st after a short
  month. Completing or skipping logs a `todo_completions` row with the occurrence's date and moves
  `due_date` to the first occurrence after the later of the due date and today; past the end date
  the task becomes completed. Reopening deletes the latest log row and restores its date. Later
  occurrences are computed for the calendar and never stored. `complete` takes the expected
  version, so a repeated tap cannot complete two occurrences.
- **Money** (`core/money.ts`). Amounts are integers in the currency's minor unit (from
  `Intl.NumberFormat`) and quantities are integers in thousandths. A line total is
  `(quantity × price + 500) / 1000`, computed with `BigInt` in core and the same integer
  expression in SQL, so list totals match. Display goes through `Intl.NumberFormat` with a decimal
  string, never a binary fraction.
- **Repositories** (`database/src/todo-repository.ts`, `grocery-repository.ts`, contracts in
  `repositories`) follow the journal rules: one transaction per write, idempotent creates on
  client-made UUIDs, optimistic versions, soft delete with Undo and a purge on the next unlock.
  List summaries (counts and totals) are computed in one query.
- **Services.** `TodoService` and `GroceryService` extend `ModuleService`
  (`application/src/service-base.ts`): validation, the device's day, error mapping, revisions and
  subscribers. In features, `useLiveQuery` (with `useTodoQuery`, `useGroceryQuery`,
  `useJournalQuery`) reloads a query whenever its service writes.
- **Calendar** reads tasks due in the month, their computed later occurrences, completions and lists
  by shopping day from the two modules. It has no tables of its own for them.

## Calendar, Mood, Habits and Goals

- **Schema 4** (`schema/004-tracking.ts`) rebuilds `mood_entries` with a version, soft delete
  and a partial unique index (`mood_entries_one_per_day`) so a day has one primary mood, and adds
  `mood_observations`. It rebuilds `habits` (schedule kind, weekday bitmask with Monday as bit 0,
  times a week, interval in days, start date, order, version, soft delete) and `habit_logs` (one
  row per habit and day), `goals` (kind, start, target and current values in thousandths, status,
  archive time), `goal_milestones` and the new `goal_updates`, and `calendar_events` (start and
  end dates, optional wall-clock times). Existing rows are carried over; abandoned goals become
  archived. 29 indexes in total.
- **Days.** Every record is keyed by a `LocalDate` taken from the device clock. Weeks are ISO weeks.
  Event times are wall-clock `HH:MM` with no zone, so nothing moves when the clock changes.
- **Rules in core** (`core/mood.ts`, `habits.ts`, `goals.ts`, `events.ts`) are pure functions:
  mood summaries; habit schedules, day states (done, missed, off, open, not started), current and
  longest runs, completion share and week status; goal progress in basis points along the line from
  start value to target (either direction), milestone share and time elapsed; event validation,
  the part of an event on a given day and ordering. The services and screens call them; the
  database stores facts only (ticks, values, milestones), never streaks or percentages.
- **Repositories** (`mood-repository.ts`, `habit-repository.ts`, `goal-repository.ts`,
  `event-repository.ts`, contracts in `repositories/src/tracking-repositories.ts`) follow the
  earlier rules: one transaction per write, idempotent creates, optimistic versions, soft delete
  with Undo and a purge after the next unlock. A goal's current value is refreshed in the same
  transaction from its latest update by date.
- **Services** (`MoodService`, `HabitService`, `GoalService`, `EventService` in `application`)
  extend `ModuleService`. They refuse moods, ticks and values for days that have not come yet.
  `HabitService.summaries` joins each habit with its logs and the core rules, so the list, detail
  page, dashboard and calendar show the same numbers.
- **Calendar** (`features/src/calendar`): `placeRecords` sorts what the modules return for the
  dates on screen into one map per kind (tasks due and done, shopping, events, milestones, habit
  ticks, moods). `layoutDay` places overlapping timed events side by side in the hour grid.
  Linked records are read live from their modules; the calendar stores only its own events.

## Attachments and backups

- **Schema 5** (`schema/005-media.ts`) rebuilds `attachments`: owner (only `journal_entry` so far),
  kind, name, MIME type on a fixed list, size, SHA-256, `file_id` and `thumbnail_id` (unique
  UUIDs), width, height, duration, order, version and soft delete. Well-formed rows from version 4
  are kept; others are dropped. The index count stays 29.
- **Files outside SQLite.** `BlobStore` (`put`, `get`, `delete`, `list`) keyed by UUID holds
  sealed bytes only: IndexedDB `daybook-files` on the web, the `DaybookFiles` plugin
  (`files/attachments/<uuid>`) on Android, a map in tests. Sealing and keys are in SECURITY.md.
- **`MediaService`** (`application/src/media`) is the only code that knows file ids. It validates
  input (`core/media.ts`), asks the `ImageProcessor` (a canvas on the web and in the WebView) for a
  re-encoded photo and thumbnail, writes files first and the row second (deleting the files if the
  row fails), and returns `Attachment` values without file ids. `read` returns decrypted bytes and
  the stored type, or a `missing` or `damaged` error. Purge after unlock deletes removed rows,
  rows of deleted or never-saved owners, then their files, then any file no row refers to; files
  being written are skipped.
- **Backups** (`application/src/backup`), in four steps, each its own file:
  - `backup-format.ts`: the `.daybook` container (header, typed records, per-record AES-GCM bound
    to the header digest, position and type). Versions 1 and 2 are read; 2 is written.
  - `backup-reader.ts`: `readBackup(file, recoveryKey)` opens the content key (or, for format 1,
    the data key) and checks every record against the manifest. Pure: no lock, no storage.
  - `backup-staging.ts`: `stageRestore` rebuilds the backup in a scratch in-memory SQLite
    (`openScratchDatabase` in `database/web`), at the backup's schema (`migrateTo`), migrates it
    up, runs `integrity_check` and `foreign_key_check`, checks attachment files and gives every
    file a new id. The result is a dump at the current schema.
  - `BackupService`: `create` (needs the vault's backup recipient; `enable` makes one for older
    installations), `describe`, `prepareRestore` (works before setup; returns a preview with
    `contentSummary` and `changedSince`), `applyRestore` (space check, `MediaService.stageFiles`,
    `replaceDatabase`, clean-up, sweep, then `refresh()` on every module service) and
    `discardRestore`. A prepared restore is dropped on lock.
  `dumpDatabase` and `replaceDatabase` (`database/src/backup-data.ts`) read and replace every
  table the schema has except `security_settings` and `backup_history`, checking tables and
  columns against the target schema and foreign keys before commit. Each backup made is recorded
  in `backup_history`. Backup keys live in `security/src/backup-keys.ts`; the app version comes
  from `package.json` through Vite's `define`.
- **UI** (`features/src/media`, `settings/StorageSettings.tsx`): `AttachmentsPanel` in the journal
  editor (add, take, record, prints, viewer, voice-note rows), `useAttachmentUrl` (decrypt to a
  revoked-on-unmount `blob:` URL), `useRecorder` (`MediaRecorder`, time without pauses, microphone
  released on stop or unmount) and `CameraSheet` (live camera through `getUserMedia`). Settings
  has Storage (totals, persistence, Check files) and Backup (create, turn on, restore). The
  restore UI (`features/src/backup`: `ChooseBackup`, `RestoreLedger`) is shared by Settings and
  the first-run `SetupFlow`, which offers "Restore from a backup" before a PIN exists.

## PWA

- Manifest: `apps/web/src/pwa/manifest.ts` (one source, used by the build and by tests).
- Icons: generated from `apps/web/public/logo.svg` by `pwa-assets.config.ts`
  (`pnpm --filter @daybook/web exec pwa-assets-generator`), committed to `public/`.
- Service worker: Workbox `generateSW`, precaches JS, CSS, HTML, images, fonts and the SQLite
  WebAssembly module, falls back to `index.html` for navigation. Registered in
  `src/pwa/register.ts`, skipped in development and in the native shell. Updates install
  automatically but never under someone's work: Workbox's `prompt` strategy keeps a new version
  waiting, and `register.ts` activates it and reloads as soon as the lock service reports
  `locked` (manual lock, idle lock, or the next start). While unlocked, `UpdateNotice` offers
  **Install now** or **Later**. An open Daybook checks for a new version every hour and whenever
  it comes back to the foreground.
- Hosting: GitHub Pages under `/daybook/`. `DAYBOOK_BASE` sets Vite's `base`, the router's
  `basename` follows `import.meta.env.BASE_URL`, and the manifest's `id`, `start_url` and
  `scope` are relative (`./`), so one build works at any folder. A `404.html` copy of the shell
  answers deep links on a first visit. Deployment: `.github/workflows/pages.yml`.
- Automatic backups: `AutoBackupService` (`packages/application/src/backup/auto-backup.ts`)
  watches every module service, debounces, builds a backup with `BackupService.create` and hands
  it to a `BackupFolder` port. On Android that is `createAndroidBackupFolder` over the
  `DaybookFiles` plugin's `chooseBackupFolder`, `backupFolder`, `writeAutoBackup` and
  `forgetBackupFolder`; browsers have none, and the service is null there.
- Celebrations: `packages/features/src/shared/celebrations.ts` (setting, haptic, milestones) and
  `delight.tsx` (ink tick, seal, empty-page drawings), with the `ink-*` utilities in
  `apps/web/src/styles/index.css`. The setting lives in localStorage
  (`daybook:celebrations`) and on `<html data-celebrations>`.
- Install page: `apps/web/install/index.html`, a second Vite entry (web builds only) styled as
  the cover, filled in at build time with the stable APK link, an `obtainium://` link and a QR
  code of the page. The service worker's `navigateFallbackDenylist` keeps it from being
  answered with the app shell.
- Version: `APP_VERSION` and `APP_BUILD` are defined at build time from
  `apps/web/package.json`; Settings shows them with the schema version. See
  [RELEASING.md](RELEASING.md).

## Android (Capacitor)

- Config: `apps/web/capacitor.config.ts` (`appId` `io.github.jeanoperario0_sketch.daybook`,
  `webDir` `dist`). The id is permanent; the Java package stays `com.daybook.app`. Debug
  builds add `.debug`. Version name and code come from `apps/web/package.json`; release signing
  from a git-ignored `keystore.properties` (see [RELEASING.md](RELEASING.md)).
- Icon and launch screen: vector resources drawn from `logo.svg` (`res/drawable/`): an adaptive
  icon on bookcloth with a themed (monochrome) layer, and a bookcloth launch screen
  (`Theme.SplashScreen`) that hands over to a bookcloth window and WebView background, so start
  up shows one colour until the lock screen appears.
- `apps/web/android/` is generated by `cap add android` and committed. Copied web assets and
  generated config files are git-ignored and recreated by `pnpm android:sync`.
- Requirements from Capacitor 9: JDK 21, `compileSdk`/`targetSdk` 37, `minSdk` 26.
- Own plugins, registered in `MainActivity`: `DaybookDatabase` (`database/`, SQLCipher),
  `DaybookSecurity` (`security/`, Keystore sealing and `FLAG_SECURE`) and `DaybookFiles` (`files/`,
  encrypted attachment files by UUID, discarding camera copies, saving backups through the system
  "save as" screen). `@capacitor/camera` takes and chooses photos. The manifest asks for the
  microphone (`RECORD_AUDIO`). Instrumented tests are in
  `app/src/androidTest/`.
- Android backups are disabled (`allowBackup="false"`, `data_extraction_rules.xml`); Daybook's own
  encrypted backup is the way to move data.

## UI conventions

### Design direction

A bound daybook. Deep teal bookcloth frames the pages, cool off-white paper carries the content,
and a plum ribbon marks the page you are on. The ribbon is the one signature element: use it
only for "you are here", nowhere else. In navigation it marks the current page; on the lock,
setup and recovery screens (the closed book: full-screen bookcloth) it hangs from the foot of
the cover, marking your place in a book that is shut.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--paper` / `background` | `#f3f5f2` | `#121819` | page background |
| `--leaf` / `card` | `#ffffff` | `#192123` | cards, sheets |
| `--ink` / `foreground` | `#1a2023` | `#e3e9e6` | text |
| `--ink-soft` / `muted-foreground` | `#5e6a68` | `#93a09d` | secondary text |
| `--bookcloth` / `sidebar` | `#1e3b3f` | `#0e2427` | sidebar |
| `--ribbon` / `primary` | `#9e2f5d` | `#d9668f` | accent, ribbon, focus ring |
| `--ribbon-bright` / `sidebar-ribbon` | `#e07aa0` | `#e88aac` | ribbon on the sidebar |

Type: **Young Serif** for display moments only (wordmark, page headings, the dashboard date),
**Atkinson Hyperlegible** for all reading text, **IBM Plex Mono** for dates and small uppercase
labels. Fonts are bundled with `@fontsource` (Latin subset), never loaded from a CDN, so the app
works offline and makes no third-party requests.

Theme: Settings offers "Match device", "Light" and "Dark". The `dark:` variant follows
`<html data-theme="dark">`, which `appearance.ts` sets from that choice and the system setting.
Motion is limited to the ribbon's drop-in; `prefers-reduced-motion` disables animation.

### Component rules

- Shared, domain-free components go in `packages/ui/src/components/` in shadcn/ui style:
  function components, `data-slot` attributes, `className` merged through `cn`, variants via
  `class-variance-authority`. Add new ones with the shadcn CLI from `packages/ui`
  (`components.json` is configured) or by hand in the same style, then export them from
  `packages/ui/src/index.ts`.
- Feature-specific components stay inside their feature folder.
- Use semantic tokens (`bg-background`, `text-muted-foreground`, `bg-primary`), never raw hex.
- Every interactive element needs a visible focus state (the global `:focus-visible` outline
  covers native elements) and an accessible name.
- Layout: mobile first. Below `md` (768 px) the shell shows the top bar and bottom tab bar;
  from `md` up it shows the sidebar. Respect safe-area insets on fixed bars.
- Copy: sentence case, plain verbs, name things by what people do ("Go to the dashboard",
  not "Submit").

## Testing strategy

| Layer | Tool | Location |
| --- | --- | --- |
| Domain and contracts | Vitest (node) | `packages/*/src/**/*.test.ts` |
| Components and shell | Vitest + jsdom + Testing Library | `apps/web/src/**/*.test.tsx` |
| Architecture boundaries | Vitest | `tests/architecture.test.ts` |
| Security services | Vitest (node) with the real Web Crypto, Argon2id and SQLite WASM on in-memory storage | `packages/security`, `packages/database`, `packages/application` |
| End-to-end | Playwright, Desktop Chrome and Pixel 7 | `apps/web/e2e/` |
| Android native | JUnit instrumented tests (compiled; run on a device) | `apps/web/android/app/src/androidTest/` |
| Android bridge | Vitest: the repository tests also run through the native bridge against a SQLite stand-in for the plugin (`@daybook/database/testing`) | `packages/database` |

The root `vitest.config.ts` runs every package as a Vitest project. Playwright runs against the
production build (`vite build && vite preview`), so it also covers the manifest and service
worker.
