import { featureModules } from '@daybook/features';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/render-app';

describe('application shell', () => {
  it('renders the dashboard at /', async () => {
    await renderApp('/');
    expect(await screen.findByText('Your daybook')).toBeInTheDocument();
    expect(document.title).toBe('Dashboard · Daybook');
  });

  it.each(featureModules.filter((feature) => feature.path !== '/'))(
    'renders the $title placeholder page',
    async ({ path, title }) => {
      await renderApp(path);
      expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
      expect(document.title).toBe(`${title} · Daybook`);
    },
  );

  it('lists every area in the desktop sidebar', async () => {
    await renderApp('/');
    const [sidebar] = screen.getAllByRole('navigation', { name: 'Main' });
    for (const feature of featureModules) {
      expect(within(sidebar!).getByRole('link', { name: feature.title })).toBeInTheDocument();
    }
  });

  it('navigates from the sidebar and marks the current page', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp('/');
    const [sidebar] = screen.getAllByRole('navigation', { name: 'Main' });

    await user.click(within(sidebar!).getByRole('link', { name: 'Journal' }));

    expect(router.state.location.pathname).toBe('/journal');
    expect(await screen.findByRole('heading', { level: 1, name: 'Journal' })).toBeInTheDocument();
    expect(within(sidebar!).getByRole('link', { name: 'Journal' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('opens the mobile "More" sheet and navigates to an area in it', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp('/');

    await user.click(screen.getByRole('button', { name: 'More' }));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByRole('link', { name: /Habits/ }));

    expect(router.state.location.pathname).toBe('/habits');
    expect(await screen.findByRole('heading', { level: 1, name: 'Habits' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'More' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows a way back from an unknown address', async () => {
    await renderApp('/nowhere');
    expect(await screen.findByRole('heading', { name: 'No page here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the dashboard' })).toHaveAttribute('href', '/');
  });
});

describe('about Daybook', () => {
  it('shows the version, build, data format and how Daybook is running', async () => {
    await renderApp('/settings');
    const about = await screen.findByRole('heading', { name: 'About' });
    const card = about.nextElementSibling as HTMLElement;
    const value = (label: string) =>
      within(card).getByText(label).nextElementSibling?.textContent ?? '';

    expect(value('Version')).toMatch(/^\d+\.\d+\.\d+$|^0\.0\.0-dev$/);
    expect(value('Build')).toMatch(/^\d+$/);
    expect(value('Data format')).toMatch(/^Schema \d+$/);
    expect(value('Running as')).toBe('Web browser');
  });
});
