import { CameraErrorCode, EncodingType, MediaTypeSelection, Camera } from '@capacitor/camera';
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  fitWithin,
  ImageDecodeError,
  PHOTO_LONG_EDGE,
  PHOTO_MAX_PIXELS,
  PHOTO_QUALITY,
  storedPhotoTypeFor,
  THUMBNAIL_LONG_EDGE,
  THUMBNAIL_QUALITY,
  type EncodedImage,
  type ImageProcessor,
  type StoredPhotoType,
} from '@daybook/core';
import { fromBase64, toBase64 } from '@daybook/security';
import {
  createIdbBlobStore,
  createIdbStore,
  requireFileId,
  StorageFullError,
  type BlobStore,
} from '@daybook/storage';
import type { PlatformInfo } from './detect';

// Image processing ------------------------------------------------------------------

type Canvas = OffscreenCanvas | HTMLCanvasElement;

const makeCanvas = (width: number, height: number): Canvas => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

const toBytes = async (canvas: Canvas, type: StoredPhotoType, quality: number) => {
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type, quality })
      : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new ImageDecodeError();
  return new Uint8Array(await blob.arrayBuffer());
};

const encode = async (
  bitmap: ImageBitmap,
  longEdge: number,
  type: StoredPhotoType,
  quality: number,
): Promise<EncodedImage> => {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, longEdge);
  const canvas = makeCanvas(width, height);
  const context = canvas.getContext('2d') as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!context) throw new ImageDecodeError();
  if (type === 'image/jpeg') {
    // JPEG has no transparency: show transparent parts as white paper, not black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  return { bytes: await toBytes(canvas, type, quality), type, width, height };
};

/**
 * Re-encodes photos with a canvas (browsers and the Android WebView). Only
 * pixels are copied, so camera details, location and any other metadata in
 * the original are left behind. EXIF orientation is applied first.
 */
export const createCanvasImageProcessor = (): ImageProcessor => ({
  async process(bytes, input) {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: input }), {
        imageOrientation: 'from-image',
      });
    } catch {
      throw new ImageDecodeError();
    }
    try {
      if (bitmap.width * bitmap.height > PHOTO_MAX_PIXELS) throw new ImageDecodeError();
      return {
        photo: await encode(bitmap, PHOTO_LONG_EDGE, storedPhotoTypeFor(input), PHOTO_QUALITY),
        thumbnail: await encode(bitmap, THUMBNAIL_LONG_EDGE, 'image/jpeg', THUMBNAIL_QUALITY),
      };
    } finally {
      bitmap.close();
    }
  },
});

// Android files -------------------------------------------------------------------------

/** Bridge to `DaybookFilesPlugin.java`. Files are addressed by UUID only; the plugin never returns a path. */
export interface DaybookFilesPlugin {
  write(options: { id: string; data: string }): Promise<void>;
  read(options: { id: string }): Promise<{ data: string | null }>;
  remove(options: { id: string }): Promise<void>;
  list(): Promise<{ ids: string[] }>;
  /** Bytes free on the volume that holds the app's files. */
  freeSpace(): Promise<{ bytes: number }>;
  /** Deletes temporary copies the camera and photo picker leave in app storage. */
  discardCaptures(): Promise<void>;
  /** Lets the person choose where to save a file (Storage Access Framework). */
  saveDocument(options: {
    name: string;
    mimeType: string;
    data: string;
  }): Promise<{ saved: boolean }>;
  /** The folder chosen for automatic backups, if it can still be reached. */
  backupFolder(): Promise<{ state: 'none' | 'lost' | 'ready'; folder?: NativeBackupFolder }>;
  /** Opens the system folder picker and keeps permission to the chosen folder. */
  chooseBackupFolder(): Promise<{ chosen: boolean; folder?: NativeBackupFolder }>;
  forgetBackupFolder(): Promise<void>;
  /** Writes `daybook-auto-….daybook` and removes older automatic backups beyond `keep`. */
  writeAutoBackup(options: {
    name: string;
    data: string;
    keep: number;
  }): Promise<{ folder: NativeBackupFolder }>;
}

interface NativeBackupFolder {
  name: string;
  latest: string | null;
}

/** Same shape as `BackupFolder` in @daybook/application, which the platform does not depend on. */
export interface BackupFolderAdapter {
  status(): Promise<
    | { readonly state: 'none' }
    | { readonly state: 'lost' }
    | { readonly state: 'ready'; readonly folder: NativeBackupFolder }
  >;
  choose(): Promise<NativeBackupFolder | null>;
  forget(): Promise<void>;
  save(fileName: string, bytes: Uint8Array, keep: number): Promise<NativeBackupFolder>;
}

const folderInfo = (folder: NativeBackupFolder): NativeBackupFolder => ({
  name: folder.name,
  latest: folder.latest ?? null,
});

