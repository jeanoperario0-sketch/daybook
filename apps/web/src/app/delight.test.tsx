import { addDays, type HabitId, type JournalEntryId } from '@daybook/core';
import { celebrationsSetting } from '@daybook/features';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { renderApp } from '../test/render-app';

afterEach(() => celebrationsSetting.set(true));

/** A daily habit already done on each of the last `days` days, so today's tick extends the run. */
const habitWithRun = async (
  services: Awaited<ReturnType<typeof renderApp>>['services'],
  days: number,
) => {
  const today = services.habits.today();
  const id = crypto.randomUUID() as HabitId;
  await services.habits.create(id, {
    name: 'Walk',
    description: '',
    schedule: { kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] },
    startDate: addDays(today, -days),
  });
  for (let offset = days; offset >= 1; offset -= 1) {
    await services.habits.setDone(id, addDays(today, -offset), true);
  }
};

describe('celebrations', () => {
  it('stamps a milestone when a habit reaches seven in a row', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/habits');
    await habitWithRun(services, 6);
    await user.click(await screen.findByRole('button', { name: 'Walk: done today' }));
    expect(await screen.findByText('7 times in a row: Walk.')).toBeInTheDocument();
  });

  it('turns off from Settings: no stamp, and the page is marked for still ink', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/settings');
    const toggle = await screen.findByRole('switch', { name: 'Celebrations' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(document.documentElement.dataset['celebrations']).toBe('off');

    await habitWithRun(services, 6);
    await router.navigate('/habits');
    const tick = await screen.findByRole('button', { name: 'Walk: done today' });
    await user.click(tick);
    await waitFor(() => expect(tick).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByText('7 times in a row: Walk.')).not.toBeInTheDocument();
  });

  it('strikes a finished task through in ink', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp('/todo/tasks?status=all');
    await router.navigate('/todo');
    await user.type(await screen.findByRole('textbox', { name: 'New task' }), 'Post the letter');
    await user.click(screen.getByRole('button', { name: 'Add task' }));
    await router.navigate('/todo/tasks?status=all');
    const title = await screen.findByRole('link', { name: 'Post the letter' });
    expect(title).toHaveAttribute('data-struck', 'false');
    await user.click(screen.getByRole('button', { name: 'Complete “Post the letter”' }));
    // The list reloads after the write; slower machines need more than the default second.
    await waitFor(
      () =>
        expect(screen.getByRole('link', { name: 'Post the letter' })).toHaveAttribute(
          'data-struck',
          'true',
        ),
      { timeout: 5000 },
    );
  });

  it('draws the empty journal', async () => {
    await renderApp('/journal');
    const empty = await screen.findByText('Your journal is empty.');
    expect(empty.parentElement?.querySelector('svg.ink-sketch')).not.toBeNull();
  });
});

describe('on this day', () => {
  it('shows entries written on this date in earlier years, and nothing when there are none', async () => {
    const { unmount } = await renderApp('/');
    await screen.findByRole('radiogroup', { name: 'Today’s mood' });
    expect(screen.queryByRole('region', { name: 'On this day' })).not.toBeInTheDocument();
    unmount();

    const again = await renderApp('/');
    const today = again.services.habits.today();
    const lastYear = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}` as typeof today;
    await again.services.journal.create(crypto.randomUUID() as JournalEntryId, {
      entryDate: lastYear,
      title: 'First snow',
      body: 'The whole street went quiet.',
      status: 'saved',
      isFavorite: false,
      categoryId: null,
      tagNames: [],
    });
    const memory = await screen.findByRole('region', { name: 'On this day' });
    expect(within(memory).getByText('1 year ago')).toBeInTheDocument();
    expect(within(memory).getByRole('link', { name: /First snow/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/journal\/[0-9a-f-]+$/),
    );
  });
});
