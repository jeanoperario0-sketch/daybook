import type { Database, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { openBinary, sealBinary, zeroize, type Bytes, type DataKey } from '@daybook/security';
import {
  DatabaseBusyError,
  DatabaseClosedError,
  DatabaseIntegrityError,
  DatabaseKeyError,
  type DatabaseConnection,
  type DatabaseDriver,
  type SqlParams,
  type SqlRow,
  type TransactionExecutor,
} from '../driver';
import { Serializer } from '../serializer';
import type { DatabaseImageStore } from './image-store';

const IMAGE_CONTEXT = 'daybook/db-image/v1';

export interface WebSqliteDriverOptions {
  readonly images: DatabaseImageStore;
  /** Loads the SQLite WASM module. Defaults to a lazy import, so it is only fetched on the web. */
  readonly loadSqlite?: () => Promise<Sqlite3Static>;
  /** Exclusive cross-tab lock. Omit only in tests that run in a single context. */
  readonly acquireLock?: () => Promise<(() => void) | null>;
}

let sqliteModule: Promise<Sqlite3Static> | undefined;
/** Loads SQLite WASM once per page. */
export const loadSqliteModule = (): Promise<Sqlite3Static> =>
  (sqliteModule ??= import('@sqlite.org/sqlite-wasm').then((module) => module.default()));

/** Statements that cannot change the stored database, so need no re-encryption afterwards. */
const isReadOnly = (sql: string) => /^\s*(SELECT|PRAGMA|EXPLAIN)\b/i.test(sql);

/**
 * Web database: SQLite compiled to WebAssembly, running in memory.
 *
 * At rest the database exists only as an AES-256-GCM encrypted image in
 * IndexedDB. Open decrypts the image into WASM memory; every committed change
 * re-encrypts the whole image with a fresh nonce and replaces the stored record
 * in one IndexedDB transaction. There is no unencrypted mode and no fallback.
 */
export const createWebSqliteDriver = (options: WebSqliteDriverOptions): DatabaseDriver => {
  const load = options.loadSqlite ?? loadSqliteModule;
  return {
    kind: 'web-sqlite-wasm',
    exists: async () => (await options.images.read()) !== undefined,
    destroy: () => options.images.clear(),
    open: async (key: DataKey) => {
      const release = options.acquireLock ? await options.acquireLock() : () => undefined;
      if (!release) throw new DatabaseBusyError();
      try {
        const imageKey = await key.toAesGcmKey();
        const sqlite3 = await load();
        const db = new sqlite3.oo1.DB(':memory:');
        const image = await options.images.read();
        if (image) {
          let bytes: Bytes;
          try {
            bytes = await openBinary(imageKey, image, IMAGE_CONTEXT);
          } catch {
            db.close();
            throw new DatabaseKeyError();
          }
          const pointer = sqlite3.wasm.allocFromTypedArray(bytes);
          const size = bytes.length;
          zeroize(bytes);
          const rc = sqlite3.capi.sqlite3_deserialize(
            db.pointer!,
            'main',
            pointer,
            size,
            size,
            sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
              sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE,
          );
          if (rc !== 0) {
            db.close();
            throw new DatabaseIntegrityError(
              `The stored database could not be loaded (SQLite code ${rc}).`,
            );
          }
        }
        return new WebSqliteConnection(sqlite3, db, imageKey, options.images, release);
      } catch (error) {
        release();
        throw error;
      }
    },
  };
};

class WebSqliteConnection implements DatabaseConnection {
  readonly #queue = new Serializer();
  #db: Database | null;

  constructor(
    private readonly sqlite3: Sqlite3Static,
    db: Database,
    private readonly imageKey: CryptoKey,
    private readonly images: DatabaseImageStore,
    private readonly release: () => void,
  ) {
    this.#db = db;
  }

  #open(): Database {
    if (!this.#db) throw new DatabaseClosedError();
    return this.#db;
  }

  #run(sql: string, params?: SqlParams): number {
    const db = this.#open();
    db.exec({ sql, ...(params?.length ? { bind: params as never } : {}) });
    return db.changes();
  }

  #select<Row extends SqlRow>(sql: string, params?: SqlParams): Row[] {
    const rows = this.#open().exec({
      sql,
      ...(params?.length ? { bind: params as never } : {}),
      rowMode: 'object',
      returnValue: 'resultRows',
    });
    return rows.map((row) => ({ ...row }) as Row);
  }

  async #persist(): Promise<void> {
    const plaintext = this.sqlite3.capi.sqlite3_js_db_export(this.#open());
    try {
      const sealed = await sealBinary(this.imageKey, plaintext, IMAGE_CONTEXT);
      await this.images.write({
        format: 'daybook-db-image',
        version: 1,
        iv: sealed.iv,
        ciphertext: sealed.ciphertext,
        savedAt: new Date().toISOString(),
      });
    } finally {
      zeroize(plaintext);
    }
  }

  execute(sql: string, params?: SqlParams) {
    return this.#queue.run(async () => {
      const changes = this.#run(sql, params);
      if (!isReadOnly(sql)) await this.#persist();
      return { changes };
    });
  }

  query<Row extends SqlRow = SqlRow>(sql: string, params?: SqlParams) {
    return this.#queue.run(async () => this.#select<Row>(sql, params));
  }

  transaction<T>(work: (tx: TransactionExecutor) => Promise<T>): Promise<T> {
    return this.#queue.run(async () => {
      const db = this.#open();
      db.exec('BEGIN IMMEDIATE');
      const tx: TransactionExecutor = {
        execute: async (sql, params) => ({ changes: this.#run(sql, params) }),
        query: async <Row extends SqlRow = SqlRow>(sql: string, params?: SqlParams) =>
          this.#select<Row>(sql, params),
        executeScript: async (sql) => {
          this.#open().exec(sql);
        },
      };
      let result: T;
      try {
        result = await work(tx);
        db.exec('COMMIT');
      } catch (error) {
        if (this.sqlite3.capi.sqlite3_get_autocommit(db.pointer!) === 0) db.exec('ROLLBACK');
        throw error;
      }
      await this.#persist();
      return result;
    });
  }

  close(): Promise<void> {
    return this.#queue.run(async () => {
      const db = this.#db;
      this.#db = null;
      try {
        db?.close();
      } finally {
        this.release();
      }
    });
  }
}
