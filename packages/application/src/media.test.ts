import {
  createId,
  type Clock,
  type ImageProcessor,
  type JournalEntryId,
  type LocalDate,
} from '@daybook/core';
import { createMemoryBlobStore } from '@daybook/storage';
import { describe, expect, it } from 'vitest';
import { createApplicationServices, type ApplicationServices } from './services';
import { createTestSecurity } from './testing';

const PIN = '482915';
const HOUR = 3_600_000;

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(
    values.flatMap((value) =>
      typeof value === 'string' ? [...value].map((char) => char.charCodeAt(0)) : [value],
    ),
  );

/** A JPEG-looking file whose content names it, so tests can follow it through encryption. */
const jpeg = (label: string) => bytes(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, label);
const png = (width: number, height: number) => {
  const out = new Uint8Array(40);
  out.set(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 'IHDR'));
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
};
const webm = (label: string) => bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f, label);

/** Stands in for the canvas: "re-encodes" by labelling the output, and records what it saw. */
const fakeImages = () => {
  const seen: string[] = [];
  const images: ImageProcessor = {
    process: async (input, type) => {
      seen.push(type);
      if (new TextDecoder().decode(input).includes('undecodable')) {
        const { ImageDecodeError } = await import('@daybook/core');
        throw new ImageDecodeError();
      }
      return {
        photo: { bytes: jpeg('processed photo'), type: 'image/jpeg', width: 2560, height: 1920 },
        thumbnail: { bytes: jpeg('processed thumb'), type: 'image/jpeg', width: 480, height: 360 },
      };
    },
  };
  return { images, seen };
};

const plainIn = (files: Map<string, Uint8Array>, text: string) =>
  [...files.values()].some((file) => new TextDecoder('latin1').decode(file).includes(text));

const device = async (clockStart = new Date(2026, 11, 21, 9, 0).getTime()) => {
  let now = clockStart;
  const clock: Clock = { now: () => new Date(now) };
  const security = createTestSecurity(clock);
  const files = createMemoryBlobStore();
  const { images } = fakeImages();
  const build = () =>
    createApplicationServices({ clock, security: security.support(), media: { files, images } });
  const services = build();
  await services.lock.start();
  const setup = await services.lock.setupPin(PIN);
  if (!setup.ok) throw new Error('setup failed');
  const restart = async (current: ApplicationServices) => {
    await current.lock.lock();
    const next = build();
    await next.lock.start();
    const result = await next.lock.unlock(PIN);
    if (!result.ok) throw new Error('unlock failed');
    return next;
  };
  return {
    services,
    files: files.files,
    store: files,
    recoveryKey: setup.recoveryKey,
    restart,
    advance: (ms: number) => (now += ms),
  };
};

const newEntry = async (services: ApplicationServices, title = 'Harbour walk') => {
  const id = createId<'journal-entry'>() as JournalEntryId;
  const result = await services.journal.create(id, {
    entryDate: '2026-12-21' as LocalDate,
    title,
    body: 'Gulls everywhere.',
    status: 'saved',
    isFavorite: false,
    categoryId: null,
    tagNames: [],
  });
  if (!result.ok) throw new Error('entry failed');
  return id;
};

