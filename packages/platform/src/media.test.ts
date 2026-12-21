import { StorageFullError } from '@daybook/storage';
import { describe, expect, it } from 'vitest';
import {
  createAndroidBackupFolder,
  createAndroidBlobStore,
  type DaybookFilesPlugin,
} from './media';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

const plugin = (write: DaybookFilesPlugin['write']): DaybookFilesPlugin => ({
  write,
  read: async () => ({ data: null }),
  remove: async () => undefined,
  list: async () => ({ ids: [] }),
  freeSpace: async () => ({ bytes: 0 }),
  discardCaptures: async () => undefined,
  saveDocument: async () => ({ saved: false }),
  backupFolder: async () => ({ state: 'none' }),
  chooseBackupFolder: async () => ({ chosen: false }),
  forgetBackupFolder: async () => undefined,
  writeAutoBackup: async () => ({ folder: { name: 'Daybook', latest: null } }),
});

describe('Android file store', () => {
  it('reports a full device as StorageFullError, and other failures as they are', async () => {
    const full = createAndroidBlobStore(
      plugin(async () => {
        throw Object.assign(new Error('There is not enough free space on this device.'), {
          code: 'NO_SPACE',
        });
      }),
    );
    await expect(full.put(ID, new Uint8Array(4))).rejects.toBeInstanceOf(StorageFullError);

    const broken = createAndroidBlobStore(
      plugin(async () => {
        throw Object.assign(new Error('The file could not be written.'), { code: 'WRITE_FAILED' });
      }),
    );
    await expect(broken.put(ID, new Uint8Array(4))).rejects.toThrow('could not be written');
  });
});

describe('Android backup folder', () => {
  it('passes the backup as base64 and reports the folder', async () => {
    const calls: { name: string; data: string; keep: number }[] = [];
    const folder = createAndroidBackupFolder({
      ...plugin(async () => undefined),
      backupFolder: async () => ({ state: 'ready', folder: { name: 'Daybook', latest: null } }),
      chooseBackupFolder: async () => ({ chosen: false }),
      writeAutoBackup: async (options) => {
        calls.push(options);
        return { folder: { name: 'Daybook', latest: options.name } };
      },
    });
    expect(await folder.status()).toEqual({
      state: 'ready',
      folder: { name: 'Daybook', latest: null },
    });
    expect(await folder.choose()).toBeNull();
    const saved = await folder.save(
      'daybook-auto-2026-12-21-084440.daybook',
      new Uint8Array([1, 2, 3]),
      3,
    );
    expect(saved.latest).toBe('daybook-auto-2026-12-21-084440.daybook');
    expect(calls).toEqual([
      { name: 'daybook-auto-2026-12-21-084440.daybook', data: 'AQID', keep: 3 },
    ]);
  });

  it('treats a folder that can no longer be reached as lost', async () => {
    const folder = createAndroidBackupFolder({
      ...plugin(async () => undefined),
      backupFolder: async () => ({ state: 'lost' }),
    });
    expect(await folder.status()).toEqual({ state: 'lost' });
  });
});
