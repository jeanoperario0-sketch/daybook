import type { EntityId } from './id';
import type { LocalDate } from './local-date';

export type MoodEntryId = EntityId<'mood-entry'>;
export type MoodObservationId = EntityId<'mood-observation'>;

/** A mood from 1 (lowest) to 5 (highest). The scale is ordinal: labels, not amounts. */
export type MoodLevel = 1 | 2 | 3 | 4 | 5;
export const MOOD_LEVELS: readonly MoodLevel[] = [1, 2, 3, 4, 5];
export const MOOD_LABELS: Record<MoodLevel, string> = {
  1: 'Very low',
  2: 'Low',
  3: 'Okay',
  4: 'Good',
  5: 'Great',
};
export const MOOD_NOTE_MAX = 2_000;

export const isMoodLevel = (value: unknown): value is MoodLevel =>
  typeof value === 'number' && MOOD_LEVELS.includes(value as MoodLevel);

/**
 * The day's mood. Policy: each day has at most one, its primary mood. Logging
 * again on the same day edits it, and history keeps the latest value with the
 * time it changed. Anything else noticed that day is an observation: a
 * timestamped note, with an optional mood of its own, that never replaces
 * the primary mood and is not part of summaries.
 */
export interface MoodEntry {
  readonly id: MoodEntryId;
  readonly date: LocalDate;
  readonly mood: MoodLevel;
  readonly note: string;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MoodObservation {
  readonly id: MoodObservationId;
  readonly entryId: MoodEntryId;
  readonly observedAt: string;
  readonly mood: MoodLevel | null;
  readonly note: string;
}

export interface MoodSummary {
  /** Days with a mood in the period. */
  readonly days: number;
  /** Mean of the primary moods, or null with none. */
  readonly average: number | null;
  /** Days at each level, 1 to 5. */
  readonly counts: Record<MoodLevel, number>;
  readonly highest: MoodLevel | null;
  readonly lowest: MoodLevel | null;
}

/** Summary of primary moods. Days without a mood are left out, never counted as low. */
export const summarizeMoods = (entries: readonly Pick<MoodEntry, 'mood'>[]): MoodSummary => {
  const counts: Record<MoodLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  for (const entry of entries) {
    counts[entry.mood] += 1;
    total += entry.mood;
  }
  const levels = entries.map((entry) => entry.mood);
  return {
    days: entries.length,
    average: entries.length ? Math.round((total / entries.length) * 10) / 10 : null,
    counts,
    highest: levels.length ? (Math.max(...levels) as MoodLevel) : null,
    lowest: levels.length ? (Math.min(...levels) as MoodLevel) : null,
  };
};

/** The label nearest to an average, for words beside the number. */
export const moodLabelFor = (average: number): string =>
  MOOD_LABELS[Math.min(5, Math.max(1, Math.round(average))) as MoodLevel];
