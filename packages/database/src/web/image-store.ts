import type { IdbStore } from '@daybook/storage';

/** The whole database file, encrypted with AES-256-GCM under the data key. */
export interface EncryptedDatabaseImage {
  readonly format: 'daybook-db-image';
  readonly version: 1;
  readonly iv: Uint8Array<ArrayBuffer>;
  readonly ciphertext: Uint8Array<ArrayBuffer>;
  readonly savedAt: string;
}

export interface DatabaseImageStore {
  read(): Promise<EncryptedDatabaseImage | undefined>;
  write(image: EncryptedDatabaseImage): Promise<void>;
  clear(): Promise<void>;
}

/** Stores the image as one IndexedDB record; each write replaces it atomically. */
export const createIdbImageStore = (store: IdbStore, key = 'main'): DatabaseImageStore => ({
  read: () => store.get<EncryptedDatabaseImage>(key),
  write: (image) => store.put(key, image),
  clear: () => store.delete(key),
});
