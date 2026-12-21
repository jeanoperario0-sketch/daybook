/**
 * Security contracts. Phase 1 defines interfaces only: no encryption, key
 * derivation or PIN handling is implemented yet (see DEVELOPMENT_ROADMAP.md).
 */

/** Ciphertext with the data needed to decrypt it. */
export interface EncryptedPayload {
  readonly algorithm: string;
  readonly iv: Uint8Array;
  readonly ciphertext: Uint8Array;
}

/** Symmetric authenticated encryption of record contents. */
export interface CipherService {
  encrypt(plaintext: Uint8Array): Promise<EncryptedPayload>;
  decrypt(payload: EncryptedPayload): Promise<Uint8Array>;
}

/** Turns a user secret into key material. */
export interface KeyDerivation {
  derive(secret: string, salt: Uint8Array): Promise<CryptoKey>;
}

/** Platform-protected storage for small secrets (Android Keystore, Web Crypto non-extractable keys). */
export interface SecretStore {
  get(name: string): Promise<Uint8Array | undefined>;
  set(name: string, value: Uint8Array): Promise<void>;
  delete(name: string): Promise<void>;
}

/** Whether the app is locked. Drives the lock screen in a later phase. */
export type LockState = 'locked' | 'unlocked' | 'not-configured';
