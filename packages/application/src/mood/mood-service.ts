import {
  createId,
  isMoodLevel,
  MOOD_NOTE_MAX,
  parseLocalDate,
  summarizeMoods,
  type Clock,
  type LocalDate,
  type MoodEntry,
  type MoodEntryId,
  type MoodLevel,
  type MoodObservation,
  type MoodObservationId,
  type MoodSummary,
} from '@daybook/core';
import type { MoodRepository } from '@daybook/repositories';
import { invalid, ModuleService, type ServiceResult } from '../service-base';

/**
 * Mood use cases.
 *
 * Policy: a day has one primary mood. Logging a mood for a day that already
 * has one changes it (the screen sends the version it showed, so a change
 * made elsewhere is a conflict, not lost). Anything else worth noting during
 * the day is an observation under the primary mood: a time, an optional mood
 * and a note. Summaries and trends use primary moods only, so each day counts
 * once. Days are local calendar days, and a mood cannot be logged for a day
 * that has not come yet.
 */
export class MoodService extends ModuleService {
  readonly #repository: MoodRepository;

  constructor(repository: MoodRepository, clock: Clock) {
    super(clock);
    this.#repository = repository;
  }

  forDay(date: LocalDate): Promise<MoodEntry | undefined> {
    return this.#repository.forDay(date);
  }

  range(from: LocalDate, to: LocalDate): Promise<readonly MoodEntry[]> {
    return this.#repository.range(from, to);
  }

  history(options: { before?: LocalDate; limit?: number } = {}): Promise<readonly MoodEntry[]> {
    return this.#repository.history(options);
  }

  async summary(from: LocalDate, to: LocalDate): Promise<MoodSummary> {
    return summarizeMoods(await this.#repository.range(from, to));
  }

  observations(entryId: MoodEntryId): Promise<readonly MoodObservation[]> {
    return this.#repository.observations(entryId);
  }

  /** Sets the day's primary mood. `expectedVersion` is the version shown, or null for none. */
  async log(
    date: LocalDate,
    mood: MoodLevel,
    note: string,
    expectedVersion: number | null,
  ): Promise<ServiceResult<MoodEntry>> {
    if (!parseLocalDate(date)) return invalid('Choose a valid day.');
    if (date > this.today()) return invalid('You can log a mood for today or an earlier day.');
    if (!isMoodLevel(mood)) return invalid('Choose a mood.');
    if (note.length > MOOD_NOTE_MAX) return invalid('This note is too long to save.');
    return this.write(() =>
      this.#repository.save(
        {
          id: createId<'mood-entry'>() as MoodEntryId,
          date,
          mood,
          note: note.trim(),
          expectedVersion,
        },
        this.now(),
      ),
    );
  }

  remove(id: MoodEntryId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.remove(id, this.now()));
  }

  restore(id: MoodEntryId): Promise<ServiceResult<MoodEntry>> {
    return this.write(() => this.#repository.restore(id, this.now()));
  }

  async addObservation(
    entryId: MoodEntryId,
    mood: MoodLevel | null,
    note: string,
  ): Promise<ServiceResult<MoodObservation>> {
    if (mood !== null && !isMoodLevel(mood)) return invalid('Choose a mood.');
    if (!note.trim() && mood === null) return invalid('Write a note or choose a mood.');
    if (note.length > MOOD_NOTE_MAX) return invalid('This note is too long to save.');
    const now = this.now();
    return this.write(() =>
      this.#repository.addObservation(
        {
          id: createId<'mood-observation'>() as MoodObservationId,
          entryId,
          observedAt: now,
          mood,
          note: note.trim(),
        },
        now,
      ),
    );
  }

  removeObservation(id: MoodObservationId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.removeObservation(id));
  }

  async purgeRemoved(): Promise<number> {
    const purged = await this.#repository.purgeRemoved(this.now());
    if (purged > 0) this.changed();
    return purged;
  }
}
