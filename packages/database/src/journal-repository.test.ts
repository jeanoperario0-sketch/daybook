import {
  createId,
  type JournalCategoryId,
  type JournalEntryContent,
  type JournalEntryId,
  type LocalDate,
} from '@daybook/core';
import {
  SNIPPET_MARK_END,
  SNIPPET_MARK_START,
  type JournalRepository,
} from '@daybook/repositories';
import { DataKey } from '@daybook/security';
import { afterEach, describe, expect, it } from 'vitest';
import { createJournalRepository, toFtsQuery } from './journal-repository';
import { DatabaseManager } from './manager';
import { schemaMigrations } from './schema';
import { splitSqlStatements } from './sql-split';
import { createTestDriver, type DriverFlavor } from './testing';

const day = (value: string) => value as LocalDate;
const T0 = '2026-12-21T09:00:00.000Z';
const T1 = '2026-12-21T09:05:00.000Z';
const T2 = '2026-12-21T09:10:00.000Z';

const content = (overrides: Partial<JournalEntryContent> = {}): JournalEntryContent => ({
  entryDate: day('2026-12-21'),
  title: 'Harbour walk',
  body: 'Gulls over the water. Coffee at the kiosk.',
  status: 'saved',
  isFavorite: false,
  categoryId: null,
  tagNames: [],
  ...overrides,
});

const managers: DatabaseManager[] = [];
afterEach(async () => {
  for (const manager of managers.splice(0)) await manager.close();
});

const open = async (flavor: DriverFlavor) => {
  const driver = createTestDriver(flavor);
  const key = DataKey.generate();
  const bytes = key.exportBytes();
  const manager = new DatabaseManager(driver);
  await manager.open(key);
  managers.push(manager);
  const repo = createJournalRepository(() => manager.connection());
  const reopen = async () => {
    await manager.close();
    const next = new DatabaseManager(driver);
    await next.open(DataKey.adopt(new Uint8Array(bytes)));
    managers.push(next);
    return { manager: next, repo: createJournalRepository(() => next.connection()) };
  };
  return { manager, repo, reopen };
};

const create = async (
  repo: JournalRepository,
  overrides: Partial<JournalEntryContent> = {},
  now = T0,
) => {
  const result = await repo.create({ id: createId<'journal-entry'>(), ...content(overrides) }, now);
  if (!result.ok) throw result.error;
  return result.value;
};

describe('FTS query building', () => {
  it('quotes each word as a prefix term and drops operators and punctuation', () => {
    expect(toFtsQuery('Harbour walk')).toBe('"Harbour"* "walk"*');
    expect(toFtsQuery('"OR" NEAR( a* -b')).toBe('"OR"* "NEAR"* "a"* "b"*');
    expect(toFtsQuery('  ...  ')).toBeNull();
  });

  it('keeps trigger bodies whole when splitting the journal migration for Android', () => {
    const statements = splitSqlStatements(schemaMigrations[1]!.sql);
    const triggers = statements.filter((statement) => /^CREATE TRIGGER/.test(statement));
    expect(triggers).toHaveLength(3);
    for (const trigger of triggers) expect(trigger).toMatch(/END$/);
  });
});

