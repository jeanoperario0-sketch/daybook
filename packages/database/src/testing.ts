import sqlite3InitModule, { type Database } from '@sqlite.org/sqlite-wasm';
import { fromBase64, toBase64 } from '@daybook/security';
import { createMemoryIdbStore } from '@daybook/storage';
import type { DatabaseDriver } from './driver';
import { createSqlCipherDriver, type DaybookDatabasePlugin, type WireValue } from './native';
import { splitSqlStatements } from './sql-split';
import { createIdbImageStore, createWebSqliteDriver } from './web';

/**
 * A stand-in for the Android `DaybookDatabase` plugin, backed by SQLite WASM.
 * It follows the Java plugin's contract: one statement per `execute`/`query`
 * call, batches run statement by statement, blobs cross as `{ $base64 }`.
 * There is no encryption: it exists to run the TypeScript bridge and the SQL
 * against real SQLite in tests. SQLCipher itself is covered by the Android
 * instrumented tests.
 */
export const createSqliteBackedPlugin = (): DaybookDatabasePlugin => {
  let db: Database | null = null;
  const files = new Map<string, Uint8Array>();
  let openName: string | null = null;

  const single = (sql: string) => {
    const parts = splitSqlStatements(sql);
    if (parts.length !== 1) {
      throw new Error(`The Android plugin runs one statement per call; got ${parts.length}.`);
    }
    return parts[0]!;
  };
  const bind = (params: WireValue[]) =>
    params.map((value) =>
      value !== null && typeof value === 'object' ? fromBase64(value.$base64) : value,
    );
  const current = () => {
    if (!db) throw Object.assign(new Error('Database is not open.'), { code: 'DATABASE_ERROR' });
    return db;
  };

  return {
    open: async ({ name }) => {
      const sqlite3 = await sqlite3InitModule();
      db = new sqlite3.oo1.DB(':memory:');
      const image = files.get(name);
      if (image) {
        const pointer = sqlite3.wasm.allocFromTypedArray(image);
        sqlite3.capi.sqlite3_deserialize(
          db.pointer!,
          'main',
          pointer,
          image.byteLength,
          image.byteLength,
          sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE,
        );
      }
      db.exec('PRAGMA foreign_keys = ON');
      openName = name;
      // Keep a copy as the "file", as a reopen after close would see it.
      (db as Database & { save?: () => void }).save = () => {
        files.set(name, sqlite3.capi.sqlite3_js_db_export(db!));
      };
    },
    close: async () => {
      if (!db) return;
      (db as Database & { save?: () => void }).save?.();
      db.close();
      db = null;
      openName = null;
    },
    execute: async ({ sql, params }) => {
      const database = current();
      database.exec({
        sql: single(sql),
        ...(params.length ? { bind: bind(params) as never } : {}),
      });
      return { changes: database.changes() };
    },
    executeBatch: async ({ statements }) => {
      const database = current();
      for (const statement of statements) database.exec(single(statement));
    },
    query: async ({ sql, params }) => {
      const rows = current().exec({
        sql: single(sql),
        ...(params.length ? { bind: bind(params) as never } : {}),
        rowMode: 'object',
        returnValue: 'resultRows',
      });
      return {
        rows: rows.map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([column, value]) => [
              column,
              value instanceof Uint8Array
                ? { $base64: toBase64(value as Uint8Array<ArrayBuffer>) }
                : (value as WireValue),
            ]),
          ),
        ),
      };
    },
    beginTransaction: async () => void current().exec('BEGIN IMMEDIATE'),
    commitTransaction: async () => void current().exec('COMMIT'),
    rollbackTransaction: async () => void current().exec('ROLLBACK'),
    exists: async ({ name }) => ({ exists: files.has(name) || openName === name }),
    deleteDatabase: async ({ name }) => void files.delete(name),
    inspect: async ({ name }) => ({
      exists: files.has(name),
      plaintextHeader: false,
      cipherVersion: null,
    }),
  };
};

export type DriverFlavor = 'web' | 'android-bridge';

/** A fresh database driver of either flavor, on in-memory storage. */
export const createTestDriver = (flavor: DriverFlavor): DatabaseDriver =>
  flavor === 'web'
    ? createWebSqliteDriver({ images: createIdbImageStore(createMemoryIdbStore()) })
    : createSqlCipherDriver(createSqliteBackedPlugin());
