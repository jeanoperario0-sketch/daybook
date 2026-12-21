import {
  ATTACHMENTS_PER_OWNER,
  AUDIO_MAX_BYTES,
  AUDIO_MAX_MS,
  attachmentNameProblem,
  createId,
  defaultPhotoName,
  defaultRecordingName,
  err,
  formatBytes,
  ImageDecodeError,
  ok,
  PHOTO_INPUT_MAX_BYTES,
  PHOTO_MAX_PIXELS,
  readImageSize,
  sniffAudioType,
  sniffImageType,
  type Attachment,
  type AttachmentId,
  type AttachmentOwnerType,
  type Clock,
  type ImageProcessor,
  type StoredAudioType,
  type StoredMediaType,
} from '@daybook/core';
import type {
  AttachmentRepository,
  AttachmentTotals,
  NewAttachment,
  StoredAttachment,
} from '@daybook/repositories';
import { DecryptionError, openFile, sealFile, sha256Hex } from '@daybook/security';
import type { BlobStore } from '@daybook/storage';
import { invalid, ModuleService, type ServiceResult } from '../service-base';

/** Where files go and how photos are re-encoded, per platform. */
export interface MediaSupport {
  readonly files: BlobStore;
  readonly images: ImageProcessor;
  /** Bytes still free for Daybook's files, or null when the platform cannot say. */
  readonly availableSpace?: () => Promise<number | null>;
}

export interface MediaFile {
  readonly bytes: Uint8Array;
  /** Always one of the stored types: never a type taken from an imported file. */
  readonly type: StoredMediaType;
}

export interface FileCheck {
  /** Attachments whose file is gone or cannot be decrypted. */
  readonly missing: readonly Attachment[];
  /** Stored files no attachment refers to, deleted by the check. */
  readonly orphansRemoved: number;
  readonly checked: number;
}

const OWNER: AttachmentOwnerType = 'journal_entry';

/** Strips file references, which stay inside the application layer. */
const publicView = (stored: StoredAttachment): Attachment => ({
  id: stored.id,
  ownerType: stored.ownerType,
  ownerId: stored.ownerId,
  kind: stored.kind,
  name: stored.name,
  mimeType: stored.mimeType,
  byteSize: stored.byteSize,
  width: stored.width,
  height: stored.height,
  durationMs: stored.durationMs,
  hasThumbnail: stored.hasThumbnail,
  version: stored.version,
  createdAt: stored.createdAt,
  updatedAt: stored.updatedAt,
});

const unsupported = (message: string) => err({ kind: 'unsupported' as const, message });

/**
 * Photos and voice notes on journal entries.
 *
 * Bytes are encrypted with the attachment key and written to the platform's
 * file store under random ids; the database keeps metadata and those ids.
 * A file is written before its row and deleted after its row, so a crash in
 * between leaves at most an unreferenced file, which the next clean-up
 * removes. A row never points at a file that was not completely written.
 */
export class MediaService extends ModuleService {
  readonly #repository: AttachmentRepository;
  readonly #support: MediaSupport | null;
  readonly #key: () => CryptoKey;
  /** Files written whose row is not committed yet; a sweep must not take them. */
  readonly #pending = new Set<string>();

  constructor(
    repository: AttachmentRepository,
    support: MediaSupport | null,
    key: () => CryptoKey,
    clock: Clock,
  ) {
    super(clock);
    this.#repository = repository;
    this.#support = support;
    this.#key = key;
  }

  /** False when this platform has no file storage for attachments. */
  get available(): boolean {
    return this.#support !== null;
  }

  get storageKind(): BlobStore['kind'] | null {
    return this.#support?.files.kind ?? null;
  }

