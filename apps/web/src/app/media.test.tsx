import type { JournalEntryId, LocalDate } from '@daybook/core';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestBackupFolder } from '@daybook/application/testing';
import { renderApp } from '../test/render-app';

type Services = Awaited<ReturnType<typeof renderApp>>['services'];

const seed = async (services: Services, title = 'Harbour walk') => {
  const id = crypto.randomUUID() as JournalEntryId;
  const result = await services.journal.create(id, {
    entryDate: '2026-12-03' as LocalDate,
    title,
    body: 'Gulls over the water.',
    status: 'saved',
    isFavorite: false,
    categoryId: null,
    tagNames: [],
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const jpegFile = (name: string, label = name) =>
  new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4]), label], name, { type: 'image/jpeg' });

const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 1, 2, 3]);

/** A microphone and recorder that hand back a small WebM file. */
const stubRecording = () => {
  const stop = vi.fn();
  class FakeRecorder {
    static isTypeSupported = (type: string) => type.startsWith('audio/webm');
    state: 'inactive' | 'recording' | 'paused' = 'inactive';
    mimeType = 'audio/webm';
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start() {
      this.state = 'recording';
    }
    pause() {
      this.state = 'paused';
    }
    resume() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob([webm], { type: 'audio/webm' }) });
      this.onstop?.();
    }
  }
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
  });
  return { stop };
};

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('photos on a journal entry', () => {
  it('adds photos, refuses files that are not photos, and shows them as prints', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { services, media } = await renderApp('/journal');
    const entry = await seed(services);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));
    await screen.findByRole('heading', { name: 'Photos and voice notes' });

    await user.upload(screen.getByTestId('photo-input'), [
      jpegFile('Pier.jpg'),
      new File(['<svg onload="x()"/>'], 'trick.jpg', { type: 'image/jpeg' }),
      jpegFile('Broken.jpg', 'undecodable'),
    ]);

    expect(await screen.findByText('Photo added')).toBeInTheDocument();
    const problems = await screen.findByRole('alert');
    expect(problems).toHaveTextContent('trick: Only photos');
    expect(problems).toHaveTextContent('Broken: This photo could not be opened');
    const prints = await screen.findByRole('list', { name: 'Photos' });
    expect(within(prints).getByRole('button', { name: 'Pier, photo 1 of 1' })).toBeInTheDocument();
    expect(screen.getByText('1 photo')).toBeInTheDocument();

    // Two encrypted files (photo and thumbnail); the bytes on "disk" are not the photo.
    expect(media.files.size).toBe(2);
    const stored = new TextDecoder('latin1').decode([...media.files.values()][0]);
    expect(stored).not.toContain('Pier');
    expect(await services.media.list(entry.id)).toHaveLength(1);
    // The browser was asked to keep Daybook's storage.
    expect(await media.adapters.persistence.persisted()).toBe(true);
  });

  it('opens a photo full screen and removes it with undo', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/journal');
    const entry = await seed(services);
    const added = await services.media.attachPhoto(
      entry.id,
      new Uint8Array([0xff, 0xd8, 0xff, 1]),
      'Pier',
    );
    if (!added.ok) throw new Error(added.error.message);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));

    await user.click(await screen.findByRole('button', { name: 'Pier, photo 1 of 1' }));
    const viewer = await screen.findByRole('dialog');
    expect(await within(viewer).findByRole('img', { name: 'Pier' })).toHaveAttribute(
      'src',
      expect.stringMatching(/^blob:/),
    );
    expect(within(viewer).getByText(/1600 × 1200/)).toBeInTheDocument();

    await user.click(within(viewer).getByRole('button', { name: 'Remove photo' }));
    expect(await screen.findByText('Photo removed')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await services.media.list(entry.id)).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Photo restored')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Pier, photo 1 of 1' })).toBeInTheDocument();
  });

  it('shows a missing file plainly instead of a broken image', async () => {
    const user = userEvent.setup();
    const { services, media } = await renderApp('/journal');
    const entry = await seed(services);
    const added = await services.media.attachPhoto(
      entry.id,
      new Uint8Array([0xff, 0xd8, 0xff, 1]),
      'Pier',
    );
    if (!added.ok) throw new Error(added.error.message);
    for (const id of [...media.files.keys()]) await media.store.delete(id);

    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));
    await user.click(
      await screen.findByRole('button', { name: 'Pier, photo 1 of 1, file missing' }),
    );
    const viewer = await screen.findByRole('dialog');
    expect(await within(viewer).findByRole('alert')).toHaveTextContent('Remove it here');
  });

  it('removes the photos of a new entry that is discarded', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { services, media } = await renderApp('/journal');
    await user.click(await screen.findByRole('link', { name: /New entry/ }));
    await user.upload(await screen.findByTestId('photo-input'), jpegFile('Pier.jpg'));
    expect(await screen.findByText(/Save the entry to keep these/)).toBeInTheDocument();
    expect(media.files.size).toBe(2);

    await user.click(screen.getByRole('button', { name: 'Discard entry' }));
    await waitFor(async () => expect((await services.media.totals()).photos).toBe(0));
  });
});

