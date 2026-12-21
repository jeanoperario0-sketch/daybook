import { err, ok, type Result } from '@daybook/core';
import type { DatabaseTransaction } from './driver';

/** One forward-only schema change. Versions start at 1 and increase by 1. */
export interface Migration {
  readonly version: number;
  readonly description: string;
  up(tx: DatabaseTransaction): Promise<void>;
}

/**
 * Checks that migrations form a gap-free sequence 1..n and returns them sorted.
 * The runner refuses to start on a broken sequence rather than skip a change.
 */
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
