import { Preferences } from '@capacitor/preferences';
import { createMemoryStore, createWebStorageStore, type KeyValueStore } from '@daybook/storage';
import type { PlatformInfo } from './detect';

/**
 * Platform-specific implementations behind one interface. Each phase adds
 * adapters here (secure storage, notifications, file export) as features need them.
 */
export interface PlatformAdapters {
  readonly platform: PlatformInfo;
  readonly preferences: KeyValueStore;
}

/** Key-value store backed by Capacitor Preferences (SharedPreferences on Android). */
export const createCapacitorPreferencesStore = (prefix = 'daybook:'): KeyValueStore => ({
  get: async (key) => (await Preferences.get({ key: prefix + key })).value ?? undefined,
  set: async (key, value) => Preferences.set({ key: prefix + key, value }),
  remove: async (key) => Preferences.remove({ key: prefix + key }),
  keys: async () =>
    (await Preferences.keys()).keys
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length)),
});

const webPreferences = (): KeyValueStore => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return createWebStorageStore(window.localStorage);
    }
  } catch {
    // Storage can throw when blocked (private mode, disabled cookies): fall back to memory.
  }
  return createMemoryStore();
};

export const createPlatformAdapters = (platform: PlatformInfo): PlatformAdapters => ({
  platform,
  preferences: platform.isNative ? createCapacitorPreferencesStore() : webPreferences(),
});