describe('voice notes', () => {
  it('records with pause and resume, saves, renames and deletes with undo', async () => {
    const { stop } = stubRecording();
    const user = userEvent.setup();
    const { services } = await renderApp('/journal');
    const entry = await seed(services);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));

    await user.click(await screen.findByRole('button', { name: 'Record voice note' }));
    const recorder = await screen.findByRole('group', { name: 'Voice recorder' });
    expect(await within(recorder).findByText('Recording')).toBeInTheDocument();
    await user.click(within(recorder).getByRole('button', { name: 'Pause' }));
    expect(within(recorder).getByText('Paused')).toBeInTheDocument();
    await user.click(within(recorder).getByRole('button', { name: 'Resume' }));
    await user.click(within(recorder).getByRole('button', { name: 'Stop and save' }));

    expect(await screen.findByText('Voice note saved')).toBeInTheDocument();
    expect(stop).toHaveBeenCalled();
    const notes = await screen.findByRole('list', { name: 'Voice notes' });
    const [note] = await services.media.list(entry.id);
    expect(note).toMatchObject({ kind: 'audio', mimeType: 'audio/webm' });
    expect(within(notes).getByText(note!.name)).toBeInTheDocument();

    await user.click(within(notes).getByRole('button', { name: `Rename ${note!.name}` }));
    const name = within(notes).getByLabelText('Name for this voice note');
    await user.clear(name);
    await user.type(name, 'Foghorn{Enter}');
    expect(await within(notes).findByText('Foghorn')).toBeInTheDocument();

    await user.click(within(notes).getByRole('button', { name: 'Play Foghorn' }));
    await waitFor(() => expect(document.querySelector('audio')).toHaveAttribute('src'));

    await user.click(within(notes).getByRole('button', { name: 'Delete Foghorn' }));
    expect(await screen.findByText('Voice note removed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Foghorn')).toBeInTheDocument();
  });

  it('explains when the microphone is not allowed', async () => {
    stubRecording();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          throw new DOMException('denied', 'NotAllowedError');
        },
      },
    });
    const user = userEvent.setup();
    const { services } = await renderApp('/journal');
    await seed(services);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));
    await user.click(await screen.findByRole('button', { name: 'Record voice note' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not allowed to use the microphone');
  });

  it('says so when the browser cannot record', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/journal');
    await seed(services);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));
    expect(await screen.findByText(/cannot record audio/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record voice note' })).not.toBeInTheDocument();
  });

  it('keeps a recording that is running when Daybook locks', async () => {
    stubRecording();
    const user = userEvent.setup();
    const { services, lock } = await renderApp('/journal');
    const entry = await seed(services);
    await user.click(await screen.findByRole('link', { name: /Harbour walk/ }));
    await user.click(await screen.findByRole('button', { name: 'Record voice note' }));
    await screen.findByText('Recording');
    await act(() => lock.lock('manual'));
    await lock.unlock('482915');
    expect(await services.media.list(entry.id)).toHaveLength(1);
  });
});

