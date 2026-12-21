/** Raised when authenticated decryption fails: wrong key, or data altered or corrupted. */
export class DecryptionError extends Error {
  constructor(message = 'Decryption failed: wrong key or damaged data.') {
    super(message);
    this.name = 'DecryptionError';
  }
}

/** Raised when the platform cannot provide the cryptography Daybook requires. */
export class SecurityUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityUnavailableError';
  }
}

/** Raised when stored key material is missing, malformed or from an unknown format version. */
export class VaultCorruptedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultCorruptedError';
  }
}
