import { DEFAULT_GROCERY_CATEGORIES } from '@daybook/core';
import { createId } from '@daybook/core';
import { DataKey } from '@daybook/security';
import { createMemoryIdbStore } from '@daybook/storage';
import { describe, expect, it } from 'vitest';
import {
  applicationTables,
  DatabaseKeyError,
  DatabaseManager,
  createSettingsRepository,
  schemaMigrations,
  splitSqlStatements,
  type Migration,
} from './index';
import { createIdbImageStore, createWebSqliteDriver, type EncryptedDatabaseImage } from './web';

const keyPair = () => {
  const key = DataKey.generate();
  const bytes = key.exportBytes();
  return { first: key, again: () => DataKey.adopt(new Uint8Array(bytes)) };
};

const setup = () => {
  const idb = createMemoryIdbStore();
  const images = createIdbImageStore(idb);
  const driver = createWebSqliteDriver({ images });
  return { idb, images, driver };
};

const now = () => new Date().toISOString();

describe('schema', () => {
  it('splits migration SQL into statements, ignoring semicolons in comments', () => {
    const statements = splitSqlStatements(schemaMigrations[0]!.sql);
    expect(statements.every((s) => /^(CREATE)\b/i.test(s))).toBe(true);
    expect(statements.filter((s) => s.startsWith('CREATE TABLE'))).toHaveLength(20);
    expect(splitSqlStatements('SELECT \';\' ; -- a;b\nSELECT "x;y"')).toEqual([
      "SELECT ';'",
      'SELECT "x;y"',
    ]);
  });
});

const LATEST = schemaMigrations.length;
const NEXT = LATEST + 1;

