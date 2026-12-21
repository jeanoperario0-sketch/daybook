import type {
  CalendarEvent,
  CalendarEventContent,
  CalendarEventId,
  Goal,
  GoalContent,
  GoalId,
  GoalMilestone,
  GoalMilestoneId,
  GoalUpdate,
  GoalUpdateId,
  Habit,
  HabitContent,
  HabitId,
  LocalDate,
  MoodEntry,
  MoodEntryId,
  MoodLevel,
  MoodObservation,
  MoodObservationId,
  Result,
} from '@daybook/core';
import type { RepositoryError } from './repository';

type Write<T> = Promise<Result<T, RepositoryError>>;

// Mood ------------------------------------------------------------------------

export interface MoodSave {
  /** Id for a new entry; ignored when the day already has one. */
  readonly id: MoodEntryId;
  readonly date: LocalDate;
  readonly mood: MoodLevel;
  readonly note: string;
  /**
   * The version of the day's entry the change is based on, or null when the
   * person saw no entry for the day. A mismatch is a conflict, so a mood
   * logged elsewhere is never overwritten silently.
   */
  readonly expectedVersion: number | null;
}

export interface MoodObservationCreate {
  readonly id: MoodObservationId;
  readonly entryId: MoodEntryId;
  readonly observedAt: string;
  readonly mood: MoodLevel | null;
  readonly note: string;
}

/** One primary mood per day, with observations under it. */
export interface MoodRepository {
  forDay(date: LocalDate): Promise<MoodEntry | undefined>;
  /** Primary moods from `from` to `to`, oldest first. */
  range(from: LocalDate, to: LocalDate): Promise<readonly MoodEntry[]>;
  /** Newest first, before `before` when given. */
  history(options: { before?: LocalDate; limit?: number }): Promise<readonly MoodEntry[]>;
  /** Creates the day's mood or changes it. */
  save(entry: MoodSave, now: string): Write<MoodEntry>;
  remove(id: MoodEntryId, now: string): Write<void>;
  /** Conflict when the day has a mood again since it was removed. */
  restore(id: MoodEntryId, now: string): Write<MoodEntry>;
  observations(entryId: MoodEntryId): Promise<readonly MoodObservation[]>;
  addObservation(observation: MoodObservationCreate, now: string): Write<MoodObservation>;
  removeObservation(id: MoodObservationId): Write<void>;
  purgeRemoved(before: string): Promise<number>;
}

// Habits ----------------------------------------------------------------------

export interface HabitCreate extends HabitContent {
  readonly id: HabitId;
}

export interface HabitLog {
  readonly habitId: HabitId;
  readonly date: LocalDate;
}

export interface HabitRepository {
  /** Habits in use (or archived ones), in their order. */
  list(archived: boolean): Promise<readonly Habit[]>;
  get(id: HabitId): Promise<Habit | undefined>;
  /** Idempotent on the id. */
  create(habit: HabitCreate, now: string): Write<Habit>;
  update(id: HabitId, expectedVersion: number, content: HabitContent, now: string): Write<Habit>;
  setArchived(id: HabitId, archived: boolean, now: string): Write<Habit>;
  remove(id: HabitId, now: string): Write<void>;
  restore(id: HabitId, now: string): Write<Habit>;
  purgeRemoved(before: string): Promise<number>;
  /** Completions of the given habits (all when omitted) from `from` to `to`. */
  logs(from: LocalDate, to: LocalDate, habitIds?: readonly HabitId[]): Promise<readonly HabitLog[]>;
  /** Marks or unmarks one day. Repeating either is harmless. */
  setDone(habitId: HabitId, date: LocalDate, done: boolean, now: string): Write<void>;
}

// Goals -----------------------------------------------------------------------

export interface GoalCreate extends GoalContent {
  readonly id: GoalId;
}

export interface GoalDetail {
  readonly goal: Goal;
  readonly milestones: readonly GoalMilestone[];
}

export interface MilestoneContent {
  readonly title: string;
  readonly dueDate: LocalDate | null;
}

export interface UpcomingMilestone {
  readonly milestone: GoalMilestone;
  readonly goalTitle: string;
}

export interface GoalRepository {
  /** Goals with their milestones, in use or archived. */
  list(archived: boolean): Promise<readonly GoalDetail[]>;
  get(id: GoalId): Promise<GoalDetail | undefined>;
  create(goal: GoalCreate, now: string): Write<Goal>;
  /** Keeps recorded values; a goal that stops being measurable keeps them as history. */
  update(id: GoalId, expectedVersion: number, content: GoalContent, now: string): Write<Goal>;
  setCompleted(id: GoalId, completed: boolean, now: string): Write<Goal>;
  setArchived(id: GoalId, archived: boolean, now: string): Write<Goal>;
  remove(id: GoalId, now: string): Write<void>;
  restore(id: GoalId, now: string): Write<Goal>;
  purgeRemoved(before: string): Promise<number>;

  /** Recorded values, newest first. */
  updates(goalId: GoalId): Promise<readonly GoalUpdate[]>;
  /** Records a value; the goal's current value becomes the latest by date. */
  recordValue(
    goalId: GoalId,
    update: { id: GoalUpdateId; date: LocalDate; valueMilli: number; note: string },
    now: string,
  ): Write<Goal>;
  removeValue(id: GoalUpdateId, now: string): Write<Goal>;

  addMilestone(
    goalId: GoalId,
    id: GoalMilestoneId,
    content: MilestoneContent,
    now: string,
  ): Write<GoalMilestone>;
  updateMilestone(
    id: GoalMilestoneId,
    content: MilestoneContent,
    now: string,
  ): Write<GoalMilestone>;
  setMilestoneDone(id: GoalMilestoneId, done: boolean, now: string): Write<GoalMilestone>;
  removeMilestone(id: GoalMilestoneId): Write<void>;
  /** Open milestones of goals in use with a due date in the range, soonest first. */
  upcomingMilestones(
    from: LocalDate,
    to: LocalDate,
    limit?: number,
  ): Promise<readonly UpcomingMilestone[]>;
}

// Calendar events ---------------------------------------------------------------

export interface CalendarEventCreate extends CalendarEventContent {
  readonly id: CalendarEventId;
}

export interface EventRepository {
  /** Events with any part from `from` to `to`, in start order. */
  range(from: LocalDate, to: LocalDate): Promise<readonly CalendarEvent[]>;
  get(id: CalendarEventId): Promise<CalendarEvent | undefined>;
  create(event: CalendarEventCreate, now: string): Write<CalendarEvent>;
  update(
    id: CalendarEventId,
    expectedVersion: number,
    content: CalendarEventContent,
    now: string,
  ): Write<CalendarEvent>;
  remove(id: CalendarEventId, now: string): Write<void>;
  restore(id: CalendarEventId, now: string): Write<CalendarEvent>;
  purgeRemoved(before: string): Promise<number>;
}
