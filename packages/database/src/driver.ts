/**
 * Contract for the on-device database engine. Phase 1 defines the shape only;
 * the engine choice and encryption land in a later phase.
 */
export interface DatabaseDriver {
  open(): Promise<void>;
  close(): Promise<void>;
  /** Current schema version, 0 for a new database. */
  schemaVersion(): Promise<number>;
  transaction<T>(work: (tx: DatabaseTransaction) => Promise<T>): Promise<T>;
}

export interface DatabaseTransaction {
  execute(statement: string, parameters?: readonly unknown[]): Promise<void>;
  query<Row>(statement: string, parameters?: readonly unknown[]): Promise<readonly Row[]>;
}
