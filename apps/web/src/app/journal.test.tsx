import type { JournalEntryContent, JournalEntryId, LocalDate } from '@daybook/core';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp, TEST_PIN } from '../test/render-app';

const day = (value: string) => value as LocalDate;
const content = (overrides: Partial<JournalEntryContent> = {}): JournalEntryContent => ({
  entryDate: day('2026-12-03'),
  title: 'Harbour walk',
  body: 'Gulls over the water.',
  status: 'saved',
  isFavorite: false,
  categoryId: null,
  tagNames: [],
  ...overrides,
});

type Services = Awaited<ReturnType<typeof renderApp>>['services'];
const seed = async (services: Services, overrides: Partial<JournalEntryContent> = {}) => {
  const id = crypto.randomUUID() as JournalEntryId;
  const result = await services.journal.create(id, content(overrides));
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const titleField = () => screen.getByLabelText('Title');
const bodyField = () => screen.getByLabelText('Entry text');

describe('journal home', () => {
  it('invites the first entry when the journal is empty', async () => {
    await renderApp('/journal');
    expect(await screen.findByText('Your journal is empty.')).toBeInTheDocument();
    expect(screen.getByText('Nothing written today yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Write today's entry/ })).toBeInTheDocument();
    expect(screen.getByText('No favorites yet.')).toBeInTheDocument();
  });

  it('shows totals, recent entries and favorites', async () => {
    const { services } = await renderApp('/journal');
    await seed(services, { title: 'First' });
    await seed(services, { title: 'Starred', isFavorite: true });
    await seed(services, { title: 'Half done', status: 'draft' });
    expect(await screen.findByText('2 entries · 1 favorite · 1 draft')).toBeInTheDocument();
    const recent = screen.getByRole('list', { name: 'Recent entries' });
    expect(within(recent).getByText('First')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Favorite entries' })).getByText('Starred'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Drafts' })).getByText('Half done'),
    ).toBeInTheDocument();
  });
});

