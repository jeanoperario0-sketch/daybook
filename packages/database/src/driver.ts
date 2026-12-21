import type { DataKey } from '@daybook/security';

/** Values that cross the database boundary. Booleans are stored as 0/1, dates as ISO text. */
export type SqlValue = string | number | null | Uint8Array;
export type SqlParams = readonly SqlValue[];
export type SqlRow = Record<string, SqlValue>;

export interface SqlExecutor {
  /** Runs one data-changing statement and returns the number of rows it changed. */
  execute(sql: string, params?: SqlParams): Promise<{ readonly changes: number }>;
  query<Row extends SqlRow = SqlRow>(sql: string, params?: SqlParams): Promise<Row[]>;
}

export interface TransactionExecutor extends SqlExecutor {
  /** Runs several statements with no parameters, such as migration DDL. */
  executeScript(sql: string): Promise<void>;
}

export interface DatabaseConnection extends SqlExecutor {
  /**
   * Runs `work` atomically: all of it commits, or none of it does. Use the
   * executor passed to `work`; calling the connection itself from inside
   * waits for the transaction and deadlocks.
   */
  transaction<T>(work: (tx: TransactionExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export type DatabaseDriverKind = 'web-sqlite-wasm' | 'android-sqlcipher';

/**
 * One encrypted database engine. Opening requires the data key; there is no
 * way to open without one, and no plaintext mode.
 */
export interface DatabaseDriver {
  readonly kind: DatabaseDriverKind;
  exists(): Promise<boolean>;
  /** Opens (or creates) the database. Throws DatabaseKeyError for a wrong key. */
  open(key: DataKey): Promise<DatabaseConnection>;
  /** Permanently deletes the database. */
  destroy(): Promise<void>;
}

/** The key does not decrypt the existing database. */
export class DatabaseKeyError extends Error {
  constructor(message = 'The database cannot be decrypted with this key.') {
    super(message);
    this.name = 'DatabaseKeyError';
  }
}

/** The database is already open somewhere else (another browser tab). */
export class DatabaseBusyError extends Error {
  constructor(message = 'Daybook is already open in another tab or window.') {
    super(message);
    this.name = 'DatabaseBusyError';
  }
}

/** SQLite reported corruption, or a required safety setting is off. */
export class DatabaseIntegrityError extends Error {
  constructor(
    message: string,
    readonly problems: readonly string[] = [],
  ) {
    super(message);
    this.name = 'DatabaseIntegrityError';
  }
}

export class DatabaseClosedError extends Error {
  constructor() {
    super('The database is closed. Unlock Daybook to open it.');
    this.name = 'DatabaseClosedError';
  }
}
