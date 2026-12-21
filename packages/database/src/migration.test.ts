import { describe, expect, it } from 'vitest';
import { pendingMigrations, validateMigrations, type Migration } from './migration';

const migration = (version: number): Migration => ({
  version,
  description: `v${version}`,
  up: async () => {},
});

describe('validateMigrations', () => {
  it('accepts and sorts a gap-free sequence', () => {
    const result = validateMigrations([migration(2), migration(1)]);
    expect(result.ok && result.value.map((m) => m.version)).toEqual([1, 2]);
  });

  it('rejects a gap', () => {
    expect(validateMigrations([migration(1), migration(3)]).ok).toBe(false);
  });

  it('rejects duplicate versions', () => {
    expect(validateMigrations([migration(1), migration(1)]).ok).toBe(false);
  });
});

describe('pendingMigrations', () => {
  it('returns migrations newer than the current version', () => {
    const pending = pendingMigrations([migration(1), migration(2), migration(3)], 1);
    expect(pending.map((m) => m.version)).toEqual([2, 3]);
  });
});
