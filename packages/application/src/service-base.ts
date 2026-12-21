import { err, ok, toLocalDate, type Clock, type LocalDate, type Result } from '@daybook/core';

export type ServiceErrorKind =
  'invalid' | 'not-found' | 'conflict' | 'failed' | 'missing' | 'damaged' | 'unsupported';

/** A failure the UI can explain. `message` is written for the person using the app. */
export interface ServiceError {
  readonly kind: ServiceErrorKind;
  readonly message: string;
}

export type ServiceResult<T> = Result<T, ServiceError>;

export const invalid = (message: string) => err<ServiceError>({ kind: 'invalid', message });

/**
 * Shared plumbing for a module's use cases: a revision counter that changes on
 * every successful write, listeners for open screens, the clock, and one
 * place that maps storage failures to messages.
 */
export abstract class ModuleService {
  readonly #listeners = new Set<() => void>();
  #revision = 0;
  protected readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  /** Increments on every successful write. Use it as a dependency to reload data. */
  getRevision = (): number => this.#revision;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** The device's current day. */
  today(): LocalDate {
    return toLocalDate(this.clock.now());
  }

  protected now(): string {
    return this.clock.now().toISOString();
  }

  /** Tells open screens to reload, as after a restore replaced the data underneath them. */
  refresh(): void {
    this.changed();
  }

  protected changed(): void {
    this.#revision += 1;
    for (const listener of this.#listeners) listener();
  }

  protected async write<T>(
    work: () => Promise<Result<T, { kind: string; message: string }>>,
  ): Promise<ServiceResult<T>> {
    try {
      const result = await work();
      if (!result.ok) {
        const kind =
          result.error.kind === 'conflict' || result.error.kind === 'not-found'
            ? result.error.kind
            : 'failed';
        return err({ kind, message: result.error.message });
      }
      this.changed();
      return ok(result.value);
    } catch {
      return err({ kind: 'failed', message: 'Daybook could not save this change. Try again.' });
    }
  }
}
