import {
  err,
  isBlankContent,
  JOURNAL_BODY_MAX,
  JOURNAL_CATEGORY_MAX,
  JOURNAL_TITLE_MAX,
  ok,
  parseLocalDate,
  type Clock,
  type JournalCategory,
  type JournalEntry,
  type JournalEntryContent,
  type JournalEntryId,
  type JournalTag,
  type LocalDate,
  type Result,
} from '@daybook/core';
import type {
  JournalDayActivity,
  JournalPage,
  JournalQuery,
  JournalRepository,
  JournalStats,
} from '@daybook/repositories';

export type JournalErrorKind = 'invalid' | 'not-found' | 'conflict' | 'failed';

/** A failure the UI can explain. `message` is written for the person using the app. */
export interface JournalError {
  readonly kind: JournalErrorKind;
  readonly message: string;
}

export type JournalResult<T> = Result<T, JournalError>;

const fail = (kind: JournalErrorKind, message: string) => err<JournalError>({ kind, message });

/** Checks content before it reaches the database. */
export const validateContent = (content: JournalEntryContent): JournalError | null => {
  if (!parseLocalDate(content.entryDate))
    return { kind: 'invalid', message: 'Choose a valid date.' };
  if (content.title.length > JOURNAL_TITLE_MAX) {
    return { kind: 'invalid', message: `Keep the title under ${JOURNAL_TITLE_MAX} characters.` };
  }
  if (content.body.length > JOURNAL_BODY_MAX) {
    return {
      kind: 'invalid',
      message: 'This entry is too long to save. Split it into two entries.',
    };
  }
  return null;
};

/**
 * Journal use cases. Every write goes through here: it validates, stamps the
 * time, maps storage failures to messages, and tells listeners that journal
 * data changed so open lists can refresh.
 */
export class JournalService {
  readonly #repository: JournalRepository;
  readonly #clock: Clock;
  readonly #listeners = new Set<() => void>();
  #revision = 0;

  constructor(repository: JournalRepository, clock: Clock) {
    this.#repository = repository;
    this.#clock = clock;
  }

  /** Increments on every successful write. Use it as a dependency to reload data. */
  getRevision = (): number => this.#revision;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Tells open screens to reload, as after a restore replaced the data underneath them. */
  refresh(): void {
    this.#changed();
  }

  #changed() {
    this.#revision += 1;
    for (const listener of this.#listeners) listener();
  }

  #now() {
    return this.#clock.now().toISOString();
  }

  async #write<T>(
    work: () => Promise<Result<T, { kind: string; message: string }>>,
  ): Promise<JournalResult<T>> {
    try {
      const result = await work();
      if (!result.ok) {
        const kind =
          result.error.kind === 'conflict' || result.error.kind === 'not-found'
            ? result.error.kind
            : 'failed';
        return fail(kind, result.error.message);
      }
      this.#changed();
      return ok(result.value);
    } catch {
      return fail('failed', 'Daybook could not save this change. Try again.');
    }
  }

  get(id: JournalEntryId): Promise<JournalEntry | undefined> {
    return this.#repository.get(id);
  }

  search(query: JournalQuery): Promise<JournalPage> {
    return this.#repository.search(query);
  }

  stats(): Promise<JournalStats> {
    return this.#repository.stats();
  }

  activity(from: LocalDate, to: LocalDate): Promise<readonly JournalDayActivity[]> {
    return this.#repository.activity(from, to);
  }

  listTags(): Promise<readonly JournalTag[]> {
    return this.#repository.listTags();
  }

  listCategories(): Promise<readonly JournalCategory[]> {
    return this.#repository.listCategories();
  }

  async createCategory(name: string): Promise<JournalResult<JournalCategory>> {
    const clean = name.replace(/\s+/g, ' ').trim();
    if (!clean) return fail('invalid', 'Give the category a name.');
    if (clean.length > JOURNAL_CATEGORY_MAX) {
      return fail('invalid', `Keep category names under ${JOURNAL_CATEGORY_MAX} characters.`);
    }
    return this.#write(() => this.#repository.createCategory(clean, this.#now()));
  }

  /** Creates the entry under the caller's id. Safe to repeat. Blank content is refused. */
  async create(
    id: JournalEntryId,
    content: JournalEntryContent,
  ): Promise<JournalResult<JournalEntry>> {
    const problem = validateContent(content);
    if (problem) return err(problem);
    if (isBlankContent(content)) return fail('invalid', 'Write something before saving.');
    return this.#write(() => this.#repository.create({ id, ...content }, this.#now()));
  }

  async update(
    id: JournalEntryId,
    expectedVersion: number,
    content: JournalEntryContent,
  ): Promise<JournalResult<JournalEntry>> {
    const problem = validateContent(content);
    if (problem) return err(problem);
    return this.#write(() => this.#repository.update(id, expectedVersion, content, this.#now()));
  }

  setFavorite(id: JournalEntryId, isFavorite: boolean): Promise<JournalResult<JournalEntry>> {
    return this.#write(() => this.#repository.setFavorite(id, isFavorite, this.#now()));
  }

  /** Hides the entry; `restore` brings it back until the next unlock purges it. */
  remove(id: JournalEntryId): Promise<JournalResult<void>> {
    return this.#write(() => this.#repository.remove(id, this.#now()));
  }

  restore(id: JournalEntryId): Promise<JournalResult<JournalEntry>> {
    return this.#write(() => this.#repository.restore(id, this.#now()));
  }

  /** Permanently deletes entries removed before now. Run once per unlock. */
  async purgeRemoved(): Promise<number> {
    const purged = await this.#repository.purgeRemoved(this.#now());
    if (purged > 0) this.#changed();
    return purged;
  }
}
