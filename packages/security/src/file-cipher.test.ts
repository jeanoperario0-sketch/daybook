import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_KEY_PURPOSE,
  BACKUP_KEY_PURPOSE,
  DataKey,
  DecryptionError,
  openFile,
  openRecoveryEnvelope,
  sealFile,
  sha256Hex,
  utf8,
} from './index';
import { createTestVault } from './testing';

const FILE = '0b4a5e8e-3f0c-4d5e-9a1b-2c3d4e5f6a7b';
const OTHER = '9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

describe('attachment file encryption', () => {
  it('round-trips and leaves no plaintext in the stored bytes', async () => {
    const key = await DataKey.generate().deriveKey(ATTACHMENT_KEY_PURPOSE);
    const plaintext = utf8('A photo of the sea at dawn, repeated. '.repeat(20));
    const sealed = await sealFile(key, FILE, plaintext);
    expect(new TextDecoder('latin1').decode(sealed)).not.toContain('sea at dawn');
    expect(await openFile(key, FILE, sealed)).toEqual(plaintext);
  });

  it('refuses a file moved to another id, altered, truncated or opened with another key', async () => {
    const dataKey = DataKey.generate();
    const key = await dataKey.deriveKey(ATTACHMENT_KEY_PURPOSE);
    const sealed = await sealFile(key, FILE, utf8('voice note'));
    await expect(openFile(key, OTHER, sealed)).rejects.toBeInstanceOf(DecryptionError);
    const altered = new Uint8Array(sealed);
    altered[altered.length - 1]! ^= 1;
    await expect(openFile(key, FILE, altered)).rejects.toBeInstanceOf(DecryptionError);
    await expect(openFile(key, FILE, sealed.slice(0, 20))).rejects.toBeInstanceOf(DecryptionError);
    const backupKey = await dataKey.deriveKey(BACKUP_KEY_PURPOSE);
    await expect(openFile(backupKey, FILE, sealed)).rejects.toBeInstanceOf(DecryptionError);
  });

  it('derives the same key from the same data key, and keys that cannot be exported', async () => {
    const dataKey = DataKey.generate();
    const copy = DataKey.adopt(dataKey.exportBytes());
    const sealed = await sealFile(await dataKey.deriveKey(ATTACHMENT_KEY_PURPOSE), FILE, utf8('x'));
    const key = await copy.deriveKey(ATTACHMENT_KEY_PURPOSE);
    expect(await openFile(key, FILE, sealed)).toEqual(utf8('x'));
    expect(key.extractable).toBe(false);
    await expect(globalThis.crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });

  it('hashes content', async () => {
    expect(await sha256Hex(utf8('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('recovery envelope', () => {
  it('opens with the recovery key only, on any device', async () => {
    const { vault } = createTestVault();
    const created = await vault.create('482915');
    if (!('dataKey' in created)) throw new Error('setup failed');
    const envelope = await vault.recoveryEnvelope();
    expect(JSON.stringify(envelope)).not.toContain(created.recoveryKey);

    const opened = await openRecoveryEnvelope(envelope, created.recoveryKey.toLowerCase());
    expect(opened.ok).toBe(true);
    if (opened.ok) expect(opened.dataKey.toSqlCipherKey()).toBe(created.dataKey.toSqlCipherKey());

    const other = createTestVault();
    const otherCreated = await other.vault.create('730264');
    if (!('recoveryKey' in otherCreated)) throw new Error('setup failed');
    expect(await openRecoveryEnvelope(envelope, otherCreated.recoveryKey)).toEqual({
      ok: false,
      reason: 'incorrect',
    });
    expect(await openRecoveryEnvelope(envelope, 'not a key')).toMatchObject({
      ok: false,
      reason: 'invalid-recovery-key',
    });
  });
});
