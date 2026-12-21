import {
  endOfMonth,
  habitDayState,
  habitProblem,
  habitProgress,
  habitStreaks,
  parseLocalDate,
  startOfIsoWeek,
  startOfMonth,
  addDays,
  weekStatus,
  type Clock,
  type CompletionSet,
  type Habit,
  type HabitContent,
  type HabitDayState,
  type HabitId,
  type LocalDate,
} from '@daybook/core';
import type { HabitLog, HabitRepository } from '@daybook/repositories';
import { invalid, ModuleService, type ServiceResult } from '../service-base';

export interface HabitStreak {
  readonly current: number;
  readonly longest: number;
  readonly unit: 'occurrences' | 'weeks';
}

export interface HabitRate {
  readonly due: number;
  readonly completed: number;
  /** Basis points, or null when nothing was due. */
  readonly rate: number | null;
  readonly unit: 'occurrences' | 'weeks';
}

/** Everything a habit screen shows, computed from the full history on the device's day. */
export interface HabitSummary {
  readonly habit: Habit;
  readonly done: CompletionSet;
  readonly today: HabitDayState;
  readonly streak: HabitStreak;
  readonly week: HabitRate;
  readonly month: HabitRate;
  /** Per-week habits: this week's target and count. */
  readonly weekStatus: { readonly target: number; readonly done: number } | null;
}

const completionSets = (logs: readonly HabitLog[]) => {
  const byHabit = new Map<HabitId, Set<LocalDate>>();
  for (const log of logs) {
    const set = byHabit.get(log.habitId) ?? new Set<LocalDate>();
    set.add(log.date);
    byHabit.set(log.habitId, set);
  }
  return byHabit;
};

/**
 * Habit use cases. A completion belongs to a local calendar day: the day on
 * the device when it was ticked, or the earlier day it was ticked for. Days
 * after today cannot be ticked, nor days before the habit's start, so a
 * streak never counts a day that had not happened yet. Archived habits keep
 * their history and are read-only until they are brought back.
 */
export class HabitService extends ModuleService {
  readonly #repository: HabitRepository;

  constructor(repository: HabitRepository, clock: Clock) {
    super(clock);
    this.#repository = repository;
  }

  list(archived = false): Promise<readonly Habit[]> {
    return this.#repository.list(archived);
  }

  get(id: HabitId): Promise<Habit | undefined> {
    return this.#repository.get(id);
  }

  logs(from: LocalDate, to: LocalDate, ids?: readonly HabitId[]): Promise<readonly HabitLog[]> {
    return this.#repository.logs(from, to, ids);
  }

  /** Summaries of habits in use (or archived ones), on today's date. */
  async summaries(archived = false): Promise<readonly HabitSummary[]> {
    const habits = await this.#repository.list(archived);
    return this.#summarize(habits);
  }

  async summary(id: HabitId): Promise<HabitSummary | undefined> {
    const habit = await this.#repository.get(id);
    return habit && (await this.#summarize([habit]))[0];
  }

  async #summarize(habits: readonly Habit[]): Promise<HabitSummary[]> {
    if (habits.length === 0) return [];
    const today = this.today();
    const earliest = habits.reduce((min, h) => (h.startDate < min ? h.startDate : min), today);
    const sets = completionSets(
      await this.#repository.logs(
        earliest,
        today,
        habits.map((h) => h.id),
      ),
    );
    const weekStart = startOfIsoWeek(today);
    return habits.map((habit) => {
      const done: CompletionSet = sets.get(habit.id) ?? new Set();
      return {
        habit,
        done,
        today: habitDayState(habit, done, today, today),
        streak: habitStreaks(habit, done, today),
        week: habitProgress(habit, done, weekStart, addDays(weekStart, 6), today),
        month: habitProgress(habit, done, startOfMonth(today), endOfMonth(today), today),
        weekStatus: habit.schedule.kind === 'per-week' ? weekStatus(habit, done, today) : null,
      };
    });
  }

  async create(id: HabitId, content: HabitContent): Promise<ServiceResult<Habit>> {
    const problem = habitProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.create({ id, ...content }, this.now()));
  }

  async update(
    id: HabitId,
    expectedVersion: number,
    content: HabitContent,
  ): Promise<ServiceResult<Habit>> {
    const problem = habitProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.update(id, expectedVersion, content, this.now()));
  }

  setArchived(id: HabitId, archived: boolean): Promise<ServiceResult<Habit>> {
    return this.write(() => this.#repository.setArchived(id, archived, this.now()));
  }

  /** Ticks or unticks a day, from the start date up to today. */
  async setDone(id: HabitId, date: LocalDate, done: boolean): Promise<ServiceResult<void>> {
    if (!parseLocalDate(date)) return invalid('Choose a valid day.');
    if (date > this.today()) return invalid('You can only tick today or an earlier day.');
    const habit = await this.#repository.get(id);
    if (!habit)
      return { ok: false, error: { kind: 'not-found', message: 'This habit no longer exists.' } };
    if (habit.archivedAt) return invalid('Bring this habit back before ticking it.');
    if (date < habit.startDate) return invalid('This day is before the habit started.');
    return this.write(() => this.#repository.setDone(id, date, done, this.now()));
  }

  remove(id: HabitId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.remove(id, this.now()));
  }

  restore(id: HabitId): Promise<ServiceResult<Habit>> {
    return this.write(() => this.#repository.restore(id, this.now()));
  }

  async purgeRemoved(): Promise<number> {
    const purged = await this.#repository.purgeRemoved(this.now());
    if (purged > 0) this.changed();
    return purged;
  }
}
