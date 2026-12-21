import { err } from '@daybook/core';
import { RepositoryError } from '@daybook/repositories';
import type { SqlValue } from './driver';

/** `?, ?, ?` for a list of values. */
export const placeholders = (count: number): string =>
  Array.from({ length: count }, () => '?').join(', ');

/** A LIKE pattern that matches the text anywhere, with `%`, `_` and `\` taken literally. */
export const containsPattern = (text: string): string =>
  `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

/** Up to `max` words from typed search text. */
export const searchWords = (text: string, max = 8): string[] =>
  text.normalize('NFKC').split(/\s+/).filter(Boolean).slice(0, max);

/** One condition per word: every word must appear in one of the columns. */
export const wordConditions = (
  text: string | undefined,
  columns: readonly string[],
): { where: string[]; params: SqlValue[] } => {
  const where: string[] = [];
  const params: SqlValue[] = [];
  for (const word of text ? searchWords(text) : []) {
    where.push(`(${columns.map((column) => `${column} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    for (let i = 0; i < columns.length; i += 1) params.push(containsPattern(word));
  }
  return { where, params };
};

export const clampLimit = (limit: number | undefined, fallback = 50, max = 500): number =>
  Math.min(Math.max(1, Math.trunc(limit ?? fallback)), max);

export const failure = (kind: RepositoryError['kind'], message: string) =>
  err(new RepositoryError(kind, message));

export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim();