describe('web SQLite WASM database', () => {
  it('creates every table, index and the migration record', async () => {
    const { driver } = setup();
    const manager = new DatabaseManager(driver);
    const db = await manager.open(DataKey.generate());
    const tables = (
      await db.query<{ name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table'")
    ).map((row) => row.name);
    for (const table of applicationTables) expect(tables).toContain(table);
    const indexes = await db.query<{ name: string }>(
      "SELECT name FROM sqlite_schema WHERE type = 'index' AND name NOT LIKE 'sqlite_%'",
    );
    expect(indexes.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'journal_entries_by_date',
        'journal_entries_favorites',
        'journal_entries_by_category',
        'todos_open_by_due',
        'todo_completions_by_day',
        'grocery_items_by_list',
        'grocery_items_by_name',
        'grocery_lists_planned',
        'habit_logs_by_date',
        'reminders_due',
        'calendar_events_by_dates',
        'mood_entries_one_per_day',
        'goal_updates_by_goal',
        'goal_milestones_open_by_due',
      ]),
    );
    expect(indexes).toHaveLength(29);
    expect(await db.query('SELECT name FROM grocery_categories ORDER BY sort_order')).toEqual(
      DEFAULT_GROCERY_CATEGORIES.map(({ name }) => ({ name })),
    );
    expect(tables).toContain('journal_search');
    expect(await db.query('SELECT version FROM schema_migrations ORDER BY version')).toEqual(
      schemaMigrations.map((migration) => ({ version: migration.version })),
    );
    expect(await db.query('PRAGMA user_version')).toEqual([{ user_version: LATEST }]);
    await manager.close();
  });

  it('enforces foreign keys, UUID ids, STRICT types and CHECK rules', async () => {
    const manager = new DatabaseManager(setup().driver);
    const db = await manager.open(DataKey.generate());
    expect(await db.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    await expect(
      db.execute(
        'INSERT INTO grocery_items (id, list_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [createId(), createId(), 'Milk', now(), now()],
      ),
    ).rejects.toThrow(/FOREIGN KEY/);
    await expect(
      db.execute(
        "INSERT INTO goals (id, title, kind, start_date, created_at, updated_at) VALUES (?, ?, 'milestones', '2026-12-01', ?, ?)",
        ['42', 'x', now(), now()],
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.execute(
        'INSERT INTO mood_entries (id, entry_date, mood, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [createId(), '2026-02-30', 3, now(), now()],
      ),
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.execute(
        'INSERT INTO mood_entries (id, entry_date, mood, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [createId(), '2026-12-21', 'happy', now(), now()],
      ),
    ).rejects.toThrow(/cannot store TEXT value in INTEGER column|CHECK/);
    await manager.close();
  });

  it('cascades deletes to dependent rows', async () => {
    const manager = new DatabaseManager(setup().driver);
    const db = await manager.open(DataKey.generate());
    const list = createId();
    await db.execute(
      'INSERT INTO grocery_lists (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [list, 'Week', now(), now()],
    );
    await db.execute(
      'INSERT INTO grocery_items (id, list_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [createId(), list, 'Bread', now(), now()],
    );
    await db.execute('DELETE FROM grocery_lists WHERE id = ?', [list]);
    expect(await db.query('SELECT count(*) AS n FROM grocery_items')).toEqual([{ n: 0 }]);
    await manager.close();
  });

  it('rolls back a failed transaction completely', async () => {
    const manager = new DatabaseManager(setup().driver);
    const db = await manager.open(DataKey.generate());
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(
          "INSERT INTO habits (id, name, schedule_kind, weekdays, start_date, created_at, updated_at) VALUES (?, ?, 'days', 127, '2026-12-01', ?, ?)",
          [createId(), 'Walk', now(), now()],
        );
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await db.query('SELECT count(*) AS n FROM habits')).toEqual([{ n: 0 }]);
    await db.transaction(async (tx) => {
      await tx.execute(
        "INSERT INTO habits (id, name, schedule_kind, weekdays, start_date, created_at, updated_at) VALUES (?, ?, 'days', 127, '2026-12-01', ?, ?)",
        [createId(), 'Read', now(), now()],
      );
    });
    expect(await db.query('SELECT count(*) AS n FROM habits')).toEqual([{ n: 1 }]);
    await manager.close();
  });

  it('persists encrypted and reopens with the same key', async () => {
    const { driver, images } = setup();
    const keys = keyPair();
    const manager = new DatabaseManager(driver);
    const db = await manager.open(keys.first);
    await db.execute(
      'INSERT INTO journal_entries (id, entry_date, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [createId(), '2026-12-21', 'PLAINTEXT-MARKER the lake was frozen', now(), now()],
    );
    await manager.close();

    const image = (await images.read()) as EncryptedDatabaseImage;
    const stored = new TextDecoder('latin1').decode(image.ciphertext);
    expect(stored).not.toContain('SQLite format 3');
    expect(stored).not.toContain('PLAINTEXT-MARKER');
    expect(stored).not.toContain('journal_entries');

    const reopened = await new DatabaseManager(driver).open(keys.again());
    expect(await reopened.query('SELECT body FROM journal_entries')).toEqual([
      { body: 'PLAINTEXT-MARKER the lake was frozen' },
    ]);
    await reopened.close();
  });

  it('refuses a wrong key and a tampered image', async () => {
    const { driver, images } = setup();
    const keys = keyPair();
    const manager = new DatabaseManager(driver);
    await manager.open(keys.first);
    await manager.close();

    await expect(new DatabaseManager(driver).open(DataKey.generate())).rejects.toBeInstanceOf(
      DatabaseKeyError,
    );

    const image = (await images.read())!;
    const tampered = new Uint8Array(image.ciphertext);
    tampered[100] = tampered[100]! ^ 1;
    await images.write({ ...image, ciphertext: tampered });
    await expect(new DatabaseManager(driver).open(keys.again())).rejects.toBeInstanceOf(
      DatabaseKeyError,
    );
  });

  it('destroys the data key after opening', async () => {
    const key = DataKey.generate();
    const manager = new DatabaseManager(setup().driver);
    await manager.open(key);
    expect(key.destroyed).toBe(true);
    await manager.close();
  });

  it('reports integrity', async () => {
    const manager = new DatabaseManager(setup().driver);
    await manager.open(DataKey.generate());
    expect(await manager.checkIntegrity()).toEqual({ ok: true, problems: [] });
    await manager.close();
  });

  it('upgrades an existing database and keeps its data', async () => {
    const { driver } = setup();
    const keys = keyPair();
    const v1 = new DatabaseManager(driver);
    const db = await v1.open(keys.first);
    await createSettingsRepository(() => db, 'app_settings').set('theme', 'dark');
    await v1.close();

    const v2: Migration = {
      version: NEXT,
      description: 'Add journal entry word count',
      sql: 'ALTER TABLE journal_entries ADD COLUMN word_count INTEGER NOT NULL DEFAULT 0;',
    };
    const upgraded = await new DatabaseManager(driver, [...schemaMigrations, v2]).open(
      keys.again(),
    );
    expect(await upgraded.query('PRAGMA user_version')).toEqual([{ user_version: NEXT }]);
    expect(
      (await upgraded.query<{ name: string }>('PRAGMA table_info(journal_entries)')).map(
        (c) => c.name,
      ),
    ).toContain('word_count');
    expect(await createSettingsRepository(() => upgraded, 'app_settings').get('theme')).toBe(
      'dark',
    );
    await upgraded.close();
  });

  it('upgrades a version 1 database to the journal schema and indexes existing entries', async () => {
    const { driver } = setup();
    const keys = keyPair();
    const v1 = new DatabaseManager(driver, schemaMigrations.slice(0, 1));
    const db = await v1.open(keys.first);
    await db.execute(
      "INSERT INTO journal_entries (id, entry_date, title, body, created_at, updated_at) VALUES ('6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f50', '2026-12-01', 'Harbour walk', 'Gulls over the water', 'x', 'x')",
    );
    await v1.close();

    const manager = new DatabaseManager(driver);
    const upgraded = await manager.open(keys.again());
    expect(
      await upgraded.query(
        'SELECT title, status, is_favorite, version, deleted_at FROM journal_entries',
      ),
    ).toEqual([
      { title: 'Harbour walk', status: 'saved', is_favorite: 0, version: 1, deleted_at: null },
    ]);
    expect(
      await upgraded.query(
        "SELECT entry_id FROM journal_search WHERE journal_search MATCH 'gull*'",
      ),
    ).toEqual([{ entry_id: '6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f50' }]);
    await manager.close();
  });

  it('upgrades a version 2 database to the productivity schema and keeps tasks and items', async () => {
    const { driver } = setup();
    const keys = keyPair();
    const v2 = new DatabaseManager(driver, schemaMigrations.slice(0, 2));
    const db = await v2.open(keys.first);
    const task = '6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f51';
    const done = '6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f52';
    const list = '6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f53';
    const item = '6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f54';
    await db.execute(
      `INSERT INTO todos (id, title, notes, due_date, priority, completed_at, created_at, updated_at)
       VALUES (?, 'Call the plumber', NULL, '2026-12-22', 2, NULL, 'x', 'x'),
              (?, 'Return library books', 'Two books', NULL, 0, '2026-12-20T10:00:00.000Z', 'x', 'x')`,
      [task, done],
    );
    await db.execute(
      "INSERT INTO grocery_lists (id, name, created_at, updated_at) VALUES (?, 'Weekly shop', 'x', 'x')",
      [list],
    );
    await db.execute(
      `INSERT INTO grocery_items (id, list_id, name, quantity, unit, checked_at, created_at, updated_at)
       VALUES (?, ?, 'Apples', 1.5, 'kg', '2026-12-20T10:00:00.000Z', 'x', 'x')`,
      [item, list],
    );
    await v2.close();

    const manager = new DatabaseManager(driver);
    const upgraded = await manager.open(keys.again());
    expect(
      await upgraded.query('SELECT id, status, notes, version FROM todos ORDER BY title'),
    ).toEqual([
      { id: task, status: 'pending', notes: '', version: 1 },
      { id: done, status: 'completed', notes: 'Two books', version: 1 },
    ]);
    expect(
      await upgraded.query('SELECT todo_id, outcome, completed_on FROM todo_completions'),
    ).toEqual([{ todo_id: done, outcome: 'completed', completed_on: '2026-12-20' }]);
    expect(
      await upgraded.query(
        'SELECT quantity_milli, unit, unit_price_minor, purchased_at FROM grocery_items',
      ),
    ).toEqual([
      {
        quantity_milli: 1500,
        unit: 'kg',
        unit_price_minor: null,
        purchased_at: '2026-12-20T10:00:00.000Z',
      },
    ]);
    expect(await upgraded.query('SELECT currency, budget_minor FROM grocery_lists')).toEqual([
      { currency: 'USD', budget_minor: null },
    ]);
    expect(await upgraded.query('PRAGMA foreign_key_check')).toEqual([]);
    await manager.close();
  });

  it('upgrades a version 3 database to the tracking schema and keeps every record', async () => {
    const { driver } = setup();
    const keys = keyPair();
    const v3 = new DatabaseManager(driver, schemaMigrations.slice(0, 3));
    const db = await v3.open(keys.first);
    const ids = Array.from(
      { length: 8 },
      (_, index) => `7a1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f6${index}`,
    );
    const [moodA, moodB, habit, log, goal, milestone, event, other] = ids as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    await db.execute(
      `INSERT INTO mood_entries (id, entry_date, logged_at, mood, note, created_at, updated_at)
       VALUES (?, '2026-12-20', '2026-12-20T08:00:00.000Z', 2, 'Tired', 'a', 'a'),
              (?, '2026-12-20', '2026-12-20T19:00:00.000Z', 4, NULL, 'b', 'b'),
              (?, '2026-12-19', '2026-12-19T09:00:00.000Z', 3, NULL, 'c', 'c')`,
      [moodA, moodB, other],
    );
    await db.execute(
      `INSERT INTO habits (id, name, frequency, target_per_period, created_at, updated_at)
       VALUES (?, 'Swim', 'weekly', 2, '2026-12-10T10:00:00.000Z', 'x')`,
      [habit],
    );
    await db.execute(
      `INSERT INTO habit_logs (id, habit_id, log_date, count, created_at)
       VALUES (?, ?, '2026-12-08', 1, 'x')`,
      [log, habit],
    );
    await db.execute(
      `INSERT INTO goals (id, title, target_date, status, created_at, updated_at)
       VALUES (?, 'Learn Dutch', '2027-06-01', 'abandoned', '2026-12-01T10:00:00.000Z',
               '2026-12-15T10:00:00.000Z')`,
      [goal],
    );
    await db.execute(
      `INSERT INTO goal_milestones (id, goal_id, title, created_at, updated_at)
       VALUES (?, ?, 'Finish A1', 'x', 'x')`,
      [milestone, goal],
    );
    await db.execute(
      `INSERT INTO calendar_events (id, title, starts_at, ends_at, created_at, updated_at)
       VALUES (?, 'Dentist', '2026-12-22T09:30:00', '2026-12-22T10:15:00', 'x', 'x')`,
      [event],
    );
    await v3.close();

    const manager = new DatabaseManager(driver);
    const upgraded = await manager.open(keys.again());
    // The latest mood of a day becomes the primary mood; the earlier one an observation.
    expect(
      await upgraded.query(
        'SELECT id, entry_date, mood, note FROM mood_entries ORDER BY entry_date',
      ),
    ).toEqual([
      { id: other, entry_date: '2026-12-19', mood: 3, note: '' },
      { id: moodB, entry_date: '2026-12-20', mood: 4, note: '' },
    ]);
    expect(await upgraded.query('SELECT entry_id, mood, note FROM mood_observations')).toEqual([
      { entry_id: moodB, mood: 2, note: 'Tired' },
    ]);
    // Starts on the earliest log, before the habit row was created.
    expect(
      await upgraded.query('SELECT schedule_kind, times_per_week, start_date FROM habits'),
    ).toEqual([{ schedule_kind: 'per-week', times_per_week: 2, start_date: '2026-12-08' }]);
    expect(await upgraded.query('SELECT habit_id, log_date FROM habit_logs')).toEqual([
      { habit_id: habit, log_date: '2026-12-08' },
    ]);
    expect(await upgraded.query('SELECT kind, status, start_date, archived_at FROM goals')).toEqual(
      [
        {
          kind: 'milestones',
          status: 'active',
          start_date: '2026-12-01',
          archived_at: '2026-12-15T10:00:00.000Z',
        },
      ],
    );
    expect(await upgraded.query('SELECT goal_id, title FROM goal_milestones')).toEqual([
      { goal_id: goal, title: 'Finish A1' },
    ]);
    expect(
      await upgraded.query(
        'SELECT start_date, start_time, end_date, end_time, all_day FROM calendar_events',
      ),
    ).toEqual([
      {
        start_date: '2026-12-22',
        start_time: '09:30',
        end_date: '2026-12-22',
        end_time: '10:15',
        all_day: 0,
      },
    ]);
    expect(await upgraded.query('PRAGMA foreign_key_check')).toEqual([]);
    // Foreign keys point at the renamed tables.
    expect(await upgraded.query('PRAGMA foreign_key_list(goal_milestones)')).toEqual([
      expect.objectContaining({ table: 'goals' }),
    ]);
    expect(await upgraded.query('PRAGMA foreign_key_list(mood_observations)')).toEqual([
      expect.objectContaining({ table: 'mood_entries' }),
    ]);
    await manager.close();
  });

  it('upgrades a version 4 database to the media schema and keeps well-formed attachments', async () => {
    const { driver } = setup();
    const keys = keyPair();
    const v4 = new DatabaseManager(driver, schemaMigrations.slice(0, 4));
    const db = await v4.open(keys.first);
    const entry = '7a1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f60';
    const photo = '7a1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f61';
    const pdf = '7a1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f62';
    const file = '7a1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f63';
    await db.execute(
      `INSERT INTO attachments (id, owner_type, owner_id, file_name, mime_type, byte_size, sha256,
         storage_ref, created_at)
       VALUES (?, 'journal_entry', ?, 'Beach.jpg', 'image/jpeg', 2048, ?, ?, 'x'),
              (?, 'journal_entry', ?, 'Scan.pdf', 'application/pdf', 10, ?, 'not-a-file-id', 'x')`,
      [photo, entry, 'a'.repeat(64), file.toUpperCase(), pdf, entry, 'b'.repeat(64)],
    );
    await v4.close();

    const manager = new DatabaseManager(driver);
    const upgraded = await manager.open(keys.again());
    expect(
      await upgraded.query(
        'SELECT id, kind, name, mime_type, file_id, thumbnail_id FROM attachments',
      ),
    ).toEqual([
      {
        id: photo,
        kind: 'photo',
        name: 'Beach.jpg',
        mime_type: 'image/jpeg',
        file_id: file,
        thumbnail_id: null,
      },
    ]);
    // Only the types Daybook stores, and only file ids, never paths.
    await expect(
      upgraded.execute(
        `INSERT INTO attachments (id, owner_type, owner_id, kind, name, mime_type, byte_size, sha256,
           file_id, created_at, updated_at)
         VALUES (?, 'journal_entry', ?, 'audio', 'Note', 'text/html', 1, ?, ?, 'x', 'x')`,
        [pdf, entry, 'c'.repeat(64), '7a1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f64'],
      ),
    ).rejects.toThrow();
    await expect(
      upgraded.execute(
        `INSERT INTO attachments (id, owner_type, owner_id, kind, name, mime_type, byte_size, sha256,
           file_id, created_at, updated_at)
         VALUES (?, 'journal_entry', ?, 'audio', 'Note', 'audio/webm', 1, ?, '../../databases/daybook', 'x', 'x')`,
        [pdf, entry, 'c'.repeat(64)],
      ),
    ).rejects.toThrow();
    await manager.close();
  });

  it('rolls back a failing migration and leaves the version unchanged', async () => {
    const { driver } = setup();
    const keys = keyPair();
    await (await new DatabaseManager(driver).open(keys.first)).close();
    const broken: Migration = {
      version: NEXT,
      description: 'broken',
      sql: 'CREATE TABLE ok_table (x INTEGER); NOT VALID SQL;',
    };
    await expect(
      new DatabaseManager(driver, [...schemaMigrations, broken]).open(keys.again()),
    ).rejects.toThrow();
    const manager = new DatabaseManager(driver);
    const db = await manager.open(keys.again());
    expect(await db.query('PRAGMA user_version')).toEqual([{ user_version: LATEST }]);
    expect(await db.query("SELECT name FROM sqlite_schema WHERE name = 'ok_table'")).toEqual([]);
    await manager.close();
  });

  it('refuses to open a database newer than the app', async () => {
    const { driver } = setup();
    const keys = keyPair();
    const v2: Migration = {
      version: NEXT,
      description: 'future',
      sql: 'CREATE TABLE future (x INTEGER);',
    };
    await (await new DatabaseManager(driver, [...schemaMigrations, v2]).open(keys.first)).close();
    await expect(new DatabaseManager(driver).open(keys.again())).rejects.toThrow(
      /newer than this app/,
    );
  });

  it('holds the cross-tab lock while open and refuses a second opener', async () => {
    let held = false;
    const acquireLock = async () => {
      if (held) return null;
      held = true;
      return () => {
        held = false;
      };
    };
    const images = createIdbImageStore(createMemoryIdbStore());
    const keys = keyPair();
    const first = new DatabaseManager(createWebSqliteDriver({ images, acquireLock }));
    await first.open(keys.first);
    await expect(
      new DatabaseManager(createWebSqliteDriver({ images, acquireLock })).open(keys.again()),
    ).rejects.toThrow(/another tab/);
    await first.close();
    expect(held).toBe(false);
  });
});
