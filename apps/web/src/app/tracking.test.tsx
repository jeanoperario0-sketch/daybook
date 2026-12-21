import { addDays, type CalendarEventId, type GoalId, type HabitId } from '@daybook/core';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/render-app';

describe('mood tracker', () => {
  it('logs today, keeps one mood per day, and records a later note', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/mood');
    const scale = await screen.findByRole('radiogroup', { name: /^Mood for/ });
    await user.click(within(scale).getByRole('radio', { name: 'Good' }));
    await user.type(screen.getByLabelText(/^Note/), 'Sunny walk');
    await user.click(screen.getByRole('button', { name: 'Log mood' }));
    expect(await screen.findByText('Logged “Good”.')).toBeInTheDocument();

    const today = services.moods.today();
    expect(await services.moods.forDay(today)).toMatchObject({ mood: 4, note: 'Sunny walk' });

    // Logging again changes the same day's mood.
    await user.click(
      within(screen.getByRole('radiogroup', { name: /^Mood for/ })).getByRole('radio', {
        name: 'Great',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Mood updated.')).toBeInTheDocument();
    expect(await services.moods.history()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Add a note' }));
    await user.type(screen.getByPlaceholderText('What happened?'), 'Long call with Ade');
    await user.click(screen.getByRole('button', { name: 'Add note' }));
    expect(await screen.findByRole('list', { name: 'Notes later in the day' })).toHaveTextContent(
      'Long call with Ade',
    );
    expect((await services.moods.forDay(today))?.mood).toBe(5);
  });
});

describe('habits', () => {
  it('creates a habit, ticks today and shows the run', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/habits');
    await user.click(await screen.findByRole('link', { name: /New habit/ }));
    await user.type(await screen.findByLabelText('Name'), 'Stretch');
    await user.click(screen.getByRole('button', { name: 'Create habit' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/habits\/[0-9a-f-]+$/));
    expect(await screen.findByRole('heading', { name: 'Stretch' })).toBeInTheDocument();

    await router.navigate('/habits');
    const tick = await screen.findByRole('button', { name: 'Stretch: done today' });
    expect(tick).toHaveAttribute('aria-pressed', 'false');
    await user.click(tick);
    await waitFor(() => expect(tick).toHaveAttribute('aria-pressed', 'true'));
    expect(await screen.findByText('1 in a row')).toBeInTheDocument();
    const [summary] = await services.habits.summaries();
    expect([...summary!.done]).toEqual([services.habits.today()]);
  });

  it('ticks an earlier day from the habit page and archives without losing it', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/habits');
    const today = services.habits.today();
    const id = crypto.randomUUID() as HabitId;
    await services.habits.create(id, {
      name: 'Read',
      description: '',
      schedule: { kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] },
      startDate: addDays(today, -40),
    });
    await router.navigate(`/habits/${id}`);
    const yesterday = addDays(today, -1);
    // Yesterday may sit in the previous month.
    if (yesterday.slice(0, 7) !== today.slice(0, 7)) {
      await user.click(await screen.findByRole('button', { name: 'Previous month' }));
    }
    const [y, m, d] = yesterday.split('-').map(Number) as [number, number, number];
    const name = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' }).format(
      new Date(y, m - 1, d),
    );
    const cell = await screen.findByRole('button', { name: `${name}: missed` });
    await user.click(cell);
    await waitFor(async () => expect((await services.habits.summary(id))?.done.size).toBe(1));

    await user.click(screen.getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText(/Archived “Read”/)).toBeInTheDocument();
    expect(await services.habits.summaries()).toHaveLength(0);
    expect((await services.habits.summaries(true))[0]?.done.size).toBe(1);
  });
});

