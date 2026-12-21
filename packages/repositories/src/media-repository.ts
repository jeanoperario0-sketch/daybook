import type {
  Attachment,
  AttachmentId,
  AttachmentKind,
  AttachmentOwnerType,
  Result,
  StoredMediaType,
} from '@daybook/core';
import type { RepositoryError } from './repository';

type Write<T> = Promise<Result<T, RepositoryError>>;

/** An attachment with its file references. Only the application layer sees these ids. */
export interface StoredAttachment extends Attachment {
  readonly fileId: string;
  readonly thumbnailId: string | null;
  readonly sha256: string;
}

export interface NewAttachment {
  readonly id: AttachmentId;
  readonly ownerType: AttachmentOwnerType;
  readonly ownerId: string;
  readonly kind: AttachmentKind;
  readonly name: string;
  readonly mimeType: StoredMediaType;
  readonly byteSize: number;
  readonly sha256: string;
  readonly fileId: string;
  readonly thumbnailId: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationMs: number | null;
}

export interface AttachmentTotals {
  readonly photos: number;
  readonly recordings: number;
  readonly bytes: number;
}

/** Attachment metadata. File bytes are stored elsewhere; see `BlobStore`. */
export interface AttachmentRepository {
  /** Attachments of one record that are not deleted, in the order they were added. */
  listForOwner(ownerType: AttachmentOwnerType, ownerId: string): Promise<StoredAttachment[]>;
  countForOwner(ownerType: AttachmentOwnerType, ownerId: string): Promise<number>;
  /** Number of attachments per owner, for lists. Owners without any are left out. */
  countsByOwner(
    ownerType: AttachmentOwnerType,
    ownerIds: readonly string[],
  ): Promise<Map<string, { photos: number; recordings: number }>>;
  get(id: AttachmentId): Promise<StoredAttachment | undefined>;
  /** Every attachment that is not deleted. */
  listAll(): Promise<StoredAttachment[]>;
  create(input: NewAttachment, now: string): Write<StoredAttachment>;
  rename(
    id: AttachmentId,
    expectedVersion: number,
    name: string,
    now: string,
  ): Write<StoredAttachment>;
  remove(id: AttachmentId, now: string): Write<void>;
  restore(id: AttachmentId, now: string): Write<StoredAttachment>;
  /** Soft-deletes every attachment of a record (a discarded new entry). */
  removeForOwner(ownerType: AttachmentOwnerType, ownerId: string, now: string): Promise<number>;
  /**
   * Deletes rows removed before `before`, and rows created before `before`
   * whose owner no longer exists or was deleted before it. Returns the file
   * ids those rows referenced, for the caller to delete.
   */
  purge(before: string): Promise<string[]>;
  /** Every file id any row refers to, deleted rows included (they may still be restored). */
  referencedFileIds(): Promise<Set<string>>;
  totals(): Promise<AttachmentTotals>;
}
