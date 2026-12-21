import {
  addDays,
  compareEvents,
  eventOnDay,
  eventSpanOnDay,
  occurrencesBetween,
  type CalendarEvent,
  type GroceryListSummary,
  type LocalDate,
  type MoodEntry,
  type Task,
  type TaskCompletion,
} from '@daybook/core';
import type { GoalDetail, HabitLog, UpcomingMilestone } from '@daybook/repositories';

export type CalendarView = 'month' | 'week' | 'day';

export interface TaskMark {
  readonly task: Task;
  /** True for a later occurrence of a repeating task, worked out from its schedule. */
  readonly projected: boolean;
}

const push = <T>(map: Map<LocalDate, T[]>, date: LocalDate, value: T) => {
  const list = map.get(date);
  if (list) list.push(value);
  else map.set(date, [value]);
};

export interface CalendarSources {
  readonly events: readonly CalendarEvent[];
  readonly tasks: readonly Task[];
  readonly completions: readonly TaskCompletion[];
  readonly lists: readonly GroceryListSummary[];
  readonly moods: readonly MoodEntry[];
  readonly habitLogs: readonly HabitLog[];
  readonly goals: readonly GoalDetail[];
}

/**
 * Where each module's records fall in a range of days. The calendar keeps no
 * copies: everything here is read from its own module when the range is
 * shown. Later occurrences of a repeating task are computed, not stored.
 */
export function placeRecords(from: LocalDate, to: LocalDate, sources: CalendarSources) {
  const due = new Map<LocalDate, TaskMark[]>();
  const done = new Map<LocalDate, TaskCompletion[]>();
  const shopping = new Map<LocalDate, GroceryListSummary[]>();
  const events = new Map<LocalDate, CalendarEvent[]>();
  const milestones = new Map<LocalDate, UpcomingMilestone[]>();
  const habitsDone = new Map<LocalDate, number>();
  const moods = new Map(sources.moods.map((entry) => [entry.date, entry]));

  for (const task of sources.tasks) {
    if (!task.dueDate) continue;
    if (task.repeat && task.repeatAnchor) {
      const rule = { ...task.repeat, anchor: task.repeatAnchor };
      for (const date of occurrencesBetween(rule, task.dueDate, from, to)) {
        push(due, date, { task, projected: date !== task.dueDate });
      }
    } else if (task.dueDate >= from && task.dueDate <= to) {
      push(due, task.dueDate, { task, projected: false });
    }
  }
  for (const completion of sources.completions) push(done, completion.completedOn, completion);
  for (const list of sources.lists) if (list.plannedFor) push(shopping, list.plannedFor, list);
  for (const event of [...sources.events].sort(compareEvents)) {
    for (
      let date = event.startDate < from ? from : event.startDate;
      date <= to && eventOnDay(event, date);
      date = addDays(date, 1)
    ) {
      push(events, date, event);
    }
  }
  for (const { goal, milestones: list } of sources.goals) {
    for (const milestone of list) {
      if (milestone.dueDate && milestone.dueDate >= from && milestone.dueDate <= to) {
        push(milestones, milestone.dueDate, { milestone, goalTitle: goal.title });
      }
    }
  }
  for (const log of sources.habitLogs)
    habitsDone.set(log.date, (habitsDone.get(log.date) ?? 0) + 1);
  return { due, done, shopping, events, milestones, habitsDone, moods };
}

export type PlacedRecords = ReturnType<typeof placeRecords>;

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const hourFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

/** A wall-clock time ("14:30") in the device's own format ("2:30 PM"). */
export const formatTime = (time: string) =>
  timeFormat.format(new Date(2024, 0, 1, Number(time.slice(0, 2)), Number(time.slice(3, 5))));

export const formatHour = (hour: number) => hourFormat.format(new Date(2024, 0, 1, hour));

/** "09:30 – 10:15", "All day", or "Until 02:00" for the later day of an overnight event. */
export const eventTimeText = (event: CalendarEvent, date: LocalDate) => {
  if (event.allDay) return 'All day';
  if (event.startDate === date && event.endDate === date) {
    return `${formatTime(event.startTime!)} – ${formatTime(event.endTime!)}`;
  }
  if (event.startDate === date) return `From ${formatTime(event.startTime!)}`;
  if (event.endDate === date) return `Until ${formatTime(event.endTime!)}`;
  return 'All day';
};

export interface PlacedSpan {
  readonly event: CalendarEvent;
  readonly start: number;
  readonly end: number;
  readonly lane: number;
  readonly lanes: number;
}

/**
 * Lays out a day's timed events side by side where they overlap: each event
 * takes the first free lane, and every event in a cluster of overlaps shares
 * that cluster's lane count, so widths line up.
 */
export function layoutDay(events: readonly CalendarEvent[], date: LocalDate): PlacedSpan[] {
  const spans = events
    .map((event) => ({ event, span: eventSpanOnDay(event, date) }))
    .filter(
      (item): item is { event: CalendarEvent; span: { start: number; end: number } } =>
        item.span !== null,
    )
    .map(({ event, span }) => ({
      event,
      start: span.start,
      end: Math.max(span.end, span.start + 15),
    }))
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const placed: PlacedSpan[] = [];
  let cluster: { event: CalendarEvent; start: number; end: number; lane: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((item) => item.lane + 1));
    for (const item of cluster) placed.push({ ...item, lanes });
    cluster = [];
  };
  for (const span of spans) {
    if (span.start >= clusterEnd && cluster.length) flush();
    const laneEnds: number[] = [];
    for (const item of cluster) laneEnds[item.lane] = Math.max(laneEnds[item.lane] ?? 0, item.end);
    let lane = 0;
    while (laneEnds[lane] !== undefined && laneEnds[lane]! > span.start) lane += 1;
    cluster.push({ ...span, lane });
    clusterEnd = Math.max(clusterEnd, span.end);
  }
  if (cluster.length) flush();
  return placed;
}
