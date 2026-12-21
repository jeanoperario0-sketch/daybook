import { BACKUP_EXTENSION, BACKUP_MIME_TYPE, type FileCheck } from '@daybook/application';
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
  HardDrive,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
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

function BackupRow() {
  const backup = useBackup();
  const { saveFile } = useServices().media;
  const last = useLiveQuery([backup], () => backup.last(), []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const create = async () => {
    setBusy(true);
    setMessage(null);
    const result = await backup.create();
    if (!result.ok) {
      setBusy(false);
      setMessage({ text: result.error.message, error: true });
      return;
    }
    const { bytes, fileName, missingFiles } = result.value;
    try {
      const outcome = await saveFile(fileName, bytes, BACKUP_MIME_TYPE);
      setMessage(
        outcome === 'cancelled'
          ? { text: 'The backup was not saved.', error: false }
          : {
              text: `Backup saved (${formatBytes(bytes.length)}).${
                missingFiles > 0
                  ? ` ${plural(missingFiles, 'missing file was', 'missing files were')} left out.`
                  : ''
              }`,
              error: false,
            },
      );
    } catch {
      setMessage({ text: 'The backup could not be saved there. Try another place.', error: true });
    }
    setBusy(false);
  };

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
          {message && (
            <span
              role={message.error ? 'alert' : 'status'}
              className={cn('mt-2 block', message.error ? 'text-destructive' : 'text-foreground')}
            >
              {message.text}
            </span>
          )}
        </>
      }
    >
      <Button variant="outline" onClick={() => void create()} disabled={busy}>
        {busy ? 'Making backup…' : 'Create backup'}
      </Button>
    </Row>
  );
}

function RestoreRow() {
  const backup = useBackup();
  const navigate = useNavigate();
  const toast = useToast();
  const fileId = useId();
  const keyId = useId();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<{ bytes: Uint8Array; createdAt: string } | null>(null);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const choose = async (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    input.value = '';
    setFile(null);
    setProblem(null);
    if (!chosen) return;
    const bytes = new Uint8Array(await chosen.arrayBuffer());
    const described = await backup.describe(bytes);
    if (!described.ok) return setProblem(described.error.message);
    setFile({ bytes, createdAt: described.value.createdAt });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (file && recoveryKey.trim()) setConfirming(true);
  };

  const restore = async () => {
    if (!file) return;
    setRestoring(true);
    const result = await backup.restore(file.bytes, recoveryKey);
    setRestoring(false);
    if (!result.ok) {
      setProblem(result.error.message);
      return;
    }
    setRecoveryKey('');
    setFile(null);
    setOpen(false);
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
          {open && (
            <form
              onSubmit={submit}
              aria-label="Restore from a backup"
              className="mt-4 grid gap-4 rounded-lg bg-muted p-4"
            >
              <div>
                <label htmlFor={fileId} className={fieldLabel}>
                  Backup file
                </label>
                <input
                  id={fileId}
                  type="file"
                  accept={`${BACKUP_EXTENSION},application/octet-stream`}
                  onChange={(event) => void choose(event.currentTarget)}
                  className="block w-full text-sm text-foreground file:mr-3 file:rounded-md file:border file:bg-card file:px-3 file:py-2 file:text-sm file:font-bold"
                />
                {file && (
                  <p className="mt-2 font-mono text-xs text-foreground">
                    Backup made {dateTime.format(new Date(file.createdAt))}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor={keyId} className={fieldLabel}>
                  Recovery key
                </label>
                <input
                  id={keyId}
                  value={recoveryKey}
                  onChange={(event) => setRecoveryKey(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X"
                  className={cn(field, 'w-full font-mono tracking-wider')}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  The key that was current when the backup was made.
                </p>
              </div>
              {problem && (
                <p role="alert" className="text-sm text-destructive">
                  {problem}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={!file || !recoveryKey.trim() || restoring}>
                  {restoring ? 'Restoring…' : 'Restore backup'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setOpen(false);
                    setProblem(null);
                    setFile(null);
                    setRecoveryKey('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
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
            by the backup from {file ? dateTime.format(new Date(file.createdAt)) : 'this file'}.
            This cannot be undone, so make a backup of this Daybook first if you may need it.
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
        <RestoreRow />
      </Card>
    </>
  );
}
