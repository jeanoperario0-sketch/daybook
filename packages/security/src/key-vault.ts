import { systemClock, type Clock } from '@daybook/core';
import { openBytes, sealBytes, type SealedBox } from './aes-gcm';
import {
  createBackupRecipient,
  isBackupRecipient,
  recipientMatches,
  type BackupRecipient,
} from './backup-keys';
import { fromBase64, randomBytes, toBase64, utf8, zeroize, type Bytes } from './bytes';
import { DataKey } from './data-key';
import type { DeviceKeyStore } from './device-key';
import { DecryptionError, VaultCorruptedError } from './errors';
import {
  DEFAULT_PIN_KDF,
  derivePinKek,
  meetsMinimum,
  MINIMUM_PIN_KDF,
  newPinKdfRecord,
  type Argon2idParams,
  type PinKdfRecord,
} from './pin-kdf';
import { validatePin, type PinProblem } from './pin-policy';
import {
  deriveRecoveryKek,
  displayRecoveryKey,
  generateRecoveryKey,
  parseRecoveryKey,
} from './recovery-key';
import type { SecretRecordStore } from './record-store';
import {
  attemptsBeforeLockout,
  isThrottled,
  nextAttemptAt,
  NO_ATTEMPTS,
  recordFailure,
  type AttemptState,
} from './throttle';

/**
 * Envelope encryption for the database key.
 *
 *   data key (random 256-bit) ──AES-GCM── PIN KEK      (Argon2id(PIN) → HKDF)
 *                              └─AES-GCM── recovery KEK (HKDF(recovery key))
 *   whole vault document ──────AES-GCM── device key   (Android Keystore / non-extractable Web Crypto key)
 *
 * The PIN is never stored, and no PIN hash exists: a PIN is correct exactly
 * when its KEK authenticates the wrapped data key.
 */
interface VaultDocument {
  readonly format: 'daybook-key-vault';
  readonly version: 1;
  readonly pin: { readonly kdf: PinKdfRecord; readonly wrappedKey: SealedBox };
  readonly recovery: {
    readonly salt: string;
    readonly wrappedKey: SealedBox;
    readonly createdAt: string;
  };
  readonly attempts: { readonly pin: AttemptState; readonly recovery: AttemptState };
  /**
   * Opens backups with the recovery key. Absent in vaults made before backups
   * were independent of the data key; added the next time the recovery key
   * is typed, created or confirmed.
   */
  readonly backup?: BackupRecipient;
  readonly createdAt: string;
  readonly pinChangedAt: string;
}

const PIN_WRAP_CONTEXT = 'daybook/dek-wrap/pin/v1';
const RECOVERY_WRAP_CONTEXT = 'daybook/dek-wrap/recovery/v1';
const RECOVERY_SALT_BYTES = 16;

/** A data key wrapped by a recovery key. Safe to store anywhere: it opens only with that key. */
export interface RecoveryEnvelope {
  readonly salt: string;
  readonly wrappedKey: SealedBox;
}

/**
 * Opens a recovery envelope (from a backup) with a recovery key typed by the
 * person. Works on any device and without the vault.
 */
export const openRecoveryEnvelope = async (
  envelope: RecoveryEnvelope,
  recoveryKey: string,
): Promise<
  | { readonly ok: true; readonly dataKey: DataKey }
  | {
      readonly ok: false;
      readonly reason: 'invalid-recovery-key';
      readonly detail: 'format' | 'checksum';
    }
  | { readonly ok: false; readonly reason: 'incorrect' }
> => {
  const parsed = await parseRecoveryKey(recoveryKey);
  if (!parsed.ok) return { ok: false, reason: 'invalid-recovery-key', detail: parsed.error };
  try {
    const kek = await deriveRecoveryKek(parsed.bytes, fromBase64(envelope.salt));
    const keyBytes = await openBytes(kek, envelope.wrappedKey, RECOVERY_WRAP_CONTEXT);
    return { ok: true, dataKey: DataKey.adopt(keyBytes) };
  } catch {
    return { ok: false, reason: 'incorrect' };
  } finally {
    zeroize(parsed.bytes);
  }
};

