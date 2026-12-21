import { describe, expect, it } from 'vitest';
import {
  attemptsBeforeLockout,
  DataKey,
  derivePinKek,
  generateRecoveryKey,
  isThrottled,
  lockoutDelay,
  newPinKdfRecord,
  NO_ATTEMPTS,
  normalizeRecoveryKey,
  openBytes,
  parseRecoveryKey,
  recordFailure,
  sealBytes,
  validatePin,
  DecryptionError,
} from './index';
import { TEST_KDF } from './testing';

describe('PIN policy', () => {
  it.each([
    ['482915', true],
    ['48291', false],
    ['4829150', false],
    ['48a915', false],
    ['000000', false],
    ['123456', false],
    ['987654', false],
  ])('%s valid: %s', (pin, valid) => {
    expect(validatePin(pin).ok).toBe(valid);
  });
});

describe('recovery key', () => {
  it('formats 128 random bits as seven groups of four', async () => {
    const { bytes, display } = await generateRecoveryKey();
    expect(bytes).toHaveLength(16);
    expect(display).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  });

  it('round-trips, tolerating case, spaces and look-alike letters', async () => {
    const { bytes, display } = await generateRecoveryKey();
    const sloppy = display.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    const parsed = await parseRecoveryKey(sloppy);
    expect(parsed.ok && Array.from(parsed.bytes)).toEqual(Array.from(bytes));
  });

  it('rejects malformed input and typos', async () => {
    const { display } = await generateRecoveryKey();
    expect(await parseRecoveryKey('ABCD')).toEqual({ ok: false, error: 'format' });
    expect(await parseRecoveryKey(display.replace(/-/g, '') + 'X')).toEqual({
      ok: false,
      error: 'format',
    });
    const chars = normalizeRecoveryKey(display).split('');
    chars[3] = chars[3] === 'A' ? 'B' : 'A';
    const result = await parseRecoveryKey(chars.join(''));
    expect(result.ok).toBe(false);
  });
});

describe('throttling schedule', () => {
  it('allows five attempts, then waits 30 s, 1 min, 5 min, 15 min, 1 h', () => {
    expect([4, 5, 6, 7, 8, 9, 50].map(lockoutDelay)).toEqual([
      0, 30_000, 60_000, 300_000, 900_000, 3_600_000, 3_600_000,
    ]);
  });

  it('throttles until the delay has passed', () => {
    let state = NO_ATTEMPTS;
    for (let i = 0; i < 5; i += 1) state = recordFailure(state, 1_000);
    expect(attemptsBeforeLockout(state)).toBe(0);
    expect(isThrottled(state, 1_000 + 29_999)).toBe(true);
    expect(isThrottled(state, 1_000 + 30_000)).toBe(false);
  });
});

describe('AES-GCM and Argon2id key derivation', () => {
  it('derives the same KEK for the same PIN and salt, a different one otherwise', async () => {
    const record = newPinKdfRecord(TEST_KDF);
    const box = await sealBytes(
      await derivePinKek('482915', record),
      new Uint8Array([1, 2, 3]),
      'ctx',
    );
    expect(Array.from(await openBytes(await derivePinKek('482915', record), box, 'ctx'))).toEqual([
      1, 2, 3,
    ]);
    await expect(
      openBytes(await derivePinKek('482916', record), box, 'ctx'),
    ).rejects.toBeInstanceOf(DecryptionError);
  });

  it('binds ciphertext to its context', async () => {
    const key = await DataKey.generate().toAesGcmKey();
    const box = await sealBytes(key, new Uint8Array([9]), 'role-a');
    await expect(openBytes(key, box, 'role-b')).rejects.toBeInstanceOf(DecryptionError);
  });

  it('makes KEKs and data keys non-extractable', async () => {
    const kek = await derivePinKek('482915', newPinKdfRecord(TEST_KDF));
    expect(kek.extractable).toBe(false);
    expect((await DataKey.generate().toAesGcmKey()).extractable).toBe(false);
  });
});

describe('DataKey', () => {
  it('never serializes its bytes', () => {
    const key = DataKey.generate();
    expect(String(key)).toBe('[DataKey]');
    expect(JSON.stringify({ key })).toBe('{"key":"[DataKey]"}');
  });

  it('cannot be used after destroy', () => {
    const key = DataKey.generate();
    key.destroy();
    expect(() => key.toSqlCipherKey()).toThrow();
  });

  it('formats a SQLCipher raw key literal', () => {
    expect(DataKey.generate().toSqlCipherKey()).toMatch(/^x'[0-9a-f]{64}'$/);
  });
});
