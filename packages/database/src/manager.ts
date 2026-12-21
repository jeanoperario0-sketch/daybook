import type { DataKey } from '@daybook/security';
import {
  DatabaseClosedError,
  DatabaseIntegrityError,
  type DatabaseConnection,
  type DatabaseDriver,
} from './driver';
import { migrate, type Migration } from './migration';
import { schemaMigrations } from './schema';

export interface IntegrityReport {
  readonly ok: boolean;
  readonly problems: readonly string[];
}

/**
 * Owns the single database connection: opens it with the data key, enforces
 * foreign keys, checks integrity, migrates the schema, and closes it on lock.
 */
export class DatabaseManager {
  readonly #driver: DatabaseDriver;
  readonly #migrations: readonly Migration[];
  #connection: DatabaseConnection | null = null;

  constructor(driver: DatabaseDriver, migrations: readonly Migration[] = schemaMigrations) {
    this.#driver = driver;
    this.#migrations = migrations;
  }

  get driverKind() {
    return this.#driver.kind;
  }

  get isOpen(): boolean {
    return this.#connection !== null;
  }

  exists(): Promise<boolean> {
    return this.#driver.exists();
  }

  /**
   * Opens the database. The data key is destroyed as soon as the driver has
   * consumed it, whether opening succeeds or fails.
   */
  async open(key: DataKey): Promise<DatabaseConnection> {
    if (this.#connection) {
      key.destroy();
      return this.#connection;
    }
    let connection: DatabaseConnection;
    try {
      connection = await this.#driver.open(key);
    } finally {
      key.destroy();
    }
    try {
      await connection.execute('PRAGMA foreign_keys = ON');
      const [fk] = await connection.query<{ foreign_keys: number }>('PRAGMA foreign_keys');
      if (fk?.foreign_keys !== 1)
        throw new DatabaseIntegrityError('Foreign key enforcement could not be enabled.');
      const [quick] = await connection.query<{ quick_check: string }>('PRAGMA quick_check');
      if (quick?.quick_check !== 'ok') {
        throw new DatabaseIntegrityError('The database failed its integrity check.', [
          String(quick?.quick_check),
        ]);
      }
      await migrate(connection, this.#migrations);
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw error;
    }
    this.#connection = connection;
    return connection;
  }

  connection(): DatabaseConnection {
    if (!this.#connection) throw new DatabaseClosedError();
    return this.#connection;
  }

  /** Full structural check plus foreign key check. Slower than the check run at open. */
  async checkIntegrity(): Promise<IntegrityReport> {
    const connection = this.connection();
    const integrity = await connection.query<{ integrity_check: string }>('PRAGMA integrity_check');
    const foreignKeys = await connection.query<{ table: string; parent: string }>(
      'PRAGMA foreign_key_check',
    );
    const problems = [
      ...integrity.map((row) => row.integrity_check).filter((message) => message !== 'ok'),
      ...foreignKeys.map((row) => `Broken reference from ${row.table} to ${row.parent}`),
    ];
    return { ok: problems.length === 0, problems };
  }

  /** Closes and permanently deletes the database. */
  async destroy(): Promise<void> {
    await this.close();
    await this.#driver.destroy();
  }

  async close(): Promise<void> {
    const connection = this.#connection;
    this.#connection = null;
    await connection?.close();
  }
}
