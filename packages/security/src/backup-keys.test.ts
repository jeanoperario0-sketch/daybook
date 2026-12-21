import { describe, expect, it } from 'vitest';
import {
  createBackupRecipient,
  newBackupContentKey,
  openBackupContentKey,
  recipientMatches,
} from './backup-keys';
import { utf8 } from './bytes';
import { createWebDeviceKeyStore } from './device-key';
import { KeyVault } from './key-vault';
import { createMemoryRecordStore } from './record-store';
import { generateRecoveryKey, parseRecoveryKey } from './recovery-key';
import { TEST_KDF } from './testing';
import { createMemoryIdbStore } from '@daybook/storage';

const PIN = '482915';

const roundTrip = async (key: CryptoKey, other: CryptoKey) => {
  const iv = new Uint8Array(12);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8('diary'));
  return new TextDecoder().decode(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, other, ciphertext),
  );
};

const newVault = () =>
  new KeyVault({
    store: createMemoryRecordStore(),
    deviceKeys: createWebDeviceKeyStore(createMemoryIdbStore()),
    kdf: TEST_KDF,
    minimumKdf: TEST_KDF,
  });

describe('backup keys', () => {
  it('seals a fresh content key to the recovery key, and only that key opens it', async () => {
    const recovery = await generateRecoveryKey();
    const recipient = await createBackupRecipient(recovery.bytes);
    expect(JSON.stringify(recipient)).not.toContain(recovery.display);

    const first = await newBackupContentKey(recipient);
    const second = await newBackupContentKey(recipient);
    expect(first.key.extractable).toBe(false);
    expect(first.sealed.wrappedKey.ciphertext).not.toBe(second.sealed.wrappedKey.ciphertext);

    const opened = await openBackupContentKey(recipient, first.sealed, recovery.display);
    if (!opened.ok) throw new Error(opened.reason);
    expect(await roundTrip(first.key, opened.key)).toBe('diary');
    // Keys differ per backup.
    await expect(roundTrip(second.key, opened.key)).rejects.toThrow();

    const other = await generateRecoveryKey();
    expect(await openBackupContentKey(recipient, first.sealed, other.display)).toEqual({
      ok: false,
      reason: 'incorrect',
    });
    expect(await openBackupContentKey(recipient, first.sealed, 'nonsense')).toMatchObject({
      ok: false,
      reason: 'invalid-recovery-key',
    });
  });

  it('notices a content key that was swapped or altered', async () => {
    const recovery = await generateRecoveryKey();
    const recipient = await createBackupRecipient(recovery.bytes);
    const a = await newBackupContentKey(recipient);
    const b = await newBackupContentKey(recipient);
    const mixed = { ...a.sealed, ephemeralPublicKey: b.sealed.ephemeralPublicKey };
    expect(await openBackupContentKey(recipient, mixed, recovery.display)).toEqual({
      ok: false,
      reason: 'damaged',
    });
  });
});

describe('vault backup recipient', () => {
  it('is made with the vault, follows a new recovery key, and keeps a recovery key the person holds', async () => {
    const vault = newVault();
    const created = await vault.create(PIN);
    if (!('dataKey' in created)) throw new Error('create failed');
    created.dataKey.destroy();
    const first = await vault.backupRecipient();
    const parsed = await parseRecoveryKey(created.recoveryKey);
    if (!parsed.ok || !first) throw new Error('missing');
    expect(await recipientMatches(first, parsed.bytes)).toBe(true);

    const rotated = await vault.rotateRecoveryKey(PIN);
    if (!rotated.ok) throw new Error('rotate failed');
    const second = await vault.backupRecipient();
    expect(second!.publicKey).not.toBe(first.publicKey);
    expect(await recipientMatches(second!, parsed.bytes)).toBe(false);

    // A new device restoring a backup keeps the person's recovery key.
    const fresh = newVault();
    const kept = await fresh.create(PIN, { recoveryKey: rotated.recoveryKey.toLowerCase() });
    if (!('dataKey' in kept)) throw new Error('create failed');
    kept.dataKey.destroy();
    expect(kept.recoveryKey).toBe(rotated.recoveryKey);
    const reset = await fresh.resetPinWithRecoveryKey(rotated.recoveryKey, '739164');
    expect(reset.ok).toBe(true);
    expect(await fresh.create(PIN, { recoveryKey: 'bad' }).catch(() => 'exists')).toMatchObject({
      reason: 'invalid-recovery-key',
    });
  });

  it('enables backups in an older vault only with the right recovery key', async () => {
    const vault = newVault();
    const created = await vault.create(PIN);
    if (!('dataKey' in created)) throw new Error('create failed');
    created.dataKey.destroy();
    const wrong = await generateRecoveryKey();
    expect(await vault.enableBackups(wrong.display)).toMatchObject({
      ok: false,
      reason: 'incorrect',
    });
    expect((await vault.attemptSummary()).recovery.failures).toBe(1);
    expect(await vault.enableBackups(created.recoveryKey)).toEqual({ ok: true });
    expect(await vault.backupRecipient()).not.toBeNull();
  });
});
