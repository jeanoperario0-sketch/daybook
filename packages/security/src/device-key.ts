import { openBinary, sealBinary } from './aes-gcm';
import type { Bytes } from './bytes';
import { SecurityUnavailableError } from './errors';
import type { IdbStore } from '@daybook/storage';

/**
 * Encrypts small records with a key that never leaves this device. This is the
 * outer layer of the key vault: on Android an Android Keystore key, on the web
 * a non-extractable Web Crypto key kept in IndexedDB.
 */
export interface DeviceKeyStore {
  seal(plaintext: Bytes): Promise<Bytes>;
  open(sealed: Bytes): Promise<Bytes>;
  /** Deletes the key. Everything sealed with it becomes unreadable. */
  destroy(): Promise<void>;
}

const DEVICE_KEY_ID = 'device-key';
const CONTEXT = 'daybook/device-seal/v1';
const IV_BYTES = 12;

/**
 * Web DeviceKeyStore. The AES-256-GCM key is generated with extractable=false,
 * so page scripts can use it but no API can read its bytes.
 */
export const createWebDeviceKeyStore = (store: IdbStore): DeviceKeyStore => {
  let cached: CryptoKey | undefined;

  const key = async (): Promise<CryptoKey> => {
    if (cached) return cached;
    const existing = await store.get<CryptoKey>(DEVICE_KEY_ID);
    if (existing) return (cached = existing);
    const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    if (generated.extractable)
      throw new SecurityUnavailableError('Browser created an extractable device key.');
    await store.put(DEVICE_KEY_ID, generated);
    return (cached = generated);
  };

  return {
    seal: async (plaintext) => {
      const box = await sealBinary(await key(), plaintext, CONTEXT);
      const out = new Uint8Array(IV_BYTES + box.ciphertext.length);
      out.set(box.iv);
      out.set(box.ciphertext, IV_BYTES);
      return out;
    },
    open: async (sealed) =>
      openBinary(
        await key(),
        { iv: sealed.slice(0, IV_BYTES), ciphertext: sealed.slice(IV_BYTES) },
        CONTEXT,
      ),
    destroy: async () => {
      cached = undefined;
      await store.delete(DEVICE_KEY_ID);
    },
  };
};
