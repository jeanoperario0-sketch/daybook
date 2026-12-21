import { DataKey } from '@daybook/security';
import { describe, expect, it } from 'vitest';
import { DatabaseKeyError } from '../driver';
import {
  createSqlCipherDriver,
  WRONG_KEY_CODE,
  type DaybookDatabasePlugin,
} from './sqlcipher-driver';

const fakePlugin = (overrides: Partial<DaybookDatabasePlugin> = {}) => {
  const calls: string[] = [];
  const plugin: DaybookDatabasePlugin = {
    open: async ({ key }) => {
      calls.push(`open:${/^x'[0-9a-f]{64}'$/.test(key) ? 'raw-key' : 'bad-key'}`);
    },
    close: async () => void calls.push('close'),
    execute: async ({ sql, params }) => {
      calls.push(`execute:${sql}:${JSON.stringify(params)}`);
      return { changes: 1 };
    },
    executeBatch: async ({ statements }) => void calls.push(`batch:${statements.length}`),
    query: async () => ({ rows: [{ id: 'a', data: { $base64: 'AQID' }, n: 2 }] }),
    beginTransaction: async () => void calls.push('begin'),
    commitTransaction: async () => void calls.push('commit'),
    rollbackTransaction: async () => void calls.push('rollback'),
    exists: async () => ({ exists: true }),
    deleteDatabase: async () => void calls.push('delete'),
    inspect: async () => ({ exists: true, plaintextHeader: false, cipherVersion: '4.6.1' }),
    ...overrides,
  };
  return { plugin, calls };
};

describe('SQLCipher driver bridge', () => {
  it('passes the data key as a SQLCipher raw-key literal', async () => {
    const { plugin, calls } = fakePlugin();
    await createSqlCipherDriver(plugin).open(DataKey.generate());
    expect(calls).toEqual(['open:raw-key']);
  });

  it('maps a wrong key to DatabaseKeyError', async () => {
    const { plugin } = fakePlugin({
      open: async () => {
        throw Object.assign(new Error('file is not a database'), { code: WRONG_KEY_CODE });
      },
    });
    await expect(createSqlCipherDriver(plugin).open(DataKey.generate())).rejects.toBeInstanceOf(
      DatabaseKeyError,
    );
  });

  it('encodes blobs for the bridge and decodes them back', async () => {
    const { plugin, calls } = fakePlugin();
    const db = await createSqlCipherDriver(plugin).open(DataKey.generate());
    await db.execute('INSERT INTO t VALUES (?, ?)', ['x', new Uint8Array([1, 2, 3])]);
    expect(calls.at(-1)).toBe('execute:INSERT INTO t VALUES (?, ?):["x",{"$base64":"AQID"}]');
    const [row] = await db.query('SELECT * FROM t');
    expect(row).toEqual({ id: 'a', data: new Uint8Array([1, 2, 3]), n: 2 });
  });

  it('commits successful transactions, rolls back failed ones, splits scripts', async () => {
    const { plugin, calls } = fakePlugin();
    const db = await createSqlCipherDriver(plugin).open(DataKey.generate());
    await db.transaction(async (tx) =>
      tx.executeScript('CREATE TABLE a (x); -- note; here\nCREATE TABLE b (y);'),
    );
    await expect(
      db.transaction(async () => {
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(calls.slice(1)).toEqual(['begin', 'batch:2', 'commit', 'begin', 'rollback']);
  });

  it('refuses use after close', async () => {
    const { plugin } = fakePlugin();
    const db = await createSqlCipherDriver(plugin).open(DataKey.generate());
    await db.close();
    await expect(db.query('SELECT 1')).rejects.toThrow(/closed/);
  });
});
