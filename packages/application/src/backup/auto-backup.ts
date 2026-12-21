import type { Clock } from '@daybook/core';
import type { AppLockService } from '../lock-service';
import type { BackupService } from './backup-service';

/** A folder in the device's shared storage that the person chose for automatic backups. */
export interface BackupFolderInfo {
  /** The folder's name as the device shows it, for example "Daybook". */
  readonly name: string;
  /** File name of the newest automatic backup in the folder, or null. */
  readonly latest: string | null;
}

export type BackupFolderState =
  | { readonly state: 'none' }
  /** A folder was chosen but Daybook can no longer reach it (removed, or permission withdrawn). */
  | { readonly state: 'lost' }
  | { readonly state: 'ready'; readonly folder: BackupFolderInfo };

/**
 * The platform's side of automatic backups (Android: the system folder picker
 * and a persisted permission to that one folder). It writes only files named
 * like `daybook-auto-2026-12-21-084440.daybook` and removes only older ones.
 */
export interface BackupFolder {
  status(): Promise<BackupFolderState>;
  /** Opens the folder picker. Null if the person cancelled. */
  choose(): Promise<BackupFolderInfo | null>;
  /** Stops using the folder. The backups already in it stay. */
  forget(): Promise<void>;
  /** Writes a backup and removes the oldest automatic ones so that `keep` remain. */
  save(fileName: string, bytes: Uint8Array, keep: number): Promise<BackupFolderInfo>;
}

export interface AutoBackupSnapshot {
  readonly folder: BackupFolderInfo | null;
  /** A folder was chosen but cannot be reached; the person must choose it again. */
  readonly folderLost: boolean;
  /** Changes made since the last backup that are not in the folder yet. */
  readonly pending: boolean;
  readonly saving: boolean;
  /** When this session last saved a backup there (ISO time). */
  readonly savedAt: string | null;
  /** Why the last attempt failed, written for the person. */
  readonly problem: string | null;
}

export interface AutoBackupOptions {
  /** Quiet time after the last change before a backup is made. */
  readonly delayMs?: number;
  /** Shortest time between two backups, so a busy day does not write dozens of copies. */
  readonly minIntervalMs?: number;
  /** Automatic backups kept in the folder. */
  readonly keep?: number;
}

/** Something whose writes should be backed up: every module service. */
interface Watched {
  subscribe(listener: () => void): () => void;
}

export const AUTO_BACKUP_KEEP = 3;
const DEFAULT_DELAY_MS = 30_000;
const DEFAULT_MIN_INTERVAL_MS = 5 * 60_000;

/** `daybook-auto-2026-12-21-084440.daybook`, in UTC so names sort by time. */
export const autoBackupFileName = (iso: string): string =>
  `daybook-auto-${iso.slice(0, 10)}-${iso.slice(11, 19).replaceAll(':', '')}.daybook`;

const INITIAL: AutoBackupSnapshot = {
  folder: null,
  folderLost: false,
  pending: false,
  saving: false,
  savedAt: null,
  problem: null,
};

/**
 * Keeps an encrypted backup in a folder of the person's choosing, outside the
 * app's own storage, so the diary survives uninstalling Daybook or losing its
 * data. A backup is made a short while after changes stop, at most every few
 * minutes, and only while Daybook is unlocked; changes made just before it
 * locks are saved after the next unlock. The backup is the same encrypted file
 * as a manual one, opened with the recovery key.
 */
export class AutoBackupService {
  readonly #lock: AppLockService;
  readonly #backup: BackupService;
  readonly #folder: BackupFolder;
  readonly #clock: Clock;
  readonly #delay: number;
  readonly #minInterval: number;
  readonly #keep: number;
  readonly #listeners = new Set<() => void>();
  #snapshot: AutoBackupSnapshot = INITIAL;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #lastRun = Number.NEGATIVE_INFINITY;
  #running: Promise<void> | null = null;

