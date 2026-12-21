import { importAesGcmKey } from './aes-gcm';
import { randomBytes, toHex, zeroize, type Bytes } from './bytes';

export const DATA_KEY_BYTES = 32;

/**
 * The database encryption key (DEK). Random, 256-bit, never derived from the PIN.
 *
 * It exists in JavaScript memory only between unlock and database open; the
 * holder calls destroy() once the database driver has taken what it needs.
 * It refuses to serialize so it cannot reach logs or UI state by accident.
 */
export class DataKey {
  #bytes: Bytes | null;

  private constructor(bytes: Bytes) {
    if (bytes.length !== DATA_KEY_BYTES) throw new Error('A data key must be 32 bytes.');
    this.#bytes = bytes;
  }

  static generate(): DataKey {
    return new DataKey(randomBytes(DATA_KEY_BYTES));
  }

  /** Takes ownership of the bytes: the caller must not keep or reuse them. */
  static adopt(bytes: Bytes): DataKey {
    return new DataKey(bytes);
  }

  get destroyed(): boolean {
    return this.#bytes === null;
  }

  #require(): Bytes {
    if (!this.#bytes) throw new Error('This data key has been destroyed.');
    return this.#bytes;
  }

  /** Non-extractable AES-256-GCM key for the web database image. */
  toAesGcmKey(): Promise<CryptoKey> {
    return importAesGcmKey(this.#require());
  }

  /**
   * A separate non-extractable AES-256-GCM key for one purpose, derived with
   * HKDF-SHA-256. Attachments and backups use their own keys, so a ciphertext
   * made for one purpose can never be opened as another.
   */
  async deriveKey(purpose: string): Promise<CryptoKey> {
    const material = await globalThis.crypto.subtle.importKey(
      'raw',
      this.#require(),
      'HKDF',
      false,
      ['deriveKey'],
    );
    return globalThis.crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(32),
        info: new TextEncoder().encode(purpose),
      },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }

  /** SQLCipher raw-key literal (`x'…'`), which skips SQLCipher's passphrase KDF. */
  toSqlCipherKey(): string {
    return `x'${toHex(this.#require())}'`;
  }

  /** Copy of the raw bytes, for re-wrapping. The caller must zeroize it. */
  exportBytes(): Bytes {
    return new Uint8Array(this.#require());
  }

  destroy(): void {
    zeroize(this.#bytes);
    this.#bytes = null;
  }

  toString(): string {
    return '[DataKey]';
  }

  toJSON(): string {
    return '[DataKey]';
  }
}
