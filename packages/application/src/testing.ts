import {
  createId,
  ImageDecodeError,
  type Clock,
  type ImageProcessor,
  type JournalEntryId,
  type LocalDate,
} from '@daybook/core';
import { DatabaseManager } from '@daybook/database';
import { createSqlCipherDriver } from '@daybook/database/native';
import { createSqliteBackedPlugin } from '@daybook/database/testing';
import { createIdbImageStore, createWebSqliteDriver } from '@daybook/database/web';
import { createMemoryRecordStore, createWebDeviceKeyStore, KeyVault } from '@daybook/security';
import { TEST_KDF } from '@daybook/security/testing';
import { createMemoryBlobStore, createMemoryIdbStore } from '@daybook/storage';
import type { BackupFolder } from './backup/auto-backup';
import type { LockServiceSupport } from './lock-service';
import { createApplicationServices, type ApplicationServices } from './services';

/**
 * Real web security stack (Web Crypto, Argon2id, SQLite WASM) on in-memory
 * storage, with a cheap Argon2id cost. For tests only.
 */
export const createTestSecurity = (
  clock?: Clock,
  { flavor = 'web' }: { readonly flavor?: 'web' | 'android-bridge' } = {},
) => {
  // One plugin per device, so the "file" it keeps survives lock and unlock like the real one.
  const plugin = flavor === 'android-bridge' ? createSqliteBackedPlugin() : null;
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
    adapters: {
      vault: vault(),
      database: new DatabaseManager(
        plugin ? createSqlCipherDriver(plugin) : createWebSqliteDriver({ images }),
      ),
    },
  });
  return { support, records, images };
};

export const TEST_PIN = '482915';

/** Byte arrays from numbers and ASCII text, for hand-made file headers. */
export const testBytes = (...values: (number | string)[]) =>
  new Uint8Array(
    values.flatMap((value) =>
      typeof value === 'string' ? [...value].map((char) => char.charCodeAt(0)) : [value],
    ),
  );

/** A JPEG-looking file whose content names it, so tests can follow it through encryption. */
export const testJpeg = (label: string) => testBytes(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, label);
export const testWebm = (label: string) => testBytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f, label);

/** Stands in for the canvas: "re-encodes" by labelling the output, and refuses `undecodable`. */
export const fakeImageProcessor: ImageProcessor = {
  process: async (input) => {
    if (new TextDecoder().decode(input).includes('undecodable')) throw new ImageDecodeError();
    return {
      photo: { bytes: testJpeg('processed photo'), type: 'image/jpeg', width: 2560, height: 1920 },
      thumbnail: {
        bytes: testJpeg('processed thumb'),
        type: 'image/jpeg',
        width: 480,
        height: 360,
      },
    };
  },
};

export interface TestDeviceOptions {
  readonly flavor?: 'web' | 'android-bridge';
  /** Leave the device at "choose a PIN", as a new installation. */
  readonly fresh?: boolean;
  readonly start?: number;
  /** Defaults to `fakeImageProcessor`. */
  readonly images?: ImageProcessor;
  /** A folder for automatic backups, with short delays so tests need not wait. */
  readonly backupFolder?: BackupFolder;
}

/**
 * A backup folder in memory that behaves like the Android one: it keeps the
 * newest `keep` automatic backups, can be made unreachable, and records
 * whether the person cancels the picker.
 */
export const createTestBackupFolder = (name = 'Daybook') => {
  const files = new Map<string, Uint8Array>();
  let state: 'none' | 'lost' | 'ready' = 'none';
  let cancel = false;
  const latest = () => [...files.keys()].sort().at(-1) ?? null;
  const info = () => ({ name, latest: latest() });
  const folder: BackupFolder = {
    status: async () => (state === 'ready' ? { state, folder: info() } : { state }),
    choose: async () => {
      if (cancel) return null;
      state = 'ready';
      return info();
    },
    forget: async () => {
      state = 'none';
    },
    save: async (fileName, bytes, keep) => {
      if (state !== 'ready') throw new Error('NO_FOLDER');
      files.set(fileName, bytes);
      for (const old of [...files.keys()].sort().slice(0, -keep)) files.delete(old);
      return info();
    },
  };
  return {
    folder,
    files,
    /** As if the folder was deleted or the permission withdrawn. */
    lose: () => (state = state === 'ready' ? 'lost' : state),
    cancelNextChoice: () => (cancel = true),
  };
};

/**
 * A whole device for service tests: security stack, attachment storage and
 * a controllable clock. `restart` locks, rebuilds every service over the same
 * storage and unlocks, as closing and reopening the app would.
 */
export const createTestDevice = async ({
  flavor = 'web',
  fresh = false,
  start = new Date(2026, 11, 21, 9, 0).getTime(),
  images = fakeImageProcessor,
  backupFolder,
}: TestDeviceOptions = {}) => {
  let now = start;
  const clock: Clock = { now: () => new Date(now) };
  const security = createTestSecurity(clock, { flavor });
  const store = createMemoryBlobStore();
  let space: number | null = null;
  const build = () =>
    createApplicationServices({
      clock,
      security: security.support(),
      media: { files: store, images, availableSpace: async () => space },
      appVersion: '7.0.0-test',
      backupFolder: backupFolder ?? null,
      autoBackup: { delayMs: 20, minIntervalMs: 0 },
    });
  const services = build();
  await services.lock.start();
  let recoveryKey = '';
  if (!fresh) {
    const setup = await services.lock.setupPin(TEST_PIN);
    if (!setup.ok) throw new Error('setup failed');
    recoveryKey = setup.recoveryKey;
  }
  const restart = async (current: ApplicationServices) => {
    await current.lock.lock();
    const next = build();
    await next.lock.start();
    const result = await next.lock.unlock(TEST_PIN);
    if (!result.ok) throw new Error('unlock failed');
    return next;
  };
  return {
    services,
    files: store.files,
    store,
    security,
    recoveryKey,
    restart,
    advance: (ms: number) => (now += ms),
    setAvailableSpace: (bytes: number | null) => (space = bytes),
  };
};

export const createTestEntry = async (services: ApplicationServices, title = 'Harbour walk') => {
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

/** The value of a successful result; throws with the message otherwise. */
export const resultValue = <T>(
  result: { ok: true; value: T } | { ok: false; error: { message: string } },
): T => {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
