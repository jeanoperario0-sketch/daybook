import { err, ok, type Result } from '@daybook/core';
import type { DatabaseConnection } from './driver';

/**
 * One forward-only schema change. Versions start at 1 and increase by 1.
 * Never edit a migration that has shipped: add a new one.
 */
export interface Migration {
  readonly version: number;
  readonly description: string;
  /** DDL/DML run inside one transaction with the version bump. */
  readonly sql: string;
}

/** Checks that migrations form a gap-free sequence 1..n and returns them sorted. */
export const validateMigrations = (
  migrations: readonly Migration[],
): Result<readonly Migration[], Error> => {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (const [index, migration] of sorted.entries()) {
    const expected = index + 1;
    if (migration.version !== expected) {
      return err(
        new Error(
          `Migration sequence broken: expected version ${expected}, found ${migration.version}.`,
        ),
      );
    }
  }
  return ok(sorted);
};

/** Migrations still to apply to a database at the given schema version. */
export const pendingMigrations = (
  migrations: readonly Migration[],
  currentVersion: number,
): readonly Migration[] => migrations.filter((migration) => migration.version > currentVersion);

export const schemaVersion = async (connection: DatabaseConnection): Promise<number> => {
  const [row] = await connection.query<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
};

/**
 * Brings the schema up to date. Each migration and its version bump commit
 * together, so a crash leaves the database at the last complete version.
 * A database newer than this app (a downgrade) is refused, not modified.
 */
export const migrate = async (
  connection: DatabaseConnection,
  migrations: readonly Migration[],
): Promise<{ readonly from: number; readonly to: number }> => {
  const checked = validateMigrations(migrations);
  if (!checked.ok) throw checked.error;
  const from = await schemaVersion(connection);
  const latest = checked.value.at(-1)?.version ?? 0;
  if (from > latest) {
    throw new Error(`Database schema version ${from} is newer than this app supports (${latest}).`);
  }
  for (const migration of pendingMigrations(checked.value, from)) {
    await connection.transaction(async (tx) => {
      await tx.executeScript(migration.sql);
      await tx.execute(
        'INSERT INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.description, new Date().toISOString()],
      );
      await tx.executeScript(`PRAGMA user_version = ${migration.version}`);
    });
  }
  return { from, to: Math.max(from, latest) };
};