  constructor(
    lock: AppLockService,
    backup: BackupService,
    folder: BackupFolder,
    watched: readonly Watched[],
    clock: Clock,
    options: AutoBackupOptions = {},
  ) {
    this.#lock = lock;
    this.#backup = backup;
    this.#folder = folder;
    this.#clock = clock;
    this.#delay = options.delayMs ?? DEFAULT_DELAY_MS;
    this.#minInterval = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
    this.#keep = options.keep ?? AUTO_BACKUP_KEEP;
    for (const service of watched) service.subscribe(() => this.#changed());
    lock.addAfterUnlock(() => this.#afterUnlock());
    lock.addBeforeLock(async () => this.#cancelTimer());
  }

  getSnapshot = (): AutoBackupSnapshot => this.#snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Reads the folder's current state from the device. */
  async refresh(): Promise<void> {
    try {
      const status = await this.#folder.status();
      this.#set({
        folder: status.state === 'ready' ? status.folder : null,
        folderLost: status.state === 'lost',
      });
    } catch {
      this.#set({ folder: null, folderLost: false });
    }
  }

  /** Lets the person pick the folder, then saves the first backup there straight away. */
  async choose(): Promise<'chosen' | 'cancelled' | 'refused'> {
    let folder: BackupFolderInfo | null;
    try {
      folder = await this.#folder.choose();
    } catch {
      this.#set({ problem: 'Daybook cannot save files in that folder. Choose another one.' });
      return 'refused';
    }
    if (!folder) return 'cancelled';
    this.#set({ folder, folderLost: false, problem: null, pending: true });
    await this.saveNow();
    return 'chosen';
  }

  /** Stops automatic backups. The files already saved stay in the folder. */
  async turnOff(): Promise<void> {
    this.#cancelTimer();
    await this.#folder.forget();
    this.#set({ ...INITIAL });
  }

  /** Saves a backup now, whether or not anything changed. */
  async saveNow(): Promise<void> {
    this.#cancelTimer();
    if (this.#running) await this.#running;
    this.#running = this.#run().finally(() => {
      this.#running = null;
    });
    await this.#running;
  }

  #changed(): void {
    if (!this.#snapshot.folder || this.#lock.getSnapshot().status !== 'unlocked') return;
    if (!this.#snapshot.pending) this.#set({ pending: true });
    this.#schedule();
  }

  async #afterUnlock(): Promise<void> {
    await this.refresh();
    if (!this.#snapshot.folder) return;
    // Changes made just before the last lock, or a first backup in a new folder.
    const last = await this.#backup.last().catch(() => null);
    const stale = await this.#backup.changedSinceLast().catch(() => 0);
    if (this.#snapshot.folder.latest === null || last === null || stale > 0) {
      this.#set({ pending: true });
      this.#schedule();
    }
  }

  #schedule(): void {
    this.#cancelTimer();
    const now = this.#clock.now().getTime();
    const wait = Math.max(this.#delay, this.#lastRun + this.#minInterval - now);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.saveNow();
    }, wait);
  }

  #cancelTimer(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  async #run(): Promise<void> {
    if (!this.#snapshot.folder || this.#lock.getSnapshot().status !== 'unlocked') return;
    this.#lastRun = this.#clock.now().getTime();
    this.#set({ saving: true, pending: false });
    const created = await this.#backup.create();
    if (!created.ok) {
      this.#set({ saving: false, pending: true, problem: created.error.message });
      return;
    }
    const savedAt = this.#clock.now().toISOString();
    try {
      const folder = await this.#folder.save(
        autoBackupFileName(savedAt),
        created.value.bytes,
        this.#keep,
      );
      this.#set({ saving: false, folder, savedAt, problem: null });
    } catch {
      const status = await this.#folder.status().catch(() => ({ state: 'lost' }) as const);
      this.#set({
        saving: false,
        pending: true,
        folderLost: status.state !== 'ready',
        folder: status.state === 'ready' ? status.folder : null,
        problem:
          status.state === 'ready'
            ? 'The backup could not be saved in the folder. Check that the phone has free space.'
            : 'Daybook can no longer reach the backup folder. Choose it again.',
      });
    }
  }

  #set(change: Partial<AutoBackupSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    for (const listener of this.#listeners) listener();
  }
}
