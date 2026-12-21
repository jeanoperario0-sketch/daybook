/**
 * Phase 8 QA: adversarial tests for the authentication rules: PIN policy,
 * attempt throttling and lockout escalation, and recovery key input.
 */
import { describe, expect, it } from 'vitest';
import type { Clock } from '@daybook/core';
import {
  attemptsBeforeLockout,
  displayRecoveryKey,
  generateRecoveryKey,
  isThrottled,
  lockoutDelay,
  nextAttemptAt,
  NO_ATTEMPTS,
  normalizeRecoveryKey,
  openRecoveryEnvelope,
  parseRecoveryKey,
  recordFailure,
  validatePin,
} from './index';
import { createTestVault } from './testing';

const PIN = '482915';
const NEW_PIN = '730264';
const WRONG = '000001';
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MINUTE = 60_000;

const movableClock = (start = Date.parse('2026-12-21T09:00:00Z')) => {
  let now = start;
  const clock: Clock = { now: () => new Date(now) };
  return { clock, now: () => now, advance: (ms: number) => (now += ms) };
};

const setUp = async (clock?: Clock) => {
  const { vault, store } = createTestVault(clock);
  const created = await vault.create(PIN);
  if (!('recoveryKey' in created)) throw new Error('setup failed');
  return { vault, store, recoveryKey: created.recoveryKey, dataKey: created.dataKey };
};

const foreignRecoveryKey = async () => (await generateRecoveryKey()).display;

describe('QA: PIN policy', () => {
  it.each([
    ['', 'length'],
    ['12345', 'length'],
    ['1234567', 'length'],
    ['48 915', 'digits'],
    ['48291 ', 'digits'],
    ['482915\n', 'digits'],
    ['-48291', 'digits'],
    ['４８２９１５', 'digits'], // full-width digits
    ['٤٨٢٩١٥', 'digits'], // Arabic-Indic digits
  ])('refuses %j (%s)', (pin, problem) => {
    expect(validatePin(pin)).toEqual({ ok: false, problem });
  });

  it('refuses every repeated digit and every straight run', () => {
    for (let digit = 0; digit <= 9; digit += 1) {
      expect(validatePin(String(digit).repeat(6)).ok).toBe(false);
    }
    for (const run of [
      '012345',
      '123456',
      '234567',
      '345678',
      '456789',
      '567890',
      '987654',
      '876543',
      '765432',
      '654321',
      '543210',
    ]) {
      expect(validatePin(run), run).toEqual({ ok: false, problem: 'too-simple' });
    }
  });

  it('allows wrap-around runs and repeated pairs (design: only the simplest PINs are refused)', () => {
    for (const pin of ['678901', '098765', '121212', '112233', '123123', '000001']) {
      expect(validatePin(pin), pin).toEqual({ ok: true });
    }
  });
});

describe('QA: throttling schedule', () => {
  it('never waits before the fifth failure, however the state looks', () => {
    expect(lockoutDelay(0)).toBe(0);
    expect(lockoutDelay(-3)).toBe(0);
    expect(nextAttemptAt({ failures: 4, lastFailureAt: 1_000 })).toBeNull();
    expect(nextAttemptAt({ failures: 9, lastFailureAt: null })).toBeNull();
    expect(attemptsBeforeLockout({ failures: 40, lastFailureAt: 1 })).toBe(0);
    expect(attemptsBeforeLockout(NO_ATTEMPTS)).toBe(5);
  });

  it('caps the wait at one hour, even after thousands of failures', () => {
    expect(lockoutDelay(1_000_000)).toBe(60 * MINUTE);
    expect(nextAttemptAt({ failures: 5_000, lastFailureAt: 0 })).toBe(60 * MINUTE);
  });

  it('does not change the state it is given', () => {
    const state = { failures: 2, lastFailureAt: 5 };
    expect(recordFailure(state, 9)).toEqual({ failures: 3, lastFailureAt: 9 });
    expect(state).toEqual({ failures: 2, lastFailureAt: 5 });
  });

  it('keeps waiting when the device clock is turned back (design: counted from the last failure)', () => {
    const locked = { failures: 5, lastFailureAt: 1_000_000 };
    expect(isThrottled(locked, 0)).toBe(true);
    expect(isThrottled(locked, 1_000_000 + 30_000)).toBe(false);
  });
});

