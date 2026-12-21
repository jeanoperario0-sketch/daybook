import { createMemoryIdbStore } from '@daybook/storage';
import { createWebDeviceKeyStore } from './device-key';
import { KeyVault } from './key-vault';
import type { Argon2idParams } from './pin-kdf';
import { createMemoryRecordStore } from './record-store';
import type { Clock } from '@daybook/core';

/** Cheap Argon2id cost for tests only. Production code must never use it. */
export const TEST_KDF: Argon2idParams = { memoryKiB: 256, iterations: 1, parallelism: 1 };

export const createTestVault = (clock?: Clock) => {
  const store = createMemoryRecordStore();
  const deviceKeys = createWebDeviceKeyStore(createMemoryIdbStore());
  const vault = new KeyVault({
    store,
    deviceKeys,
    kdf: TEST_KDF,
    minimumKdf: TEST_KDF,
    ...(clock ? { clock } : {}),
  });
  return { vault, store, deviceKeys };
};
