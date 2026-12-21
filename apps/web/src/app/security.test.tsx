import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderApp, TEST_PIN } from '../test/render-app';

const NEW_PIN = '730264';

describe('first-run setup', () => {
  it('sets a PIN, shows the recovery key once and requires it to be typed back', async () => {
    const user = userEvent.setup();
    await renderApp('/', { start: 'new' });
    expect(screen.getByRole('heading', { name: 'Choose a PIN' })).toBeInTheDocument();
    expect(screen.queryByText('Your daybook')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Choose a six-digit PIN'), '111111');
    expect(await screen.findByText(/not one repeated digit/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Choose a six-digit PIN'), TEST_PIN);
    await user.type(await screen.findByLabelText('Type it again'), '999999');
    expect(await screen.findByText(/did not match/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Choose a six-digit PIN'), TEST_PIN);
    await user.type(await screen.findByLabelText('Type it again'), TEST_PIN);

    const groups = await screen.findByRole('list', { name: /Recovery key/ }, { timeout: 5000 });
    const recoveryKey = within(groups)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
      .join('-');
    expect(recoveryKey).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){6}$/);

    await user.click(screen.getByRole('button', { name: 'I have written it down' }));
    const input = screen.getByLabelText('Recovery key');
    await user.type(input, 'AAAA-BBBB');
    await user.click(screen.getByRole('button', { name: 'Confirm recovery key' }));
    expect(await screen.findByText(/does not match/)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, recoveryKey.toLowerCase().replaceAll('-', ' '));
    await user.click(screen.getByRole('button', { name: 'Confirm recovery key' }));
    expect(await screen.findByText('Your daybook')).toBeInTheDocument();
  }, 20_000);
});

describe('lock screen', () => {
  it('starts locked and shows no app content', async () => {
    await renderApp('/journal', { start: 'locked' });
    expect(screen.getByRole('heading', { name: 'Daybook is locked' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Journal' })).not.toBeInTheDocument();
  });

  it('rejects a wrong PIN, then unlocks with the right one', async () => {
    const user = userEvent.setup();
    await renderApp('/journal', { start: 'locked' });
    await user.type(screen.getByLabelText('PIN'), '000001');
    expect(await screen.findByText(/That PIN is not right. 4 tries left/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('PIN'), TEST_PIN);
    expect(await screen.findByRole('heading', { level: 1, name: 'Journal' })).toBeInTheDocument();
  });

  it('explains a failure that throws instead of spinning forever', async () => {
    const user = userEvent.setup();
    const { lock } = await renderApp('/', { start: 'locked' });
    // For example, the PIN code's module could not be fetched while offline.
    vi.spyOn(lock, 'unlock').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await user.type(screen.getByLabelText('PIN'), TEST_PIN);
    expect(
      await screen.findByText(/Part of Daybook could not load.*\(TypeError: Failed to fetch\)/),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('PIN')).toBeEnabled());
  });

  it('makes the person wait after five wrong PINs', async () => {
    const user = userEvent.setup();
    await renderApp('/', { start: 'locked' });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await waitFor(() => expect(screen.getByLabelText('PIN')).toBeEnabled());
      await user.type(screen.getByLabelText('PIN'), '000001');
    }
    expect(await screen.findByText(/Try again in 30 seconds/)).toBeInTheDocument();
    expect(screen.getByLabelText('PIN')).toBeDisabled();
  });

  it('locks from the sidebar', async () => {
    const user = userEvent.setup();
    const { lock } = await renderApp('/');
    await user.click(screen.getAllByRole('button', { name: 'Lock Daybook' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Daybook is locked' })).toBeInTheDocument();
    expect(lock.getSnapshot().status).toBe('locked');
    expect(() => lock.database()).toThrow();
  });

  it('resets a forgotten PIN with the recovery key', async () => {
    const user = userEvent.setup();
    const { recoveryKey, lock } = await renderApp('/', { start: 'locked' });
    await user.click(screen.getByRole('button', { name: 'Forgot your PIN?' }));
    await user.type(screen.getByLabelText('Recovery key'), recoveryKey!);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.type(await screen.findByLabelText('New PIN'), NEW_PIN);
    await user.type(await screen.findByLabelText('Confirm new PIN'), NEW_PIN);
    expect(await screen.findByText('Your daybook')).toBeInTheDocument();

    await lock.lock();
    expect((await lock.unlock(TEST_PIN)).ok).toBe(false);
    expect((await lock.unlock(NEW_PIN)).ok).toBe(true);
  });
});

describe('settings security section', () => {
  it('changes the PIN and the auto-lock time', async () => {
    const user = userEvent.setup();
    const { lock } = await renderApp('/settings');
    await user.click(await screen.findByRole('button', { name: 'Change PIN' }));
    const form = screen.getByRole('form', { name: 'Change PIN' });
    await user.type(within(form).getByLabelText('Current PIN'), TEST_PIN);
    await user.type(within(form).getByLabelText('New PIN'), NEW_PIN);
    await user.type(within(form).getByLabelText('New PIN again'), NEW_PIN);
    await user.click(within(form).getByRole('button', { name: 'Save new PIN' }));
    expect(await screen.findByText(/PIN changed/)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/Lock when Daybook has not been used/), '15');
    await waitFor(() => expect(lock.getSnapshot().autoLockMinutes).toBe(15));
  });

  it('writes nothing to the console during the security flows', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method),
    );
    const user = userEvent.setup();
    await renderApp('/', { start: 'locked' });
    await user.type(screen.getByLabelText('PIN'), '000001');
    await screen.findByText(/not right/);
    await user.type(screen.getByLabelText('PIN'), TEST_PIN);
    await screen.findByText('Your daybook');
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
