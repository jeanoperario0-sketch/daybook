import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UpdateNotice } from './UpdateNotice';
import { updateState } from './update-state';

afterEach(() => {
  act(() => updateState.later());
});

describe('update notice', () => {
  it('stays hidden until a new version is waiting', () => {
    render(<UpdateNotice />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('reloads into the new version only when asked', async () => {
    const user = userEvent.setup();
    const reload = vi.fn(async () => undefined);
    render(<UpdateNotice />);

    act(() => updateState.offer(reload));
    const notice = screen.getByRole('region', { name: 'A new version of Daybook is ready' });
    expect(notice).toHaveTextContent('Everything you have saved stays as it is');
    expect(reload).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Reload now' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('"Later" hides the notice without reloading', async () => {
    const user = userEvent.setup();
    const reload = vi.fn(async () => undefined);
    render(<UpdateNotice />);

    act(() => updateState.offer(reload));
    await user.click(screen.getByRole('button', { name: 'Later' }));

    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });
});