/** A folder in shared storage for automatic backups, through the Storage Access Framework. */
export const createAndroidBackupFolder = (
  plugin: DaybookFilesPlugin = DaybookFiles,
): BackupFolderAdapter => ({
  async status() {
    const result = await plugin.backupFolder();
    if (result.state === 'ready' && result.folder) {
      return { state: 'ready', folder: folderInfo(result.folder) };
    }
    return { state: result.state === 'lost' ? 'lost' : 'none' };
  },
  async choose() {
    const result = await plugin.chooseBackupFolder();
    return result.chosen && result.folder ? folderInfo(result.folder) : null;
  },
  forget: () => plugin.forgetBackupFolder(),
  async save(fileName, bytes, keep) {
    const result = await plugin.writeAutoBackup({ name: fileName, data: toBase64(bytes), keep });
    return folderInfo(result.folder);
  },
});

export const DaybookFiles = registerPlugin<DaybookFilesPlugin>('DaybookFiles');

/** Encrypted attachment files in the app's private storage (`files/attachments`). */
export const createAndroidBlobStore = (plugin: DaybookFilesPlugin = DaybookFiles): BlobStore => ({
  kind: 'android-files',
  put: async (id, bytes) => {
    try {
      await plugin.write({ id: requireFileId(id), data: toBase64(bytes) });
    } catch (error) {
      throw (error as { code?: unknown } | null)?.code === 'NO_SPACE'
        ? new StorageFullError()
        : error;
    }
  },
  get: async (id) => {
    const { data } = await plugin.read({ id: requireFileId(id) });
    return data === null ? undefined : fromBase64(data);
  },
  delete: (id) => plugin.remove({ id: requireFileId(id) }),
  list: async () => (await plugin.list()).ids,
});

// Native photo capture ------------------------------------------------------------------

export class PhotoAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoAccessError';
  }
}

/** Camera and gallery through the device's own apps (Android). */
export interface NativePhotos {
  /** Null when the person closes the camera without taking a photo. */
  take(): Promise<Uint8Array | null>;
  /** Empty when nothing was chosen. */
  choose(): Promise<Uint8Array[]>;
}

const CANCELLED: readonly string[] = [
  CameraErrorCode.TakePhotoCancelled,
  CameraErrorCode.ChooseMediaCancelled,
];

const codeOf = (error: unknown) =>
  typeof error === 'object' && error !== null
    ? String((error as { code?: unknown }).code ?? '')
    : '';

const isCancel = (error: unknown) =>
  CANCELLED.includes(codeOf(error)) ||
  /cancel|no picture|no image/i.test(error instanceof Error ? error.message : '');

const accessError = (error: unknown): Error => {
  const code = codeOf(error);
  if (code === CameraErrorCode.CameraPermissionDenied) {
    return new PhotoAccessError(
      'Daybook is not allowed to use the camera. Allow it in Android settings.',
    );
  }
  if (code === CameraErrorCode.GalleryPermissionDenied) {
    return new PhotoAccessError(
      'Daybook is not allowed to open your photos. Allow it in Android settings.',
    );
  }
  if (code === CameraErrorCode.NoCameraAvailable) {
    return new PhotoAccessError('This device has no camera.');
  }
  return new PhotoAccessError('The photo could not be taken. Try again.');
};

/** Reads a photo the camera plugin handed over, then forgets where it was. */
const readHandedOver = async (result: { webPath?: string; uri?: string }): Promise<Uint8Array> => {
  const source = result.webPath ?? (result.uri ? Capacitor.convertFileSrc(result.uri) : undefined);
  if (!source) throw new PhotoAccessError('The photo could not be read.');
  const response = await fetch(source);
  if (!response.ok) throw new PhotoAccessError('The photo could not be read.');
  return new Uint8Array(await response.arrayBuffer());
};

export const createNativePhotos = (files: DaybookFilesPlugin = DaybookFiles): NativePhotos => ({
  take: async () => {
    try {
      const result = await Camera.takePhoto({
        quality: 92,
        correctOrientation: true,
        encodingType: EncodingType.JPEG,
        saveToGallery: false,
      });
      return await readHandedOver(result);
    } catch (error) {
      if (isCancel(error)) return null;
      throw error instanceof PhotoAccessError ? error : accessError(error);
    } finally {
      await files.discardCaptures().catch(() => undefined);
    }
  },
  choose: async () => {
    try {
      const { results } = await Camera.chooseFromGallery({
        mediaType: MediaTypeSelection.Photo,
        allowMultipleSelection: true,
        limit: 20,
        includeMetadata: false,
        editable: 'no',
      });
      const photos: Uint8Array[] = [];
      for (const result of results) photos.push(await readHandedOver(result));
      return photos;
    } catch (error) {
      if (isCancel(error)) return [];
      throw error instanceof PhotoAccessError ? error : accessError(error);
    } finally {
      await files.discardCaptures().catch(() => undefined);
    }
  },
});

