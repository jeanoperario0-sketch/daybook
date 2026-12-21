import { importAesGcmKey, openBytes, sealBytes, type SealedBox } from './aes-gcm';
import { fromBase64, randomBytes, toBase64, utf8, zeroize, type Bytes } from './bytes';
import { parseRecoveryKey } from './recovery-key';

/**
 * Backup encryption, independent of the database key.
 *
 *   recovery key ──HKDF──▶ recipient KEK ──AES-GCM──▶ recipient private key (ECDH P-256)
 *   recipient public key + one-off ephemeral key ──ECDH, HKDF──▶ wrap key ──AES-GCM──▶ content key
 *   content key (random, one per backup) ──AES-GCM──▶ every record of that backup
 *
 * The vault keeps the recipient: its public key in the clear and its private
 * key sealed by the recovery key. Making a backup needs only the public key,
 * so Daybook never needs the recovery key, or the database key, to write one.
 * Opening a backup needs the recovery key and nothing else: the backup
 * carries its own copy of the sealed recipient, so it opens on a new device.
 */

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;
const RECIPIENT_KEK_INFO = 'daybook/backup-recipient-kek/v1';
const RECIPIENT_CONTEXT = 'daybook/backup-recipient/v1';
const CONTENT_KEY_INFO = 'daybook/backup-content-key/v1';
const SALT_BYTES = 16;
const CONTENT_KEY_BYTES = 32;

/** Who can open backups: the holder of one recovery key. Contains no secret in the clear. */
export interface BackupRecipient {
  readonly kind: 'recovery-key';
  readonly salt: string;
  /** Raw uncompressed P-256 public key, base64. */
  readonly publicKey: string;
  /** PKCS #8 private key sealed with a key derived from the recovery key. */
  readonly sealedPrivateKey: SealedBox;
}

/** One backup's content key, sealed to a recipient. */
export interface SealedContentKey {
  readonly ephemeralPublicKey: string;
  readonly salt: string;
  readonly wrappedKey: SealedBox;
}

const subtle = () => globalThis.crypto.subtle;

const recipientKek = async (recoveryBytes: Bytes, salt: Bytes): Promise<CryptoKey> => {
  const material = await subtle().importKey('raw', recoveryBytes, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8(RECIPIENT_KEK_INFO) },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};

const wrapKeyFor = async (
  privateKey: CryptoKey,
  publicKey: CryptoKey,
  salt: Bytes,
): Promise<CryptoKey> => {
  const shared = new Uint8Array(
    await subtle().deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256),
  );
  try {
    const material = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    return await subtle().deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info: utf8(CONTENT_KEY_INFO) },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    zeroize(shared);
  }
};

const contentKeyContext = (ephemeralPublicKey: string, recipientPublicKey: string) =>
  `${CONTENT_KEY_INFO}/${ephemeralPublicKey}/${recipientPublicKey}`;

const importPublicKey = (base64: string): Promise<CryptoKey> =>
  subtle().importKey('raw', fromBase64(base64), CURVE, false, []);

