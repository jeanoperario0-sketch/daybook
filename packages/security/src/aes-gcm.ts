import { fromBase64, randomBytes, toBase64, utf8, type Bytes } from './bytes';
import { DecryptionError } from './errors';

/** AES-256-GCM ciphertext with its nonce, base64-encoded for JSON storage. */
export interface SealedBox {
  readonly iv: string;
  readonly ciphertext: string;
}

const IV_BYTES = 12;

const subtle = () => globalThis.crypto.subtle;

/** Imports 32 raw bytes as a non-extractable AES-256-GCM key. */
export const importAesGcmKey = (raw: Bytes): Promise<CryptoKey> =>
  subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

/**
 * Encrypts with a fresh random 96-bit nonce. `context` is bound as additional
 * authenticated data, so a ciphertext cannot be replayed in another role.
 */
export const sealBytes = async (
  key: CryptoKey,
  plaintext: Bytes,
  context: string,
): Promise<SealedBox> => {
  const iv = randomBytes(IV_BYTES);
  const ciphertext = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(context) },
    key,
    plaintext,
  );
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) };
};

export const openBytes = async (
  key: CryptoKey,
  box: SealedBox,
  context: string,
): Promise<Bytes> => {
  try {
    const plaintext = await subtle().decrypt(
      { name: 'AES-GCM', iv: fromBase64(box.iv), additionalData: utf8(context) },
      key,
      fromBase64(box.ciphertext),
    );
    return new Uint8Array(plaintext);
  } catch {
    throw new DecryptionError();
  }
};

/** Binary variant for large payloads such as the database image. */
export interface SealedBinary {
  readonly iv: Bytes;
  readonly ciphertext: Bytes;
}

export const sealBinary = async (
  key: CryptoKey,
  plaintext: Bytes,
  context: string,
): Promise<SealedBinary> => {
  const iv = randomBytes(IV_BYTES);
  const ciphertext = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(context) },
    key,
    plaintext,
  );
  return { iv, ciphertext: new Uint8Array(ciphertext) };
};

export const openBinary = async (
  key: CryptoKey,
  box: SealedBinary,
  context: string,
): Promise<Bytes> => {
  try {
    return new Uint8Array(
      await subtle().decrypt(
        { name: 'AES-GCM', iv: box.iv, additionalData: utf8(context) },
        key,
        box.ciphertext,
      ),
    );
  } catch {
    throw new DecryptionError();
  }
};
