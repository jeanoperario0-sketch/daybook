import { systemClock, type Clock } from '@daybook/core';
import {
  createSettingsRepository,
  DatabaseBusyError,
  type DatabaseConnection,
  type DatabaseManager,
} from '@daybook/database';
import type { SettingsRepository } from '@daybook/repositories';
import {
  ATTACHMENT_KEY_PURPOSE,
  type AttemptFailure,
  type BackupRecipient,
  type DataKey,
  type EnableBackupsResult,
  type KeyVault,
  type PinProblem,
} from '@daybook/security';

export type LockStatus = 'starting' | 'unavailable' | 'needs-setup' | 'locked' | 'unlocked';
export type LockReason = 'startup' | 'manual' | 'idle';

export interface PinAttemptInfo {
  readonly failures: number;
  readonly attemptsRemaining: number;
  /** Epoch ms when the next PIN attempt is allowed; null when allowed now. */
  readonly retryAt: number | null;
}

/** UI-safe view of the lock state. Holds no key material, PIN or recovery key. */
export interface LockSnapshot {
  readonly status: LockStatus;
  readonly unavailableReason: string | null;
  readonly lockReason: LockReason | null;
  readonly pinAttempts: PinAttemptInfo;
  readonly recoveryRetryAt: number | null;
  readonly recoveryKeyVerified: boolean;
  readonly autoLockMinutes: number;
}

export type UnlockOutcome =
  { readonly ok: true } | AttemptFailure | { readonly ok: false; readonly reason: 'busy' };

export type PinChangeOutcome =
  | { readonly ok: true }
  | AttemptFailure
  | { readonly ok: false; readonly reason: 'weak-pin'; readonly problem: PinProblem };

export type RecoveryOutcome =
  | UnlockOutcome
  | { readonly ok: false; readonly reason: 'weak-pin'; readonly problem: PinProblem }
  | {
      readonly ok: false;
      readonly reason: 'invalid-recovery-key';
      readonly detail: 'format' | 'checksum';
    };

export type SetupOutcome =
  | { readonly ok: true; readonly recoveryKey: string }
  | { readonly ok: false; readonly reason: 'weak-pin'; readonly problem: PinProblem }
  | {
      readonly ok: false;
      readonly reason: 'invalid-recovery-key';
      readonly detail: 'format' | 'checksum';
    }
  | { readonly ok: false; readonly reason: 'busy' };

export type NewRecoveryKeyOutcome =
  { readonly ok: true; readonly recoveryKey: string } | AttemptFailure;

export const AUTO_LOCK_CHOICES = [1, 5, 15, 30] as const;
export const DEFAULT_AUTO_LOCK_MINUTES = 5;

const SETTING_AUTO_LOCK = 'auto_lock_minutes';
const SETTING_RECOVERY_VERIFIED = 'recovery_key_verified_at';

export type LockServiceSupport =
  | {
      readonly supported: true;
      readonly adapters: { readonly vault: KeyVault; readonly database: DatabaseManager };
    }
  | { readonly supported: false; readonly reason: string };

const BEFORE_LOCK_TIMEOUT_MS = 3000;

const NO_ATTEMPTS: PinAttemptInfo = { failures: 0, attemptsRemaining: 5, retryAt: null };

/**
 * The app's lock: owns the key vault and the database connection, and is the
 * only code that ever holds a data key. The app always starts locked; the
 * database is open only between unlock and lock.
 */
export class AppLockService {
  readonly #support: LockServiceSupport;
  readonly #clock: Clock;
  readonly #listeners = new Set<() => void>();
  readonly #lockHooks = new Set<() => Promise<unknown>>();
  readonly #unlockHooks = new Set<() => Promise<unknown>>();
  #snapshot: LockSnapshot;
  #locking = false;
  /** Non-extractable keys derived from the data key at unlock; dropped at lock. */
  #contentKeys: { readonly attachments: CryptoKey } | null = null;

