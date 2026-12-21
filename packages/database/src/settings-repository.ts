import { createId } from '@daybook/core';
import type { SettingsRepository } from '@daybook/repositories';
import type { SqlExecutor } from './driver';

/** JSON key-value settings in `app_settings` or `security_settings`. */
export const createSettingsRepository = (
  database: () => SqlExecutor,
  table: 'app_settings' | 'security_settings',
): SettingsRepository => ({
  async get<T>(key: string): Promise<T | undefined> {
    const [row] = await database().query<{ value: string }>(
      `SELECT value FROM ${table} WHERE key = ?`,
      [key],
    );
    return row ? (JSON.parse(row.value) as T) : undefined;
  },
  async set<T>(key: string, value: T): Promise<void> {
    const now = new Date().toISOString();
    await database().execute(
      `INSERT INTO ${table} (id, key, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [createId(), key, JSON.stringify(value), now, now],
    );
  },
  async remove(key: string): Promise<void> {
    await database().execute(`DELETE FROM ${table} WHERE key = ?`, [key]);
  },
});