describe('QA: vault lockout', () => {
  it('escalates 30 s, 1 min, 5 min, 15 min, 1 h, stays at 1 h, and never wipes data', async () => {
    const { clock, now, advance } = movableClock();
    const { vault, dataKey } = await setUp(clock);
    for (let i = 0; i < 4; i += 1) {
      expect(await vault.unlockWithPin(WRONG)).toMatchObject({
        reason: 'incorrect',
        attemptsRemaining: 4 - i,
        retryAt: null,
      });
    }
    for (const wait of [0.5, 1, 5, 15, 60, 60, 60].map((m) => m * MINUTE)) {
      const result = await vault.unlockWithPin(WRONG);
      expect(result).toMatchObject({ reason: 'incorrect', attemptsRemaining: 0 });
      expect(result.ok === false && result.retryAt! - now()).toBe(wait);
      // One millisecond early is still refused, even with the right PIN.
      advance(wait - 1);
      expect(await vault.unlockWithPin(PIN)).toEqual({
        ok: false,
        reason: 'throttled',
        retryAt: now() + 1,
      });
      advance(1);
    }
    const unlocked = await vault.unlockWithPin(PIN);
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) expect(unlocked.dataKey.toSqlCipherKey()).toBe(dataKey.toSqlCipherKey());
    expect((await vault.attemptSummary()).pin).toEqual({
      failures: 0,
      attemptsRemaining: 5,
      retryAt: null,
    });
  });

  it('neither counts nor extends the wait for attempts refused while throttled', async () => {
    const { clock, advance } = movableClock();
    const { vault } = await setUp(clock);
    for (let i = 0; i < 5; i += 1) await vault.unlockWithPin(WRONG);
    const before = await vault.attemptSummary();
    advance(10_000);
    for (let i = 0; i < 3; i += 1) {
      expect(await vault.unlockWithPin(WRONG)).toMatchObject({ reason: 'throttled' });
      expect(await vault.changePin(WRONG, NEW_PIN)).toMatchObject({ reason: 'throttled' });
      expect(await vault.rotateRecoveryKey(WRONG)).toMatchObject({ reason: 'throttled' });
    }
    expect(await vault.attemptSummary()).toEqual(before);
  });

  it('counts concurrent wrong attempts one by one', async () => {
    const { vault } = await setUp();
    const results = await Promise.all(Array.from({ length: 7 }, () => vault.unlockWithPin(WRONG)));
    expect(results.filter((r) => !r.ok && r.reason === 'incorrect')).toHaveLength(5);
    expect(results.filter((r) => !r.ok && r.reason === 'throttled')).toHaveLength(2);
    expect((await vault.attemptSummary()).pin.failures).toBe(5);
  });

  it('counts wrong PINs from every PIN-guarded action toward the same lockout', async () => {
    const { vault } = await setUp();
    await vault.unlockWithPin(WRONG);
    await vault.changePin(WRONG, NEW_PIN);
    await vault.rotateRecoveryKey(WRONG);
    expect((await vault.attemptSummary()).pin.failures).toBe(3);
    // Any wrong guess counts, even one that could never be a valid PIN.
    // An empty PIN is a wrong PIN: answered, not thrown (Argon2id itself refuses empty input).
    expect(await vault.unlockWithPin('')).toMatchObject({ ok: false, reason: 'incorrect' });
    expect((await vault.attemptSummary()).pin.failures).toBe(4);
    expect(await vault.changePin('', NEW_PIN)).toMatchObject({ ok: false, reason: 'incorrect' });
  });

  it('checks the new PIN before spending an attempt', async () => {
    const { vault, recoveryKey } = await setUp();
    expect(await vault.changePin(WRONG, '111111')).toMatchObject({ reason: 'weak-pin' });
    expect(await vault.resetPinWithRecoveryKey(recoveryKey, '123456')).toMatchObject({
      reason: 'weak-pin',
    });
    const summary = await vault.attemptSummary();
    expect(summary.pin.failures).toBe(0);
    expect(summary.recovery.failures).toBe(0);
  });

  it('keeps the PIN and recovery counters apart', async () => {
    const { vault, recoveryKey } = await setUp();
    const stranger = await foreignRecoveryKey();
    for (let i = 0; i < 5; i += 1) await vault.resetPinWithRecoveryKey(stranger, NEW_PIN);
    // A recovery-key lockout does not stop the owner unlocking with the PIN…
    expect((await vault.unlockWithPin(PIN)).ok).toBe(true);
    // …and (design) a PIN unlock does not clear recovery failures.
    expect((await vault.attemptSummary()).recovery.failures).toBe(5);
    expect(await vault.resetPinWithRecoveryKey(recoveryKey, NEW_PIN)).toMatchObject({
      reason: 'throttled',
    });
  });

  it('lifts a PIN lockout with the right recovery key', async () => {
    const { clock } = movableClock();
    const { vault, recoveryKey } = await setUp(clock);
    for (let i = 0; i < 8; i += 1) await vault.unlockWithPin(WRONG);
    expect(await vault.unlockWithPin(PIN)).toMatchObject({ reason: 'throttled' });
    expect((await vault.resetPinWithRecoveryKey(recoveryKey, NEW_PIN)).ok).toBe(true);
    expect((await vault.unlockWithPin(NEW_PIN)).ok).toBe(true);
    expect((await vault.attemptSummary()).pin.failures).toBe(0);
  });

  it('does not count recovery keys refused for their shape (design: no key work is done)', async () => {
    const { vault, recoveryKey } = await setUp();
    const typo = normalizeRecoveryKey(recoveryKey).split('');
    typo[27] = typo[27] === 'A' ? 'B' : 'A';
    for (const bad of ['', 'not-a-key', typo.join('')]) {
      expect(await vault.resetPinWithRecoveryKey(bad, NEW_PIN)).toMatchObject({
        reason: 'invalid-recovery-key',
      });
    }
    expect((await vault.attemptSummary()).recovery.failures).toBe(0);
  });

  it('creates no vault when a kept recovery key is mistyped', async () => {
    const { vault } = createTestVault();
    expect(await vault.create(PIN, { recoveryKey: 'ABCD-EFGH' })).toEqual({
      ok: false,
      reason: 'invalid-recovery-key',
      detail: 'format',
    });
    expect(await vault.exists()).toBe(false);
  });
});