describe('storage and backup settings', () => {
  it('shows storage, checks files, and makes an encrypted backup that restores', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { services, media, recoveryKey } = await renderApp('/settings');
    const entry = await seed(services, 'Lighthouse');
    await services.media.attachPhoto(entry.id, new Uint8Array([0xff, 0xd8, 0xff, 1]), 'Lamp');

    expect(await screen.findByText('1 photo · 0 voice notes · 4 B')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep my data on this device' }));
    expect(await screen.findByText(/has agreed to keep it/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Check files' }));
    expect(
      await screen.findByText('Checked 1 photo or voice note. All are complete.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create backup' }));
    expect(await screen.findByText(/^Backup saved \(/)).toBeInTheDocument();
    expect(media.saved).toHaveLength(1);
    const [backup] = media.saved;
    expect(backup!.name).toMatch(/^daybook-backup-\d{4}-\d{2}-\d{2}\.daybook$/);
    expect(new TextDecoder('latin1').decode(backup!.bytes)).not.toContain('Lighthouse');
    expect(await screen.findByText(/^Last backup /)).toBeInTheDocument();

    // Change the diary, then restore the backup over it.
    await services.journal.remove(entry.id);
    await seed(services, 'Written after the backup');
    await user.click(screen.getByRole('button', { name: 'Restore…' }));
    const form = screen.getByRole('form', { name: 'Choose a backup' });
    await user.upload(
      within(form).getByLabelText('Backup file'),
      new File([new Uint8Array(backup!.bytes)], backup!.name),
    );
    expect(await within(form).findByText(/· made .* · Daybook /)).toBeInTheDocument();
    await user.type(within(form).getByLabelText('Recovery key'), 'WRONG-KEY');
    await user.click(within(form).getByRole('button', { name: 'Check the backup' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(/seven groups of four/);

    await user.clear(within(form).getByLabelText('Recovery key'));
    await user.type(within(form).getByLabelText('Recovery key'), recoveryKey!);
    await user.click(within(form).getByRole('button', { name: 'Check the backup' }));

    // The preview compares the backup with what is here, and nothing has changed yet.
    const preview = await screen.findByRole('region', { name: 'Backup to restore' });
    const ledger = within(preview).getByRole('table');
    expect(within(ledger).getByRole('columnheader', { name: 'In backup' })).toBeInTheDocument();
    expect(within(ledger).getByRole('columnheader', { name: 'Here now' })).toBeInTheDocument();
    const entries = within(ledger).getByRole('row', { name: /Journal entries/ });
    expect(
      within(entries)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['1', '1']);
    expect(within(preview).getByText(/added or changed after this backup/)).toBeInTheDocument();
    expect(await services.journal.get(entry.id)).toBeFalsy();

    await user.click(within(preview).getByRole('button', { name: 'Back up this Daybook first' }));
    expect(await within(preview).findByText(/^Backup saved \(/)).toBeInTheDocument();
    expect(media.saved).toHaveLength(2);

    await user.click(within(preview).getByRole('button', { name: 'Replace with the backup' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Replace with the backup',
      }),
    );
    expect(await screen.findByText('Backup restored')).toBeInTheDocument();
    expect((await services.journal.get(entry.id))?.title).toBe('Lighthouse');
    expect(await services.media.list(entry.id)).toHaveLength(1);
  });

  it('backs up to a phone folder by itself once a folder is chosen', async () => {
    const folder = createTestBackupFolder('Daybook backups');
    await renderApp('/settings', { backupFolder: folder.folder });
    const user = userEvent.setup();
    const row = (await screen.findByRole('heading', { name: 'Automatic backup' })).closest(
      'div',
    )!.parentElement!;
    await user.click(within(row).getByRole('button', { name: 'Choose folder' }));
    expect(
      await within(row).findByText(/^Folder: Daybook backups · Last saved /),
    ).toBeInTheDocument();
    expect(folder.files.size).toBe(1);
    const first = [...folder.files.values()][0];

    await user.click(within(row).getByRole('button', { name: 'Back up now' }));
    // A second backup in the same second replaces the first: each has its own random key.
    await waitFor(() => expect([...folder.files.values()].at(-1)).not.toBe(first));

    await user.click(within(row).getByRole('button', { name: 'Turn off' }));
    expect(await within(row).findByRole('button', { name: 'Choose folder' })).toBeInTheDocument();
    expect(folder.files.size).toBeGreaterThan(0);
  });

  it('refuses a file that is not a backup', async () => {
    const user = userEvent.setup({ applyAccept: false });
    await renderApp('/settings');
    await user.click(await screen.findByRole('button', { name: 'Restore…' }));
    const form = screen.getByRole('form', { name: 'Choose a backup' });
    await user.upload(within(form).getByLabelText('Backup file'), new File(['hello'], 'notes.txt'));
    expect(await within(form).findByRole('alert')).toHaveTextContent(/not a Daybook backup/);
    expect(within(form).getByRole('button', { name: 'Check the backup' })).toBeDisabled();
  });
});

describe('restoring on a new installation', () => {
  it('opens a backup with the recovery key, then sets a PIN and restores it', async () => {
    const user = userEvent.setup();
    const first = await renderApp('/settings');
    const entry = await seed(first.services, 'Lighthouse');
    await first.services.media.attachPhoto(entry.id, new Uint8Array([0xff, 0xd8, 0xff, 1]), 'Lamp');
    const made = await first.services.backup.create();
    if (!made.ok) throw new Error(made.error.message);
    const recoveryKey = first.recoveryKey!;
    first.unmount();

    const second = await renderApp('/', { start: 'new' });
    expect(await screen.findByRole('heading', { name: 'Choose a PIN' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore from a backup' }));
    const form = await screen.findByRole('form', { name: 'Choose a backup' });
    await user.upload(
      within(form).getByLabelText('Backup file'),
      new File([new Uint8Array(made.value.bytes)], made.value.fileName),
    );
    await user.type(within(form).getByLabelText('Recovery key'), recoveryKey);
    await user.click(within(form).getByRole('button', { name: 'Check the backup' }));

    expect(
      await screen.findByRole('heading', { name: 'This backup is complete' }),
    ).toBeInTheDocument();
    const ledger = screen.getByRole('table');
    expect(within(ledger).queryByRole('columnheader', { name: 'Here now' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Choose a PIN' }));
    await user.keyboard('739164');
    await user.keyboard('739164');

    // No recovery key screen: the key the person already has stays theirs.
    await waitFor(
      async () => expect((await second.services.journal.get(entry.id))?.title).toBe('Lighthouse'),
      { timeout: 8000 },
    );
    expect(await second.services.media.list(entry.id)).toHaveLength(1);
    expect(second.lock.getSnapshot().recoveryKeyVerified).toBe(true);
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: /PIN|Restoring|recovery key/i })).toBeNull(),
    );
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
  });
});
