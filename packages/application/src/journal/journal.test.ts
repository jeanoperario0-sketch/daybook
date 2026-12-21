import type { Clock, JournalEntry, JournalEntryContent, LocalDate } from '@daybook/core';
import { describe, expect, it, vi } from 'vitest';
import { createApplicationServices } from '../services';
import { createTestSecurity } from '../testing';
import { EditorSession } from './editor-session';

const PIN = '482915';
const day = (value: string) => value as LocalDate;

const movableClock = () => {
  let now = Date.parse('2026-12-21T09:00:00.000Z');
  const clock: Clock = { now: () => new Date(now) };
  return { clock, advance: (ms: number) => (now += ms) };
};

/** Timers the test fires by hand, so autosave timing is exact. */
const manualTimers = () => {
  const pending = new Map<number, () => void>();
  let next = 0;
  return {
    setTimer: (callback: () => void) => {
      next += 1;
      pending.set(next, callback);
      return next;
    },
    clearTimer: (handle: unknown) => void pending.delete(handle as number),
    get count() {
      return pending.size;
    },
    fire: () => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback();
    },
  };
};

const unlocked = async () => {
  const { clock, advance } = movableClock();
  const security = createTestSecurity(clock);
  const services = createApplicationServices({ clock, security: security.support() });
  await services.lock.start();
  const setup = await services.lock.setupPin(PIN);
  if (!setup.ok) throw new Error('setup failed');
  const restart = async () => {
    await services.lock.lock();
    const next = createApplicationServices({ clock, security: security.support() });
    await next.lock.start();
    const result = await next.lock.unlock(PIN);
    if (!result.ok) throw new Error('unlock failed');
    return next;
  };
  return { services, journal: services.journal, advance, restart };
};

const content = (overrides: Partial<JournalEntryContent> = {}): JournalEntryContent => ({
  entryDate: day('2026-12-21'),
  title: 'Harbour walk',
  body: 'Gulls over the water.',
  status: 'saved',
  isFavorite: false,
  categoryId: null,
  tagNames: [],
  ...overrides,
});

