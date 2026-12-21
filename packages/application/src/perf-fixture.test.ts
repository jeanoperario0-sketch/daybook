/// <reference types="node" />
// Node-only: it writes the fixture files to disk.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addDays,
  createId,
  EVERY_DAY,
  startOfMonth,
  toLocalDate,
  type CalendarEventId,
  type HabitId,
  type ImageProcessor,
  type JournalEntryId,
  type LocalDate,
  type TaskId,
} from '@daybook/core';
import { describe, expect, it } from 'vitest';
import { createTestDevice, resultValue as value } from './testing';

/**
 * Builds a large Daybook and saves it as a backup for the browser performance
 * test (apps/web/e2e/qa/performance.spec.ts), and times the main queries in
 * Node. Runs only when DAYBOOK_PERF_OUT names an output folder:
 *
 *   DAYBOOK_PERF_OUT=<folder> pnpm exec vitest run packages/application/src/perf-fixture.test.ts
 */
const OUT = process.env['DAYBOOK_PERF_OUT'];
const ENTRIES = Number(process.env['DAYBOOK_PERF_ENTRIES'] ?? 3000);

/** A real 1×1 JPEG, padded with comment segments to a realistic photo size. */
const TINY_JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  ),
  (char) => char.charCodeAt(0),
);
const paddedJpeg = (bytes: number, seed: number) => {
  const segments: Uint8Array[] = [];
  let left = bytes;
  while (left > 0) {
    const size = Math.min(65_533, left);
    const segment = new Uint8Array(size + 4);
    segment.set([0xff, 0xfe, (size + 2) >> 8, (size + 2) & 0xff]);
    for (let i = 4; i < segment.length; i += 1) segment[i] = (i * 31 + seed) & 0xff;
    segments.push(segment);
    left -= size;
  }
  const out = new Uint8Array(TINY_JPEG.length + segments.reduce((n, s) => n + s.length, 0));
  out.set(TINY_JPEG.subarray(0, 2));
  let offset = 2;
  for (const segment of segments) {
    out.set(segment, offset);
    offset += segment.length;
  }
  out.set(TINY_JPEG.subarray(2), offset);
  return out;
};

/** Keeps the photo as given (it is already a small JPEG); the thumbnail is the bare 1×1 image. */
const passThroughImages: ImageProcessor = {
  process: async (bytes) => ({
    photo: { bytes, type: 'image/jpeg', width: 1, height: 1 },
    thumbnail: { bytes: TINY_JPEG, type: 'image/jpeg', width: 1, height: 1 },
  }),
};

const WORDS =
  'harbour gulls morning coffee rain walk letter garden train bread market lamp tide quiet friend window evening river ' +
  'stone kitchen book music field cloud bicycle bridge orchard lantern ferry meadow pebble journal';
const words = WORDS.split(' ');
const sentence = (seed: number, length: number) =>
  Array.from({ length }, (_, i) => words[(seed * 7 + i * 13) % words.length]).join(' ');

const time = async <T>(work: () => Promise<T>) => {
  const start = performance.now();
  const result = await work();
  return { ms: Math.round(performance.now() - start), result };
};