const value = <T>(result: { ok: true; value: T } | { ok: false; error: { message: string } }) => {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe('MediaService photos', () => {
  it('re-encodes, encrypts and stores a photo and its thumbnail outside the database', async () => {
    const { services, files } = await device();
    const entry = await newEntry(services);
    const photo = value(await services.media.attachPhoto(entry, jpeg('original with location')));

    expect(photo).toMatchObject({
      kind: 'photo',
      mimeType: 'image/jpeg',
      width: 2560,
      hasThumbnail: true,
    });
    expect(photo).not.toHaveProperty('fileId');
    expect(files.size).toBe(2);
    expect(plainIn(files, 'processed')).toBe(false);
    expect(plainIn(files, 'original')).toBe(false);

    const original = value(await services.media.read(photo.id));
    expect(new TextDecoder().decode(original.bytes)).toContain('processed photo');
    expect(original.type).toBe('image/jpeg');
    const thumb = value(await services.media.read(photo.id, 'thumbnail'));
    expect(new TextDecoder().decode(thumb.bytes)).toContain('processed thumb');
    expect(await services.media.list(entry)).toEqual([photo]);
  });

  it('checks what a file really is, how large it is, and whether it opens', async () => {
    const { services, files } = await device();
    const entry = await newEntry(services);
    const refusal = async (input: Uint8Array) => {
      const result = await services.media.attachPhoto(entry, input);
      return result.ok ? 'accepted' : result.error.message;
    };
    expect(await refusal(bytes('<svg onload="alert(1)"></svg>'))).toMatch(/Only photos/);
    expect(await refusal(bytes('<!DOCTYPE html><script>'))).toMatch(/Only photos/);
    expect(await refusal(bytes('MZ', 0x90, 0, 3, 0))).toMatch(/Only photos/);
    expect(await refusal(new Uint8Array())).toMatch(/empty/);
    expect(await refusal(new Uint8Array(41 * 1024 * 1024).fill(0xff))).toMatch(/up to 40 MB/);
    expect(await refusal(png(20_000, 20_000))).toMatch(/too large/);
    expect(await refusal(jpeg('undecodable'))).toMatch(/could not be opened/);
    expect(files.size).toBe(0);
    expect(await services.media.list(entry)).toEqual([]);
  });

  it('leaves no file behind when the record cannot be saved', async () => {
    const { services, files } = await device();
    // Not a valid owner id: the database refuses the row after the files were written.
    const result = await services.media.attachPhoto('not-an-id', jpeg('x'));
    expect(result.ok).toBe(false);
    expect(files.size).toBe(0);
  });
});

describe('MediaService recordings', () => {
  it('keeps real recordings only, renames them and survives a restart', async () => {
    const { services, files, restart } = await device();
    const entry = await newEntry(services);
    const refused = await services.media.attachRecording(entry, jpeg('not audio'), 1000);
    expect(!refused.ok && refused.error.message).toMatch(/not in a format/);

    const note = value(await services.media.attachRecording(entry, webm('hello'), 61_400));
    expect(note).toMatchObject({
      kind: 'audio',
      mimeType: 'audio/webm',
      durationMs: 61_400,
      name: 'Voice note 09:00',
    });
    expect(files.size).toBe(1);
    const renamed = value(await services.media.rename(note.id, note.version, 'Gull noise'));
    expect(renamed.name).toBe('Gull noise');
    const blank = await services.media.rename(note.id, renamed.version, '  ');
    expect(!blank.ok && blank.error.message).toBe('Give it a name.');

    const next = await restart(services);
    const read = value(await next.media.read(note.id));
    expect(new TextDecoder().decode(read.bytes)).toContain('hello');
    expect((await next.media.list(entry)).map((a) => a.name)).toEqual(['Gull noise']);
  });
});

describe('content keys', () => {
  it('exist only while Daybook is unlocked, cannot be exported, and differ by purpose', async () => {
    const { services } = await device();
    const attachments = services.lock.contentKey('attachments');
    const backup = services.lock.contentKey('backup');
    expect(attachments.extractable).toBe(false);
    expect(attachments).not.toBe(backup);
    const entry = await newEntry(services);
    const note = value(await services.media.attachRecording(entry, webm('x'), 1000));
    await services.lock.lock();
    expect(() => services.lock.contentKey('attachments')).toThrow();
    await expect(services.media.read(note.id)).rejects.toThrow('locked');
  });
});

describe('MediaService clean-up', () => {
  it('deletes removed attachments and their files after the next unlock, unless restored', async () => {
    const { services, files, restart, advance } = await device();
    const entry = await newEntry(services);
    const kept = value(await services.media.attachPhoto(entry, jpeg('a')));
    const restored = value(await services.media.attachRecording(entry, webm('b'), 1000));
    const removed = value(await services.media.attachRecording(entry, webm('c'), 1000));
    value(await services.media.remove(restored.id));
    value(await services.media.restore(restored.id));
    value(await services.media.remove(removed.id));
    expect(files.size).toBe(4);

    advance(HOUR);
    const next = await restart(services);
    expect(files.size).toBe(3);
    expect((await next.media.list(entry)).map((a) => a.id)).toEqual([kept.id, restored.id]);
    expect((await next.media.read(removed.id)).ok).toBe(false);
  });

  it('removes attachments of entries that were discarded, never saved, or deleted', async () => {
    const { services, files, restart, advance } = await device();
    const saved = await newEntry(services);
    const deleted = await newEntry(services, 'Deleted');
    value(await services.media.attachPhoto(saved, jpeg('keep')));
    value(await services.media.attachPhoto(deleted, jpeg('gone')));
    value(await services.media.attachRecording(createId(), webm('never saved'), 1000));
    const discarded = createId();
    value(await services.media.attachRecording(discarded, webm('discarded'), 1000));
    expect(await services.media.removeAllFor(discarded)).toBe(1);
    value(await services.journal.remove(deleted));
    expect(files.size).toBe(6);

    advance(HOUR);
    const next = await restart(services);
    expect(files.size).toBe(2);
    expect(await next.media.list(saved)).toHaveLength(1);
  });

  it('reports missing and damaged files, and sweeps files nothing refers to', async () => {
    const { services, files, store } = await device();
    const entry = await newEntry(services);
    const missing = value(await services.media.attachRecording(entry, webm('m'), 1000));
    const damaged = value(await services.media.attachRecording(entry, webm('d'), 1000));
    const fine = value(await services.media.attachRecording(entry, webm('f'), 1000));
    const [missingFile, damagedFile] = [...files.keys()];
    await store.delete(missingFile!);
    const sealed = files.get(damagedFile!)!;
    sealed[sealed.length - 1]! ^= 1;
    await store.put(createId(), new Uint8Array([1, 2, 3]));

    const missingRead = await services.media.read(missing.id);
    expect(!missingRead.ok && missingRead.error.kind).toBe('missing');
    const damagedRead = await services.media.read(damaged.id);
    expect(!damagedRead.ok && damagedRead.error.kind).toBe('damaged');
    expect((await services.media.read(fine.id)).ok).toBe(true);

    const check = value(await services.media.checkFiles());
    expect(check.checked).toBe(3);
    expect(check.orphansRemoved).toBe(1);
    expect(check.missing.map((a) => a.id).sort()).toEqual([missing.id, damaged.id].sort());
    expect(files.size).toBe(2);
    // The metadata stays, so the person decides: the attachment can still be removed.
    value(await services.media.remove(missing.id));
  });

  it('limits how many attachments one entry can have', async () => {
    const { services } = await device();
    const entry = await newEntry(services);
    for (let index = 0; index < 40; index += 1) {
      value(await services.media.attachRecording(entry, webm(`n${index}`), 1000));
    }
    const over = await services.media.attachRecording(entry, webm('41'), 1000);
    expect(!over.ok && over.error.message).toMatch(/up to 40/);
  });
});

describe('BackupService', () => {
  it('restores a whole diary with its attachments on another device, with the recovery key', async () => {
    const a = await device();
    const entry = await newEntry(a.services, 'Lighthouse');
    const photo = value(await a.services.media.attachPhoto(entry, jpeg('lighthouse')));
    const note = value(await a.services.media.attachRecording(entry, webm('foghorn'), 4000));
    const backup = value(await a.services.backup.create());
    expect(backup.fileName).toMatch(/^daybook-backup-2026-12-21\.daybook$/);
    expect(backup.files).toBe(3);
    expect(backup.missingFiles).toBe(0);
    const text = new TextDecoder('latin1').decode(backup.bytes);
    expect(text).not.toContain('Lighthouse');
    expect(text).not.toContain('foghorn');
    expect(text).not.toContain('processed photo');
    expect(await a.services.backup.last()).toMatchObject({ byteSize: backup.bytes.length });

    const b = await device();
    const other = await newEntry(b.services, 'Overwritten');
    value(await b.services.media.attachRecording(other, webm('old'), 1000));
    const described = value(await b.services.backup.describe(backup.bytes));
    expect(described.createdAt).toMatch(/^2026-12-21/);

    const wrong = await b.services.backup.restore(backup.bytes, b.recoveryKey);
    expect(!wrong.ok && wrong.error.message).toMatch(/does not open this backup/);

    const restored = value(await b.services.backup.restore(backup.bytes, a.recoveryKey));
    expect(restored.files).toBe(3);
    expect(await b.services.journal.get(other)).toBeUndefined();
    expect((await b.services.journal.get(entry))?.title).toBe('Lighthouse');
    expect((await b.services.media.list(entry)).map((x) => x.id)).toEqual([photo.id, note.id]);
    const played = value(await b.services.media.read(note.id));
    expect(new TextDecoder().decode(played.bytes)).toContain('foghorn');
    // Old files were swept; restored files are encrypted under device B's key.
    expect(b.files.size).toBe(3);
    expect(plainIn(b.files, 'foghorn')).toBe(false);

    // Device B keeps its own PIN.
    const next = await b.restart(b.services);
    expect((await next.journal.get(entry))?.title).toBe('Lighthouse');
  });

  it('refuses altered, truncated or foreign files and changes nothing', async () => {
    const a = await device();
    const entry = await newEntry(a.services, 'Original');
    value(await a.services.media.attachRecording(entry, webm('sound'), 1000));
    const backup = value(await a.services.backup.create());

    const b = await device();
    const mine = await newEntry(b.services, 'Mine');
    const attempt = async (file: Uint8Array) => {
      const result = await b.services.backup.restore(file, a.recoveryKey);
      return result.ok ? 'restored' : result.error.kind;
    };
    const altered = new Uint8Array(backup.bytes);
    altered[altered.length - 40]! ^= 1;
    expect(await attempt(altered)).toBe('damaged');
    expect(await attempt(backup.bytes.slice(0, backup.bytes.length - 50))).toBe('damaged');
    expect(await attempt(bytes('PK', 3, 4, 'not a backup'))).toBe('damaged');
    expect(await attempt(new Uint8Array())).toBe('damaged');
    expect((await b.services.journal.get(mine))?.title).toBe('Mine');
  });

  it('leaves missing files out of a backup and says so', async () => {
    const a = await device();
    const entry = await newEntry(a.services);
    value(await a.services.media.attachRecording(entry, webm('x'), 1000));
    await a.store.delete([...a.files.keys()][0]!);
    const backup = value(await a.services.backup.create());
    expect(backup).toMatchObject({ files: 0, missingFiles: 1 });
  });
});