  constructor(support: LockServiceSupport, clock: Clock = systemClock) {
    this.#support = support;
    this.#clock = clock;
    this.#snapshot = {
      status: support.supported ? 'starting' : 'unavailable',
      unavailableReason: support.supported ? null : support.reason,
      lockReason: null,
      pinAttempts: NO_ATTEMPTS,
      recoveryRetryAt: null,
      recoveryKeyVerified: false,
      autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
    };
  }

  // --- Observable state (for useSyncExternalStore) ---------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): LockSnapshot => this.#snapshot;

  #set(patch: Partial<LockSnapshot>) {
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of this.#listeners) listener();
  }

  #adapters() {
    if (!this.#support.supported) throw new Error(this.#support.reason);
    return this.#support.adapters;
  }

  #securitySettings(): SettingsRepository {
    const { database } = this.#adapters();
    return createSettingsRepository(() => database.connection(), 'security_settings');
  }

  #fail(error: unknown): never {
    this.#set({
      status: 'unavailable',
      unavailableReason:
        error instanceof Error
          ? `Daybook cannot open your data: ${error.message}`
          : 'Daybook cannot open your data.',
    });
    throw error;
  }

  /**
   * Runs before the database closes on every lock, so open editors can save.
   * Each hook gets up to BEFORE_LOCK_TIMEOUT_MS; locking never waits longer.
   */
  addBeforeLock(hook: () => Promise<unknown>): () => void {
    this.#lockHooks.add(hook);
    return () => this.#lockHooks.delete(hook);
  }

  /** Runs after every unlock, once the database is open (for example, purging deleted entries). */
  addAfterUnlock(hook: () => Promise<unknown>): () => void {
    this.#unlockHooks.add(hook);
    return () => this.#unlockHooks.delete(hook);
  }

  // --- Lifecycle -----------------------------------------------------------

  async start(): Promise<void> {
    if (!this.#support.supported) return;
    try {
      const { vault } = this.#adapters();
      if (await vault.exists()) {
        await this.#refreshAttempts();
        this.#set({ status: 'locked', lockReason: 'startup' });
      } else {
        this.#set({ status: 'needs-setup' });
      }
    } catch (error) {
      this.#fail(error);
    }
  }

  /**
   * First run: creates the data key, vault and database. Returns the recovery
   * key for one-time display. When restoring a backup on a new device, the
   * person's existing recovery key (already proven by opening the backup) is
   * kept, and counts as confirmed.
   */
  async setupPin(
    pin: string,
    options: { readonly recoveryKey?: string } = {},
  ): Promise<SetupOutcome> {
    const { vault, database } = this.#adapters();
    if (this.#snapshot.status !== 'needs-setup') throw new Error('Daybook is already set up.');
    // A database without a vault can never be decrypted again; clear it before starting over.
    if (await database.exists()) await database.destroy();
    const created = await vault.create(pin, options);
    if (!('dataKey' in created)) return created;
    const opened = await this.#openDatabase(created.dataKey);
    if (!opened.ok) return opened;
    const settings = this.#securitySettings();
    await settings.set(SETTING_AUTO_LOCK, DEFAULT_AUTO_LOCK_MINUTES);
    if (options.recoveryKey !== undefined) {
      await settings.set(SETTING_RECOVERY_VERIFIED, this.#clock.now().toISOString());
    }
    await this.#afterUnlock();
    return { ok: true, recoveryKey: created.recoveryKey };
  }

  async unlock(pin: string): Promise<UnlockOutcome> {
    const { vault } = this.#adapters();
    const result = await vault.unlockWithPin(pin);
    await this.#refreshAttempts();
    if (!result.ok) return result;
    const opened = await this.#openDatabase(result.dataKey);
    if (opened.ok) await this.#afterUnlock();
    return opened;
  }

  /** Forgotten PIN: recovery key plus a new PIN. Opens the app on success. */
  async resetPinWithRecoveryKey(recoveryKey: string, newPin: string): Promise<RecoveryOutcome> {
    const { vault } = this.#adapters();
    const result = await vault.resetPinWithRecoveryKey(recoveryKey, newPin);
    await this.#refreshAttempts();
    if (!result.ok) return result;
    const opened = await this.#openDatabase(result.dataKey);
    if (opened.ok) await this.#afterUnlock();
    return opened;
  }

  async changePin(currentPin: string, newPin: string): Promise<PinChangeOutcome> {
    this.#requireUnlocked();
    const result = await this.#adapters().vault.changePin(currentPin, newPin);
    await this.#refreshAttempts();
    return result;
  }

  /** Issues a new recovery key (the old one stops working). It must be verified again. */
  async createNewRecoveryKey(pin: string): Promise<NewRecoveryKeyOutcome> {
    this.#requireUnlocked();
    const result = await this.#adapters().vault.rotateRecoveryKey(pin);
    await this.#refreshAttempts();
    if (!result.ok) return result;
    await this.#securitySettings().remove(SETTING_RECOVERY_VERIFIED);
    this.#set({ recoveryKeyVerified: false });
    return result;
  }

  async markRecoveryKeyVerified(): Promise<void> {
    this.#requireUnlocked();
    await this.#securitySettings().set(SETTING_RECOVERY_VERIFIED, this.#clock.now().toISOString());
    this.#set({ recoveryKeyVerified: true });
  }

  async setAutoLockMinutes(minutes: number): Promise<void> {
    this.#requireUnlocked();
    if (!(AUTO_LOCK_CHOICES as readonly number[]).includes(minutes))
      throw new Error('Unsupported auto-lock time.');
    await this.#securitySettings().set(SETTING_AUTO_LOCK, minutes);
    this.#set({ autoLockMinutes: minutes });
  }

  /** Closes the database and returns to the lock screen. Safe to call when already locked. */
  async lock(reason: LockReason = 'manual'): Promise<void> {
    if (this.#snapshot.status !== 'unlocked' || this.#locking) return;
    this.#locking = true;
    try {
      await Promise.allSettled(
        [...this.#lockHooks].map((hook) =>
          Promise.race([
            hook(),
            new Promise((resolve) => setTimeout(resolve, BEFORE_LOCK_TIMEOUT_MS)),
          ]),
        ),
      );
    } finally {
      this.#locking = false;
    }
    if (this.#snapshot.status !== 'unlocked') return;
    this.#set({ status: 'locked', lockReason: reason });
    this.#contentKeys = null;
    await this.#adapters().database.close();
    await this.#refreshAttempts();
  }

  /**
   * The key that encrypts attachment files: a non-extractable CryptoKey that
   * can encrypt and decrypt, but whose bytes cannot be read, logged or sent
   * anywhere. Throws when locked.
   */
  contentKey(purpose: 'attachments'): CryptoKey {
    this.#requireUnlocked();
    if (!this.#contentKeys) throw new Error('Daybook is locked.');
    return this.#contentKeys[purpose];
  }

  /** Public half of the backup recipient; null until backups are enabled in an older vault. */
  backupRecipient(): Promise<BackupRecipient | null> {
    this.#requireUnlocked();
    return this.#adapters().vault.backupRecipient();
  }

  /** Older vaults: confirms the recovery key and sets up backup keys for it. */
  async enableBackups(recoveryKey: string): Promise<EnableBackupsResult> {
    this.#requireUnlocked();
    const result = await this.#adapters().vault.enableBackups(recoveryKey);
    await this.#refreshAttempts();
    return result;
  }

  /** The open database. Throws when locked: callers must not cache it across locks. */
  database(): DatabaseConnection {
    this.#requireUnlocked();
    return this.#adapters().database.connection();
  }

  async refreshAttempts(): Promise<void> {
    await this.#refreshAttempts();
  }

  #requireUnlocked() {
    if (this.#snapshot.status !== 'unlocked') throw new Error('Daybook is locked.');
  }

  async #openDatabase(key: DataKey): Promise<{ ok: true } | { ok: false; reason: 'busy' }> {
    try {
      let keys: { attachments: CryptoKey };
      try {
        keys = { attachments: await key.deriveKey(ATTACHMENT_KEY_PURPOSE) };
      } catch (error) {
        key.destroy();
        throw error;
      }
      await this.#adapters().database.open(key);
      this.#contentKeys = keys;
      return { ok: true };
    } catch (error) {
      if (error instanceof DatabaseBusyError) return { ok: false, reason: 'busy' };
      return this.#fail(error);
    }
  }

  async #afterUnlock() {
    const settings = this.#securitySettings();
    const minutes = (await settings.get<number>(SETTING_AUTO_LOCK)) ?? DEFAULT_AUTO_LOCK_MINUTES;
    const verified = (await settings.get<string>(SETTING_RECOVERY_VERIFIED)) !== undefined;
    this.#set({
      status: 'unlocked',
      lockReason: null,
      autoLockMinutes: minutes,
      recoveryKeyVerified: verified,
      pinAttempts: NO_ATTEMPTS,
    });
    // Housekeeping must never keep the person out, so failures are ignored here.
    await Promise.allSettled([...this.#unlockHooks].map((hook) => hook()));
  }

  async #refreshAttempts() {
    const { vault } = this.#adapters();
    if (!(await vault.exists())) return;
    const summary = await vault.attemptSummary();
    this.#set({ pinAttempts: summary.pin, recoveryRetryAt: summary.recovery.retryAt });
  }
}
