import { registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import {
  DecryptionError,
  fromBase64,
  toBase64,
  type DeviceKeyStore,
  type SecretRecordStore,
} from '@daybook/security';

/** Bridge to `DaybookSecurityPlugin.java`. */
export interface DaybookSecurityPlugin {
  keystoreSeal(options: { alias: string; data: string }): Promise<{ sealed: string }>;
  keystoreOpen(options: { alias: string; sealed: string }): Promise<{ data: string }>;
  keystoreDelete(options: { alias: string }): Promise<void>;
  keystoreInfo(options: {
    alias: string;
  }): Promise<{ exists: boolean; securityLevel: 'strongbox' | 'tee' | 'software' | 'unknown' }>;
  setSecureScreen(options: { enabled: boolean }): Promise<void>;
}

export const DaybookSecurity = registerPlugin<DaybookSecurityPlugin>('DaybookSecurity');

export const DEVICE_KEY_ALIAS = 'daybook-device-key-v1';

/** Outer vault layer on Android: an AES-256-GCM key inside Android Keystore. */
export const createAndroidDeviceKeyStore = (
  plugin: DaybookSecurityPlugin = DaybookSecurity,
  alias = DEVICE_KEY_ALIAS,
): DeviceKeyStore => ({
  seal: async (plaintext) =>
    fromBase64((await plugin.keystoreSeal({ alias, data: toBase64(plaintext) })).sealed),
  open: async (sealed) => {
    try {
      return fromBase64((await plugin.keystoreOpen({ alias, sealed: toBase64(sealed) })).data);
    } catch {
      throw new DecryptionError('The device key cannot open the key vault.');
    }
  },
  destroy: () => plugin.keystoreDelete({ alias }),
});

/** Stores the sealed vault in SharedPreferences. It is ciphertext under the Keystore key. */
export const createPreferencesRecordStore = (key = 'daybook:vault'): SecretRecordStore => ({
  read: async () => (await Preferences.get({ key })).value ?? undefined,
  write: (value) => Preferences.set({ key, value }),
  clear: () => Preferences.remove({ key }),
});