  async list(ownerId: string): Promise<readonly Attachment[]> {
    return (await this.#repository.listForOwner(OWNER, ownerId)).map(publicView);
  }

  async get(id: AttachmentId): Promise<Attachment | undefined> {
    const stored = await this.#repository.get(id);
    return stored && publicView(stored);
  }

  countsFor(ownerIds: readonly string[]) {
    return this.#repository.countsByOwner(OWNER, ownerIds);
  }

  totals(): Promise<AttachmentTotals> {
    return this.#repository.totals();
  }

  /**
   * Imports a photo: checks what the file really is and how big it is,
   * re-encodes it (scaled, metadata removed), makes a thumbnail, encrypts both
   * and records them.
   */
  async attachPhoto(
    ownerId: string,
    bytes: Uint8Array,
    name?: string,
  ): Promise<ServiceResult<Attachment>> {
    const support = this.#support;
    if (!support) return unsupported('This device cannot store attachments.');
    if (bytes.length === 0) return invalid('This file is empty.');
    if (bytes.length > PHOTO_INPUT_MAX_BYTES) {
      return invalid(
        `Photos can be up to ${formatBytes(PHOTO_INPUT_MAX_BYTES)}. This one is ${formatBytes(bytes.length)}.`,
      );
    }
    const type = sniffImageType(bytes);
    if (!type) {
      return invalid(
        'Only photos can be attached: JPEG, PNG, WebP, GIF, AVIF or HEIC. This file is not one of them.',
      );
    }
    const size = readImageSize(bytes, type);
    if (size && size.width * size.height > PHOTO_MAX_PIXELS) {
      return invalid('This image is too large to open. Try a smaller copy.');
    }
    const full = await this.#checkRoom(ownerId);
    if (full) return full;

    let processed: Awaited<ReturnType<ImageProcessor['process']>>;
    try {
      processed = await support.images.process(bytes, type);
    } catch (error) {
      return invalid(
        error instanceof ImageDecodeError && type === 'image/heic'
          ? 'This HEIC photo cannot be opened here. Share it as JPEG and try again.'
          : 'This photo could not be opened. It may be damaged or in a format this device cannot read.',
      );
    }
    const { photo, thumbnail } = processed;
    return this.#store(
      [
        { id: createId(), bytes: photo.bytes },
        { id: createId(), bytes: thumbnail.bytes },
      ],
      ([fileId, thumbnailId], sha256) => ({
        id: createId<'attachment'>(),
        ownerType: OWNER,
        ownerId,
        kind: 'photo',
        name: name?.trim() ? name : defaultPhotoName(this.clock.now()),
        mimeType: photo.type,
        byteSize: photo.bytes.length,
        sha256,
        fileId: fileId!,
        thumbnailId: thumbnailId!,
        width: photo.width,
        height: photo.height,
        durationMs: null,
      }),
    );
  }

