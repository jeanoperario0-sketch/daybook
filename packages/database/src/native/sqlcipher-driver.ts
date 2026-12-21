import { registerPlugin } from '@capacitor/core';
import { fromBase64, toBase64, type DataKey } from '@daybook/security';
import {
  DatabaseClosedError,
  DatabaseKeyError,
  type DatabaseConnection,
  type DatabaseDriver,
  type SqlParams,
  type SqlRow,
  type SqlValue,
  type TransactionExecutor,
} from '../driver';
import { Serializer } from '../serializer';
import { splitSqlStatements } from '../sql-split';

/** Blobs cross the Capacitor bridge (JSON) as `{ "$base64": "…" }`. */
export type WireValue = string | number | null | { $base64: string };

/** Bridge to `DaybookDatabasePlugin.java` (SQLCipher for Android). */
export interface DaybookDatabasePlugin {
  open(options: { name: string; key: string }): Promise<void>;
  close(): Promise<void>;
  execute(options: { sql: string; params: WireValue[] }): Promise<{ changes: number }>;
  executeBatch(options: { statements: string[] }): Promise<void>;
  query(options: {
    sql: string;
    params: WireValue[];
  }): Promise<{ rows: Record<string, WireValue>[] }>;
  beginTransaction(): Promise<void>;
  commitTransaction(): Promise<void>;
  rollbackTransaction(): Promise<void>;
  exists(options: { name: string }): Promise<{ exists: boolean }>;
  deleteDatabase(options: { name: string }): Promise<void>;
  /** Reads the file header without a key: proof the file on disk is not plain SQLite. */
  inspect(options: {
    name: string;
  }): Promise<{ exists: boolean; plaintextHeader: boolean; cipherVersion: string | null }>;
}

export const DaybookDatabase = registerPlugin<DaybookDatabasePlugin>('DaybookDatabase');

/** Error code the plugin uses when SQLCipher cannot decrypt the file with the given key. */
export const WRONG_KEY_CODE = 'WRONG_KEY';

const toWire = (params: SqlParams = []): WireValue[] =>
  params.map((value) => (value instanceof Uint8Array ? { $base64: toBase64(value) } : value));

const fromWire = (row: Record<string, WireValue>): SqlRow => {
  const result: SqlRow = {};
  for (const [column, value] of Object.entries(row)) {
    result[column] =
      value !== null && typeof value === 'object' && '$base64' in value
        ? fromBase64(value.$base64)
        : (value as SqlValue);
  }
  return result;
};

/**
 * Android database: SQLCipher 4 (AES-256, per-page HMAC) through the
 * DaybookDatabase plugin. The data key goes to native code once, as a raw-key
 * literal, at open; the plugin keeps it only inside the open SQLCipher handle.
 */
export const createSqlCipherDriver = (
  plugin: DaybookDatabasePlugin = DaybookDatabase,
  name = 'daybook.db',
): DatabaseDriver => ({
  kind: 'android-sqlcipher',
  exists: async () => (await plugin.exists({ name })).exists,
  destroy: () => plugin.deleteDatabase({ name }),
  open: async (key: DataKey) => {
    try {
      await plugin.open({ name, key: key.toSqlCipherKey() });
    } catch (error) {
      if ((error as { code?: string }).code === WRONG_KEY_CODE) throw new DatabaseKeyError();
      throw error;
    }
    return new SqlCipherConnection(plugin);
  },
});

class SqlCipherConnection implements DatabaseConnection {
  readonly #queue = new Serializer();
  #open = true;

  constructor(private readonly plugin: DaybookDatabasePlugin) {}

  #check() {
    if (!this.#open) throw new DatabaseClosedError();
  }

  #execute = async (sql: string, params?: SqlParams) => {
    this.#check();
    return this.plugin.execute({ sql, params: toWire(params) });
  };

  #query = async <Row extends SqlRow>(sql: string, params?: SqlParams): Promise<Row[]> => {
    this.#check();
    const { rows } = await this.plugin.query({ sql, params: toWire(params) });
    return rows.map(fromWire) as Row[];
  };

  execute(sql: string, params?: SqlParams) {
    return this.#queue.run(() => this.#execute(sql, params));
  }

  query<Row extends SqlRow = SqlRow>(sql: string, params?: SqlParams) {
    return this.#queue.run(() => this.#query<Row>(sql, params));
  }

  transaction<T>(work: (tx: TransactionExecutor) => Promise<T>): Promise<T> {
    return this.#queue.run(async () => {
      this.#check();
      await this.plugin.beginTransaction();
      const tx: TransactionExecutor = {
        execute: this.#execute,
        query: this.#query,
        executeScript: async (sql) => {
          this.#check();
          await this.plugin.executeBatch({ statements: splitSqlStatements(sql) });
        },
      };
      try {
        const result = await work(tx);
        await this.plugin.commitTransaction();
        return result;
      } catch (error) {
        await this.plugin.rollbackTransaction().catch(() => undefined);
        throw error;
      }
    });
  }

  close(): Promise<void> {
    return this.#queue.run(async () => {
      if (!this.#open) return;
      this.#open = false;
      await this.plugin.close();
    });
  }
}
