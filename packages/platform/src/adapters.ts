import { Preferences } from '@capacitor/preferences';
import { createMemoryStore, createWebStorageStore, type KeyValueStore } from '@daybook/storage';
import type { PlatformInfo } from './detect';
import { createMediaAdapters, type MediaAdapters } from './media';
import { createSecurityAdapters, type SecuritySupport } from './security-adapters';

/**
 * Platform-specific implementations behind one interface. Each phase adds
 * adapters here as features need them.
 */
export interface PlatformAdapters {
  readonly platform: PlatformInfo;
  /** Non-sensitive UI preferences only. Personal data goes to the encrypted database. */
  readonly preferences: KeyValueStore;
  readonly security: SecuritySupport;
  /** Attachment files, photo processing and capture, storage persistence, saving exports. */
  readonly media: MediaAdapters;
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

export const createPlatformAdapters = (
  platform: PlatformInfo,
  overrides: Partial<Pick<PlatformAdapters, 'security' | 'media'>> = {},
): PlatformAdapters => ({
  platform,
  preferences: platform.isNative ? createCapacitorPreferencesStore() : webPreferences(),
  security: overrides.security ?? createSecurityAdapters(platform),
  media: overrides.media ?? createMediaAdapters(platform),
});
