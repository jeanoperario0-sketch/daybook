import { createId } from '@daybook/core';
import { describe, expect, it } from 'vitest';
import {
  createTestDevice,
  createTestEntry as newEntry,
  resultValue as value,
  testBytes as bytes,
  testJpeg as jpeg,
  testWebm as webm,
} from './testing';

const HOUR = 3_600_000;

const png = (width: number, height: number) => {
  const out = new Uint8Array(40);
  out.set(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 'IHDR'));
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
};

const plainIn = (files: Map<string, Uint8Array>, text: string) =>
  [...files.values()].some((file) => new TextDecoder('latin1').decode(file).includes(text));

const device = () => createTestDevice();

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
  it('exist only while Daybook is unlocked and cannot be exported', async () => {
    const { services } = await device();
    expect(services.lock.contentKey('attachments').extractable).toBe(false);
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