describe('journal editor', () => {
  it('writes and saves a new entry with a tag and a category', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/journal');
    await user.click(await screen.findByRole('link', { name: /New entry/ }));
    await user.type(await screen.findByLabelText('Title'), 'Market day');
    await user.type(bodyField(), 'Bought **figs** and bread.');
    await user.type(screen.getByLabelText('Add a tag'), 'food{Enter}');
    await user.selectOptions(screen.getByLabelText('Category'), 'New category…');
    await user.type(screen.getByLabelText('New category name'), 'Errands');
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await waitFor(() => expect(screen.getByLabelText('Category')).toHaveDisplayValue('Errands'));

    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/journal'));
    expect(await screen.findByText('Entry saved')).toBeInTheDocument();

    const page = await services.journal.search({});
    expect(page.total).toBe(1);
    expect(page.entries[0]).toMatchObject({ title: 'Market day', status: 'saved' });
    expect(page.entries[0]!.tags.map((tag) => tag.name)).toEqual(['food']);
  });

  it('autosaves while writing and keeps the entry as a draft', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/journal/new');
    await user.type(await screen.findByLabelText('Title'), 'Quiet evening');
    await waitFor(() => expect(screen.getByText(/^Saved at/)).toBeInTheDocument(), {
      timeout: 4000,
    });
    const page = await services.journal.search({});
    expect(page.entries).toEqual([
      expect.objectContaining({ title: 'Quiet evening', status: 'draft' }),
    ]);
  });

  it('saves before leaving when the person navigates away straight after typing', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/journal/new');
    await user.type(await screen.findByLabelText('Title'), 'Typed then left');
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Journal' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/journal'));
    expect((await services.journal.search({})).entries[0]?.title).toBe('Typed then left');
  });

  it('opens an existing entry, edits it and keeps its creation time', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/journal');
    const entry = await seed(services);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));
    await waitFor(() => expect(titleField()).toHaveValue('Harbour walk'));
    await user.clear(titleField());
    await user.type(titleField(), 'Harbour at dusk');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await screen.findByText('Entry saved');
    const stored = await services.journal.get(entry.id);
    expect(stored).toMatchObject({
      title: 'Harbour at dusk',
      createdAt: entry.createdAt,
      version: 2,
    });
  });

  it('asks before deleting, then offers undo', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/journal');
    const entry = await seed(services);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));
    await user.click(await screen.findByRole('button', { name: 'Delete entry' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Keep entry' }));
    expect(await services.journal.get(entry.id)).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Delete entry' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete entry' }),
    );
    expect(await screen.findByText('Entry deleted')).toBeInTheDocument();
    expect(await services.journal.get(entry.id)).toBeUndefined();
    expect(await screen.findByText('Your journal is empty.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Entry restored')).toBeInTheDocument();
    expect(await services.journal.get(entry.id)).toBeDefined();
  });

  it('formats text from the toolbar', async () => {
    const user = userEvent.setup();
    await renderApp('/journal/new');
    await user.type(await screen.findByLabelText('Entry text'), 'Milk');
    await user.click(screen.getByRole('button', { name: 'Bulleted list' }));
    expect(bodyField()).toHaveValue('- Milk');
    await user.type(bodyField(), '{Enter}Eggs');
    expect(bodyField()).toHaveValue('- Milk\n- Eggs');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByText('Milk').tagName).toBe('LI');
    expect(screen.getByText('Eggs').tagName).toBe('LI');
    expect(screen.queryByLabelText('Entry text')).toBeNull();
  });

  it('saves the open entry before Daybook locks', async () => {
    const user = userEvent.setup();
    const { services, lock } = await renderApp('/journal/new');
    await user.type(await screen.findByLabelText('Title'), 'Written right before locking');
    await user.click(screen.getAllByRole('button', { name: 'Lock Daybook' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Daybook is locked' })).toBeInTheDocument();
    await lock.unlock(TEST_PIN);
    expect((await services.journal.search({})).entries[0]?.title).toBe(
      'Written right before locking',
    );
  });

  it('shows a clear message for an entry that does not exist', async () => {
    await renderApp(`/journal/${crypto.randomUUID()}`);
    expect(await screen.findByText(/This entry does not exist/)).toBeInTheDocument();
  });
});

describe('journal search', () => {
  it('searches text and combines filters, keeping them in the address', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/journal');
    await seed(services, {
      title: 'Harbour walk',
      entryDate: day('2026-12-03'),
      tagNames: ['sea'],
    });
    await seed(services, {
      title: 'Rainy reading',
      body: 'Library afternoon.',
      entryDate: day('2026-11-20'),
    });
    await seed(services, {
      title: 'Sea swim',
      body: 'Cold water.',
      entryDate: day('2026-12-10'),
      isFavorite: true,
      tagNames: ['sea'],
    });
    await router.navigate('/journal/entries');

    expect(await screen.findByRole('heading', { name: '3 entries' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search titles and text'), 'water');
    expect(await screen.findByRole('heading', { name: '2 entries' })).toBeInTheDocument();
    expect(router.state.location.search).toContain('q=water');

    await user.click(screen.getByRole('button', { name: 'Favorites only' }));
    expect(await screen.findByRole('heading', { name: '1 entry' })).toBeInTheDocument();
    expect(screen.getByText('Sea swim')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(await screen.findByRole('heading', { name: '3 entries' })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Tag'), '#sea');
    expect(await screen.findByRole('heading', { name: '2 entries' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('From'), '2026-12-05');
    expect(await screen.findByRole('heading', { name: '1 entry' })).toBeInTheDocument();
  });

  it('sorts oldest first and groups entries by month', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/journal');
    await seed(services, { title: 'December', entryDate: day('2026-12-03') });
    await seed(services, { title: 'November', entryDate: day('2026-11-20') });
    await router.navigate('/journal/entries');
    await screen.findByRole('heading', { name: '2 entries' });
    await user.selectOptions(screen.getByLabelText('Order'), 'oldest');
    await waitFor(() => {
      const months = screen
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent);
      expect(months).toEqual([
        expect.stringMatching(/November/),
        expect.stringMatching(/December/),
      ]);
    });
  });

  it('says when nothing matches', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/journal');
    await seed(services);
    await router.navigate('/journal/entries');
    await user.type(await screen.findByLabelText('Search titles and text'), 'volcano');
    expect(await screen.findByText('No entries match.')).toBeInTheDocument();
  });
});

describe('calendar', () => {
  it('marks days with entries and lists a selected day without copying records', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/journal');
    await seed(services, { title: 'Harbour walk', entryDate: day('2026-12-03') });
    await router.navigate('/calendar?date=2026-12-01');
    const dayButton = await screen.findByRole('button', {
      name: /(3 December|December 3), 1 journal entry/,
    });
    await user.click(dayButton);
    expect(await screen.findByRole('list', { name: /Entries for/ })).toHaveTextContent(
      'Harbour walk',
    );
    await user.keyboard('{ArrowRight}');
    expect(await screen.findByText('No entries on this day.')).toBeInTheDocument();
    expect(router.state.location.search).toContain('date=2026-12-04');
    const db = services.lock.database();
    expect(await db.query('SELECT count(*) AS n FROM calendar_events')).toEqual([{ n: 0 }]);
  });
});

describe('appearance', () => {
  it('switches between light and dark', async () => {
    const user = userEvent.setup();
    await renderApp('/settings');
    await user.click(await screen.findByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    await user.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.dataset['theme']).toBe('light');
    await user.click(screen.getByRole('radio', { name: 'Match device' }));
  });
});
