import type { Result } from '@daybook/core';

/** One application operation. Each feature exposes its behavior as use cases. */
export interface UseCase<Input, Output, Failure = Error> {
  execute(input: Input): Promise<Result<Output, Failure>>;
}
