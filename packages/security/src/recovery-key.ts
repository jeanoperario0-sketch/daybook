import { constantTimeEqual, randomBytes, utf8, zeroize, type Bytes } from './bytes';

/**
 * Recovery key: 128 random bits shown once to the user, written as 28
 * Crockford base32 characters in seven groups (26 data characters plus a
 * 2-character checksum that catches typing mistakes before any key work).
 *
 * Example shape: 7H3K-Q9MZ-0RTV-4XBN-C2WE-8JPA-5D6F
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RECOVERY_KEY_BYTES = 16;
const DATA_CHARS = 26;
const CHECK_CHARS = 2;
const GROUP = 4;
const RECOVERY_KEK_INFO = 'daybook/recovery-kek/v1';

const encodeBits = (bytes: Uint8Array, chars: number): string => {
  let result = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5 && result.length < chars) {
      bits -= 5;
      result += ALPHABET[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0 && result.length < chars) result += ALPHABET[(buffer << (5 - bits)) & 31];
  return result;
};

const checksum = async (bytes: Uint8Array): Promise<string> => {
  const input = new Uint8Array([...utf8('daybook-recovery-v1'), ...bytes]);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  zeroize(input);
  return encodeBits(digest.subarray(0, 2), CHECK_CHARS);
};

const group = (value: string): string => value.match(new RegExp(`.{1,${GROUP}}`, 'g'))!.join('-');

/** The display form of recovery key bytes, with its checksum. */
export const displayRecoveryKey = async (bytes: Bytes): Promise<string> =>
  group(encodeBits(bytes, DATA_CHARS) + (await checksum(bytes)));

/** Generates new recovery key bytes and their display form. */
export const generateRecoveryKey = async (): Promise<{ bytes: Bytes; display: string }> => {
  const bytes = randomBytes(RECOVERY_KEY_BYTES);
  return { bytes, display: await displayRecoveryKey(bytes) };
};

export type RecoveryKeyParseError = 'format' | 'checksum';

/**
 * Normalizes user input: case, spaces, hyphens and the Crockford look-alikes O→0, I/L→1.
 * Any dash (en, em, Unicode hyphen, minus) and zero-width space counts as a separator,
 * since a key copied through a word processor or notes app often comes back with them.
 */
export const normalizeRecoveryKey = (input: string): string =>
  input
    .toUpperCase()
    .replace(/[\s\p{Pd}\u2212\u200b-\u200d]/gu, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');

export const parseRecoveryKey = async (
  input: string,
): Promise<{ ok: true; bytes: Bytes } | { ok: false; error: RecoveryKeyParseError }> => {
  const normalized = normalizeRecoveryKey(input);
  if (
    normalized.length !== DATA_CHARS + CHECK_CHARS ||
    [...normalized].some((c) => !ALPHABET.includes(c))
  ) {
    return { ok: false, error: 'format' };
  }
  const bytes = new Uint8Array(RECOVERY_KEY_BYTES);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of normalized.slice(0, DATA_CHARS)) {
    buffer = (buffer << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      if (index < RECOVERY_KEY_BYTES) bytes[index++] = (buffer >> bits) & 0xff;
      buffer &= (1 << bits) - 1;
    }
  }
  // 26 characters carry 130 bits; the 2 bits beyond the 128-bit key must be zero.
  if (buffer !== 0) return { ok: false, error: 'format' };
  const expected = await checksum(bytes);
  if (!constantTimeEqual(utf8(expected), utf8(normalized.slice(DATA_CHARS)))) {
    zeroize(bytes);
    return { ok: false, error: 'checksum' };
  }
  return { ok: true, bytes };
};

/**
 * Recovery key-encryption key. The recovery key already has 128 bits of
 * entropy, so HKDF-SHA-256 (no slow KDF) is enough.
 */
export const deriveRecoveryKek = async (keyBytes: Bytes, salt: Bytes): Promise<CryptoKey> => {
  const material = await crypto.subtle.importKey('raw', keyBytes, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8(RECOVERY_KEK_INFO) },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};
