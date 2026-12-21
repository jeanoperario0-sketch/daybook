import type { EntityId, Result } from '@daybook/core';

/** Why a repository operation failed. Infrastructure maps its own errors onto these kinds. */
export type RepositoryErrorKind = 'not-found' | 'conflict' | 'unavailable' | 'corrupted';

export class RepositoryError extends Error {
  constructor(
    readonly kind: RepositoryErrorKind,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'RepositoryError';
  }
}

/** An entity stored by a repository: anything with an identifier. */
export interface Identified<K extends string> {
  readonly id: EntityId<K>;
}

/**
 * Generic persistence contract for one aggregate type. The application layer
 * depends on this interface only; the database package supplies implementations.
 */
export interface Repository<T extends Identified<K>, K extends string> {
  get(id: EntityId<K>): Promise<Result<T, RepositoryError>>;
  list(): Promise<Result<readonly T[], RepositoryError>>;
  save(entity: T): Promise<Result<T, RepositoryError>>;
  remove(id: EntityId<K>): Promise<Result<void, RepositoryError>>;
}

/** Runs several repository operations as one atomic unit. */
export interface UnitOfWork {
  run<T>(work: () => Promise<T>): Promise<T>;
}

/** Typed key-value settings. Values are JSON-serializable. */
export interface SettingsRepository {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}