export type AttemptFailure =
  | {
      readonly ok: false;
      readonly reason: 'incorrect';
      readonly attemptsRemaining: number;
      readonly retryAt: number | null;
    }
  | { readonly ok: false; readonly reason: 'throttled'; readonly retryAt: number };

export type WeakPin = {
  readonly ok: false;
  readonly reason: 'weak-pin';
  readonly problem: PinProblem;
};
export type BadRecoveryKey = {
  readonly ok: false;
  readonly reason: 'invalid-recovery-key';
  readonly detail: 'format' | 'checksum';
};

export type UnlockResult = { readonly ok: true; readonly dataKey: DataKey } | AttemptFailure;
export type ChangePinResult = { readonly ok: true } | AttemptFailure | WeakPin;
export type RecoveryResetResult =
  { readonly ok: true; readonly dataKey: DataKey } | AttemptFailure | WeakPin | BadRecoveryKey;
export type RotateRecoveryResult =
  { readonly ok: true; readonly recoveryKey: string } | AttemptFailure;
export type EnableBackupsResult = { readonly ok: true } | AttemptFailure | BadRecoveryKey;

export interface AttemptSummary {
  readonly pin: {
    readonly failures: number;
    readonly attemptsRemaining: number;
    readonly retryAt: number | null;
  };
  readonly recovery: { readonly failures: number; readonly retryAt: number | null };
}

export interface KeyVaultOptions {
  readonly store: SecretRecordStore;
  readonly deviceKeys: DeviceKeyStore;
  readonly clock?: Clock;
  /** Argon2id cost for new PIN wraps. */
  readonly kdf?: Argon2idParams;
  /** Lowest Argon2id cost accepted when reading a vault. Lowered only in tests. */
  readonly minimumKdf?: Argon2idParams;
}

export class KeyVault {
  readonly #store: SecretRecordStore;
  readonly #deviceKeys: DeviceKeyStore;
  readonly #clock: Clock;
  readonly #kdf: Argon2idParams;
  readonly #minimumKdf: Argon2idParams;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: KeyVaultOptions) {
    this.#store = options.store;
    this.#deviceKeys = options.deviceKeys;
    this.#clock = options.clock ?? systemClock;
    this.#kdf = options.kdf ?? DEFAULT_PIN_KDF;
    this.#minimumKdf = options.minimumKdf ?? MINIMUM_PIN_KDF;
    if (!meetsMinimum(this.#kdf, this.#minimumKdf)) {
      throw new Error('Configured Argon2id cost is below the accepted minimum.');
    }
  }

  /** Vault operations read-modify-write one record, so they run one at a time. */
  #exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(work, work);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async exists(): Promise<boolean> {
    return (await this.#store.read()) !== undefined;
  }

