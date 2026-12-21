import { DatabaseManager } from '@daybook/database';
import { createSqlCipherDriver } from '@daybook/database/native';
import {
  acquireExclusiveWebLock,
  createIdbImageStore,
  createWebSqliteDriver,
} from '@daybook/database/web';
import { createIdbRecordStore, createWebDeviceKeyStore, KeyVault } from '@daybook/security';
import { createIdbStore } from '@daybook/storage';
import {
  createAndroidDeviceKeyStore,
  createPreferencesRecordStore,
  DaybookSecurity,
} from './android-security';
import type { PlatformInfo } from './detect';

/** Everything the lock service needs, wired for one platform. */
export interface SecurityAdapters {
  readonly vault: KeyVault;
  readonly database: DatabaseManager;
  /** Blocks screenshots and app-switcher previews (Android). No-op on the web. */
  readonly setSecureScreen: (enabled: boolean) => Promise<void>;
}

export type SecuritySupport =
  | { readonly supported: true; readonly adapters: SecurityAdapters }
  | { readonly supported: false; readonly reason: string };

/**
 * Lists what the web platform lacks for encrypted storage. Daybook refuses to
 * run rather than store anything unencrypted.
 */
export const missingWebCapabilities = (scope: typeof globalThis = globalThis): string[] => {
  const missing: string[] = [];
  if (!scope.isSecureContext) missing.push('a secure (HTTPS) connection');
  if (!scope.crypto?.subtle) missing.push('Web Crypto');
  if (!scope.indexedDB) missing.push('IndexedDB storage');
  if (!(scope.navigator as Navigator | undefined)?.locks) missing.push('Web Locks');
  if (typeof scope.WebAssembly !== 'object') missing.push('WebAssembly');
  return missing;
};

export const createSecurityAdapters = (platform: PlatformInfo): SecuritySupport => {
  if (platform.kind === 'android') {
    return {
      supported: true,
      adapters: {
        vault: new KeyVault({
          store: createPreferencesRecordStore(),
          deviceKeys: createAndroidDeviceKeyStore(),
        }),
        database: new DatabaseManager(createSqlCipherDriver()),
        setSecureScreen: (enabled) => DaybookSecurity.setSecureScreen({ enabled }),
      },
    };
  }
  if (platform.kind === 'ios') {
    return { supported: false, reason: 'Daybook does not support iOS yet.' };
  }

  const missing = missingWebCapabilities();
  if (missing.length > 0) {
    return {
      supported: false,
      reason: `This browser cannot store your data encrypted. It is missing ${missing.join(', ')}.`,
    };
  }
  return {
    supported: true,
    adapters: {
      vault: new KeyVault({
        store: createIdbRecordStore(createIdbStore('daybook-vault', 'records')),
        deviceKeys: createWebDeviceKeyStore(createIdbStore('daybook-device-keys', 'keys')),
      }),
      database: new DatabaseManager(
        createWebSqliteDriver({
          images: createIdbImageStore(createIdbStore('daybook-database', 'images')),
          acquireLock: acquireExclusiveWebLock(),
        }),
      ),
      setSecureScreen: async () => undefined,
    },
  };
};
