import {
  createId,
  isBlankContent,
  normalizeTagNames,
  type JournalEntry,
  type JournalEntryContent,
  type JournalEntryId,
  type JournalEntryStatus,
} from '@daybook/core';
import type { JournalService } from './journal-service';

/**
 * - `empty`: a new entry with nothing written; nothing is stored.
 * - `unsaved`: changes are waiting for autosave.
 * - `saving`: a write is in progress.
 * - `saved`: everything on screen is stored.
 * - `error`: the last write failed; changes are kept on screen and retried on the next edit or save.
 * - `conflict`: the entry changed elsewhere; the person chooses which version to keep.
 * - `deleted`: the entry no longer exists.
 */
export type EditorSaveState =
  'empty' | 'unsaved' | 'saving' | 'saved' | 'error' | 'conflict' | 'deleted';

export interface EditorSnapshot {
  readonly id: JournalEntryId;
  readonly content: JournalEntryContent;
  /** The stored entry, or null before the first save. */
  readonly entry: JournalEntry | null;
  readonly state: EditorSaveState;
  readonly error: string | null;
  /** ISO time of the last successful save in this session. */
  readonly savedAt: string | null;
}

export interface EditorSessionOptions {
  readonly service: JournalService;
  /** The stored entry to edit, or null for a new one. */
  readonly entry: JournalEntry | null;
  /** Id for a new entry; one is generated when omitted. */
  readonly id?: JournalEntryId;
  /** Content for a new entry (date, status). Ignored when `entry` is given. */
  readonly initial?: Partial<JournalEntryContent>;
  readonly autosaveMs?: number;
  readonly setTimer?: (callback: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

const contentOf = (entry: JournalEntry): JournalEntryContent => ({
  entryDate: entry.entryDate,
  title: entry.title,
  body: entry.body,
  status: entry.status,
  isFavorite: entry.isFavorite,
  categoryId: entry.categoryId,
  tagNames: entry.tags.map((tag) => tag.name),
});

const sameContent = (a: JournalEntryContent, b: JournalEntryContent) =>
  a.entryDate === b.entryDate &&
  a.title === b.title &&
  a.body === b.body &&
  a.status === b.status &&
  a.isFavorite === b.isFavorite &&
  a.categoryId === b.categoryId &&
  normalizeTagNames(a.tagNames).join('\n') === normalizeTagNames(b.tagNames).join('\n');

/**
 * One open editor. Keeps the on-screen content, saves it shortly after the
 * person stops typing, and makes sure only one write runs at a time: edits made
 * during a save are saved right after it. A new entry gets its id up front, so
 * a repeated first save cannot create two entries.
 */
export class EditorSession {
  readonly #service: JournalService;
  readonly #autosaveMs: number;
  readonly #setTimer: (callback: () => void, ms: number) => unknown;
  readonly #clearTimer: (handle: unknown) => void;
  readonly #listeners = new Set<() => void>();
  #snapshot: EditorSnapshot;
  #timer: unknown = null;
  #inFlight: Promise<void> | null = null;
  #disposed = false;

  constructor(options: EditorSessionOptions) {
    this.#service = options.service;
    this.#autosaveMs = options.autosaveMs ?? 1000;
    this.#setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.#clearTimer =
      options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    const { entry } = options;
    this.#snapshot = entry
      ? {
          id: entry.id,
          content: contentOf(entry),
          entry,
          state: 'saved',
          error: null,
          savedAt: null,
        }
      : {
          id: options.id ?? createId<'journal-entry'>(),
          content: {
            entryDate: options.initial?.entryDate ?? ('' as JournalEntryContent['entryDate']),
            title: '',
            body: '',
            status: 'draft',
            isFavorite: false,
            categoryId: null,
            tagNames: [],
            ...options.initial,
          },
          entry: null,
          state: 'empty',
          error: null,
          savedAt: null,
        };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  getSnapshot = (): EditorSnapshot => this.#snapshot;

  #set(patch: Partial<EditorSnapshot>) {
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of this.#listeners) listener();
  }

  /** True when the screen shows something that is not stored yet. */
  get hasUnsavedChanges(): boolean {
    const { state } = this.#snapshot;
    return state === 'unsaved' || state === 'saving' || state === 'error' || state === 'conflict';
  }

  #isDirty(): boolean {
    const { content, entry } = this.#snapshot;
    if (!entry) return !isBlankContent(content);
    return !sameContent(content, contentOf(entry));
  }

  #settledState(): EditorSaveState {
    if (this.#isDirty()) return 'unsaved';
    return this.#snapshot.entry ? 'saved' : 'empty';
  }

  /** Applies an edit and schedules an autosave. */
  edit(patch: Partial<JournalEntryContent>): void {
    if (this.#disposed) return;
    const { state } = this.#snapshot;
    if (state === 'deleted') return;
    this.#set({ content: { ...this.#snapshot.content, ...patch } });
    if (state === 'conflict') return;
    if (state !== 'saving') this.#set({ state: this.#settledState(), error: null });
    this.#schedule();
  }

  #schedule() {
    this.#cancelTimer();
    if (!this.#isDirty()) return;
    this.#timer = this.#setTimer(() => {
      this.#timer = null;
      void this.flush();
    }, this.#autosaveMs);
  }

  #cancelTimer() {
    if (this.#timer !== null) {
      this.#clearTimer(this.#timer);
      this.#timer = null;
    }
  }

