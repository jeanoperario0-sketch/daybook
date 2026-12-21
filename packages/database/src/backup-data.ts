import { ok, type Result } from '@daybook/core';
import type { RepositoryError } from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { applicationTables, type ApplicationTable } from './schema';
import { failure, placeholders } from './sql-helpers';

/**
 * Tables a backup carries: everything a person wrote. Left out: the device's
 * security settings (auto-lock, recovery-key confirmation) and its backup
 * history, which describe this installation rather than the diary.
 */
export const BACKUP_TABLES: readonly ApplicationTable[] = applicationTables.filter(
  (table) => table !== 'security_settings' && table !== 'backup_history',
);

/** One table's rows, column by column. Binary values travel as `{ $base64 }` in JSON. */
export interface TableDump {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly SqlValue[])[];
}

export type DatabaseDump = Readonly<Record<string, TableDump>>;

export const schemaVersionOf = async (db: SqlExecutor): Promise<number> =>
  (
    await db.query<{ version: number | null }>(
      'SELECT max(version) AS version FROM schema_migrations',
    )
  )[0]?.version ?? 0;

const columnsOf = async (db: SqlExecutor, table: string): Promise<string[]> =>
  (await db.query<{ name: string }>(`SELECT name FROM pragma_table_info(?)`, [table])).map(
    (row) => row.name,
  );

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** Reads every backed-up table inside one transaction, so the copy is consistent. */
export const dumpDatabase = (
  connection: DatabaseConnection,
): Promise<{ schemaVersion: number; tables: DatabaseDump }> =>
  connection.transaction(async (tx) => {
    const tables: Record<string, TableDump> = {};
    for (const table of BACKUP_TABLES) {
      const columns = await columnsOf(tx, table);
      const rows = await tx.query(
        `SELECT ${columns.map(quote).join(', ')} FROM ${quote(table)} ORDER BY 1`,
      );
      tables[table] = {
        columns,
        rows: rows.map((row) => columns.map((column) => row[column] ?? null)),
      };
    }
    return { schemaVersion: await schemaVersionOf(tx), tables };
  });

/**
 * Replaces everything a backup carries with the dump, in one transaction.
 * Table and column names come from the file, so each is checked against the
 * live schema before it reaches SQL; values are always bound parameters.
 * Foreign keys are checked when the transaction commits, so a dump with a
 * broken reference changes nothing.
 */
export const replaceDatabase = (
  connection: DatabaseConnection,
  dump: DatabaseDump,
): Promise<Result<{ rows: number }, RepositoryError>> =>
  connection.transaction(async (tx): Promise<Result<{ rows: number }, RepositoryError>> => {
    const unknown = Object.keys(dump).filter(
      (table) => !(BACKUP_TABLES as readonly string[]).includes(table),
    );
    if (unknown.length > 0) return failure('corrupted', 'The backup contains unknown tables.');
    const plans: { table: string; columns: readonly string[]; rows: TableDump['rows'] }[] = [];
    for (const table of BACKUP_TABLES) {
      const tableDump = dump[table];
      if (!tableDump) continue;
      const live = new Set(await columnsOf(tx, table));
      if (
        !Array.isArray(tableDump.columns) ||
        tableDump.columns.length === 0 ||
        tableDump.columns.some((column) => typeof column !== 'string' || !live.has(column)) ||
        new Set(tableDump.columns).size !== tableDump.columns.length ||
        !Array.isArray(tableDump.rows) ||
        tableDump.rows.some((row) => !Array.isArray(row) || row.length !== tableDump.columns.length)
      ) {
        return failure('corrupted', `The backup's ${table} table does not match this version.`);
      }
      plans.push({ table, columns: tableDump.columns, rows: tableDump.rows });
    }

    await tx.execute('PRAGMA defer_foreign_keys = ON');
    for (const table of [...BACKUP_TABLES].reverse())
      await tx.execute(`DELETE FROM ${quote(table)}`);
    let count = 0;
    for (const plan of plans) {
      const sql = `INSERT INTO ${quote(plan.table)} (${plan.columns.map(quote).join(', ')})
                   VALUES (${placeholders(plan.columns.length)})`;
      for (const row of plan.rows) {
        await tx.execute(sql, row as SqlValue[]);
        count += 1;
      }
    }
    const broken = await tx.query('PRAGMA foreign_key_check');
    if (broken.length > 0) {
      throw new BackupReferenceError();
    }
    return ok({ rows: count });
  });

/** Thrown inside the restore transaction so it rolls back. */
export class BackupReferenceError extends Error {
  constructor() {
    super('The backup contains records that refer to missing records.');
    this.name = 'BackupReferenceError';
  }
}

export interface BackupRecord {
  readonly createdAt: string;
  readonly byteSize: number | null;
}

export const recordBackup = async (
  connection: DatabaseConnection,
  entry: { id: string; byteSize: number; now: string },
): Promise<void> => {
  await connection.execute(
    `INSERT INTO backup_history (id, kind, status, byte_size, location, created_at)
     VALUES (?, 'manual', 'succeeded', ?, NULL, ?)`,
    [entry.id, entry.byteSize, entry.now],
  );
};

export const lastBackup = async (connection: DatabaseConnection): Promise<BackupRecord | null> => {
  const [row] = await connection.query<{ created_at: string; byte_size: number | null }>(
    `SELECT created_at, byte_size FROM backup_history WHERE status = 'succeeded'
      ORDER BY created_at DESC LIMIT 1`,
  );
  return row ? { createdAt: row.created_at, byteSize: row.byte_size } : null;
};