describe('QA: recovery key input', () => {
  it('accepts a key pasted with typographic dashes, no-break or zero-width spaces', async () => {
    const { bytes, display } = await generateRecoveryKey();
    for (const variant of [
      display.replace(/-/g, '\u2013'), // en dash
      display.replace(/-/g, '\u2014'), // em dash
      display.replace(/-/g, '\u2010'), // Unicode hyphen
      display.replace(/-/g, '\u2011'), // non-breaking hyphen
      display.replace(/-/g, '\u2212'), // minus sign
      display.replace(/-/g, '\u00a0'),
      display.replace(/-/g, '\u200b'),
      `\ufeff ${display}\n`,
    ]) {
      expect(normalizeRecoveryKey(variant)).toHaveLength(28);
      const parsed = await parseRecoveryKey(variant);
      expect(parsed.ok && Array.from(parsed.bytes), JSON.stringify(variant)).toEqual(
        Array.from(bytes),
      );
    }
  });

  it('refuses characters outside the alphabet and non-zero padding bits', async () => {
    const { display } = await generateRecoveryKey();
    const chars = normalizeRecoveryKey(display).split('');
    const withU = [...chars];
    withU[0] = 'U';
    expect(await parseRecoveryKey(withU.join(''))).toEqual({ ok: false, error: 'format' });
    // The 26th character carries 3 key bits and 2 padding bits that must be zero.
    const padded = [...chars];
    padded[25] = ALPHABET[ALPHABET.indexOf(padded[25]!) | 1]!;
    expect(await parseRecoveryKey(padded.join(''))).toEqual({ ok: false, error: 'format' });
    expect(await parseRecoveryKey(`${chars.join('')}0`)).toEqual({ ok: false, error: 'format' });
  });

  it('formats edge-case key bytes and reads them back', async () => {
    for (const fill of [0x00, 0xff]) {
      const bytes = new Uint8Array(16).fill(fill);
      const display = await displayRecoveryKey(bytes);
      const parsed = await parseRecoveryKey(display);
      expect(parsed.ok && Array.from(parsed.bytes)).toEqual(Array.from(bytes));
    }
  });

  it('opens a backup envelope only with its own recovery key', async () => {
    const { vault, recoveryKey, dataKey } = await setUp();
    const envelope = await vault.recoveryEnvelope();
    const opened = await openRecoveryEnvelope(envelope, recoveryKey.toLowerCase());
    expect(opened.ok && opened.dataKey.toSqlCipherKey()).toBe(dataKey.toSqlCipherKey());
    expect(await openRecoveryEnvelope(envelope, await foreignRecoveryKey())).toEqual({
      ok: false,
      reason: 'incorrect',
    });
    expect(await openRecoveryEnvelope(envelope, 'nope')).toEqual({
      ok: false,
      reason: 'invalid-recovery-key',
      detail: 'format',
    });
  });
});