  /**
   * Saves now and waits until the stored entry matches the screen.
   * Resolves true when nothing is left unsaved.
   */
  async flush(): Promise<boolean> {
    this.#cancelTimer();
    for (;;) {
      if (this.#inFlight) {
        await this.#inFlight;
        continue;
      }
      const { state } = this.#snapshot;
      if (state === 'conflict' || state === 'deleted') return false;
      if (!this.#isDirty()) {
        if (state === 'unsaved' || state === 'error')
          this.#set({ state: this.#settledState(), error: null });
        return true;
      }
      this.#inFlight = this.#saveOnce().finally(() => {
        this.#inFlight = null;
      });
      await this.#inFlight;
      if (this.#snapshot.state === 'error') return false;
    }
  }

  async #saveOnce(): Promise<void> {
    const { id, entry } = this.#snapshot;
    const sent = this.#snapshot.content;
    this.#set({ state: 'saving' });
    const result = entry
      ? await this.#service.update(id, entry.version, sent)
      : await this.#service.create(id, sent);
    if (result.ok) {
      this.#set({ entry: result.value, savedAt: result.value.updatedAt, error: null });
      this.#set({ state: this.#settledState() });
      if (this.#isDirty()) this.#schedule();
      return;
    }
    const { kind, message } = result.error;
    if (kind === 'conflict') this.#set({ state: 'conflict', error: message });
    else if (kind === 'not-found') this.#set({ state: 'deleted', error: message });
    else this.#set({ state: 'error', error: message });
  }

  /** Sets the status (draft or saved entry) and saves. Resolves true once stored. */
  async save(status: JournalEntryStatus): Promise<boolean> {
    if (this.#snapshot.content.status !== status) {
      this.#set({ content: { ...this.#snapshot.content, status } });
      if (this.#snapshot.state === 'empty' || this.#snapshot.state === 'saved') {
        this.#set({ state: this.#settledState() });
      }
    }
    if (this.#snapshot.state === 'empty') return false;
    return this.flush();
  }

  /** Conflict: discard the screen's changes and show the stored version. */
  async keepStored(): Promise<void> {
    const stored = await this.#service.get(this.#snapshot.id);
    if (!stored) {
      this.#set({ state: 'deleted', error: 'This entry no longer exists.' });
      return;
    }
    this.#set({ entry: stored, content: contentOf(stored), state: 'saved', error: null });
  }

  /** Conflict: save the screen's version over the stored one. */
  async keepMine(): Promise<boolean> {
    const stored = await this.#service.get(this.#snapshot.id);
    if (!stored) {
      this.#set({ state: 'deleted', error: 'This entry no longer exists.' });
      return false;
    }
    this.#set({ entry: stored, state: 'unsaved', error: null });
    return this.flush();
  }

  /** Stops autosave. Call flush first to keep pending changes. */
  dispose(): void {
    this.#disposed = true;
    this.#cancelTimer();
    this.#listeners.clear();
  }
}