describe.skipIf(!OUT)('performance fixture', () => {
  it('builds a large diary, times queries and saves a backup', { timeout: 1_800_000 }, async () => {
    const device = await createTestDevice({ start: Date.now(), images: passThroughImages });
    const { services } = device;
    const today = toLocalDate(new Date());
    const timings: Record<string, number> = {};

    // Journal: one entry a day going back ENTRIES days, about 120 words each, with tags.
    const writeTimes: number[] = [];
    let batchStart = performance.now();
    for (let i = 0; i < ENTRIES; i += 1) {
      const id = createId<'journal-entry'>() as JournalEntryId;
      value(
        await services.journal.create(id, {
          entryDate: addDays(today, -i) as LocalDate,
          title: `${sentence(i, 3)} ${i}`,
          body: Array.from({ length: 6 }, (_, p) => sentence(i + p, 20)).join('\n\n'),
          status: 'saved',
          isFavorite: i % 25 === 0,
          categoryId: null,
          tagNames: [words[i % 12]!, words[(i + 5) % 17]!],
        }),
      );
      if ((i + 1) % 500 === 0) {
        writeTimes.push(Math.round((performance.now() - batchStart) / 500));
        batchStart = performance.now();
      }
    }
    timings['journalWriteMsPerEntryBy500'] = writeTimes.at(-1) ?? 0;

    // One album entry with 20 photos of about 350 KB each.
    const album = createId<'journal-entry'>() as JournalEntryId;
    value(
      await services.journal.create(album, {
        entryDate: today,
        title: 'Lighthouse album',
        body: 'Twenty photos from the cliff path.',
        status: 'saved',
        isFavorite: true,
        categoryId: null,
        tagNames: ['photos'],
      }),
    );
    for (let p = 0; p < 20; p += 1) {
      value(await services.media.attachPhoto(album, paddedJpeg(350_000, p), `Cliff ${p + 1}`));
    }

    // Tasks, events in this month, habits with a year of history.
    for (let t = 0; t < 400; t += 1) {
      value(
        await services.todos.create(createId() as TaskId, {
          title: `${sentence(t, 4)} ${t}`,
          notes: '',
          priority: (t % 4) as 0 | 1 | 2 | 3,
          dueDate: addDays(today, (t % 60) - 30) as LocalDate,
          categoryId: null,
          repeat: null,
        }),
      );
    }
    const monthStart = startOfMonth(today);
    for (let e = 0; e < 120; e += 1) {
      const day = addDays(monthStart, e % 28) as LocalDate;
      const hour = 7 + (e % 12);
      value(
        await services.events.create(createId() as CalendarEventId, {
          title: `${sentence(e, 3)} ${e}`,
          description: '',
          location: '',
          allDay: e % 10 === 0,
          startDate: day,
          startTime: e % 10 === 0 ? null : (`${String(hour).padStart(2, '0')}:00` as never),
          endDate: day,
          endTime: e % 10 === 0 ? null : (`${String(hour + 1).padStart(2, '0')}:30` as never),
        }),
      );
    }
    for (let h = 0; h < 6; h += 1) {
      const id = createId() as HabitId;
      value(
        await services.habits.create(id, {
          name: `Habit ${h + 1}`,
          description: '',
          schedule: EVERY_DAY,
          startDate: addDays(today, -365) as LocalDate,
        }),
      );
      for (let d = 0; d < 365; d += 1) {
        if ((d + h) % 3 !== 0)
          value(await services.habits.setDone(id, addDays(today, -d) as LocalDate, true));
      }
    }

    // Query timings in Node (the browser repeats them through the UI).
    timings['journalFirstPageMs'] = (await time(() => services.journal.search({ limit: 50 }))).ms;
    const search = await time(() => services.journal.search({ text: 'lantern ferry', limit: 50 }));
    timings['journalSearchMs'] = search.ms;
    timings['journalSearchMatches'] = search.result.total;
    timings['journalStatsMs'] = (await time(() => services.journal.stats())).ms;
    timings['habitSummariesMs'] = (await time(() => services.habits.summaries())).ms;

    // Unlock cost with a large database: restart (lock, rebuild, unlock).
    const restarted = await time(() => device.restart(services));
    timings['restartWithUnlockMs'] = restarted.ms;

    const backup = value(await restarted.result.backup.create());
    timings['backupBytes'] = backup.bytes.length;

    mkdirSync(OUT!, { recursive: true });
    writeFileSync(join(OUT!, 'large.daybook'), backup.bytes);
    writeFileSync(
      join(OUT!, 'large.json'),
      JSON.stringify({ recoveryKey: device.recoveryKey, entries: ENTRIES, timings }, null, 2),
    );
    expect(search.result.total).toBeGreaterThan(0);
  });
});