/** Creates a new recipient for the given recovery key bytes. */
export const createBackupRecipient = async (recoveryBytes: Bytes): Promise<BackupRecipient> => {
  const pair = (await subtle().generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  const privateBytes = new Uint8Array(await subtle().exportKey('pkcs8', pair.privateKey));
  try {
    const salt = randomBytes(SALT_BYTES);
    const publicKey = toBase64(new Uint8Array(await subtle().exportKey('raw', pair.publicKey)));
    return {
      kind: 'recovery-key',
      salt: toBase64(salt),
      publicKey,
      sealedPrivateKey: await sealBytes(
        await recipientKek(recoveryBytes, salt),
        privateBytes,
        `${RECIPIENT_CONTEXT}/${publicKey}`,
      ),
    };
  } finally {
    zeroize(privateBytes);
  }
};

/** True when the recipient's private key opens with these recovery key bytes. */
export const recipientMatches = async (
  recipient: BackupRecipient,
  recoveryBytes: Bytes,
): Promise<boolean> => {
  try {
    const bytes = await openBytes(
      await recipientKek(recoveryBytes, fromBase64(recipient.salt)),
      recipient.sealedPrivateKey,
      `${RECIPIENT_CONTEXT}/${recipient.publicKey}`,
    );
    zeroize(bytes);
    return true;
  } catch {
    return false;
  }
};

/**
 * A fresh random content key for one backup, sealed to the recipient. The
 * returned CryptoKey cannot be exported; its bytes are wiped once sealed.
 */
export const newBackupContentKey = async (
  recipient: BackupRecipient,
): Promise<{ readonly key: CryptoKey; readonly sealed: SealedContentKey }> => {
  const raw = randomBytes(CONTENT_KEY_BYTES);
  try {
    const ephemeral = (await subtle().generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
    const ephemeralPublicKey = toBase64(
      new Uint8Array(await subtle().exportKey('raw', ephemeral.publicKey)),
    );
    const salt = randomBytes(SALT_BYTES);
    const wrapKey = await wrapKeyFor(
      ephemeral.privateKey,
      await importPublicKey(recipient.publicKey),
      salt,
    );
    const wrappedKey = await sealBytes(
      wrapKey,
      raw,
      contentKeyContext(ephemeralPublicKey, recipient.publicKey),
    );
    return {
      key: await importAesGcmKey(raw),
      sealed: { ephemeralPublicKey, salt: toBase64(salt), wrappedKey },
    };
  } finally {
    zeroize(raw);
  }
};

export type OpenContentKeyResult =
  | { readonly ok: true; readonly key: CryptoKey }
  | {
      readonly ok: false;
      readonly reason: 'invalid-recovery-key';
      readonly detail: 'format' | 'checksum';
    }
  | { readonly ok: false; readonly reason: 'incorrect' }
  | { readonly ok: false; readonly reason: 'damaged' };

/** Opens a backup's content key with a recovery key typed by the person. Needs no vault. */
export const openBackupContentKey = async (
  recipient: BackupRecipient,
  sealed: SealedContentKey,
  recoveryKey: string,
): Promise<OpenContentKeyResult> => {
  const parsed = await parseRecoveryKey(recoveryKey);
  if (!parsed.ok) return { ok: false, reason: 'invalid-recovery-key', detail: parsed.error };
  let privateBytes: Bytes;
  try {
    privateBytes = await openBytes(
      await recipientKek(parsed.bytes, fromBase64(recipient.salt)),
      recipient.sealedPrivateKey,
      `${RECIPIENT_CONTEXT}/${recipient.publicKey}`,
    );
  } catch {
    return { ok: false, reason: 'incorrect' };
  } finally {
    zeroize(parsed.bytes);
  }
  try {
    const privateKey = await subtle().importKey('pkcs8', privateBytes, CURVE, false, [
      'deriveBits',
    ]);
    const wrapKey = await wrapKeyFor(
      privateKey,
      await importPublicKey(sealed.ephemeralPublicKey),
      fromBase64(sealed.salt),
    );
    const raw = await openBytes(
      wrapKey,
      sealed.wrappedKey,
      contentKeyContext(sealed.ephemeralPublicKey, recipient.publicKey),
    );
    try {
      return { ok: true, key: await importAesGcmKey(raw) };
    } finally {
      zeroize(raw);
    }
  } catch {
    // The recovery key was right, so a failure here means the header was altered.
    return { ok: false, reason: 'damaged' };
  } finally {
    zeroize(privateBytes);
  }
};

/** Shape check for a recipient read from a file or a vault. */
export const isBackupRecipient = (value: unknown): value is BackupRecipient => {
  const recipient = value as BackupRecipient | null;
  return (
    typeof recipient === 'object' &&
    recipient !== null &&
    recipient.kind === 'recovery-key' &&
    typeof recipient.salt === 'string' &&
    typeof recipient.publicKey === 'string' &&
    typeof recipient.sealedPrivateKey?.iv === 'string' &&
    typeof recipient.sealedPrivateKey?.ciphertext === 'string'
  );
};

export const isSealedContentKey = (value: unknown): value is SealedContentKey => {
  const sealed = value as SealedContentKey | null;
  return (
    typeof sealed === 'object' &&
    sealed !== null &&
    typeof sealed.ephemeralPublicKey === 'string' &&
    typeof sealed.salt === 'string' &&
    typeof sealed.wrappedKey?.iv === 'string' &&
    typeof sealed.wrappedKey?.ciphertext === 'string'
  );
};
