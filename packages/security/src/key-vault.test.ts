import { describe, expect, it, vi } from 'vitest';
import { fixedClock, type Clock } from '@daybook/core';
import { createMemoryIdbStore } from '@daybook/storage';
import { createWebDeviceKeyStore, fromBase64, KeyVault, VaultCorruptedError } from './index';
import { createTestVault, TEST_KDF } from './testing';

const PIN = '482915';
const NEW_PIN = '730264';

const movableClock = (start = Date.parse('2026-12-21T09:00:00Z')) => {
  let now = start;
  const clock: Clock = { now: () => new Date(now) };
  return { clock, advance: (ms: number) => (now += ms) };
};

const sameKey = async (a: { toSqlCipherKey(): string }, b: { toSqlCipherKey(): string }) =>
  expect(a.toSqlCipherKey()).toBe(b.toSqlCipherKey());

describe('KeyVault', () => {
  it('creates a vault and unlocks with the correct PIN', async () => {
    const { vault } = createTestVault();
    const created = await vault.create(PIN);
    if (!('dataKey' in created)) throw new Error('setup failed');
    const unlocked = await vault.unlockWithPin(PIN);
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) await sameKey(unlocked.dataKey, created.dataKey);
  });

  it('rejects a weak PIN at setup', async () => {
    const { vault } = createTestVault();
    expect(await vault.create('111111')).toEqual({
      ok: false,
      reason: 'weak-pin',
      problem: 'too-simple',
    });
    expect(await vault.exists()).toBe(false);
  });

  it('refuses to overwrite an existing vault', async () => {
    const { vault } = createTestVault();
    await vault.create(PIN);
    await expect(vault.create(NEW_PIN)).rejects.toThrow(/already exists/);
  });

  it('rejects an incorrect PIN and counts the attempt', async () => {
    const { vault } = createTestVault();
    await vault.create(PIN);
    expect(await vault.unlockWithPin('000001')).toEqual({
      ok: false,
      reason: 'incorrect',
      attemptsRemaining: 4,
      retryAt: null,
    });
    expect((await vault.attemptSummary()).pin.failures).toBe(1);
  });

  it('throttles repeated failures, persists the lockout and clears it on success', async () => {
    const { clock, advance } = movableClock();
    const { vault, store, deviceKeys } = createTestVault(clock);
    await vault.create(PIN);
    for (let i = 0; i < 5; i += 1) await vault.unlockWithPin('000001');

    const throttled = await vault.unlockWithPin(PIN);
    expect(throttled).toMatchObject({ ok: false, reason: 'throttled' });

    // A fresh instance (app restart) sees the same lockout.
    const restarted = new KeyVault({
      store,
      deviceKeys,
      clock,
      kdf: TEST_KDF,
      minimumKdf: TEST_KDF,
    });
    expect(await restarted.unlockWithPin(PIN)).toMatchObject({ reason: 'throttled' });

    advance(30_000);
    expect((await restarted.unlockWithPin(PIN)).ok).toBe(true);
    expect((await restarted.attemptSummary()).pin.failures).toBe(0);
  });

  it('escalates the wait after each further failure', async () => {
    const { clock, advance } = movableClock();
    const { vault } = createTestVault(clock);
    await vault.create(PIN);
    for (let i = 0; i < 5; i += 1) await vault.unlockWithPin('000001');
    advance(30_000);
    const sixth = await vault.unlockWithPin('000001');
    expect(sixth).toMatchObject({ reason: 'incorrect', attemptsRemaining: 0 });
    expect(sixth.ok === false && 'retryAt' in sixth && sixth.retryAt! - clock.now().getTime()).toBe(
      60_000,
    );
  });

  it('changes the PIN; the old PIN stops working', async () => {
    const { vault } = createTestVault();
    await vault.create(PIN);
    expect(await vault.changePin('000001', NEW_PIN)).toMatchObject({ reason: 'incorrect' });
    expect(await vault.changePin(PIN, NEW_PIN)).toEqual({ ok: true });
    expect((await vault.unlockWithPin(PIN)).ok).toBe(false);
    expect((await vault.unlockWithPin(NEW_PIN)).ok).toBe(true);
  });

  it('resets a forgotten PIN with the correct recovery key', async () => {
    const { vault } = createTestVault();
    const created = await vault.create(PIN);
    if (!('recoveryKey' in created)) throw new Error('setup failed');
    for (let i = 0; i < 5; i += 1) await vault.unlockWithPin('000001');

    const reset = await vault.resetPinWithRecoveryKey(created.recoveryKey, NEW_PIN);
    expect(reset.ok).toBe(true);
    if (reset.ok) await sameKey(reset.dataKey, created.dataKey);
    expect((await vault.unlockWithPin(NEW_PIN)).ok).toBe(true);
    expect((await vault.attemptSummary()).pin.failures).toBe(0);
  });

  it('rejects an invalid recovery key without unlocking', async () => {
    const { vault } = createTestVault();
    await vault.create(PIN);
    const other = await createTestVault().vault.create(PIN);
    if (!('recoveryKey' in other)) throw new Error('setup failed');

    expect(await vault.resetPinWithRecoveryKey('not-a-key', NEW_PIN)).toEqual({
      ok: false,
      reason: 'invalid-recovery-key',
      detail: 'format',
    });
    expect(await vault.resetPinWithRecoveryKey(other.recoveryKey, NEW_PIN)).toMatchObject({
      ok: false,
      reason: 'incorrect',
    });
    expect((await vault.attemptSummary()).recovery.failures).toBe(1);
    expect((await vault.unlockWithPin(PIN)).ok).toBe(true);
  });

  it('throttles repeated wrong recovery keys', async () => {
    const { vault } = createTestVault();
    await vault.create(PIN);
    const other = await createTestVault().vault.create(PIN);
    if (!('recoveryKey' in other)) throw new Error('setup failed');
    for (let i = 0; i < 5; i += 1) await vault.resetPinWithRecoveryKey(other.recoveryKey, NEW_PIN);
    expect(await vault.resetPinWithRecoveryKey(other.recoveryKey, NEW_PIN)).toMatchObject({
      reason: 'throttled',
    });
  });

  it('rotates the recovery key; the old key stops working', async () => {
    const { vault } = createTestVault();
    const created = await vault.create(PIN);
    if (!('recoveryKey' in created)) throw new Error('setup failed');
    const rotated = await vault.rotateRecoveryKey(PIN);
    if (!rotated.ok) throw new Error('rotation failed');
    expect(rotated.recoveryKey).not.toBe(created.recoveryKey);
    expect((await vault.resetPinWithRecoveryKey(created.recoveryKey, NEW_PIN)).ok).toBe(false);
    expect((await vault.resetPinWithRecoveryKey(rotated.recoveryKey, NEW_PIN)).ok).toBe(true);
  });

  it('stores neither the PIN nor the data key in readable form', async () => {
    const { vault, store } = createTestVault();
    const created = await vault.create(PIN);
    if (!('dataKey' in created)) throw new Error('setup failed');
    const stored = store.peek()!;
    const raw = new TextDecoder('latin1').decode(fromBase64(stored));
    expect(raw).not.toContain(PIN);
    expect(raw).not.toContain('argon2id');
    expect(raw).not.toContain(created.dataKey.toSqlCipherKey().slice(2, 66));
  });

  it('cannot be opened with a different device key', async () => {
    const { vault, store } = createTestVault();
    await vault.create(PIN);
    const otherDevice = createWebDeviceKeyStore(createMemoryIdbStore());
    const moved = new KeyVault({
      store,
      deviceKeys: otherDevice,
      kdf: TEST_KDF,
      minimumKdf: TEST_KDF,
    });
    await expect(moved.unlockWithPin(PIN)).rejects.toBeInstanceOf(VaultCorruptedError);
  });

  it('refuses a vault whose Argon2id cost is below the minimum', async () => {
    const { vault, store, deviceKeys } = createTestVault();
    await vault.create(PIN);
    const strict = new KeyVault({ store, deviceKeys, clock: fixedClock(new Date()) });
    await expect(strict.unlockWithPin(PIN)).rejects.toBeInstanceOf(VaultCorruptedError);
  });

  it('writes nothing to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method),
    );
    const { vault } = createTestVault();
    const created = await vault.create(PIN);
    if (!('recoveryKey' in created)) throw new Error('setup failed');
    await vault.unlockWithPin('000001');
    await vault.unlockWithPin(PIN);
    await vault.changePin(PIN, NEW_PIN);
    await vault.resetPinWithRecoveryKey(created.recoveryKey, PIN);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
