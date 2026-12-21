import { randomBytes, utf8, type Bytes } from './bytes';
import { DecryptionError } from './errors';

/** HKDF purposes for keys derived from the data key. */
export const ATTACHMENT_KEY_PURPOSE = 'daybook/attachments/v1';
export const BACKUP_KEY_PURPOSE = 'daybook/backup/v1';

const FILE_FORMAT = 1;
const IV_BYTES = 12;

const fileContext = (fileId: string) => `daybook/file/v1/${fileId}`;

/**
 * Encrypts one stored file. The layout is `[format][96-bit nonce][AES-GCM
 * ciphertext and tag]`. The file's id is bound as additional data, so a file
 * moved or copied under another id fails to open instead of showing the
 * wrong photo.
 */
export const sealFile = async (
  key: CryptoKey,
  fileId: string,
  plaintext: Bytes,
): Promise<Bytes> => {
  const iv = randomBytes(IV_BYTES);
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: utf8(fileContext(fileId)) },
      key,
      plaintext,
    ),
  );
  const sealed = new Uint8Array(1 + IV_BYTES + ciphertext.length);
  sealed[0] = FILE_FORMAT;
  sealed.set(iv, 1);
  sealed.set(ciphertext, 1 + IV_BYTES);
  return sealed;
};

/** Opens a file sealed by `sealFile`. Throws `DecryptionError` if it was altered, renamed or damaged. */
export const openFile = async (
  key: CryptoKey,
  fileId: string,
  sealed: Uint8Array,
): Promise<Bytes> => {
  if (sealed.length < 1 + IV_BYTES + 16 || sealed[0] !== FILE_FORMAT) throw new DecryptionError();
  try {
    return new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: sealed.slice(1, 1 + IV_BYTES),
          additionalData: utf8(fileContext(fileId)),
        },
        key,
        sealed.slice(1 + IV_BYTES),
      ),
    );
  } catch {
    throw new DecryptionError();
  }
};

/** SHA-256 of some bytes, as lowercase hex. */
export const sha256Hex = async (bytes: Bytes): Promise<string> =>
  [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
