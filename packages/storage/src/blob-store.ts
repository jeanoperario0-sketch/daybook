import { isEntityId } from '@daybook/core';
import type { IdbStore } from './idb';

/**
 * Where attachment files live: outside the database, one entry per random
 * file id. It stores whatever bytes it is given; callers encrypt first. Ids
 * are checked to be UUIDs, so a stored name can never be a path.
 */
export interface BlobStore {
  readonly kind: 'indexeddb' | 'android-files' | 'memory';
  put(id: string, bytes: Uint8Array): Promise<void>;
  /** Undefined when there is no file with this id. */
  get(id: string): Promise<Uint8Array | undefined>;
  /** Deleting a file that is not there is not an error. */
  delete(id: string): Promise<void>;
  list(): Promise<string[]>;
}

export class InvalidFileIdError extends Error {
  constructor() {
    super('A file id must be a UUID.');
    this.name = 'InvalidFileIdError';
  }
}

/** The device has no room for the file. Nothing of it is kept. */
export class StorageFullError extends Error {
  constructor() {
    super('There is not enough free space on this device.');
    this.name = 'StorageFullError';
  }
}

const isQuotaError = (error: unknown) =>
  error instanceof Error && error.name === 'QuotaExceededError';

export const requireFileId = (id: string): string => {
  if (!isEntityId(id)) throw new InvalidFileIdError();
  return id.toLowerCase();
};

/** Files in an IndexedDB object store (web and PWA). */
export const createIdbBlobStore = (store: IdbStore): BlobStore => ({
  kind: 'indexeddb',
  put: async (id, bytes) => {
    try {
      await store.put(requireFileId(id), bytes);
    } catch (error) {
      throw isQuotaError(error) ? new StorageFullError() : error;
    }
  },
  get: async (id) => {
    const value = await store.get<Uint8Array>(requireFileId(id));
    return value instanceof Uint8Array ? value : undefined;
  },
  delete: (id) => store.delete(requireFileId(id)),
  list: async () => (await store.keys()).filter((key) => isEntityId(key)),
});

/** In-memory files, for tests. */
export const createMemoryBlobStore = (): BlobStore & {
  readonly files: Map<string, Uint8Array>;
} => {
  const files = new Map<string, Uint8Array>();
  return {
    kind: 'memory',
    files,
    put: async (id, bytes) => {
      files.set(requireFileId(id), new Uint8Array(bytes));
    },
    get: async (id) => {
      const value = files.get(requireFileId(id));
      return value ? new Uint8Array(value) : undefined;
    },
    delete: async (id) => {
      files.delete(requireFileId(id));
    },
    list: async () => [...files.keys()],
  };
};
