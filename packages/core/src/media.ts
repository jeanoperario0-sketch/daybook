import type { EntityId } from './id';

/**
 * Photos and voice notes attached to records. The bytes live outside the
 * database, encrypted; the database keeps what is described here.
 */

export type AttachmentId = EntityId<'attachment'>;
export type AttachmentKind = 'photo' | 'audio';
/** Records that can carry attachments. Only journal entries do so far. */
export type AttachmentOwnerType = 'journal_entry';

/** Image types Daybook stores. Every photo is re-encoded to one of these. */
export type StoredPhotoType = 'image/jpeg' | 'image/png';
/** Audio types Daybook stores: what browsers' MediaRecorder produces. */
export type StoredAudioType = 'audio/webm' | 'audio/ogg' | 'audio/mp4';
export type StoredMediaType = StoredPhotoType | StoredAudioType;

export const STORED_PHOTO_TYPES: readonly StoredPhotoType[] = ['image/jpeg', 'image/png'];
export const STORED_AUDIO_TYPES: readonly StoredAudioType[] = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
];

/** What a person sees. File locations never appear here. */
export interface Attachment {
  readonly id: AttachmentId;
  readonly ownerType: AttachmentOwnerType;
  readonly ownerId: string;
  readonly kind: AttachmentKind;
  readonly name: string;
  readonly mimeType: StoredMediaType;
  readonly byteSize: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
  readonly hasThumbnail: boolean;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

// Limits ----------------------------------------------------------------------

const MIB = 1024 * 1024;
/** Largest photo file accepted for import, before compression. */
export const PHOTO_INPUT_MAX_BYTES = 40 * MIB;
/** Largest decoded image accepted (pixels), so a small file cannot expand into gigabytes. */
export const PHOTO_MAX_PIXELS = 80_000_000;
/** Stored photos are scaled so their longer side is at most this many pixels. */
export const PHOTO_LONG_EDGE = 2560;
export const THUMBNAIL_LONG_EDGE = 480;
export const PHOTO_QUALITY = 0.85;
export const THUMBNAIL_QUALITY = 0.75;
/** Longest voice note; recording stops by itself at this point. */
export const AUDIO_MAX_MS = 60 * 60 * 1000;
export const AUDIO_MAX_BYTES = 80 * MIB;
export const AUDIO_BITS_PER_SECOND = 64_000;
export const ATTACHMENTS_PER_OWNER = 40;
export const ATTACHMENT_NAME_MAX = 120;

// Recognising files by their content --------------------------------------------

/** Types recognised from a file's first bytes. Anything else is refused. */
export type SniffedImageType =
  'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | 'image/avif' | 'image/heic';
export type SniffedAudioType = StoredAudioType | 'audio/mpeg' | 'audio/wav';

const ascii = (bytes: Uint8Array, start: number, length: number): string =>
  bytes.length < start + length
    ? ''
    : String.fromCharCode(...bytes.subarray(start, start + length));

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0): boolean =>
  bytes.length >= offset + signature.length &&
  signature.every((value, index) => bytes[offset + index] === value);

const ftypBrand = (bytes: Uint8Array): string | null =>
  ascii(bytes, 4, 4) === 'ftyp' ? ascii(bytes, 8, 4) : null;

const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);

/**
 * The image type a file really is, read from its signature. The name and the
 * type the browser reports are never trusted: an SVG, an HTML page or a
 * program renamed to `.jpg` is not an image here.
 */
export const sniffImageType = (bytes: Uint8Array): SniffedImageType | null => {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  const gif = ascii(bytes, 0, 6);
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'image/gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  const brand = ftypBrand(bytes);
  if (brand === 'avif' || brand === 'avis') return 'image/avif';
  if (brand && HEIF_BRANDS.has(brand)) return 'image/heic';
  return null;
};

