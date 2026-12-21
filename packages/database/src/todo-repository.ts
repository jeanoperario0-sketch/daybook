import {
  addDays,
  createId,
  nextDueDate,
  ok,
  type LocalDate,
  type RepeatUnit,
  type Result,
  type Task,
  type TaskCategory,
  type TaskCategoryId,
  type TaskCompletion,
  type TaskCompletionId,
  type TaskContent,
  type TaskId,
  type TaskOutcome,
  type TaskPriority,
  type TaskStatus,
} from '@daybook/core';
import type {
  CompletionQuery,
  RepositoryError,
  TaskCalendarData,
  TaskCompletionResult,
  TaskCreate,
  TaskDayCount,
  TaskPage,
  TaskQuery,
  TaskStats,
  TodoRepository,
} from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { clampLimit, cleanName, failure, placeholders, wordConditions } from './sql-helpers';

interface TaskRow {
  [column: string]: SqlValue;
  id: string;
  category_id: string | null;
  title: string;
  notes: string;
  due_date: string | null;
  priority: number;
  status: string;
  completed_at: string | null;
  repeat_unit: string | null;
  repeat_interval: number | null;
  repeat_anchor: string | null;
  repeat_until: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CompletionRow {
  [column: string]: SqlValue;
  id: string;
  todo_id: string;
  title: string;
  occurrence_date: string | null;
  outcome: string;
  completed_on: string;
  completed_at: string;
}

const TASK_COLUMNS = `t.id, t.category_id, t.title, t.notes, t.due_date, t.priority, t.status,
  t.completed_at, t.repeat_unit, t.repeat_interval, t.repeat_anchor, t.repeat_until, t.version,
  t.deleted_at, t.created_at, t.updated_at`;

const COMPLETION_COLUMNS = `c.id, c.todo_id, t.title, c.occurrence_date, c.outcome, c.completed_on,
  c.completed_at`;

const OPEN = `('pending', 'in_progress')`;

const toTask = (row: TaskRow): Task => ({
  id: row.id as TaskId,
  categoryId: (row.category_id as TaskCategoryId | null) ?? null,
  title: row.title,
  notes: row.notes,
  dueDate: (row.due_date as LocalDate | null) ?? null,
  priority: row.priority as TaskPriority,
  status: row.status as TaskStatus,
  completedAt: row.completed_at,
  repeat:
    row.repeat_unit === null
      ? null
      : {
          unit: row.repeat_unit as RepeatUnit,
          interval: row.repeat_interval!,
          until: (row.repeat_until as LocalDate | null) ?? null,
        },
  repeatAnchor: (row.repeat_anchor as LocalDate | null) ?? null,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toCompletion = (row: CompletionRow): TaskCompletion => ({
  id: row.id as TaskCompletionId,
  taskId: row.todo_id as TaskId,
  taskTitle: row.title,
  occurrenceDate: (row.occurrence_date as LocalDate | null) ?? null,
  outcome: row.outcome as TaskOutcome,
  completedOn: row.completed_on as LocalDate,
  completedAt: row.completed_at,
});

const notFound = () => failure('not-found', 'This task no longer exists.');
const changedElsewhere = () =>
  failure('conflict', 'This task was changed elsewhere after you opened it.');

async function readRow(db: SqlExecutor, id: string): Promise<TaskRow | undefined> {
  const [row] = await db.query<TaskRow>(`SELECT ${TASK_COLUMNS} FROM todos t WHERE t.id = ?`, [id]);
  return row;
}

async function readTask(db: SqlExecutor, id: string): Promise<Task | undefined> {
  const row = await readRow(db, id);
  return row && row.deleted_at === null ? toTask(row) : undefined;
}

async function categoryExists(db: SqlExecutor, id: TaskCategoryId | null) {
  if (id === null) return true;
  return (await db.query('SELECT 1 FROM todo_categories WHERE id = ?', [id])).length > 0;
}

/** Column values for a schedule; the anchor stays put unless the schedule or due date changed. */
function repeatColumns(content: TaskContent, previous?: TaskRow): SqlValue[] {
  const repeat = content.repeat;
  if (!repeat || !content.dueDate) return [null, null, null, null];
  const unchanged =
    previous !== undefined &&
    previous.repeat_anchor !== null &&
    previous.repeat_unit === repeat.unit &&
    previous.repeat_interval === repeat.interval &&
    previous.due_date === content.dueDate;
  const anchor = unchanged ? previous.repeat_anchor : content.dueDate;
  return [repeat.unit, repeat.interval, anchor, repeat.until];
}

async function latestCompletion(db: SqlExecutor, taskId: string) {
  const [row] = await db.query<{ id: string; occurrence_date: string | null }>(
    `SELECT id, occurrence_date FROM todo_completions WHERE todo_id = ?
      ORDER BY completed_at DESC, created_at DESC LIMIT 1`,
    [taskId],
  );
  return row;
}

/** Undoes the latest completion or skip (or a cancellation) inside a transaction. */
async function reopenRow(db: SqlExecutor, row: TaskRow, now: string) {
  const latest = await latestCompletion(db, row.id);
  const repeating = row.repeat_unit !== null;
  // A cancelled task is only reopened: its last completion is history, not something to undo.
  const undoCompletion =
    latest !== undefined &&
    (row.status === 'completed' || (repeating && row.status !== 'cancelled'));
  if (undoCompletion) {
    await db.execute('DELETE FROM todo_completions WHERE id = ?', [latest.id]);
  }
  const dueDate =
    undoCompletion && repeating && latest.occurrence_date ? latest.occurrence_date : row.due_date;
  // A schedule moved back before its anchor would break the anchor rule; move the anchor with it.
  const anchor =
    repeating && dueDate !== null && row.repeat_anchor !== null && dueDate < row.repeat_anchor
      ? dueDate
      : row.repeat_anchor;
  await db.execute(
    `UPDATE todos SET status = 'pending', completed_at = NULL, due_date = ?, repeat_anchor = ?,
            version = version + 1, updated_at = ?
      WHERE id = ?`,
    [dueDate, anchor, now, row.id],
  );
}

function filters(query: TaskQuery) {
  const where = ['t.deleted_at IS NULL'];
  const params: SqlValue[] = [];
  const words = wordConditions(query.text, ['t.title', 't.notes']);
  where.push(...words.where);
  params.push(...words.params);
  if (query.statuses?.length) {
    where.push(`t.status IN (${placeholders(query.statuses.length)})`);
    params.push(...query.statuses);
  }
  if (query.categoryId) {
    where.push('t.category_id = ?');
    params.push(query.categoryId);
  }
  if (query.minPriority) {
    where.push('t.priority >= ?');
    params.push(query.minPriority);
  }
  if (query.due && query.today) {
    switch (query.due) {
      case 'overdue':
        where.push(`t.due_date < ? AND t.status IN ${OPEN}`);
        params.push(query.today);
        break;
      case 'today':
        where.push('t.due_date = ?');
        params.push(query.today);
        break;
      case 'upcoming':
        where.push('t.due_date > ? AND t.due_date <= ?');
        params.push(query.today, addDays(query.today, query.upcomingDays ?? 7));
        break;
      case 'none':
        where.push('t.due_date IS NULL');
        break;
    }
  }
  if (query.dueFrom) {
    where.push('t.due_date >= ?');
    params.push(query.dueFrom);
  }
  if (query.dueTo) {
    where.push('t.due_date <= ?');
    params.push(query.dueTo);
  }
  return { where: where.join(' AND '), params };
}

function orderBy(query: TaskQuery) {
  const dir = query.descending ? 'DESC' : 'ASC';
  switch (query.sort ?? 'due') {
    case 'priority':
      return `t.priority ${dir}, t.due_date IS NULL, t.due_date ASC, t.created_at ASC`;
    case 'created':
      return `t.created_at ${dir}, t.id ${dir}`;
    case 'title':
      return `t.title COLLATE NOCASE ${dir}, t.created_at ASC`;
    case 'due':
      // Tasks without a due date always come last.
      return `t.due_date IS NULL, t.due_date ${dir}, t.priority DESC, t.created_at ASC`;
  }
}

/** Tasks on the encrypted SQLite database (web and Android). Every write is one transaction. */
export const createTodoRepository = (connection: () => DatabaseConnection): TodoRepository => ({
  get: (id) => readTask(connection(), id),

  create: (task: TaskCreate, now) =>
    connection().transaction(async (tx): Promise<Result<Task, RepositoryError>> => {
      const existing = await readRow(tx, task.id);
      if (existing) return existing.deleted_at === null ? ok(toTask(existing)) : notFound();
      if (!(await categoryExists(tx, task.categoryId))) {
        return failure('not-found', 'That category no longer exists.');
      }
      await tx.execute(
        `INSERT INTO todos (id, category_id, title, notes, due_date, priority, status,
           repeat_unit, repeat_interval, repeat_anchor, repeat_until, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, 1, ?, ?)`,
        [
          task.id,
          task.categoryId,
          task.title.trim(),
          task.notes,
          task.dueDate,
          task.priority,
          ...repeatColumns(task),
          now,
          now,
        ],
      );
      return ok((await readTask(tx, task.id))!);
    }),

  update: (id, expectedVersion, content, now) =>
    connection().transaction(async (tx): Promise<Result<Task, RepositoryError>> => {
      const row = await readRow(tx, id);
      if (!row || row.deleted_at !== null) return notFound();
      if (row.version !== expectedVersion) return changedElsewhere();
      if (!(await categoryExists(tx, content.categoryId))) {
        return failure('not-found', 'That category no longer exists.');
      }
      await tx.execute(
        `UPDATE todos SET category_id = ?, title = ?, notes = ?, due_date = ?, priority = ?,
                repeat_unit = ?, repeat_interval = ?, repeat_anchor = ?, repeat_until = ?,
                version = version + 1, updated_at = ?
          WHERE id = ? AND version = ?`,
        [
          content.categoryId,
          content.title.trim(),
          content.notes,
          content.dueDate,
          content.priority,
          ...repeatColumns(content, row),
          now,
          id,
          expectedVersion,
        ],
      );
      return ok((await readTask(tx, id))!);
    }),

  setStatus: (id, status, now) =>
    connection().transaction(async (tx): Promise<Result<Task, RepositoryError>> => {
      const row = await readRow(tx, id);
      if (!row || row.deleted_at !== null) return notFound();
      if (row.status === 'completed') await reopenRow(tx, row, now);
      await tx.execute(
        `UPDATE todos SET status = ?, completed_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ?`,
        [status, now, id],
      );
      return ok((await readTask(tx, id))!);
    }),

  complete: (id, expectedVersion, outcome, today, now) =>
    connection().transaction(async (tx): Promise<Result<TaskCompletionResult, RepositoryError>> => {
      const row = await readRow(tx, id);
      if (!row || row.deleted_at !== null) return notFound();
      if (row.version !== expectedVersion) return changedElsewhere();
      if (row.status === 'completed') {
        return failure('conflict', 'This task is already completed.');
      }
      const task = toTask(row);
      if (outcome === 'skipped' && !task.repeat) {
        return failure('conflict', 'Only a repeating task can be skipped.');
      }
      const completionId = createId<'task-completion'>();
      await tx.execute(
        `INSERT INTO todo_completions
             (id, todo_id, occurrence_date, outcome, completed_on, completed_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [completionId, id, row.due_date, outcome, today, now, now],
      );
      const next =
        task.repeat && task.dueDate && task.repeatAnchor
          ? nextDueDate({ ...task.repeat, anchor: task.repeatAnchor }, task.dueDate, today)
          : null;
      if (next) {
        await tx.execute(
          `UPDATE todos SET due_date = ?, status = 'pending', completed_at = NULL,
                    version = version + 1, updated_at = ?
              WHERE id = ?`,
          [next, now, id],
        );
      } else {
        await tx.execute(
          `UPDATE todos SET status = 'completed', completed_at = ?, version = version + 1,
                    updated_at = ?
              WHERE id = ?`,
          [now, now, id],
        );
      }
      const [completion] = await tx.query<CompletionRow>(
        `SELECT ${COMPLETION_COLUMNS} FROM todo_completions c JOIN todos t ON t.id = c.todo_id
            WHERE c.id = ?`,
        [completionId],
      );
      return ok({ task: (await readTask(tx, id))!, completion: toCompletion(completion!) });
    }),

  reopen: (id, now) =>
    connection().transaction(async (tx): Promise<Result<Task, RepositoryError>> => {
      const row = await readRow(tx, id);
      if (!row || row.deleted_at !== null) return notFound();
      await reopenRow(tx, row, now);
      return ok((await readTask(tx, id))!);
    }),

  remove: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE todos SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? notFound() : ok(undefined);
    }),

  restore: (id, now) =>
    connection().transaction(async (tx): Promise<Result<Task, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE todos SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NOT NULL`,
        [now, id],
      );
      return changes === 0 ? notFound() : ok((await readTask(tx, id))!);
    }),

  purgeRemoved: (before) =>
    connection().transaction(async (tx) => {
      const { changes } = await tx.execute(
        'DELETE FROM todos WHERE deleted_at IS NOT NULL AND deleted_at < ?',
        [before],
      );
      return changes;
    }),

  search: async (query: TaskQuery): Promise<TaskPage> => {
    const db = connection();
    const { where, params } = filters(query);
    const [count] = await db.query<{ total: number }>(
      `SELECT count(*) AS total FROM todos t WHERE ${where}`,
      params,
    );
    const rows = await db.query<TaskRow>(
      `SELECT ${TASK_COLUMNS} FROM todos t WHERE ${where} ORDER BY ${orderBy(query)} LIMIT ?`,
      [...params, clampLimit(query.limit)],
    );
    return { tasks: rows.map(toTask), total: count?.total ?? 0 };
  },

  stats: async (today) => {
    const db = connection();
    const [open] = await db.query<{
      open: number;
      in_progress: number;
      overdue: number;
      due_today: number;
    }>(
      `SELECT count(*) AS open,
              coalesce(sum(status = 'in_progress'), 0) AS in_progress,
              coalesce(sum(due_date < ?), 0) AS overdue,
              coalesce(sum(due_date = ?), 0) AS due_today
         FROM todos WHERE deleted_at IS NULL AND status IN ${OPEN}`,
      [today, today],
    );
    const [done] = await db.query<{
      last7: number;
      last30: number;
      on_time: number;
      with_due: number;
    }>(
      `SELECT coalesce(sum(c.completed_on >= ?), 0) AS last7,
              count(*) AS last30,
              coalesce(sum(c.occurrence_date IS NOT NULL AND c.completed_on <= c.occurrence_date), 0)
                AS on_time,
              coalesce(sum(c.occurrence_date IS NOT NULL), 0) AS with_due
         FROM todo_completions c JOIN todos t ON t.id = c.todo_id
        WHERE t.deleted_at IS NULL AND c.outcome = 'completed'
          AND c.completed_on >= ? AND c.completed_on <= ?`,
      [addDays(today, -6), addDays(today, -29), today],
    );
    return {
      open: open?.open ?? 0,
      inProgress: open?.in_progress ?? 0,
      overdue: open?.overdue ?? 0,
      dueToday: open?.due_today ?? 0,
      completedLast7: done?.last7 ?? 0,
      completedLast30: done?.last30 ?? 0,
      onTimeLast30: done?.on_time ?? 0,
      withDueLast30: done?.with_due ?? 0,
    } satisfies TaskStats;
  },

  completions: async (query: CompletionQuery) => {
    const where = ['t.deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (query.from) {
      where.push('c.completed_on >= ?');
      params.push(query.from);
    }
    if (query.to) {
      where.push('c.completed_on <= ?');
      params.push(query.to);
    }
    if (query.taskId) {
      where.push('c.todo_id = ?');
      params.push(query.taskId);
    }
    const rows = await connection().query<CompletionRow>(
      `SELECT ${COMPLETION_COLUMNS} FROM todo_completions c JOIN todos t ON t.id = c.todo_id
        WHERE ${where.join(' AND ')}
        ORDER BY c.completed_at DESC, c.created_at DESC LIMIT ?`,
      [...params, clampLimit(query.limit)],
    );
    return rows.map(toCompletion);
  },

  completionsByDay: async (from, to) => {
    const rows = await connection().query<{ date: string; count: number }>(
      `SELECT c.completed_on AS date, count(*) AS count
         FROM todo_completions c JOIN todos t ON t.id = c.todo_id
        WHERE t.deleted_at IS NULL AND c.outcome = 'completed'
          AND c.completed_on BETWEEN ? AND ?
        GROUP BY c.completed_on ORDER BY c.completed_on`,
      [from, to],
    );
    return rows.map((row): TaskDayCount => ({ date: row.date as LocalDate, count: row.count }));
  },

  calendar: async (from, to): Promise<TaskCalendarData> => {
    const db = connection();
    const tasks = await db.query<TaskRow>(
      `SELECT ${TASK_COLUMNS} FROM todos t
        WHERE t.deleted_at IS NULL AND t.status IN ${OPEN}
          AND ((t.due_date BETWEEN ? AND ?)
            OR (t.repeat_unit IS NOT NULL AND t.due_date <= ?
                AND (t.repeat_until IS NULL OR t.repeat_until >= ?)))
        ORDER BY t.due_date, t.priority DESC, t.created_at`,
      [from, to, to, from],
    );
    const completions = await db.query<CompletionRow>(
      `SELECT ${COMPLETION_COLUMNS} FROM todo_completions c JOIN todos t ON t.id = c.todo_id
        WHERE t.deleted_at IS NULL AND c.completed_on BETWEEN ? AND ?
        ORDER BY c.completed_at`,
      [from, to],
    );
    return { tasks: tasks.map(toTask), completions: completions.map(toCompletion) };
  },

  listCategories: async () => {
    const rows = await connection().query<{ id: string; name: string }>(
      'SELECT id, name FROM todo_categories ORDER BY sort_order, name COLLATE NOCASE',
    );
    return rows.map((row): TaskCategory => ({ id: row.id as TaskCategoryId, name: row.name }));
  },

  createCategory: (name, now) =>
    connection().transaction(async (tx): Promise<Result<TaskCategory, RepositoryError>> => {
      const clean = cleanName(name);
      if (!clean) return failure('conflict', 'A category needs a name.');
      await tx.execute(
        `INSERT INTO todo_categories (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (name) DO NOTHING`,
        [createId(), clean, now, now],
      );
      const [row] = await tx.query<{ id: string; name: string }>(
        'SELECT id, name FROM todo_categories WHERE name = ?',
        [clean],
      );
      return ok({ id: row!.id as TaskCategoryId, name: row!.name });
    }),
});
