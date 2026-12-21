import { describe, expect, it, vi } from 'vitest';
import { AutoLockTimer } from './auto-lock';

const setup = (timeoutMs = 60_000) => {
  vi.useFakeTimers();
  const onExpire = vi.fn();
  const timer = new AutoLockTimer({
    timeoutMs: () => timeoutMs,
    onExpire,
    clock: { now: () => new Date() },
  });
  return { timer, onExpire };
};

describe('AutoLockTimer', () => {
  it('locks after the timeout without activity', () => {
    const { timer, onExpire } = setup();
    timer.start();
    vi.advanceTimersByTime(59_999);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('restarts the countdown on activity', () => {
    const { timer, onExpire } = setup();
    timer.start();
    vi.advanceTimersByTime(50_000);
    timer.activity();
    vi.advanceTimersByTime(50_000);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(onExpire).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('locks immediately on return when the background time exceeded the timeout', () => {
    const { timer, onExpire } = setup();
    timer.start();
    // Simulate a suspended timer: the clock moves, the timer callback does not run.
    vi.setSystemTime(Date.now() + 120_000);
    timer.check();
    expect(onExpire).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('does nothing once stopped', () => {
    const { timer, onExpire } = setup();
    timer.start();
    timer.stop();
    vi.advanceTimersByTime(120_000);
    timer.check();
    expect(onExpire).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
