import { fromBase64, randomBytes, toBase64, utf8, zeroize, type Bytes } from './bytes';

/** Argon2id cost parameters, stored with the vault so they can be raised later. */
export interface Argon2idParams {
  readonly memoryKiB: number;
  readonly iterations: number;
  readonly parallelism: number;
}

export interface PinKdfRecord extends Argon2idParams {
  readonly algorithm: 'argon2id';
  readonly salt: string;
}

/**
 * Production cost: 64 MiB, 3 passes, 1 lane. Above the OWASP minimum
 * (19 MiB, 2 passes) because a six-digit PIN has only 10^6 values, so each
 * guess must be as expensive as the slowest supported phone allows.
 */
export const DEFAULT_PIN_KDF: Argon2idParams = { memoryKiB: 65_536, iterations: 3, parallelism: 1 };

/** Lowest cost the vault accepts, so a tampered record cannot weaken derivation. */
export const MINIMUM_PIN_KDF: Argon2idParams = { memoryKiB: 19_456, iterations: 2, parallelism: 1 };

const SALT_BYTES = 16;
const PIN_KEK_INFO = 'daybook/pin-kek/v1';

export const newPinKdfRecord = (params: Argon2idParams): PinKdfRecord => ({
  algorithm: 'argon2id',
  ...params,
  salt: toBase64(randomBytes(SALT_BYTES)),
});

export const meetsMinimum = (params: Argon2idParams, minimum: Argon2idParams): boolean =>
  params.memoryKiB >= minimum.memoryKiB &&
  params.iterations >= minimum.iterations &&
  params.parallelism >= minimum.parallelism;

/**
 * Derives the PIN key-encryption key (KEK): Argon2id(PIN, salt) → HKDF-SHA-256 →
 * non-extractable AES-256-GCM key. The KEK only wraps the data key; it never
 * encrypts the database, and nothing derived from the PIN is stored.
 */
export const derivePinKek = async (pin: string, record: PinKdfRecord): Promise<CryptoKey> => {
  // Loaded on first use: Argon2id is needed only to set up or unlock, not to show the app.
  const { argon2id } = await import('hash-wasm');
  const pinBytes = utf8(pin);
  const stretched = (await argon2id({
    password: pinBytes,
    salt: fromBase64(record.salt),
    memorySize: record.memoryKiB,
    iterations: record.iterations,
    parallelism: record.parallelism,
    hashLength: 32,
    outputType: 'binary',
  })) as Bytes;
  zeroize(pinBytes);
  try {
    const material = await crypto.subtle.importKey('raw', stretched, 'HKDF', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8(PIN_KEK_INFO) },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    zeroize(stretched);
  }
};