  attemptSummary(): Promise<AttemptSummary> {
    return this.#exclusive(async () => {
      const { attempts } = await this.#load();
      return {
        pin: {
          failures: attempts.pin.failures,
          attemptsRemaining: attemptsBeforeLockout(attempts.pin),
          retryAt: nextAttemptAt(attempts.pin),
        },
        recovery: {
          failures: attempts.recovery.failures,
          retryAt: nextAttemptAt(attempts.recovery),
        },
      };
    });
  }

  /**
   * Creates the vault with a new random data key. Refuses to replace an
   * existing vault. A recovery key the person already holds (from a backup
   * being restored on a new device) can be kept instead of issuing a new one.
   */
  create(
    pin: string,
    options: { readonly recoveryKey?: string } = {},
  ): Promise<
    { readonly dataKey: DataKey; readonly recoveryKey: string } | WeakPin | BadRecoveryKey
  > {
    return this.#exclusive(async () => {
      const check = validatePin(pin);
      if (!check.ok) return { ok: false, reason: 'weak-pin', problem: check.problem } as const;
      let kept: Bytes | undefined;
      if (options.recoveryKey !== undefined) {
        const parsed = await parseRecoveryKey(options.recoveryKey);
        if (!parsed.ok)
          return { ok: false, reason: 'invalid-recovery-key', detail: parsed.error } as const;
        kept = parsed.bytes;
      }
      if (await this.exists()) {
        zeroize(kept);
        throw new Error('A key vault already exists on this device.');
      }

      const dataKey = DataKey.generate();
      const keyBytes = dataKey.exportBytes();
      try {
        const now = this.#clock.now().toISOString();
        const pinWrap = await this.#wrapForPin(keyBytes, pin);
        const recovery = await this.#wrapForRecovery(keyBytes, kept);
        await this.#save({
          format: 'daybook-key-vault',
          version: 1,
          pin: pinWrap,
          recovery: { salt: recovery.salt, wrappedKey: recovery.wrappedKey, createdAt: now },
          attempts: { pin: NO_ATTEMPTS, recovery: NO_ATTEMPTS },
          backup: recovery.recipient,
          createdAt: now,
          pinChangedAt: now,
        });
        return { dataKey, recoveryKey: recovery.display };
      } catch (error) {
        dataKey.destroy();
        throw error;
      } finally {
        zeroize(keyBytes);
        zeroize(kept);
      }
    });
  }

  unlockWithPin(pin: string): Promise<UnlockResult> {
    return this.#exclusive(async () => {
      const result = await this.#attempt('pin', (doc) => this.#unwrapWithPin(doc, pin));
      return result.ok ? { ok: true, dataKey: DataKey.adopt(result.keyBytes) } : result;
    });
  }

  changePin(currentPin: string, newPin: string): Promise<ChangePinResult> {
    return this.#exclusive(async () => {
      const check = validatePin(newPin);
      if (!check.ok) return { ok: false, reason: 'weak-pin', problem: check.problem } as const;
      const result = await this.#attempt('pin', (doc) => this.#unwrapWithPin(doc, currentPin));
      if (!result.ok) return result;
      try {
        const doc = await this.#load();
        await this.#save({
          ...doc,
          pin: await this.#wrapForPin(result.keyBytes, newPin),
          pinChangedAt: this.#clock.now().toISOString(),
        });
        return { ok: true } as const;
      } finally {
        zeroize(result.keyBytes);
      }
    });
  }

  /**
   * Forgotten PIN: the recovery key unwraps the data key, which is re-wrapped
   * under the new PIN. Works fully offline. The recovery key stays valid.
   */
  resetPinWithRecoveryKey(recoveryKey: string, newPin: string): Promise<RecoveryResetResult> {
    return this.#exclusive(async () => {
      const check = validatePin(newPin);
      if (!check.ok) return { ok: false, reason: 'weak-pin', problem: check.problem } as const;
      const parsed = await parseRecoveryKey(recoveryKey);
      if (!parsed.ok)
        return { ok: false, reason: 'invalid-recovery-key', detail: parsed.error } as const;

      try {
        const result = await this.#attempt('recovery', (doc) =>
          this.#unwrapWithRecovery(doc, parsed.bytes),
        );
        if (!result.ok) return result;
        const doc = await this.#load();
        await this.#save({
          ...doc,
          pin: await this.#wrapForPin(result.keyBytes, newPin),
          attempts: { pin: NO_ATTEMPTS, recovery: NO_ATTEMPTS },
          backup: await this.#recipientFor(doc, parsed.bytes),
          pinChangedAt: this.#clock.now().toISOString(),
        });
        return { ok: true, dataKey: DataKey.adopt(result.keyBytes) } as const;
      } finally {
        zeroize(parsed.bytes);
      }
    });
  }

  /** Replaces the recovery key. The old one stops working. Requires the PIN. */
  rotateRecoveryKey(pin: string): Promise<RotateRecoveryResult> {
    return this.#exclusive(async () => {
      const result = await this.#attempt('pin', (doc) => this.#unwrapWithPin(doc, pin));
      if (!result.ok) return result;
      try {
        const doc = await this.#load();
        const recovery = await this.#wrapForRecovery(result.keyBytes);
        await this.#save({
          ...doc,
          recovery: {
            salt: recovery.salt,
            wrappedKey: recovery.wrappedKey,
            createdAt: this.#clock.now().toISOString(),
          },
          backup: recovery.recipient,
        });
        return { ok: true, recoveryKey: recovery.display } as const;
      } finally {
        zeroize(result.keyBytes);
      }
    });
  }

  /**
   * The data key as wrapped by the recovery key: ciphertext and salt only, no
   * secret. A backup carries it so that the recovery key, and nothing else,
   * opens the backup on any device.
   */
  recoveryEnvelope(): Promise<RecoveryEnvelope> {
    return this.#exclusive(async () => {
      const doc = await this.#load();
      return { salt: doc.recovery.salt, wrappedKey: doc.recovery.wrappedKey };
    });
  }

  /** Who can open new backups, or null when the vault predates independent backup keys. */
  backupRecipient(): Promise<BackupRecipient | null> {
    return this.#exclusive(async () => {
      const doc = await this.#load();
      return isBackupRecipient(doc.backup) ? doc.backup : null;
    });
  }

  /**
   * Sets up backups in a vault made before they had their own keys: the
   * recovery key is checked against the vault (counted like any recovery
   * attempt), then a recipient is made for it.
   */
  enableBackups(recoveryKey: string): Promise<EnableBackupsResult> {
    return this.#exclusive(async () => {
      const parsed = await parseRecoveryKey(recoveryKey);
      if (!parsed.ok)
        return { ok: false, reason: 'invalid-recovery-key', detail: parsed.error } as const;
      try {
        const result = await this.#attempt('recovery', (doc) =>
          this.#unwrapWithRecovery(doc, parsed.bytes),
        );
        if (!result.ok) return result;
        zeroize(result.keyBytes);
        const doc = await this.#load();
        await this.#save({ ...doc, backup: await this.#recipientFor(doc, parsed.bytes) });
        return { ok: true } as const;
      } finally {
        zeroize(parsed.bytes);
      }
    });
  }

  /** Erases the vault and the device key. The encrypted database becomes permanently unreadable. */
  destroy(): Promise<void> {
    return this.#exclusive(async () => {
      await this.#store.clear();
      await this.#deviceKeys.destroy();
    });
  }

  /**
   * Runs one guarded attempt. The failure is recorded *before* the key work, so
   * closing the app mid-attempt cannot skip the count; success clears it.
   */
  async #attempt(
    kind: 'pin' | 'recovery',
    unwrap: (doc: VaultDocument) => Promise<Bytes>,
  ): Promise<{ ok: true; keyBytes: Bytes } | AttemptFailure> {
    const doc = await this.#load();
    const now = this.#clock.now().getTime();
    const state = doc.attempts[kind];
    if (isThrottled(state, now))
      return { ok: false, reason: 'throttled', retryAt: nextAttemptAt(state)! };

    const pending = recordFailure(state, now);
    await this.#save({ ...doc, attempts: { ...doc.attempts, [kind]: pending } });

    let keyBytes: Bytes;
    try {
      keyBytes = await unwrap(doc);
    } catch (error) {
      if (!(error instanceof DecryptionError)) throw error;
      return {
        ok: false,
        reason: 'incorrect',
        attemptsRemaining: attemptsBeforeLockout(pending),
        retryAt: nextAttemptAt(pending),
      };
    }

    const latest = await this.#load();
    await this.#save({
      ...latest,
      attempts:
        kind === 'pin'
          ? { ...latest.attempts, pin: NO_ATTEMPTS }
          : { pin: NO_ATTEMPTS, recovery: NO_ATTEMPTS },
    });
    return { ok: true, keyBytes };
  }

  async #wrapForPin(keyBytes: Bytes, pin: string): Promise<VaultDocument['pin']> {
    const kdf = newPinKdfRecord(this.#kdf);
    const kek = await derivePinKek(pin, kdf);
    return { kdf, wrappedKey: await sealBytes(kek, keyBytes, PIN_WRAP_CONTEXT) };
  }

  /** Wraps the data key for a new recovery key, or for `kept`, one the person already holds. */
  async #wrapForRecovery(
    keyBytes: Bytes,
    kept?: Bytes,
  ): Promise<{
    salt: string;
    wrappedKey: SealedBox;
    display: string;
    recipient: BackupRecipient;
  }> {
    const recovery = kept
      ? { bytes: new Uint8Array(kept), display: await displayRecoveryKey(kept) }
      : await generateRecoveryKey();
    try {
      const salt = randomBytes(RECOVERY_SALT_BYTES);
      const kek = await deriveRecoveryKek(recovery.bytes, salt);
      return {
        salt: toBase64(salt),
        wrappedKey: await sealBytes(kek, keyBytes, RECOVERY_WRAP_CONTEXT),
        display: recovery.display,
        recipient: await createBackupRecipient(recovery.bytes),
      };
    } finally {
      zeroize(recovery.bytes);
    }
  }

  /** Keeps the vault's recipient if it belongs to this recovery key; otherwise makes one. */
  async #recipientFor(doc: VaultDocument, recoveryBytes: Bytes): Promise<BackupRecipient> {
    if (isBackupRecipient(doc.backup) && (await recipientMatches(doc.backup, recoveryBytes))) {
      return doc.backup;
    }
    return createBackupRecipient(recoveryBytes);
  }

  async #unwrapWithPin(doc: VaultDocument, pin: string): Promise<Bytes> {
    // Argon2id refuses an empty password; it is simply a wrong PIN, counted like any other.
    if (pin === '') throw new DecryptionError();
    const kek = await derivePinKek(pin, doc.pin.kdf);
    return openBytes(kek, doc.pin.wrappedKey, PIN_WRAP_CONTEXT);
  }

  async #unwrapWithRecovery(doc: VaultDocument, recoveryBytes: Bytes): Promise<Bytes> {
    const kek = await deriveRecoveryKek(recoveryBytes, fromBase64(doc.recovery.salt));
    return openBytes(kek, doc.recovery.wrappedKey, RECOVERY_WRAP_CONTEXT);
  }

  async #load(): Promise<VaultDocument> {
    const stored = await this.#store.read();
    if (stored === undefined) throw new VaultCorruptedError('No key vault exists on this device.');
    let plaintext: Bytes;
    try {
      plaintext = await this.#deviceKeys.open(fromBase64(stored));
    } catch {
      throw new VaultCorruptedError('The key vault cannot be opened with this device key.');
    }
    let doc: VaultDocument;
    try {
      doc = JSON.parse(new TextDecoder().decode(plaintext)) as VaultDocument;
    } catch {
      throw new VaultCorruptedError('The key vault is not readable.');
    } finally {
      zeroize(plaintext);
    }
    if (doc.format !== 'daybook-key-vault' || doc.version !== 1) {
      throw new VaultCorruptedError('The key vault has an unknown format.');
    }
    if (doc.pin.kdf.algorithm !== 'argon2id' || !meetsMinimum(doc.pin.kdf, this.#minimumKdf)) {
      throw new VaultCorruptedError(
        'The key vault uses key derivation settings below the minimum.',
      );
    }
    return doc;
  }

  async #save(doc: VaultDocument): Promise<void> {
    const plaintext = utf8(JSON.stringify(doc));
    try {
      await this.#store.write(toBase64(await this.#deviceKeys.seal(plaintext)));
    } finally {
      zeroize(plaintext);
    }
  }
}
