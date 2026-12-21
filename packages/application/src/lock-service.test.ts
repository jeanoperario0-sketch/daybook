import type { Clock } from '@daybook/core';
import { describe, expect, it, vi } from 'vitest';
import { AppLockService } from './lock-service';
import { createTestSecurity } from './testing';

const PIN = '482915';
const NEW_PIN = '730264';

const movableClock = () => {
  let now = Date.parse('2026-12-21T09:00:00Z');
  const clock: Clock = { now: () => new Date(now) };
  return { clock, advance: (ms: number) => (now += ms) };
};

const startFresh = async (clock?: Clock) => {
  const security = createTestSecurity(clock);
  const service = new AppLockService(security.support(), clock);
  await service.start();
  return { service, security };
};

/** A new service over the same storage: what an app restart sees. */
const restart = async (security: ReturnType<typeof createTestSecurity>, clock?: Clock) => {
  const service = new AppLockService(security.support(), clock);
  await service.start();
  return service;
};

describe('AppLockService', () => {
  it('starts in setup, then sets up a PIN and opens the database', async () => {
    const { service } = await startFresh();
    expect(service.getSnapshot().status).toBe('needs-setup');
    const result = await service.setupPin(PIN);
    expect(result.ok && result.recoveryKey).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){6}$/);
    expect(service.getSnapshot()).toMatchObject({
      status: 'unlocked',
      recoveryKeyVerified: false,
      autoLockMinutes: 5,
    });
    expect(await service.database().query('SELECT count(*) AS n FROM journal_entries')).toEqual([
      { n: 0 },
    ]);
  });

  it('always starts locked after a restart', async () => {
    const { service, security } = await startFresh();
    await service.setupPin(PIN);
    const next = await restart(security);
    expect(next.getSnapshot()).toMatchObject({ status: 'locked', lockReason: 'startup' });
    expect(() => next.database()).toThrow(/locked/);
  });

  it('rejects an incorrect PIN and unlocks with the correct one', async () => {
    const { service, security } = await startFresh();
    await service.setupPin(PIN);
    const next = await restart(security);
    expect(await next.unlock('000001')).toMatchObject({
      ok: false,
      reason: 'incorrect',
      attemptsRemaining: 4,
    });
    expect(next.getSnapshot()).toMatchObject({ status: 'locked', pinAttempts: { failures: 1 } });
    expect(await next.unlock(PIN)).toEqual({ ok: true });
    expect(next.getSnapshot()).toMatchObject({ status: 'unlocked', pinAttempts: { failures: 0 } });
  });

  it('locks manually, closing the database, and unlocks again with data intact', async () => {
    const { service } = await startFresh();
    await service.setupPin(PIN);
    await service
      .database()
      .execute(
        "INSERT INTO app_settings (id, key, value, created_at, updated_at) VALUES ('6f1c2a7e-3b4d-4c5e-8f9a-0b1c2d3e4f50', 'k', '\"v\"', 'x', 'x')",
      );
    await service.lock('manual');
    expect(service.getSnapshot()).toMatchObject({ status: 'locked', lockReason: 'manual' });
    expect(() => service.database()).toThrow();
    await service.unlock(PIN);
    expect(
      await service.database().query("SELECT value FROM app_settings WHERE key = 'k'"),
    ).toEqual([{ value: '"v"' }]);
  });

  it('throttles after repeated failures and reports when to retry', async () => {
    const { clock, advance } = movableClock();
    const { service, security } = await startFresh(clock);
    await service.setupPin(PIN);
    await service.lock();
    for (let i = 0; i < 5; i += 1) await service.unlock('000001');
    expect(await service.unlock(PIN)).toMatchObject({ ok: false, reason: 'throttled' });
    const next = await restart(security, clock);
    expect(next.getSnapshot().pinAttempts.retryAt).toBe(clock.now().getTime() + 30_000);
    advance(30_000);
    expect(await next.unlock(PIN)).toEqual({ ok: true });
  });

  it('changes the PIN', async () => {
    const { service } = await startFresh();
    await service.setupPin(PIN);
    expect(await service.changePin('000001', NEW_PIN)).toMatchObject({ reason: 'incorrect' });
    expect(await service.changePin(PIN, '111111')).toMatchObject({ reason: 'weak-pin' });
    expect(await service.changePin(PIN, NEW_PIN)).toEqual({ ok: true });
    await service.lock();
    expect((await service.unlock(PIN)).ok).toBe(false);
    expect((await service.unlock(NEW_PIN)).ok).toBe(true);
  });

  it('recovers a forgotten PIN with the recovery key and rejects a wrong one', async () => {
    const { service, security } = await startFresh();
    const setup = await service.setupPin(PIN);
    if (!setup.ok) throw new Error('setup failed');
    const next = await restart(security);
    expect(await next.resetPinWithRecoveryKey('1234-5678', NEW_PIN)).toMatchObject({
      reason: 'invalid-recovery-key',
      detail: 'format',
    });
    const stranger = await startFresh();
    const strangerKey = await stranger.service.setupPin(PIN);
    if (!strangerKey.ok) throw new Error('setup failed');
    expect(await next.resetPinWithRecoveryKey(strangerKey.recoveryKey, NEW_PIN)).toMatchObject({
      reason: 'incorrect',
    });
    expect(next.getSnapshot().status).toBe('locked');

    expect(await next.resetPinWithRecoveryKey(setup.recoveryKey, NEW_PIN)).toEqual({ ok: true });
    expect(next.getSnapshot().status).toBe('unlocked');
    await next.lock();
    expect((await next.unlock(NEW_PIN)).ok).toBe(true);
  });

  it('tracks recovery key verification and rotation', async () => {
    const { service } = await startFresh();
    await service.setupPin(PIN);
    await service.markRecoveryKeyVerified();
    expect(service.getSnapshot().recoveryKeyVerified).toBe(true);
    const fresh = await service.createNewRecoveryKey(PIN);
    expect(fresh.ok).toBe(true);
    expect(service.getSnapshot().recoveryKeyVerified).toBe(false);
  });

  it('persists the auto-lock setting in the encrypted database', async () => {
    const { service, security } = await startFresh();
    await service.setupPin(PIN);
    await service.setAutoLockMinutes(15);
    await expect(service.setAutoLockMinutes(7)).rejects.toThrow();
    const next = await restart(security);
    await next.unlock(PIN);
    expect(next.getSnapshot().autoLockMinutes).toBe(15);
  });

  it('notifies subscribers on every state change', async () => {
    const { service } = await startFresh();
    const listener = vi.fn();
    service.subscribe(listener);
    await service.setupPin(PIN);
    await service.lock();
    expect(listener).toHaveBeenCalled();
    expect(service.getSnapshot().status).toBe('locked');
  });

  it('keeps the snapshot free of secrets and writes nothing to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m),
    );
    const { service } = await startFresh();
    const setup = await service.setupPin(PIN);
    if (!setup.ok) throw new Error('setup failed');
    await service.lock();
    await service.unlock('000001');
    await service.unlock(PIN);
    const snapshot = JSON.stringify(service.getSnapshot());
    expect(snapshot).not.toContain(PIN);
    expect(snapshot).not.toContain(setup.recoveryKey);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
