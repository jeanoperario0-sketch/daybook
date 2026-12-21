import type { Database, Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import {
  DatabaseClosedError,
  type DatabaseConnection,
  type SqlParams,
  type SqlRow,
  type TransactionExecutor,
} from '../driver';
import { Serializer } from '../serializer';
import { loadSqliteModule } from './web-sqlite-driver';

/**
 * A temporary SQLite database that lives only in memory and is never written
 * anywhere. Restore builds and checks the incoming data here before the real
 * database is touched; closing it frees everything. SQLite WASM runs in the
 * browser and in the Android WebView alike, so both use it.
 */
export const openScratchDatabase = async (
  load: () => Promise<Sqlite3Static> = loadSqliteModule,
): Promise<DatabaseConnection> => {
  const sqlite3 = await load();
  const db = new sqlite3.oo1.DB(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  return new ScratchConnection(sqlite3, db);
};

class ScratchConnection implements DatabaseConnection {
  readonly #queue = new Serializer();
  #db: Database | null;

  constructor(
    private readonly sqlite3: Sqlite3Static,
    db: Database,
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

  execute(sql: string, params?: SqlParams) {
    return this.#queue.run(async () => ({ changes: this.#run(sql, params) }));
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
      try {
        const result = await work(tx);
        db.exec('COMMIT');
        return result;
      } catch (error) {
        if (this.sqlite3.capi.sqlite3_get_autocommit(db.pointer!) === 0) db.exec('ROLLBACK');
        throw error;
      }
    });
  }

  close(): Promise<void> {
    return this.#queue.run(async () => {
      const db = this.#db;
      this.#db = null;
      db?.close();
    });
  }
}
