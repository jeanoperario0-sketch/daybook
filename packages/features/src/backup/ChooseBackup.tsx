import type { BackupInfo, RestorePreview } from '@daybook/application';
import { Button, cn } from '@daybook/ui';
import { useId, useState, type FormEvent } from 'react';
import { field, fieldLabel } from '../shared/styles';
import { useBackup } from '../shared/use-journal-query';
import { backupDate } from './dates';

export interface ChosenBackup {
  readonly preview: RestorePreview;
  /** The key that opened it; on a new installation it becomes this Daybook's key. */
  readonly recoveryKey: string;
}

const coverField =
  'w-full rounded-lg border border-white/20 bg-white/[0.06] px-4 py-3 text-white placeholder:text-sidebar-muted-foreground/60 focus-visible:outline-sidebar-ribbon';

/**
 * Choose a backup file and type the recovery key; the backup is opened and
 * checked in full before anything is shown, and nothing is changed.
 */
export function ChooseBackup({
  tone = 'paper',
  onChecked,
  onCancel,
  cancelLabel = 'Cancel',
}: {
  tone?: 'paper' | 'cover';
  onChecked: (chosen: ChosenBackup) => void;
  onCancel: () => void;
  cancelLabel?: string;
}) {
  const backup = useBackup();
  const fileId = useId();
  const keyId = useId();
  const hintId = useId();
  const [file, setFile] = useState<{ bytes: Uint8Array; name: string; info: BackupInfo } | null>(
    null,
  );
  const [recoveryKey, setRecoveryKey] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const cover = tone === 'cover';

  const choose = async (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    input.value = '';
    setFile(null);
    setProblem(null);
    if (!chosen) return;
    const bytes = new Uint8Array(await chosen.arrayBuffer());
    const described = await backup.describe(bytes);
    if (!described.ok) return setProblem(described.error.message);
    setFile({ bytes, name: chosen.name, info: described.value });
  };

  const check = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !recoveryKey.trim()) return;
    setChecking(true);
    setProblem(null);
    const result = await backup.prepareRestore(file.bytes, recoveryKey).catch(() => null);
    setChecking(false);
    if (!result) return setProblem('The backup could not be checked. Try again.');
    if (!result.ok) return setProblem(result.error.message);
    onChecked({ preview: result.value, recoveryKey });
  };

  const label = cover ? 'mb-2 block text-left text-sm font-bold text-white' : fieldLabel;
  const hint = cover ? 'text-sidebar-muted-foreground' : 'text-muted-foreground';

  return (
    <form
      onSubmit={(event) => void check(event)}
      aria-label="Choose a backup"
      className={cn('grid w-full gap-5 text-left', !cover && 'rounded-lg bg-muted p-4')}
    >
      <div>
        <label htmlFor={fileId} className={label}>
          Backup file
        </label>
        {/* No `accept` filter: Android's file chooser hides files whose type it does not know,
            and the content is checked anyway. */}
        <input
          id={fileId}
          type="file"
          onChange={(event) => void choose(event.currentTarget)}
          className={cn(
            'block w-full text-sm file:mr-3 file:rounded-md file:border file:px-3 file:py-2 file:text-sm file:font-bold',
            cover
              ? 'text-sidebar-muted-foreground file:border-white/20 file:bg-white/[0.06] file:text-white'
              : 'text-foreground file:bg-card',
          )}
        />
        {file && (
          <p className={cn('mt-2 font-mono text-xs', cover ? 'text-white' : 'text-foreground')}>
            {file.name} · made {backupDate.format(new Date(file.info.createdAt))}
            {file.info.appVersion ? ` · Daybook ${file.info.appVersion}` : ''}
          </p>
        )}
      </div>
      <div>
        <label htmlFor={keyId} className={label}>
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
          aria-describedby={hintId}
          aria-invalid={problem ? true : undefined}
          className={cn(
            'font-mono uppercase',
            cover ? cn(coverField, 'text-center') : cn(field, 'w-full tracking-wider'),
          )}
        />
        <p id={hintId} className={cn('mt-1 text-xs', hint)}>
          The key that was current when the backup was made.
        </p>
      </div>
      {problem && (
        <p
          role="alert"
          className={cn('text-sm', cover ? 'text-sidebar-ribbon' : 'text-destructive')}
        >
          {problem}
        </p>
      )}
      <div className={cn('flex flex-wrap gap-2', cover && 'flex-col')}>
        <Button
          type="submit"
          disabled={!file || !recoveryKey.trim() || checking}
          className={cn(
            cover && 'w-full bg-sidebar-ribbon text-sidebar hover:bg-sidebar-ribbon/90',
          )}
        >
          {checking ? 'Checking the backup…' : 'Check the backup'}
        </Button>
        <Button
          type="button"
          variant={cover ? 'link' : 'ghost'}
          className={cn(cover && 'text-sidebar-muted-foreground')}
          onClick={onCancel}
          disabled={checking}
        >
          {cancelLabel}
        </Button>
      </div>
    </form>
  );
}