  /** Saves a finished recording. The bytes must really be audio of a stored type. */
  async attachRecording(
    ownerId: string,
    bytes: Uint8Array,
    durationMs: number,
    name?: string,
  ): Promise<ServiceResult<Attachment>> {
    if (!this.#support) return unsupported('This device cannot store attachments.');
    if (bytes.length === 0) return invalid('Nothing was recorded.');
    if (bytes.length > AUDIO_MAX_BYTES) {
      return invalid(`Voice notes can be up to ${formatBytes(AUDIO_MAX_BYTES)}.`);
    }
    const type = sniffAudioType(bytes);
    if (type !== 'audio/webm' && type !== 'audio/ogg' && type !== 'audio/mp4') {
      return invalid('This recording is not in a format Daybook can keep.');
    }
    const problem = name === undefined ? null : attachmentNameProblem(name);
    if (problem) return invalid(problem);
    const full = await this.#checkRoom(ownerId);
    if (full) return full;
    const duration = Math.min(Math.max(0, Math.round(durationMs)), AUDIO_MAX_MS);
    return this.#store([{ id: createId(), bytes }], ([fileId], sha256) => ({
      id: createId<'attachment'>(),
      ownerType: OWNER,
      ownerId,
      kind: 'audio',
      name: name ?? defaultRecordingName(this.clock.now()),
      mimeType: type satisfies StoredAudioType,
      byteSize: bytes.length,
      sha256,
      fileId: fileId!,
      thumbnailId: null,
      width: null,
      height: null,
      durationMs: duration,
    }));
  }

  /**
   * Decrypts an attachment's file (or a photo's thumbnail). A missing or
   * damaged file is reported as such, so the screen can say so and offer to
   * remove the attachment.
   */
  async read(
    id: AttachmentId,
    variant: 'original' | 'thumbnail' = 'original',
  ): Promise<ServiceResult<MediaFile>> {
    const support = this.#support;
    if (!support) return unsupported('This device cannot store attachments.');
    const stored = await this.#repository.get(id);
    if (!stored) return err({ kind: 'not-found', message: 'This attachment no longer exists.' });
    const fileId =
      variant === 'thumbnail' && stored.thumbnailId ? stored.thumbnailId : stored.fileId;
    const type: StoredMediaType =
      variant === 'thumbnail' && stored.thumbnailId ? 'image/jpeg' : stored.mimeType;
    let sealed: Uint8Array | undefined;
    try {
      sealed = await support.files.get(fileId);
    } catch {
      return err({ kind: 'failed', message: 'This file could not be read. Try again.' });
    }
    if (!sealed) {
      return err({
        kind: 'missing',
        message: 'The file for this attachment is missing from this device.',
      });
    }
    try {
      return ok({ bytes: await openFile(this.#key(), fileId, sealed), type });
    } catch (error) {
      if (error instanceof DecryptionError) {
        return err({ kind: 'damaged', message: 'The file for this attachment is damaged.' });
      }
      throw error;
    }
  }

  async rename(
    id: AttachmentId,
    expectedVersion: number,
    name: string,
  ): Promise<ServiceResult<Attachment>> {
    const problem = attachmentNameProblem(name);
    if (problem) return invalid(problem);
    const result = await this.write(() =>
      this.#repository.rename(id, expectedVersion, name, this.now()),
    );
    return result.ok ? ok(publicView(result.value)) : result;
  }

  /** Hides an attachment at once. Its file is deleted after the next unlock, unless restored. */
  remove(id: AttachmentId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.remove(id, this.now()));
  }

  async restore(id: AttachmentId): Promise<ServiceResult<Attachment>> {
    const result = await this.write(() => this.#repository.restore(id, this.now()));
    return result.ok ? ok(publicView(result.value)) : result;
  }

  /** Removes every attachment of a record, for a new entry that is discarded. */
  async removeAllFor(ownerId: string): Promise<number> {
    const removed = await this.#repository.removeForOwner(OWNER, ownerId, this.now());
    if (removed > 0) this.changed();
    return removed;
  }

  /**
   * After unlock: deletes attachments removed in an earlier session and those
   * whose entry is gone, then their files, then any file no row refers to.
   */
  async purgeRemoved(): Promise<number> {
    if (!this.#support) return 0;
    const fileIds = await this.#repository.purge(this.now());
    await this.#deleteFiles(fileIds);
    await this.#sweepOrphans();
    if (fileIds.length > 0) this.changed();
    return fileIds.length;
  }

  /** Checks that every attachment's file is present and opens, and removes unreferenced files. */
  async checkFiles(): Promise<ServiceResult<FileCheck>> {
    const support = this.#support;
    if (!support) return unsupported('This device cannot store attachments.');
    try {
      const orphansRemoved = await this.#sweepOrphans();
      const stored = await this.#repository.listAll();
      const missing: Attachment[] = [];
      for (const attachment of stored) {
        const sealed = await support.files.get(attachment.fileId);
        let readable = false;
        if (sealed) {
          try {
            const bytes = await openFile(this.#key(), attachment.fileId, sealed);
            readable = (await sha256Hex(bytes)) === attachment.sha256;
          } catch {
            readable = false;
          }
        }
        if (!readable) missing.push(publicView(attachment));
      }
      return ok({ missing, orphansRemoved, checked: stored.length });
    } catch {
      return err({ kind: 'failed', message: 'The check could not finish. Try again.' });
    }
  }

  /** Bytes free for attachment files, or null when unknown. */
  async availableSpace(): Promise<number | null> {
    return (await this.#support?.availableSpace?.()) ?? null;
  }

  /**
   * Encrypts and writes restored files under the current key. They are
   * protected from the orphan sweep until `releaseStaged`; `onWritten` hears
   * of each file as it lands, so a caller can remove them after a failure.
   */
  async stageFiles(
    files: readonly { readonly id: string; readonly bytes: Uint8Array }[],
    onWritten: (fileId: string) => void,
  ): Promise<void> {
    const support = this.#support;
    if (files.length === 0) return;
    if (!support) throw new Error('This device cannot store attachments.');
    const key = this.#key();
    for (const file of files) {
      this.#pending.add(file.id);
      await support.files.put(file.id, await sealFile(key, file.id, new Uint8Array(file.bytes)));
      onWritten(file.id);
    }
  }

  releaseStaged(ids: readonly string[]): void {
    for (const id of ids) this.#pending.delete(id);
  }

  /** Deletes files by id. */
  async discardFiles(ids: readonly string[]): Promise<void> {
    await this.#deleteFiles(ids);
  }

  /** Deletes those of the files that no attachment refers to. */
  async discardUnreferenced(ids: readonly string[]): Promise<void> {
    try {
      const referenced = await this.#repository.referencedFileIds();
      await this.#deleteFiles(ids.filter((id) => !referenced.has(id)));
    } catch {
      // Unknown state: leave them; the sweep after the next unlock decides.
    }
  }

  /** Decrypts a stored file by id, or undefined if it is missing or damaged: used by backup. */
  async readFile(fileId: string): Promise<Uint8Array | undefined> {
    const sealed = await this.#support?.files.get(fileId);
    if (!sealed) return undefined;
    try {
      return await openFile(this.#key(), fileId, sealed);
    } catch {
      return undefined;
    }
  }

  /** Deletes files that no row refers to. Returns how many. */
  async sweepOrphans(): Promise<number> {
    const removed = await this.#sweepOrphans();
    return removed;
  }

  async #checkRoom(ownerId: string) {
    const count = await this.#repository.countForOwner(OWNER, ownerId);
    return count >= ATTACHMENTS_PER_OWNER
      ? invalid(`An entry can have up to ${ATTACHMENTS_PER_OWNER} photos and voice notes.`)
      : null;
  }

  async #store(
    files: readonly { id: string; bytes: Uint8Array }[],
    describe: (fileIds: string[], sha256: string) => NewAttachment,
  ): Promise<ServiceResult<Attachment>> {
    const support = this.#support!;
    const written: string[] = [];
    for (const file of files) this.#pending.add(file.id);
    try {
      const key = this.#key();
      for (const file of files) {
        await support.files.put(file.id, await sealFile(key, file.id, new Uint8Array(file.bytes)));
        written.push(file.id);
      }
      const sha256 = await sha256Hex(new Uint8Array(files[0]!.bytes));
      const result = await this.write(() =>
        this.#repository.create(
          describe(
            files.map((file) => file.id),
            sha256,
          ),
          this.now(),
        ),
      );
      if (!result.ok) {
        await this.#deleteFiles(written);
        return result;
      }
      return ok(publicView(result.value));
    } catch {
      await this.#deleteFiles(written);
      return err({
        kind: 'failed',
        message: 'Daybook could not store this file. Check that the device has free space.',
      });
    } finally {
      for (const file of files) this.#pending.delete(file.id);
    }
  }

  async #deleteFiles(ids: readonly string[]) {
    const files = this.#support?.files;
    if (!files) return;
    await Promise.allSettled(ids.map((id) => files.delete(id)));
  }

  async #sweepOrphans(): Promise<number> {
    const files = this.#support?.files;
    if (!files) return 0;
    const [stored, referenced] = await Promise.all([
      files.list(),
      this.#repository.referencedFileIds(),
    ]);
    const orphans = stored.filter((id) => !referenced.has(id) && !this.#pending.has(id));
    await this.#deleteFiles(orphans);
    return orphans.length;
  }
}
