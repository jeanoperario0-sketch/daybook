import { describe, expect, it, vi } from 'vitest';
import { autoBackupFileName } from './backup/auto-backup';
import {
  createTestBackupFolder,
  createTestDevice,
  createTestEntry,
  resultValue as value,
} from './testing';

const MINUTE = 60_000;

const setup = async () => {
  const folder = createTestBackupFolder();
  const device = await createTestDevice({ backupFolder: folder.folder });
  const auto = device.services.autoBackup;
  if (!auto) throw new Error('no automatic backups');
  return { ...device, folder, auto };
};

describe('automatic backups', () => {
  it('names backups so they sort by time', () => {
    expect(autoBackupFileName('2026-12-21T08:44:40.123Z')).toBe(
      'daybook-auto-2026-12-21-084440.daybook',
    );
  });

  it('is off until a folder is chosen, then saves a backup there straight away', async () => {
    const { services, folder, auto, recoveryKey } = await setup();
    await auto.refresh();
    expect(auto.getSnapshot().folder).toBeNull();

    await createTestEntry(services, 'Before the folder');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(folder.files.size).toBe(0);

    expect(await auto.choose()).toBe('chosen');
    expect(folder.files.size).toBe(1);
    const [name, bytes] = [...folder.files][0]!;
    expect(name).toMatch(/^daybook-auto-\d{4}-\d{2}-\d{2}-\d{6}\.daybook$/);
    expect(auto.getSnapshot()).toMatchObject({
      folder: { name: 'Daybook', latest: name },
      pending: false,
      saving: false,
      problem: null,
    });

    // It is an ordinary encrypted backup: it opens with the recovery key alone.
    const preview = value(await services.backup.prepareRestore(bytes!, recoveryKey));
    expect(preview.backup.journalEntries).toBe(1);
  });

  it('saves again after changes and keeps the newest three', async () => {
    const { services, folder, auto, advance } = await setup();
    await auto.choose();
    for (const title of ['Tide', 'Kelp', 'Gull', 'Buoy']) {
      advance(MINUTE);
      await createTestEntry(services, title);
      expect(auto.getSnapshot().pending).toBe(true);
      await vi.waitFor(() => expect(auto.getSnapshot().pending).toBe(false));
      await vi.waitFor(() => expect(auto.getSnapshot().saving).toBe(false));
    }
    expect(folder.files.size).toBe(3);
    const newest = folder.files.get([...folder.files.keys()].sort().at(-1)!);
    expect(newest!.length).toBeGreaterThan(0);
  });

  it('does not save while locked, and catches up after the next unlock', async () => {
    const { services, folder, auto, restart, advance } = await setup();
    await auto.choose();
    advance(MINUTE);
    await createTestEntry(services, 'Written just before locking');
    await services.lock.lock();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(folder.files.size).toBe(1);

    advance(MINUTE);
    const next = await restart(services);
    await vi.waitFor(() => expect(folder.files.size).toBe(2));
    expect(next.autoBackup?.getSnapshot().folder?.name).toBe('Daybook');
  });

  it('says so when the folder can no longer be reached', async () => {
    const { services, folder, auto, advance } = await setup();
    await auto.choose();
    folder.lose();
    advance(MINUTE);
    await createTestEntry(services, 'Nowhere to go');
    await vi.waitFor(() => expect(auto.getSnapshot().folderLost).toBe(true));
    expect(auto.getSnapshot()).toMatchObject({
      folder: null,
      pending: true,
      problem: 'Daybook can no longer reach the backup folder. Choose it again.',
    });
  });

  it('changes nothing when the picker is cancelled, and stops when turned off', async () => {
    const { services, folder, auto, advance } = await setup();
    folder.cancelNextChoice();
    expect(await auto.choose()).toBe('cancelled');
    expect(auto.getSnapshot().folder).toBeNull();

    const other = createTestBackupFolder();
    const device = await createTestDevice({ backupFolder: other.folder });
    const on = device.services.autoBackup!;
    await on.choose();
    await on.turnOff();
    device.advance(MINUTE);
    await createTestEntry(device.services, 'After turning off');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(other.files.size).toBe(1);
    expect(on.getSnapshot().folder).toBeNull();

    advance(MINUTE);
    await createTestEntry(services, 'Never chosen');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(folder.files.size).toBe(0);
  });
});