/** The audio type a recording really is, read from its signature. */
export const sniffAudioType = (bytes: Uint8Array): SniffedAudioType | null => {
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return 'audio/webm';
  if (ascii(bytes, 0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') return 'audio/wav';
  const brand = ftypBrand(bytes);
  if (brand && !HEIF_BRANDS.has(brand) && brand !== 'avif' && brand !== 'avis') return 'audio/mp4';
  if (ascii(bytes, 0, 3) === 'ID3') return 'audio/mpeg';
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) return 'audio/mpeg';
  return null;
};

const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u24le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const u32be = (b: Uint8Array, i: number) =>
  ((b[i]! << 24) >>> 0) + ((b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!);

/**
 * An image's size from its header, without decoding it. Null when the header
 * cannot be read (the platform decoder then decides).
 */
export const readImageSize = (
  bytes: Uint8Array,
  type: SniffedImageType,
): { width: number; height: number } | null => {
  try {
    switch (type) {
      case 'image/png':
        return bytes.length >= 24 ? { width: u32be(bytes, 16), height: u32be(bytes, 20) } : null;
      case 'image/gif':
        return bytes.length >= 10 ? { width: u16le(bytes, 6), height: u16le(bytes, 8) } : null;
      case 'image/webp': {
        const chunk = ascii(bytes, 12, 4);
        if (chunk === 'VP8X' && bytes.length >= 30) {
          return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
        }
        if (chunk === 'VP8 ' && bytes.length >= 30) {
          return { width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
        }
        if (chunk === 'VP8L' && bytes.length >= 25) {
          const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
          return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
        }
        return null;
      }
      case 'image/jpeg': {
        let offset = 2;
        while (offset + 9 < bytes.length) {
          if (bytes[offset] !== 0xff) return null;
          const marker = bytes[offset + 1]!;
          if (marker === 0xff) {
            offset += 1;
            continue;
          }
          const length = u16be(bytes, offset + 2);
          const isFrame =
            marker >= 0xc0 &&
            marker <= 0xcf &&
            marker !== 0xc4 &&
            marker !== 0xc8 &&
            marker !== 0xcc;
          if (isFrame) return { height: u16be(bytes, offset + 5), width: u16be(bytes, offset + 7) };
          offset += 2 + length;
        }
        return null;
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
};

/** Scales a size so its longer side fits `longEdge`; never enlarges. */
export const fitWithin = (
  width: number,
  height: number,
  longEdge: number,
): { width: number; height: number } => {
  const scale = Math.min(1, longEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

/** The stored type for an imported image: PNG stays PNG (screenshots, transparency); the rest become JPEG. */
export const storedPhotoTypeFor = (input: SniffedImageType): StoredPhotoType =>
  input === 'image/png' || input === 'image/gif' ? 'image/png' : 'image/jpeg';

/** The type part of a MIME type, without parameters such as `codecs`. */
export const baseMimeType = (value: string): string => value.split(';')[0]!.trim().toLowerCase();

export const isStoredMediaType = (value: string): value is StoredMediaType =>
  (STORED_PHOTO_TYPES as readonly string[]).includes(value) ||
  (STORED_AUDIO_TYPES as readonly string[]).includes(value);

// Names -------------------------------------------------------------------------

/**
 * A display name. It is only ever shown: files are stored under random ids,
 * so a name can never collide with another file or point anywhere.
 */
export const cleanAttachmentName = (value: string): string =>
  // Control characters and bidirectional overrides make a name lie about itself.
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();

export const attachmentNameProblem = (value: string): string | null => {
  const name = cleanAttachmentName(value);
  if (name.length === 0) return 'Give it a name.';
  if (name.length > ATTACHMENT_NAME_MAX) {
    return `Keep the name to ${ATTACHMENT_NAME_MAX} characters.`;
  }
  return null;
};

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** "Voice note 14:05": the default name for a recording made at `at` (device time). */
export const defaultRecordingName = (at: Date): string =>
  `Voice note ${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`;

/** "Photo 14:05". */
export const defaultPhotoName = (at: Date): string =>
  `Photo ${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`;

/** "4:07" or "1:02:09". */
export const formatDuration = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `${minutes}:${twoDigits(seconds)}`;
};

/** "820 KB", "3.4 MB". */
export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MIB) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / MIB;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  const gb = mb / 1024;
  return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`;
};

// Image processing contract --------------------------------------------------------

export interface EncodedImage {
  readonly bytes: Uint8Array;
  readonly type: StoredPhotoType;
  readonly width: number;
  readonly height: number;
}

/**
 * Decodes an image and re-encodes it: scaled down, orientation applied, and
 * all metadata (camera, location) dropped, because only pixels are copied.
 * Implemented per platform (a canvas in the browser and the Android WebView).
 */
export interface ImageProcessor {
  process(
    bytes: Uint8Array,
    input: SniffedImageType,
  ): Promise<{ readonly photo: EncodedImage; readonly thumbnail: EncodedImage }>;
}

export class ImageDecodeError extends Error {
  constructor() {
    super('This image could not be opened.');
    this.name = 'ImageDecodeError';
  }
}