// Persistent storage ---------------------------------------------------------------------

/**
 * Whether the browser may clear Daybook's storage under pressure. Granted
 * persistence keeps the encrypted database and files until the person
 * removes them. On Android the app's private storage is always kept.
 */
export interface StoragePersistence {
  readonly kind: 'browser' | 'app-private';
  persisted(): Promise<boolean | null>;
  request(): Promise<boolean>;
  estimate(): Promise<{ usage: number; quota: number } | null>;
}

const browserPersistence = (): StoragePersistence => ({
  kind: 'browser',
  persisted: async () => (navigator.storage?.persisted ? navigator.storage.persisted() : null),
  request: async () => (navigator.storage?.persist ? navigator.storage.persist() : false),
  estimate: async () => {
    if (!navigator.storage?.estimate) return null;
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota };
  },
});

const appPrivatePersistence: StoragePersistence = {
  kind: 'app-private',
  persisted: async () => true,
  request: async () => true,
  estimate: async () => null,
};

// Saving exported files ------------------------------------------------------------------

export type SaveOutcome = 'saved' | 'cancelled';

interface SaveFilePickerWindow {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{
    createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  }>;
}

/**
 * Lets the person choose where the file goes where the browser can (Chromium
 * desktop); elsewhere it is downloaded, and the browser decides or asks.
 */
const saveWithPicker = async (
  name: string,
  bytes: Uint8Array,
  type: string,
): Promise<SaveOutcome> => {
  const picker = (globalThis as SaveFilePickerWindow).showSaveFilePicker;
  if (typeof picker !== 'function') return downloadFile(name, bytes, type);
  const extension = name.slice(name.lastIndexOf('.'));
  let handle;
  try {
    handle = await picker({
      suggestedName: name,
      types: [{ description: 'Daybook backup', accept: { [type]: [extension] } }],
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
    // Blocked (no user gesture left, or a policy): fall back to a download.
    return downloadFile(name, bytes, type);
  }
  const writable = await handle.createWritable();
  await writable.write(new Blob([new Uint8Array(bytes)], { type }));
  await writable.close();
  return 'saved';
};

/** Free space the browser grants this site, or null when it will not say. */
const browserFreeSpace = async (): Promise<number | null> => {
  try {
    const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
    return typeof quota === 'number' && typeof usage === 'number' ? quota - usage : null;
  } catch {
    return null;
  }
};

const downloadFile = async (
  name: string,
  bytes: Uint8Array,
  type: string,
): Promise<SaveOutcome> => {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    // Give the browser a moment to start the download before the URL goes.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return 'saved';
};

// Assembly -----------------------------------------------------------------------------

export interface MediaAdapters {
  /** Null where attachments cannot be stored safely (unsupported platform). */
  readonly support: {
    readonly files: BlobStore;
    readonly images: ImageProcessor;
    /** Bytes free for attachment files, or null when the platform will not say. */
    readonly availableSpace?: () => Promise<number | null>;
  } | null;
  readonly persistence: StoragePersistence;
  /** Android only; browsers use file inputs and the camera through `getUserMedia`. */
  readonly nativePhotos: NativePhotos | null;
  readonly saveFile: (name: string, bytes: Uint8Array, type: string) => Promise<SaveOutcome>;
  /** Android only: a folder outside the app that keeps automatic backups. */
  readonly backupFolder: BackupFolderAdapter | null;
}

export const createMediaAdapters = (platform: PlatformInfo): MediaAdapters => {
  if (platform.kind === 'android') {
    return {
      support: {
        files: createAndroidBlobStore(),
        images: createCanvasImageProcessor(),
        availableSpace: async () => (await DaybookFiles.freeSpace()).bytes,
      },
      persistence: appPrivatePersistence,
      nativePhotos: createNativePhotos(),
      saveFile: async (name, bytes, type) =>
        (await DaybookFiles.saveDocument({ name, mimeType: type, data: toBase64(bytes) })).saved
          ? 'saved'
          : 'cancelled',
      backupFolder: createAndroidBackupFolder(),
    };
  }
  if (platform.kind === 'ios' || typeof indexedDB === 'undefined') {
    return {
      support: null,
      persistence: browserPersistence(),
      nativePhotos: null,
      saveFile: downloadFile,
      backupFolder: null,
    };
  }
  return {
    support: {
      files: createIdbBlobStore(createIdbStore('daybook-files', 'files')),
      images: createCanvasImageProcessor(),
      availableSpace: browserFreeSpace,
    },
    persistence: browserPersistence(),
    nativePhotos: null,
    saveFile: saveWithPicker,
    backupFolder: null,
  };
};
