import {
  goalProgress,
  timeElapsed,
  type Goal,
  type GoalMilestone,
  type LocalDate,
} from '@daybook/core';
import type { GoalDetail } from '@daybook/repositories';
import { Button, cn } from '@daybook/ui';
import { Archive, Check, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { today as todayDate } from '../journal/dates';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { sectionLabel } from '../shared/styles';
import { percent } from '../shared/tracking-format';
import { ProgressRule } from '../shared/tracking-visuals';
import { useGoals, useLiveQuery } from '../shared/use-journal-query';
import { progressWords, ruleLabel, shortDate, targetWords } from './format';
import { goalsModule } from './module';

function GoalRow({
  goal,
  milestones,
  today,
}: {
  goal: Goal;
  milestones: readonly GoalMilestone[];
  today: LocalDate;
}) {
  const progress = goalProgress(goal, milestones);
  const completed = goal.status === 'completed';
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Link
          to={`/goals/${goal.id}`}
          className={cn(
            'min-w-0 font-bold break-words hover:underline',
            completed && 'text-muted-foreground',
          )}
        >
          {completed && <Check className="mr-1.5 inline size-4" aria-label="Completed:" />}
          {goal.title}
        </Link>
        <span className="font-mono text-xs text-muted-foreground">{targetWords(goal, today)}</span>
      </div>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-3">
        <ProgressRule
          fraction={progress.fraction}
          pace={completed ? null : timeElapsed(goal, today)}
          label={ruleLabel(goal, milestones, today)}
          compact
        />
        <span className="text-right font-mono text-sm font-bold">{percent(progress.fraction)}</span>
      </div>
      <p className="mt-1 font-mono text-xs text-muted-foreground">
        {progressWords(goal, milestones)}
      </p>
    </li>
  );
}

function GoalList({
  goals,
  today,
  label,
}: {
  goals: readonly GoalDetail[];
  today: LocalDate;
  label: string;
}) {
  return (
    <ul className="divide-y border-y" aria-label={label}>
      {goals.map(({ goal, milestones }) => (
        <GoalRow key={goal.id} goal={goal} milestones={milestones} today={today} />
      ))}
    </ul>
  );
}

/** `/goals`: goals in progress, completed ones, and milestones coming up. `?view=archived` lists the archive. */
export default function GoalsPage() {
  const goalsService = useGoals();
  const [params] = useSearchParams();
  const archived = params.get('view') === 'archived';
  const today = todayDate();
  const list = useLiveQuery([goalsService], () => goalsService.list(archived), [archived]);
  const upcoming = useLiveQuery([goalsService], () => goalsService.upcomingMilestones(30, 6), [
    today,
  ]);
  const active = (list.data ?? []).filter((detail) => detail.goal.status === 'active');
  const completed = (list.data ?? []).filter((detail) => detail.goal.status === 'completed');

  return (
    <div className="w-full max-w-5xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl leading-tight md:text-5xl">{goalsModule.title}</h1>
          <p className="mt-3 max-w-prose text-lg text-muted-foreground">
            {archived
              ? 'Goals you put away. Everything you recorded is kept.'
              : 'Ink shows how far you have come. The ribbon tick shows where a steady pace would be today.'}
          </p>
        </div>
        {!archived && (
          <Button asChild>
            <Link to="/goals/new">
              <Plus aria-hidden /> New goal
            </Link>
          </Button>
        )}
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-14">
        <div aria-busy={list.status === 'loading'} className="grid content-start gap-10">
          {list.status === 'error' ? (
            <ErrorState message="Goals could not be loaded." onRetry={list.retry} />
          ) : !list.data ? (
            <LoadingLines />
          ) : list.data.length === 0 ? (
            <EmptyState title={archived ? 'No archived goals.' : 'No goals yet.'} art="goals">
              {archived
                ? 'Archive a goal from its page to put it away.'
                : 'Set one with a number to reach, or with milestones to tick off.'}
            </EmptyState>
          ) : (
            <>
              {active.length > 0 && (
                <section aria-labelledby="goals-active">
                  <h2 id="goals-active" className={cn(sectionLabel, 'mb-1')}>
                    {archived ? 'Archived, unfinished' : 'In progress'}
                  </h2>
                  <GoalList goals={active} today={today} label="Goals in progress" />
                </section>
              )}
              {completed.length > 0 && (
                <section aria-labelledby="goals-completed">
                  <h2 id="goals-completed" className={cn(sectionLabel, 'mb-1')}>
                    Completed
                  </h2>
                  <GoalList goals={completed} today={today} label="Completed goals" />
                </section>
              )}
            </>
          )}
          <Button asChild variant="ghost" size="sm" className="-ml-3 justify-self-start">
            <Link to={archived ? '/goals' : '/goals?view=archived'}>
              <Archive aria-hidden /> {archived ? 'Goals in use' : 'Archived goals'}
            </Link>
          </Button>
        </div>

        {!archived && (
          <aside aria-labelledby="goals-upcoming">
            <h2 id="goals-upcoming" className={sectionLabel}>
              Milestones due soon
            </h2>
            {upcoming.status === 'error' ? (
              <ErrorState message="Milestones could not be loaded." onRetry={upcoming.retry} />
            ) : !upcoming.data ? (
              <LoadingLines lines={2} className="mt-2" />
            ) : upcoming.data.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">Nothing due in the next 30 days.</p>
            ) : (
              <ul className="mt-2 divide-y border-y" aria-label="Milestones due soon">
                {upcoming.data.map(({ milestone, goalTitle }) => (
                  <li
                    key={milestone.id}
                    className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 py-2.5"
                  >
                    <span
                      className={cn(
                        'font-mono text-sm',
                        milestone.dueDate! < today && 'font-bold text-destructive',
                        milestone.dueDate === today && 'font-bold text-primary',
                      )}
                    >
                      {milestone.dueDate! < today
                        ? 'Overdue'
                        : shortDate(milestone.dueDate!, today)}
                    </span>
                    <Link to={`/goals/${milestone.goalId}`} className="min-w-0 hover:underline">
                      <span className="block truncate">{milestone.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {goalTitle}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
