import { systemClock, type Clock } from '@daybook/core';

export interface AutoLockTimerOptions {
  /** Current timeout in milliseconds (read on every check, so setting changes apply at once). */
  readonly timeoutMs: () => number;
  readonly onExpire: () => void;
  readonly clock?: Clock;
  readonly setTimer?: (callback: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

/**
 * Locks after a period without activity. Time in the background counts as
 * inactivity: browsers and Android pause timers there, so returning to the app
 * re-checks the elapsed time before anything is shown.
 */
export class AutoLockTimer {
  readonly #options: AutoLockTimerOptions;
  readonly #clock: Clock;
  #lastActivity = 0;
  #handle: unknown = null;
  #running = false;

  constructor(options: AutoLockTimerOptions) {
    this.#options = options;
    this.#clock = options.clock ?? systemClock;
  }

  start(): void {
    this.#running = true;
    this.activity();
  }

  stop(): void {
    this.#running = false;
    this.#clear();
  }

  /** Call on user input. */
  activity(): void {
    if (!this.#running) return;
    this.#lastActivity = this.#clock.now().getTime();
    this.#schedule(this.#options.timeoutMs());
  }

  /** Call when the app becomes visible again. Locks at once if the timeout passed meanwhile. */
  check(): void {
    if (!this.#running) return;
    const remaining = this.#lastActivity + this.#options.timeoutMs() - this.#clock.now().getTime();
    if (remaining <= 0) {
      this.stop();
      this.#options.onExpire();
    } else {
      this.#schedule(remaining);
    }
  }

  #schedule(ms: number) {
    this.#clear();
    const set =
      this.#options.setTimer ??
      ((callback: () => void, delay: number) => setTimeout(callback, delay));
    this.#handle = set(() => this.check(), ms);
  }

  #clear() {
    if (this.#handle === null) return;
    const clear =
      this.#options.clearTimer ??
      ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    clear(this.#handle);
    this.#handle = null;
  }
}
