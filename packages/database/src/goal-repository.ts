import {
  ok,
  type Goal,
  type GoalContent,
  type GoalId,
  type GoalMilestone,
  type GoalMilestoneId,
  type GoalStatus,
  type GoalUpdate,
  type GoalUpdateId,
  type LocalDate,
  type Result,
} from '@daybook/core';
import type {
  GoalDetail,
  GoalRepository,
  RepositoryError,
  UpcomingMilestone,
} from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { clampLimit, failure, placeholders } from './sql-helpers';

interface GoalRow {
  [column: string]: SqlValue;
  id: string;
  title: string;
  description: string;
  kind: string;
  start_date: string;
  target_date: string | null;
  unit: string | null;
  start_milli: number | null;
  target_milli: number | null;
  current_milli: number | null;
  status: string;
  completed_at: string | null;
  archived_at: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MilestoneRow {
  [column: string]: SqlValue;
  id: string;
  goal_id: string;
  title: string;
  due_date: string | null;
  completed_at: string | null;
  sort_order: number;
}

interface UpdateRow {
  [column: string]: SqlValue;
  id: string;
  goal_id: string;
  recorded_on: string;
  value_milli: number;
  note: string;
  created_at: string;
}

const GOAL_COLUMNS = `id, title, description, kind, start_date, target_date, unit, start_milli,
  target_milli, current_milli, status, completed_at, archived_at, version, deleted_at,
  created_at, updated_at`;
const MILESTONE_COLUMNS = 'id, goal_id, title, due_date, completed_at, sort_order';
const UPDATE_COLUMNS = 'id, goal_id, recorded_on, value_milli, note, created_at';

const toGoal = (row: GoalRow): Goal => ({
  id: row.id as GoalId,
  title: row.title,
  description: row.description,
  kind: row.kind === 'measurable' ? 'measurable' : 'milestones',
  startDate: row.start_date as LocalDate,
  targetDate: row.target_date as LocalDate | null,
  measure:
    row.kind === 'measurable'
      ? { unit: row.unit ?? '', startMilli: row.start_milli!, targetMilli: row.target_milli! }
      : null,
  currentMilli: row.current_milli,
  status: row.status as GoalStatus,
  completedAt: row.completed_at,
  archivedAt: row.archived_at,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toMilestone = (row: MilestoneRow): GoalMilestone => ({
  id: row.id as GoalMilestoneId,
  goalId: row.goal_id as GoalId,
  title: row.title,
  dueDate: row.due_date as LocalDate | null,
  completedAt: row.completed_at,
  sortOrder: row.sort_order,
});

const toUpdate = (row: UpdateRow): GoalUpdate => ({
  id: row.id as GoalUpdateId,
  goalId: row.goal_id as GoalId,
  date: row.recorded_on as LocalDate,
  valueMilli: row.value_milli,
  note: row.note,
  createdAt: row.created_at,
});

const contentValues = (goal: GoalContent): SqlValue[] => [
  goal.title.trim(),
  goal.description,
  goal.kind,
  goal.startDate,
  goal.targetDate,
  goal.measure ? goal.measure.unit.trim() : null,
  goal.measure ? goal.measure.startMilli : null,
  goal.measure ? goal.measure.targetMilli : null,
];

const readGoal = async (db: SqlExecutor, id: string) =>
  (await db.query<GoalRow>(`SELECT ${GOAL_COLUMNS} FROM goals WHERE id = ?`, [id]))[0];

const liveGoal = async (db: SqlExecutor, id: string) => {
  const row = await readGoal(db, id);
  return row && row.deleted_at === null ? row : undefined;
};

const readMilestone = async (db: SqlExecutor, id: string) =>
  (
    await db.query<MilestoneRow>(
      `SELECT m.id, m.goal_id, m.title, m.due_date, m.completed_at, m.sort_order
         FROM goal_milestones m JOIN goals g ON g.id = m.goal_id
        WHERE m.id = ? AND g.deleted_at IS NULL`,
      [id],
    )
  )[0];

const milestonesOf = async (db: SqlExecutor, goalIds: readonly string[]) => {
  if (goalIds.length === 0) return new Map<string, GoalMilestone[]>();
  const rows = await db.query<MilestoneRow>(
    `SELECT ${MILESTONE_COLUMNS} FROM goal_milestones
      WHERE goal_id IN (${placeholders(goalIds.length)}) ORDER BY sort_order, created_at`,
    [...goalIds],
  );
  const byGoal = new Map<string, GoalMilestone[]>();
  for (const row of rows) {
    const list = byGoal.get(row.goal_id) ?? [];
    list.push(toMilestone(row));
    byGoal.set(row.goal_id, list);
  }
  return byGoal;
};

/** The latest recorded value by date (then by time recorded), or null with none. */
const refreshCurrent = async (db: SqlExecutor, goalId: string, now: string) => {
  await db.execute(
    `UPDATE goals SET current_milli = (
        SELECT value_milli FROM goal_updates WHERE goal_id = ?
         ORDER BY recorded_on DESC, created_at DESC, id DESC LIMIT 1),
       version = version + 1, updated_at = ?
     WHERE id = ?`,
    [goalId, now, goalId],
  );
};

const gone = () => failure('not-found', 'This goal no longer exists.');
const milestoneGone = () => failure('not-found', 'This milestone no longer exists.');

/** Goals, their milestones and recorded values on the encrypted database. */
export const createGoalRepository = (connection: () => DatabaseConnection): GoalRepository => {
  const detail = async (db: SqlExecutor, row: GoalRow): Promise<GoalDetail> => ({
    goal: toGoal(row),
    milestones: (await milestonesOf(db, [row.id])).get(row.id) ?? [],
  });

  return {
    list: async (archived) => {
      const db = connection();
      const rows = await db.query<GoalRow>(
        `SELECT ${GOAL_COLUMNS} FROM goals
          WHERE deleted_at IS NULL AND (archived_at IS NOT NULL) = ?
          ORDER BY status = 'completed', target_date IS NULL, target_date, created_at`,
        [archived ? 1 : 0],
      );
      const milestones = await milestonesOf(
        db,
        rows.map((row) => row.id),
      );
      return rows.map((row) => ({ goal: toGoal(row), milestones: milestones.get(row.id) ?? [] }));
    },

    get: async (id) => {
      const db = connection();
      const row = await liveGoal(db, id);
      return row && detail(db, row);
    },

    create: (goal, now) =>
      connection().transaction(async (tx): Promise<Result<Goal, RepositoryError>> => {
        const existing = await readGoal(tx, goal.id);
        if (existing) return existing.deleted_at === null ? ok(toGoal(existing)) : gone();
        await tx.execute(
          `INSERT INTO goals (id, title, description, kind, start_date, target_date, unit,
             start_milli, target_milli, status, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`,
          [goal.id, ...contentValues(goal), now, now],
        );
        return ok(toGoal((await readGoal(tx, goal.id))!));
      }),

    update: (id, expectedVersion, content, now) =>
      connection().transaction(async (tx): Promise<Result<Goal, RepositoryError>> => {
        const row = await liveGoal(tx, id);
        if (!row) return gone();
        if (row.version !== expectedVersion) {
          return failure('conflict', 'This goal was changed elsewhere after you opened it.');
        }
        const measurable = content.kind === 'measurable';
        await tx.execute(
          `UPDATE goals SET title = ?, description = ?, kind = ?, start_date = ?, target_date = ?,
                  unit = ?, start_milli = ?, target_milli = ?,
                  current_milli = CASE WHEN ? THEN current_milli END,
                  version = version + 1, updated_at = ?
            WHERE id = ?`,
          [...contentValues(content), measurable ? 1 : 0, now, id],
        );
        if (measurable && row.kind !== 'measurable') await refreshCurrent(tx, id, now);
        return ok(toGoal((await readGoal(tx, id))!));
      }),

    setCompleted: (id, completed, now) =>
      connection().transaction(async (tx): Promise<Result<Goal, RepositoryError>> => {
        const { changes } = await tx.execute(
          `UPDATE goals
              SET status = CASE WHEN ? THEN 'completed' ELSE 'active' END,
                  completed_at = CASE WHEN ? THEN coalesce(completed_at, ?) END,
                  version = version + 1, updated_at = ?
            WHERE id = ? AND deleted_at IS NULL`,
          [completed ? 1 : 0, completed ? 1 : 0, now, now, id],
        );
        return changes === 0 ? gone() : ok(toGoal((await readGoal(tx, id))!));
      }),

    setArchived: (id, archived, now) =>
      connection().transaction(async (tx): Promise<Result<Goal, RepositoryError>> => {
        const { changes } = await tx.execute(
          `UPDATE goals
              SET archived_at = CASE WHEN ? THEN coalesce(archived_at, ?) END,
                  version = version + 1, updated_at = ?
            WHERE id = ? AND deleted_at IS NULL`,
          [archived ? 1 : 0, now, now, id],
        );
        return changes === 0 ? gone() : ok(toGoal((await readGoal(tx, id))!));
      }),

    remove: (id, now) =>
      connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
        const { changes } = await tx.execute(
          `UPDATE goals SET deleted_at = ?, version = version + 1, updated_at = ?
            WHERE id = ? AND deleted_at IS NULL`,
          [now, now, id],
        );
        return changes === 0 ? gone() : ok(undefined);
      }),

    restore: (id, now) =>
      connection().transaction(async (tx): Promise<Result<Goal, RepositoryError>> => {
        const { changes } = await tx.execute(
          `UPDATE goals SET deleted_at = NULL, version = version + 1, updated_at = ?
            WHERE id = ? AND deleted_at IS NOT NULL`,
          [now, id],
        );
        return changes === 0 ? gone() : ok(toGoal((await readGoal(tx, id))!));
      }),

    purgeRemoved: (before) =>
      connection().transaction(async (tx) => {
        // Milestones and recorded values go with the goal (ON DELETE CASCADE).
        const { changes } = await tx.execute(
          'DELETE FROM goals WHERE deleted_at IS NOT NULL AND deleted_at < ?',
          [before],
        );
        return changes;
      }),

    updates: async (goalId) =>
      (
        await connection().query<UpdateRow>(
          `SELECT ${UPDATE_COLUMNS} FROM goal_updates WHERE goal_id = ?
            ORDER BY recorded_on DESC, created_at DESC, id DESC`,
          [goalId],
        )
      ).map(toUpdate),

    recordValue: (goalId, update, now) =>
      connection().transaction(async (tx): Promise<Result<Goal, RepositoryError>> => {
        const row = await liveGoal(tx, goalId);
        if (!row) return gone();
        if (row.kind !== 'measurable') {
          return failure('conflict', 'Only a measurable goal records values.');
        }
        await tx.execute(
          `INSERT INTO goal_updates (id, goal_id, recorded_on, value_milli, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
          [update.id, goalId, update.date, update.valueMilli, update.note.trim(), now],
        );
        await refreshCurrent(tx, goalId, now);
        return ok(toGoal((await readGoal(tx, goalId))!));
      }),

    removeValue: (id, now) =>
      connection().transaction(async (tx): Promise<Result<Goal, RepositoryError>> => {
        const [row] = await tx.query<{ goal_id: string }>(
          `SELECT u.goal_id FROM goal_updates u JOIN goals g ON g.id = u.goal_id
            WHERE u.id = ? AND g.deleted_at IS NULL`,
          [id],
        );
        if (!row) return failure('not-found', 'This value was already removed.');
        await tx.execute('DELETE FROM goal_updates WHERE id = ?', [id]);
        await refreshCurrent(tx, row.goal_id, now);
        return ok(toGoal((await readGoal(tx, row.goal_id))!));
      }),

    addMilestone: (goalId, id, content, now) =>
      connection().transaction(async (tx): Promise<Result<GoalMilestone, RepositoryError>> => {
        if (!(await liveGoal(tx, goalId))) return gone();
        await tx.execute(
          `INSERT INTO goal_milestones (id, goal_id, title, due_date, sort_order, created_at,
             updated_at)
           VALUES (?, ?, ?, ?,
             (SELECT coalesce(max(sort_order), 0) + 1 FROM goal_milestones WHERE goal_id = ?), ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          [id, goalId, content.title.trim(), content.dueDate, goalId, now, now],
        );
        const milestone = await readMilestone(tx, id);
        return milestone ? ok(toMilestone(milestone)) : milestoneGone();
      }),

    updateMilestone: (id, content, now) =>
      connection().transaction(async (tx): Promise<Result<GoalMilestone, RepositoryError>> => {
        if (!(await readMilestone(tx, id))) return milestoneGone();
        await tx.execute(
          'UPDATE goal_milestones SET title = ?, due_date = ?, updated_at = ? WHERE id = ?',
          [content.title.trim(), content.dueDate, now, id],
        );
        return ok(toMilestone((await readMilestone(tx, id))!));
      }),

    setMilestoneDone: (id, done, now) =>
      connection().transaction(async (tx): Promise<Result<GoalMilestone, RepositoryError>> => {
        if (!(await readMilestone(tx, id))) return milestoneGone();
        await tx.execute(
          `UPDATE goal_milestones
              SET completed_at = CASE WHEN ? THEN coalesce(completed_at, ?) END, updated_at = ?
            WHERE id = ?`,
          [done ? 1 : 0, now, now, id],
        );
        return ok(toMilestone((await readMilestone(tx, id))!));
      }),

    removeMilestone: (id) =>
      connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
        if (!(await readMilestone(tx, id))) return milestoneGone();
        await tx.execute('DELETE FROM goal_milestones WHERE id = ?', [id]);
        return ok(undefined);
      }),

    upcomingMilestones: async (from, to, limit) =>
      (
        await connection().query<MilestoneRow & { goal_title: string }>(
          `SELECT m.id, m.goal_id, m.title, m.due_date, m.completed_at, m.sort_order,
                  g.title AS goal_title
             FROM goal_milestones m JOIN goals g ON g.id = m.goal_id
            WHERE g.deleted_at IS NULL AND g.archived_at IS NULL AND g.status = 'active'
              AND m.completed_at IS NULL AND m.due_date BETWEEN ? AND ?
            ORDER BY m.due_date, m.sort_order
            LIMIT ?`,
          [from, to, clampLimit(limit, 5, 50)],
        )
      ).map((row): UpcomingMilestone => ({
        milestone: toMilestone(row),
        goalTitle: row.goal_title,
      })),
  };
};
