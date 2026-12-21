import { BACKUP_MIME_TYPE, type AutoBackupService, type FileCheck } from '@daybook/application';
import { formatBytes } from '@daybook/core';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  Card,
  cn,
} from '@daybook/ui';
import {
  ArchiveRestore,
  DatabaseBackup,
  FileSearch,
  FolderSync,
  HardDrive,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { ChooseBackup, type ChosenBackup } from '../backup/ChooseBackup';
import { RestoreLedger } from '../backup/RestoreLedger';
import { useServices } from '../shared/services-context';
import { field, fieldLabel, plural } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { useBackup, useLiveQuery, useMedia } from '../shared/use-journal-query';

function Row({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b p-5 last:border-b-0 sm:flex-row sm:items-start">
      <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <h3 className="font-bold">{title}</h3>
        <div className="mt-1 text-sm text-muted-foreground">{description}</div>
      </div>
      {children && <div className="sm:shrink-0">{children}</div>}
    </div>
  );
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function StorageRow() {
  const media = useMedia();
  const { persistence } = useServices().media;
  const totals = useLiveQuery([media], () => media.totals(), []);
  const kept = useLiveQuery([media], () => persistence.persisted(), [persistence]);
  const usage = useLiveQuery([media], () => persistence.estimate(), [persistence]);
  const [asked, setAsked] = useState<boolean | null>(null);
  const persisted = asked ?? kept.data;

  const summary = totals.data
    ? [
        plural(totals.data.photos, 'photo', 'photos'),
        plural(totals.data.recordings, 'voice note', 'voice notes'),
        formatBytes(totals.data.bytes),
      ].join(' · ')
    : '…';

  return (
    <Row
      icon={HardDrive}
      title="Photos and voice notes"
      description={
        <>
          <span className="block font-mono text-xs text-foreground">{summary}</span>
          <span className="mt-2 block">
            {persistence.kind === 'app-private'
              ? 'Encrypted in Daybook’s private storage on this device. Other apps cannot open it, and it is removed with Daybook.'
              : persisted
                ? 'Encrypted in this browser’s storage. The browser has agreed to keep it until you remove it.'
                : 'Encrypted in this browser’s storage. The browser may clear it when the device runs low on space, so keep a backup.'}
          </span>
          {usage.data && usage.data.quota > 0 && (
            <span className="mt-1 block font-mono text-xs">
              {formatBytes(usage.data.usage)} used of {formatBytes(usage.data.quota)} available to
              Daybook
            </span>
          )}
        </>
      }
    >
      {persistence.kind === 'browser' && persisted === false && (
        <Button variant="outline" onClick={() => void persistence.request().then(setAsked)}>
          Keep my data on this device
        </Button>
      )}
    </Row>
  );
}

function CheckRow() {
  const media = useMedia();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<FileCheck | string | null>(null);

  const check = async () => {
    setChecking(true);
    const outcome = await media.checkFiles();
    setChecking(false);
    setResult(outcome.ok ? outcome.value : outcome.error.message);
  };

  return (
    <Row
      icon={FileSearch}
      title="Check files"
      description={
        <>
          Opens every photo and voice note to make sure it is complete, and clears out files no
          entry uses any more.
          {result !== null && (
            <span role="status" className="mt-3 block text-foreground">
              {typeof result === 'string' ? (
                result
              ) : result.missing.length === 0 ? (
                `Checked ${plural(result.checked, 'photo or voice note', 'photos and voice notes')}. All are complete.`
              ) : (
                <>
                  {plural(
                    result.missing.length,
                    'photo or voice note is',
                    'photos or voice notes are',
                  )}{' '}
                  missing or damaged:
                  <ul className="mt-2 space-y-1">
                    {result.missing.map((item) => (
                      <li key={item.id}>
                        <Link
                          to={`/journal/${item.ownerId}`}
                          className="font-bold text-primary underline-offset-4 hover:underline"
                        >
                          {item.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <span className="mt-2 block text-muted-foreground">
                    Open the entry to remove them, or restore a backup that has them.
                  </span>
                </>
              )}
              {typeof result !== 'string' && result.orphansRemoved > 0 && (
                <span className="mt-1 block text-muted-foreground">
                  Cleared {plural(result.orphansRemoved, 'unused file', 'unused files')}.
                </span>
              )}
            </span>
          )}
        </>
      }
    >
      <Button variant="outline" onClick={() => void check()} disabled={checking}>
        {checking ? 'Checking…' : 'Check files'}
      </Button>
    </Row>
  );
}

/** Makes a backup and saves it where the person chooses. Shared by the backup row and the restore preview. */
function useSaveBackup() {
  const backup = useBackup();
  const { saveFile } = useServices().media;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean; saved: boolean } | null>(
    null,
  );

  const save = async () => {
    setBusy(true);
    setMessage(null);
    const result = await backup.create();
    if (!result.ok) {
      setBusy(false);
      setMessage({ text: result.error.message, error: true, saved: false });
      return;
    }
    const { bytes, fileName, missingFiles } = result.value;
    try {
      const outcome = await saveFile(fileName, bytes, BACKUP_MIME_TYPE);
      setMessage(
        outcome === 'cancelled'
          ? { text: 'The backup was not saved.', error: false, saved: false }
          : {
              text: `Backup saved (${formatBytes(bytes.length)}).${
                missingFiles > 0
                  ? ` ${plural(missingFiles, 'missing file was', 'missing files were')} left out.`
                  : ''
              }`,
              error: false,
              saved: true,
            },
      );
    } catch {
      setMessage({
        text: 'The backup could not be saved there. Try another place.',
        error: true,
        saved: false,
      });
    }
    setBusy(false);
  };

  return { save, busy, message };
}

function Message({ message }: { message: { text: string; error: boolean } | null }) {
  if (!message) return null;
  return (
    <span
      role={message.error ? 'alert' : 'status'}
      className={cn('mt-2 block', message.error ? 'text-destructive' : 'text-foreground')}
    >
      {message.text}
    </span>
  );
}

/** Older installations: backups need the recovery key confirmed once. */
function EnableBackups() {
  const backup = useBackup();
  const keyId = useId();
  const [recoveryKey, setRecoveryKey] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const enable = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await backup.enable(recoveryKey);
    setBusy(false);
    if (result.ok) setRecoveryKey('');
    else setProblem(result.error.message);
  };

  return (
    <form
      onSubmit={(event) => void enable(event)}
      aria-label="Turn on backups"
      className="mt-4 grid gap-3 rounded-lg bg-muted p-4"
    >
      <p className="text-foreground">
        Backups open with your recovery key alone, on any device. Type it once to turn them on.
      </p>
      <div>
        <label htmlFor={keyId} className={fieldLabel}>
          Recovery key
        </label>
        <input
          id={keyId}
          value={recoveryKey}
          onChange={(event) => {
            setRecoveryKey(event.target.value);
            setProblem(null);
          }}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
          aria-invalid={problem ? true : undefined}
          className={cn(field, 'w-full font-mono tracking-wider uppercase')}
        />
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div>
        <Button type="submit" disabled={busy || !recoveryKey.trim()}>
          {busy ? 'Checking…' : 'Turn on backups'}
        </Button>
      </div>
    </form>
  );
}

function BackupRow() {
  const backup = useBackup();
  const last = useLiveQuery([backup], () => backup.last(), []);
  const ready = useLiveQuery([backup], () => backup.ready(), []);
  const { save, busy, message } = useSaveBackup();

  return (
    <Row
      icon={DatabaseBackup}
      title="Back up"
      description={
        <>
          One encrypted file with every entry, list, mood, habit and goal, and all photos and voice
          notes. It opens only with your recovery key, so keep the two apart.
          <span className="mt-1 block font-mono text-xs">
            {last.data
              ? `Last backup ${dateTime.format(new Date(last.data.createdAt))}`
              : 'No backup yet'}
          </span>
          {ready.data === false && <EnableBackups />}
          <Message message={message} />
        </>
      }
    >
      {ready.data !== false && (
        <Button variant="outline" onClick={() => void save()} disabled={busy || !ready.data}>
          {busy ? 'Making backup…' : 'Create backup'}
        </Button>
      )}
    </Row>
  );
}

/** When an automatic backup was made, read from its name (`daybook-auto-2026-12-21-084440.daybook`, UTC). */
const autoBackupTime = (fileName: string): Date | null => {
  const match = /^daybook-auto-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})\.daybook$/.exec(
    fileName,
  );
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  return new Date(Date.UTC(year!, month! - 1, day!, hour!, minute!, second!));
};

function AutoBackupRow({ auto }: { auto: AutoBackupService }) {
  const snapshot = useSyncExternalStore(auto.subscribe, auto.getSnapshot);
  const backup = useBackup();
  const ready = useLiveQuery([backup], () => backup.ready(), []);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void auto.refresh();
  }, [auto]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const { folder, folderLost, saving, pending, problem } = snapshot;
  const latest = folder?.latest ? autoBackupTime(folder.latest) : null;
  const state = saving
    ? 'Saving a backup…'
    : pending
      ? 'Changes waiting to be saved'
      : latest
        ? `Last saved ${dateTime.format(latest)}`
        : 'No backup in this folder yet';

  return (
    <Row
      icon={FolderSync}
      title="Automatic backup"
      description={
        <>
          Daybook saves an encrypted backup to a folder on your phone shortly after you make
          changes, and keeps the newest three. The files stay even if Daybook is uninstalled:
          reinstall it and choose <strong>Restore from a backup</strong>.
          {folder && (
            <span className="mt-1 block font-mono text-xs" role="status">
              {`Folder: ${folder.name} · ${state}`}
            </span>
          )}
          {folderLost && !problem && (
            <span role="alert" className="mt-2 block text-destructive">
              Daybook can no longer reach the backup folder. Choose it again.
            </span>
          )}
          {problem && (
            <span role="alert" className="mt-2 block text-destructive">
              {problem}
            </span>
          )}
        </>
      }
    >
      {ready.data !== false && (
        <div className="flex flex-wrap gap-2 sm:flex-col sm:items-stretch">
          {folder ? (
            <>
              <Button
                variant="outline"
                onClick={() => void act(() => auto.saveNow())}
                disabled={busy || saving}
              >
                Back up now
              </Button>
              <Button variant="ghost" onClick={() => void act(() => auto.choose())} disabled={busy}>
                Change folder
              </Button>
              <Button
                variant="ghost"
                onClick={() => void act(() => auto.turnOff())}
                disabled={busy}
              >
                Turn off
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              onClick={() => void act(() => auto.choose())}
              disabled={busy || !ready.data}
            >
              Choose folder
            </Button>
          )}
        </div>
      )}
    </Row>
  );
}

function RestoreRow() {
  const backup = useBackup();
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<ChosenBackup | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const saveFirst = useSaveBackup();

  const close = () => {
    backup.discardRestore();
    setOpen(false);
    setChosen(null);
    setProblem(null);
  };

  const restore = async () => {
    if (!chosen) return;
    setRestoring(true);
    setProblem(null);
    const result = await backup.applyRestore(chosen.preview.id).catch(() => null);
    setRestoring(false);
    if (!result?.ok) {
      setProblem(
        result?.error.message ??
          'The backup could not be restored. Nothing in this Daybook was changed.',
      );
      if (result?.error.kind === 'expired') setChosen(null);
      return;
    }
    setOpen(false);
    setChosen(null);
    toast({ message: 'Backup restored' });
    void navigate('/');
  };

  return (
    <Row
      icon={ArchiveRestore}
      title="Restore from a backup"
      description={
        <>
          Replaces everything in this Daybook with the backup. Your PIN and security settings on
          this device stay as they are.
          {open && !chosen && (
            <div className="mt-4">
              <ChooseBackup onChecked={setChosen} onCancel={close} />
              {problem && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {problem}
                </p>
              )}
            </div>
          )}
          {open && chosen && (
            <section
              aria-label="Backup to restore"
              className="mt-4 grid gap-4 rounded-lg bg-muted p-4"
            >
              <RestoreLedger preview={chosen.preview} />
              <div className="border-t pt-4">
                <p className="text-foreground">
                  Restoring replaces what is here now. Save a backup of this Daybook first if you
                  may want it back.
                </p>
                <Message message={saveFirst.message} />
              </div>
              {problem && (
                <p role="alert" className="text-sm text-destructive">
                  {problem}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={saveFirst.message?.saved ? 'outline' : 'default'}
                  onClick={() => void saveFirst.save()}
                  disabled={saveFirst.busy || restoring}
                >
                  {saveFirst.busy ? 'Making backup…' : 'Back up this Daybook first'}
                </Button>
                <Button
                  variant={saveFirst.message?.saved ? 'default' : 'outline'}
                  onClick={() => setConfirming(true)}
                  disabled={saveFirst.busy || restoring}
                >
                  {restoring ? 'Restoring…' : 'Replace with the backup'}
                </Button>
                <Button variant="ghost" onClick={close} disabled={restoring}>
                  Cancel
                </Button>
              </div>
            </section>
          )}
        </>
      }
    >
      {!open && (
        <Button variant="outline" onClick={() => setOpen(true)}>
          Restore…
        </Button>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogTitle>Replace everything in this Daybook?</AlertDialogTitle>
          <AlertDialogDescription>
            Entries, lists, moods, habits, goals, events, photos and voice notes here are replaced
            by the backup from{' '}
            {chosen ? dateTime.format(new Date(chosen.preview.info.createdAt)) : 'this file'}. This
            cannot be undone.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep this Daybook</AlertDialogCancel>
            <AlertDialogAction destructive onClick={() => void restore()}>
              Replace with the backup
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Row>
  );
}

/** Settings for where attachments live, checking them, and backups. */
export function StorageSettings() {
  const auto = useServices().app.autoBackup;
  return (
    <>
      <h2 className="mt-10 mb-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
        Storage
      </h2>
      <Card>
        <StorageRow />
        <CheckRow />
      </Card>
      <h2 className="mt-10 mb-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
        Backup
      </h2>
      <Card>
        <BackupRow />
        {auto && <AutoBackupRow auto={auto} />}
        <RestoreRow />
      </Card>
    </>
  );
}