const session = (
  journal: ReturnType<typeof createApplicationServices>['journal'],
  timers = manualTimers(),
  entry: JournalEntry | null = null,
) =>
  new EditorSession({
    service: journal,
    entry,
    initial: { entryDate: day('2026-12-21') },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

describe('JournalService', () => {
  it('validates content before saving', async () => {
    const { journal } = await unlocked();
    const id = crypto.randomUUID() as never;
    expect(await journal.create(id, content({ title: '', body: '  ' }))).toMatchObject({
      ok: false,
      error: { kind: 'invalid' },
    });
    expect(await journal.create(id, content({ entryDate: day('2026-02-30') }))).toMatchObject({
      ok: false,
      error: { kind: 'invalid', message: 'Choose a valid date.' },
    });
    expect(await journal.create(id, content({ title: 'x'.repeat(201) }))).toMatchObject({
      ok: false,
    });
  });

  it('notifies listeners after every write, not after reads', async () => {
    const { journal } = await unlocked();
    const listener = vi.fn();
    journal.subscribe(listener);
    const id = crypto.randomUUID() as never;
    await journal.create(id, content());
    await journal.search({});
    await journal.setFavorite(id, true);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(journal.getRevision()).toBe(2);
  });

  it('purges entries deleted in an earlier session on the next unlock', async () => {
    const { journal, restart, advance } = await unlocked();
    const id = crypto.randomUUID() as never;
    await journal.create(id, content());
    await journal.remove(id);
    advance(1000);
    const next = await restart();
    expect((await next.journal.restore(id)).ok).toBe(false);
  });

  it('keeps entries across a restart', async () => {
    const { journal, restart } = await unlocked();
    const id = crypto.randomUUID() as never;
    await journal.create(id, content({ tagNames: ['kept'] }));
    const next = await restart();
    expect(await next.journal.get(id)).toMatchObject({
      title: 'Harbour walk',
      tags: [{ name: 'kept' }],
    });
  });
});

describe('EditorSession', () => {
  it('stores nothing for a new entry until something is written', async () => {
    const { journal } = await unlocked();
    const timers = manualTimers();
    const editor = session(journal, timers);
    expect(editor.getSnapshot().state).toBe('empty');
    editor.edit({ title: '   ' });
    expect(timers.count).toBe(0);
    expect(await editor.flush()).toBe(true);
    expect((await journal.search({})).total).toBe(0);
  });

  it('autosaves after a pause, as a draft, and then updates in place', async () => {
    const { journal } = await unlocked();
    const timers = manualTimers();
    const editor = session(journal, timers);
    editor.edit({ title: 'Harbour' });
    editor.edit({ title: 'Harbour walk' });
    expect(editor.getSnapshot().state).toBe('unsaved');
    expect(timers.count).toBe(1);
    timers.fire();
    await vi.waitFor(() => expect(editor.getSnapshot().state).toBe('saved'));
    const first = editor.getSnapshot().entry!;
    expect(first).toMatchObject({ title: 'Harbour walk', status: 'draft', version: 1 });

    editor.edit({ body: 'Gulls.' });
    timers.fire();
    await vi.waitFor(() => expect(editor.getSnapshot().entry?.version).toBe(2));
    expect(editor.getSnapshot().entry).toMatchObject({
      createdAt: first.createdAt,
      body: 'Gulls.',
    });
    expect((await journal.search({})).total).toBe(1);
  });

  it('never creates two entries when saves overlap', async () => {
    const { journal } = await unlocked();
    const editor = session(journal);
    editor.edit({ title: 'Once' });
    const saves = await Promise.all([
      editor.flush(),
      editor.save('saved'),
      editor.flush(),
      editor.save('saved'),
    ]);
    expect(saves).toEqual([true, true, true, true]);
    const page = await journal.search({});
    expect(page.total).toBe(1);
    expect(page.entries[0]).toMatchObject({ title: 'Once', status: 'saved' });
  });

  it('saves edits made while a save is running right after it', async () => {
    const { journal } = await unlocked();
    const editor = session(journal);
    editor.edit({ title: 'One' });
    const pending = editor.flush();
    editor.edit({ title: 'One, two' });
    await pending;
    expect(await editor.flush()).toBe(true);
    expect(editor.getSnapshot()).toMatchObject({ state: 'saved', entry: { title: 'One, two' } });
  });

  it('reports a conflict instead of overwriting a newer version, and resolves it either way', async () => {
    const { journal } = await unlocked();
    const editor = session(journal);
    editor.edit({ title: 'Mine' });
    await editor.flush();
    const id = editor.getSnapshot().id;
    // Someone else saves a newer version.
    await journal.update(id, 1, content({ title: 'Theirs', status: 'draft' }));

    editor.edit({ title: 'Mine, edited' });
    expect(await editor.flush()).toBe(false);
    expect(editor.getSnapshot().state).toBe('conflict');
    expect((await journal.get(id))?.title).toBe('Theirs');

    expect(await editor.keepMine()).toBe(true);
    expect((await journal.get(id))?.title).toBe('Mine, edited');

    await journal.update(id, (await journal.get(id))!.version, content({ title: 'Theirs again' }));
    editor.edit({ title: 'Mine again' });
    await editor.flush();
    await editor.keepStored();
    expect(editor.getSnapshot()).toMatchObject({
      state: 'saved',
      content: { title: 'Theirs again' },
    });
  });

  it('stops saving once the entry is deleted', async () => {
    const { journal } = await unlocked();
    const editor = session(journal);
    editor.edit({ title: 'Short-lived' });
    await editor.flush();
    await journal.remove(editor.getSnapshot().id);
    editor.edit({ title: 'Too late' });
    expect(await editor.flush()).toBe(false);
    expect(editor.getSnapshot().state).toBe('deleted');
  });

  it('keeps changes on screen and retries when a save fails', async () => {
    const { journal, services } = await unlocked();
    const editor = session(journal);
    editor.edit({ title: 'Before lock' });
    await editor.flush();
    // The database is closed underneath the editor.
    await services.lock.lock();
    editor.edit({ title: 'While locked' });
    expect(await editor.flush()).toBe(false);
    expect(editor.getSnapshot()).toMatchObject({
      state: 'error',
      content: { title: 'While locked' },
    });
    expect(editor.hasUnsavedChanges).toBe(true);
    await services.lock.unlock(PIN);
    expect(await editor.flush()).toBe(true);
    expect((await journal.get(editor.getSnapshot().id))?.title).toBe('While locked');
  });

  it('saves pending changes before the app locks', async () => {
    const { journal, services, restart } = await unlocked();
    const timers = manualTimers();
    const editor = session(journal, timers);
    services.lock.addBeforeLock(() => editor.flush());
    editor.edit({ title: 'Typed just before locking' });
    expect(timers.count).toBe(1);
    const next = await restart();
    const page = await next.journal.search({});
    expect(page.entries.map((entry) => entry.title)).toEqual(['Typed just before locking']);
  });
});
