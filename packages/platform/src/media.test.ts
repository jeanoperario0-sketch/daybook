import { StorageFullError } from '@daybook/storage';
import { describe, expect, it } from 'vitest';
import { createAndroidBlobStore, type DaybookFilesPlugin } from './media';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

const plugin = (write: DaybookFilesPlugin['write']): DaybookFilesPlugin => ({
  write,
  read: async () => ({ data: null }),
  remove: async () => undefined,
  list: async () => ({ ids: [] }),
  freeSpace: async () => ({ bytes: 0 }),
  discardCaptures: async () => undefined,
  saveDocument: async () => ({ saved: false }),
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