describe('goals', () => {
  it('creates a measurable goal, records progress and offers completion at the target', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/goals');
    await user.click(await screen.findByRole('link', { name: /New goal/ }));
    await user.type(await screen.findByLabelText('Goal'), 'Read 12 books');
    await user.type(screen.getByLabelText('Target'), '12');
    await user.type(screen.getByLabelText(/^Unit/), 'books');
    await user.click(screen.getByRole('button', { name: 'Create goal' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/goals\/[0-9a-f-]+$/));
    expect(await screen.findByRole('heading', { name: 'Read 12 books' })).toBeInTheDocument();
    expect(screen.getByText('0 books of 12 books')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^Where you are/), '12');
    await user.click(screen.getByRole('button', { name: 'Record' }));
    expect(
      await screen.findByText('You reached the target.', { exact: false }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark goal complete' }));
    expect(await screen.findByText('Goal completed.')).toBeInTheDocument();
    const [detail] = await services.goals.list(false);
    expect(detail?.goal).toMatchObject({ status: 'completed', currentMilli: 12_000 });
  });

  it('tracks a goal by milestones', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/goals');
    const id = crypto.randomUUID() as GoalId;
    await services.goals.create(id, {
      title: 'Plant the garden',
      description: '',
      kind: 'milestones',
      startDate: services.goals.today(),
      targetDate: null,
      measure: null,
    });
    await router.navigate(`/goals/${id}`);
    await user.type(await screen.findByLabelText('New milestone'), 'Dig the beds');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(screen.getByLabelText('New milestone'), 'Sow seeds');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(await screen.findByRole('button', { name: 'Dig the beds: done' }));
    expect(await screen.findByText('1 of 2 milestones', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
  });
});

describe('calendar', () => {
  it('creates, edits and deletes an event and shows it in the day view', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/calendar');
    const today = services.events.today();
    await user.click((await screen.findAllByRole('button', { name: /New event/ }))[0]!);
    await user.type(await screen.findByLabelText('Title'), 'Dentist');
    await user.click(screen.getByRole('button', { name: 'Add event' }));
    expect(await screen.findByText('Saved “Dentist”.')).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: /^Events for/ })).toHaveTextContent('Dentist');

    await router.navigate(`/calendar?view=day&date=${today}`);
    await user.click(await screen.findByRole('button', { name: /^Dentist, .* Edit$/ }));
    const title = await screen.findByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'Dentist check-up');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(async () =>
      expect((await services.events.range(today, today))[0]?.title).toBe('Dentist check-up'),
    );

    await user.click(await screen.findByRole('button', { name: /^Dentist check-up, .* Edit$/ }));
    await user.click(await screen.findByRole('button', { name: 'Delete event' }));
    expect(await screen.findByText('Deleted “Dentist check-up”.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await services.events.range(today, today)).toHaveLength(1));
  });

  it('marks moods on the month and switches views', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/calendar');
    const today = services.moods.today();
    await services.moods.log(today, 2, '', null);
    await services.events.create(crypto.randomUUID() as CalendarEventId, {
      title: 'Team lunch',
      description: '',
      location: '',
      allDay: false,
      startDate: today,
      startTime: '12:30',
      endDate: today,
      endTime: '13:30',
    });
    await router.navigate(`/calendar?date=${today}`);
    expect(await screen.findByRole('button', { name: /1 event, mood Low$/ })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Week' }));
    expect(router.state.location.search).toContain('view=week');
    await user.click(screen.getByRole('radio', { name: 'Day' }));
    expect(router.state.location.search).toContain('view=day');
    expect(await screen.findAllByRole('button', { name: /^Team lunch/ })).not.toHaveLength(0);
  });
});

describe('dashboard', () => {
  it('logs a mood in one tap and lists habits and goals for today', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/');
    const today = services.habits.today();
    await services.habits.create(crypto.randomUUID() as HabitId, {
      name: 'Walk',
      description: '',
      schedule: { kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] },
      startDate: today,
    });
    await services.goals.create(crypto.randomUUID() as GoalId, {
      title: 'Save for a bike',
      description: '',
      kind: 'measurable',
      startDate: today,
      targetDate: null,
      measure: { unit: '', startMilli: 0, targetMilli: 500_000 },
    });
    const scale = await screen.findByRole('radiogroup', { name: 'Today’s mood' });
    await user.click(within(scale).getByRole('radio', { name: 'Okay' }));
    expect(await screen.findByText('Logged “Okay”.')).toBeInTheDocument();
    expect((await services.moods.forDay(today))?.mood).toBe(3);

    const habits = await screen.findByRole('list', { name: 'Habits today' });
    await user.click(within(habits).getByRole('button', { name: 'Walk: done today' }));
    expect(await screen.findByRole('img', { name: '1 of 1 habit done today' })).toBeInTheDocument();
    expect(
      within(await screen.findByRole('list', { name: 'Active goals' })).getByText(
        'Save for a bike',
      ),
    ).toBeInTheDocument();
  });
});
