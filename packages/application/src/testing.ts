import type { Clock } from '@daybook/core';
import { DatabaseManager } from '@daybook/database';
import { createIdbImageStore, createWebSqliteDriver } from '@daybook/database/web';
import { createMemoryRecordStore, createWebDeviceKeyStore, KeyVault } from '@daybook/security';
import { TEST_KDF } from '@daybook/security/testing';
import { createMemoryIdbStore } from '@daybook/storage';
import type { LockServiceSupport } from './lock-service';

/**
 * Real web security stack (Web Crypto, Argon2id, SQLite WASM) on in-memory
 * storage, with a cheap Argon2id cost. For tests only.
 */
export const createTestSecurity = (clock?: Clock) => {
  const records = createMemoryRecordStore();
  const imageStore = createMemoryIdbStore();
  const images = createIdbImageStore(imageStore);
  const deviceKeys = createWebDeviceKeyStore(createMemoryIdbStore());
  const vault = () =>
    new KeyVault({
      store: records,
      deviceKeys,
      kdf: TEST_KDF,
      minimumKdf: TEST_KDF,
      ...(clock ? { clock } : {}),
    });
  const support = (): LockServiceSupport => ({
    supported: true,
    adapters: { vault: vault(), database: new DatabaseManager(createWebSqliteDriver({ images })) },
  });
  return { support, records, images };
};