describe.each<DriverFlavor>(['web', 'android-bridge'])('journal repository (%s)', (flavor) => {
  it('creates an entry with normalized tags and reads it back', async () => {
    const { repo } = await open(flavor);
    const entry = await create(repo, { tagNames: ['#Travel', 'travel', ' Morning  pages '] });
    expect(entry).toMatchObject({
      title: 'Harbour walk',
      version: 1,
      createdAt: T0,
      updatedAt: T0,
      isFavorite: false,
      status: 'saved',
    });
    expect(entry.tags.map((tag) => tag.name)).toEqual(['Morning pages', 'Travel']);
    expect(await repo.get(entry.id)).toEqual(entry);
  });

  it('treats a repeated create as the same entry, not a duplicate', async () => {
    const { repo } = await open(flavor);
    const id = createId<'journal-entry'>();
    const first = await repo.create({ id, ...content() }, T0);
    const second = await repo.create({ id, ...content({ title: 'Changed' }) }, T1);
    expect(second).toEqual(first);
    expect((await repo.search({})).total).toBe(1);
  });

  it('updates with the expected version, keeps created_at and moves updated_at', async () => {
    const { repo } = await open(flavor);
    const entry = await create(repo, { tagNames: ['old'] });
    const updated = await repo.update(
      entry.id,
      1,
      content({ title: 'New title', tagNames: ['new'] }),
      T1,
    );
    expect(updated.ok && updated.value).toMatchObject({
      title: 'New title',
      version: 2,
      createdAt: T0,
      updatedAt: T1,
    });
    expect(updated.ok && updated.value.tags.map((tag) => tag.name)).toEqual(['new']);
    expect(await repo.listTags()).toEqual([expect.objectContaining({ name: 'new' })]);
  });

  it('refuses a stale version as a conflict and a missing entry as not found', async () => {
    const { repo } = await open(flavor);
    const entry = await create(repo);
    await repo.update(entry.id, 1, content({ title: 'First edit' }), T1);
    const stale = await repo.update(entry.id, 1, content({ title: 'Stale edit' }), T2);
    expect(!stale.ok && stale.error.kind).toBe('conflict');
    expect((await repo.get(entry.id))?.title).toBe('First edit');
    const missing = await repo.update(createId(), 1, content(), T2);
    expect(!missing.ok && missing.error.kind).toBe('not-found');
  });

  it('rolls back an update that names a category that does not exist', async () => {
    const { repo } = await open(flavor);
    const entry = await create(repo);
    const result = await repo.update(
      entry.id,
      1,
      content({ title: 'Should not stick', categoryId: createId<'journal-category'>() }),
      T1,
    );
    expect(result.ok).toBe(false);
    expect(await repo.get(entry.id)).toEqual(entry);
  });

  it('hides a removed entry everywhere, restores it, and purges it for good', async () => {
    const { repo, manager } = await open(flavor);
    const entry = await create(repo, { tagNames: ['gone'], isFavorite: true });
    expect((await repo.remove(entry.id, T1)).ok).toBe(true);

    expect(await repo.get(entry.id)).toBeUndefined();
    expect((await repo.search({ text: 'gulls' })).total).toBe(0);
    expect(await repo.stats()).toEqual({ totalEntries: 0, drafts: 0, favorites: 0 });
    expect(await repo.activity(day('2026-12-01'), day('2026-12-31'))).toEqual([]);
    expect(await repo.listTags()).toEqual([]);
    expect((await repo.update(entry.id, 2, content(), T2)).ok).toBe(false);
    const recreate = await repo.create({ id: entry.id, ...content() }, T2);
    expect(!recreate.ok && recreate.error.kind).toBe('not-found');

    const restored = await repo.restore(entry.id, T2);
    expect(restored.ok && restored.value.createdAt).toBe(T0);
    expect((await repo.search({ text: 'gulls' })).total).toBe(1);

    await repo.remove(entry.id, T2);
    expect(await repo.purgeRemoved('2026-12-21T09:09:00.000Z')).toBe(0);
    expect(await repo.purgeRemoved('2026-12-21T10:00:00.000Z')).toBe(1);
    const db = manager.connection();
    expect(await db.query('SELECT count(*) AS n FROM journal_entries')).toEqual([{ n: 0 }]);
    expect(await db.query('SELECT count(*) AS n FROM journal_search')).toEqual([{ n: 0 }]);
    expect(await db.query('SELECT count(*) AS n FROM journal_tags')).toEqual([{ n: 0 }]);
  });

  it('finds words in titles and text, by prefix, ignoring case and accents', async () => {
    const { repo } = await open(flavor);
    const walk = await create(repo);
    await create(repo, { title: 'Café notes', body: 'Rainy afternoon reading.' });
    const titleHit = await repo.search({ text: 'harb' });
    expect(titleHit.entries.map((entry) => entry.id)).toEqual([walk.id]);
    const accent = await repo.search({ text: 'cafe' });
    expect(accent.entries.map((entry) => entry.title)).toEqual(['Café notes']);
    const both = await repo.search({ text: 'GULLS coffee' });
    expect(both.total).toBe(1);
    expect(both.entries[0]!.snippet).toContain(`${SNIPPET_MARK_START}Gulls${SNIPPET_MARK_END}`);
    expect((await repo.search({ text: 'gulls rainy' })).total).toBe(0);
    expect((await repo.search({ text: '"* NEAR( OR' })).total).toBe(0);
  });

  it('reindexes text when an entry changes', async () => {
    const { repo } = await open(flavor);
    const entry = await create(repo);
    await repo.update(entry.id, 1, content({ body: 'Mountains instead.' }), T1);
    expect((await repo.search({ text: 'gulls' })).total).toBe(0);
    expect((await repo.search({ text: 'mountains' })).total).toBe(1);
  });

  it('filters by date, category, tags, favorites and status, and sorts both ways', async () => {
    const { repo } = await open(flavor);
    const category = await repo.createCategory('Travel', T0);
    if (!category.ok) throw category.error;
    const travel = category.value.id as JournalCategoryId;
    const a = await create(repo, {
      entryDate: day('2026-12-01'),
      title: 'A',
      tagNames: ['sea', 'walk'],
    });
    const b = await create(repo, {
      entryDate: day('2026-12-10'),
      title: 'B',
      categoryId: travel,
      tagNames: ['sea'],
      isFavorite: true,
    });
    const c = await create(repo, { entryDate: day('2026-12-20'), title: 'C', status: 'draft' });
    const ids = async (query: Parameters<JournalRepository['search']>[0]) =>
      (await repo.search(query)).entries.map((entry) => entry.id);

    expect(await ids({})).toEqual([c.id, b.id, a.id]);
    expect(await ids({ sort: 'oldest' })).toEqual([a.id, b.id, c.id]);
    expect(await ids({ from: day('2026-12-05'), to: day('2026-12-15') })).toEqual([b.id]);
    expect(await ids({ categoryId: travel })).toEqual([b.id]);
    const tags = await repo.listTags();
    const sea = tags.find((tag) => tag.name === 'sea')!.id;
    const walkTag = tags.find((tag) => tag.name === 'walk')!.id;
    expect(await ids({ tagIds: [sea] })).toEqual([b.id, a.id]);
    expect(await ids({ tagIds: [sea, walkTag] })).toEqual([a.id]);
    expect(await ids({ favoritesOnly: true })).toEqual([b.id]);
    expect(await ids({ status: 'draft' })).toEqual([c.id]);
    const page = await repo.search({ limit: 1, offset: 1 });
    expect(page).toMatchObject({ total: 3, entries: [expect.objectContaining({ id: b.id })] });
  });

  it('counts saved entries, drafts and favorites, and reports activity by day', async () => {
    const { repo } = await open(flavor);
    await create(repo, { entryDate: day('2026-12-03') });
    await create(repo, { entryDate: day('2026-12-03'), isFavorite: true });
    await create(repo, { entryDate: day('2026-12-09'), status: 'draft' });
    await create(repo, { entryDate: day('2026-11-30') });
    expect(await repo.stats()).toEqual({ totalEntries: 3, drafts: 1, favorites: 1 });
    // Drafts are not counted, matching the totals.
    expect(await repo.activity(day('2026-12-01'), day('2026-12-31'))).toEqual([
      { date: '2026-12-03', count: 2 },
    ]);
  });

  it('toggles a favorite and bumps the version', async () => {
    const { repo } = await open(flavor);
    const entry = await create(repo);
    const result = await repo.setFavorite(entry.id, true, T1);
    expect(result.ok && result.value).toMatchObject({
      isFavorite: true,
      version: 2,
      updatedAt: T1,
    });
  });

  it('creates categories once, whatever the letter case', async () => {
    const { repo } = await open(flavor);
    const first = await repo.createCategory(' Work ', T0);
    const again = await repo.createCategory('work', T1);
    expect(first.ok && again.ok && again.value.id === first.value.id).toBe(true);
    expect(await repo.listCategories()).toEqual([{ id: first.ok && first.value.id, name: 'Work' }]);
    expect((await repo.createCategory('   ', T1)).ok).toBe(false);
  });

  it('keeps entries, tags and the search index after closing and reopening', async () => {
    const { repo, reopen } = await open(flavor);
    const entry = await create(repo, { tagNames: ['kept'] });
    const { repo: after } = await reopen();
    expect(await after.get(entry.id)).toEqual(entry);
    expect((await after.search({ text: 'kiosk' })).entries.map((found) => found.id)).toEqual([
      entry.id as JournalEntryId,
    ]);
  });
});
